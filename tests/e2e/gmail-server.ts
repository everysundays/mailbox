import http from "node:http"
import type { AddressInfo } from "node:net"
import { json, text as readText } from "node:stream/consumers"
import type { FakeGmail } from "../gmail/fake-gmail"

const MAILBOX_PATH = "/gmail/v1/users/me"
const SEND_PATH = `${MAILBOX_PATH}/messages/send`
const HTTP_ERROR = 500
const UNSUBSCRIBE_PATH = "/unsubscribe/"
const REFUSED_PATH = `${UNSUBSCRIBE_PATH}refused`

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
  await gmail.threadLabels(threadId)
  return { id: threadId, messages: [...gmail.messages.values()].filter((message) => message.threadId === threadId) }
}

async function sendReply(gmail: FakeGmail, request: http.IncomingMessage) {
  const { raw, threadId } = (await json(request)) as { raw: string; threadId: string }
  return { id: await gmail.sendMessage(raw, threadId), threadId }
}

async function modifyReply(gmail: FakeGmail, id: string, request: http.IncomingMessage) {
  const { addLabelIds = [], removeLabelIds = [] } = (await json(request)) as Partial<Record<string, string[]>>
  gmail.changeLabels(id, addLabelIds, removeLabelIds)
  return { id }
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
  if (action === "untrash") return gmail.untrashMessage(id).then(() => ({ id }))
  if (action === "modify") return modifyReply(gmail, id, request)
  if (id) return messageReply(gmail, id, url.searchParams.get("format"))
  const { ids, nextPageToken } = await gmail.listMessageIds(pageToken)
  return { messages: ids.map((messageId) => ({ id: messageId })), nextPageToken }
}

export async function serveGmail(gmail: FakeGmail) {
  const unsubscribed: Array<{ path: string; body: string }> = []
  const unsubscribe = async (path: string, request: http.IncomingMessage, response: http.ServerResponse) => {
    unsubscribed.push({ path, body: await readText(request) })
    response.statusCode = path === REFUSED_PATH ? HTTP_ERROR : 200
    response.end()
  }
  let cutNextSend = false
  const server = http.createServer((request, response) => {
    const path = request.url ?? ""
    if (path.startsWith(UNSUBSCRIBE_PATH)) return void unsubscribe(path, request, response)
    answer(gmail, request).then(
      (reply) => {
        if (cutNextSend && path.startsWith(SEND_PATH)) {
          cutNextSend = false
          return void request.socket.destroy()
        }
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
    unsubscribed,
    cutTheLineAfterNextSend: () => {
      cutNextSend = true
    },
    port: (server.address() as AddressInfo).port,
    stop: () => server.close(),
  }
}
