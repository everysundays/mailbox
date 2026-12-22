import http from "node:http"
import type { AddressInfo } from "node:net"
import { text } from "node:stream/consumers"
import type { FakeGmail } from "../gmail/fake-gmail"

const MAILBOX_PATH = "/gmail/v1/users/me"
const HTTP_ERROR = 500

function encoded(text: string) {
  return Buffer.from(text).toString("base64url")
}

async function messageReply(gmail: FakeGmail, id: string, format: string | null) {
  const { headers, ...message } = await gmail.getMessage(id)
  const body = format === "full" ? { data: encoded(await gmail.getMessageBody(id)) } : undefined
  return { ...message, payload: { mimeType: "text/plain", headers, body } }
}

async function historyReply(gmail: FakeGmail, start: string, pageToken?: string) {
  const page = await gmail.listHistory(start, pageToken)
  return {
    historyId: page.historyId,
    nextPageToken: page.nextPageToken,
    history: [
      { messagesAdded: page.changedIds.map((id) => ({ message: { id } })) },
      { messagesDeleted: page.deletedIds.map((id) => ({ message: { id } })) },
    ],
  }
}

async function threadReply(gmail: FakeGmail, threadId: string) {
  return { id: threadId, messages: [{ labelIds: await gmail.threadLabels(threadId) }] }
}

async function sendReply(gmail: FakeGmail, request: http.IncomingMessage) {
  const { raw, threadId } = JSON.parse(await text(request)) as { raw: string; threadId: string }
  return { id: await gmail.sendMessage(raw, threadId), threadId }
}

async function answer(gmail: FakeGmail, request: http.IncomingMessage) {
  const url = new URL(request.url ?? "", "http://127.0.0.1")
  const [resource, id, action] = url.pathname.slice(MAILBOX_PATH.length + 1).split("/")
  const pageToken = url.searchParams.get("pageToken") ?? undefined
  if (resource === "profile") return gmail.getProfile()
  if (resource === "history")
    return historyReply(gmail, url.searchParams.get("startHistoryId") ?? "", pageToken)
  if (resource === "threads") return threadReply(gmail, id)
  if (id === "send") return sendReply(gmail, request)
  if (action === "trash") return gmail.trashMessage(id).then(() => ({ id }))
  if (id) return messageReply(gmail, id, url.searchParams.get("format"))
  const { ids, nextPageToken } = await gmail.listMessageIds(pageToken)
  return { messages: ids.map((messageId) => ({ id: messageId })), nextPageToken }
}

export async function serveGmail(gmail: FakeGmail) {
  const server = http.createServer((request, response) => {
    answer(gmail, request).then(
      (reply) => {
        response.setHeader("content-type", "application/json")
        response.end(JSON.stringify(reply))
      },
      (error: unknown) => {
        response.statusCode = (error as { status?: number }).status ?? HTTP_ERROR
        response.end("{}")
      }
    )
  })
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve))
  return {
    port: (server.address() as AddressInfo).port,
    stop: () => server.close(),
  }
}
