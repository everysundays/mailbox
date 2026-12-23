import { gmail_v1 } from "@googleapis/gmail"
import type { OAuth2Client } from "google-auth-library"
import { messageBody } from "./body"
import { INBOX_LABEL, SENT_LABEL, TRASH_LABEL } from "./message"

export interface GmailProfile {
  emailAddress: string
  historyId: string
}

export interface GmailHeader {
  name: string
  value: string
}

export interface GmailMessage {
  id: string
  threadId: string
  labelIds: string[]
  snippet: string
  internalDate: string
  historyId: string
  headers: GmailHeader[]
}

export interface MessagePage {
  ids: string[]
  nextPageToken?: string
}

export interface HistoryChange {
  changedIds: string[]
  deletedIds: string[]
}

export interface HistoryPage extends HistoryChange {
  historyId: string
  nextPageToken?: string
}

export interface GmailApi {
  getProfile: () => Promise<GmailProfile>
  listMessageIds: (pageToken?: string) => Promise<MessagePage>
  getMessage: (id: string) => Promise<GmailMessage>
  getMessageBody: (id: string, max?: number) => Promise<string>
  threadLabels: (threadId: string) => Promise<string[]>
  sentInThread: (threadId: string) => Promise<string[]>
  listHistory: (
    startHistoryId: string,
    pageToken?: string
  ) => Promise<HistoryPage>
  trashMessage: (id: string) => Promise<void>
  untrashMessage: (id: string) => Promise<void>
  archiveMessage: (id: string) => Promise<void>
  returnToInbox: (id: string) => Promise<void>
  sendMessage: (raw: string, threadId: string) => Promise<string>
}

export const MESSAGE_HEADERS = [
  "From",
  "To",
  "Subject",
  "Date",
  "List-Unsubscribe",
  "List-Unsubscribe-Post",
  "Message-ID",
  "References",
  "In-Reply-To",
  "Reply-To",
]
const PAGE_SIZE = 500
const READ_OPTIONS = { timeout: 30_000 }
const SEND_OPTIONS = { timeout: 60_000 }

function toHeaders(headers: gmail_v1.Schema$MessagePartHeader[] | undefined) {
  return (headers ?? []).map((header) => ({
    name: header.name ?? "",
    value: header.value ?? "",
  }))
}

function toMessage(data: gmail_v1.Schema$Message): GmailMessage {
  return {
    id: data.id ?? "",
    threadId: data.threadId ?? "",
    labelIds: data.labelIds ?? [],
    snippet: data.snippet ?? "",
    internalDate: data.internalDate ?? "0",
    historyId: data.historyId ?? "",
    headers: toHeaders(data.payload?.headers),
  }
}

function idsOf(
  items: Array<{ message?: gmail_v1.Schema$Message }> | undefined
) {
  return (items ?? []).flatMap((item) =>
    item.message?.id ? [item.message.id] : []
  )
}

function toHistoryPage(data: gmail_v1.Schema$ListHistoryResponse): HistoryPage {
  const records = data.history ?? []
  return {
    historyId: data.historyId ?? "",
    nextPageToken: data.nextPageToken ?? undefined,
    changedIds: records.flatMap((record) => [
      ...idsOf(record.messagesAdded),
      ...idsOf(record.labelsAdded),
      ...idsOf(record.labelsRemoved),
    ]),
    deletedIds: records.flatMap((record) => idsOf(record.messagesDeleted)),
  }
}

export function createGmailApi(auth: OAuth2Client): GmailApi {
  const gmail = new gmail_v1.Gmail({ auth })
  const userId = "me"
  const threadMessages = async (id: string) => {
    const { data } = await gmail.users.threads.get({ userId, id, format: "minimal" }, READ_OPTIONS)
    return data.messages ?? []
  }
  return {
    async getProfile() {
      const { data } = await gmail.users.getProfile({ userId }, READ_OPTIONS)
      return {
        emailAddress: data.emailAddress ?? "",
        historyId: data.historyId ?? "",
      }
    },
    async listMessageIds(pageToken) {
      const { data } = await gmail.users.messages.list(
        { userId, pageToken, maxResults: PAGE_SIZE },
        READ_OPTIONS
      )
      return {
        ids: (data.messages ?? []).flatMap((message) =>
          message.id ? [message.id] : []
        ),
        nextPageToken: data.nextPageToken ?? undefined,
      }
    },
    async trashMessage(id) {
      await gmail.users.messages.trash({ userId, id })
    },
    async untrashMessage(id) {
      await gmail.users.messages.untrash({ userId, id })
    },
    async archiveMessage(id) {
      await gmail.users.messages.modify({ userId, id, requestBody: { removeLabelIds: [INBOX_LABEL] } })
    },
    async returnToInbox(id) {
      await gmail.users.messages.modify({
        userId,
        id,
        requestBody: { addLabelIds: [INBOX_LABEL], removeLabelIds: [TRASH_LABEL] },
      })
    },
    async sendMessage(raw, threadId) {
      const { data } = await gmail.users.messages.send(
        { userId, requestBody: { raw, threadId } },
        SEND_OPTIONS
      )
      if (!data.id) throw new Error("Gmail answered the send with no id of the sent mail")
      return data.id
    },
    async getMessage(id) {
      const { data } = await gmail.users.messages.get(
        {
          userId,
          id,
          format: "metadata",
          metadataHeaders: MESSAGE_HEADERS,
        },
        READ_OPTIONS
      )
      return toMessage(data)
    },
    async getMessageBody(id, max) {
      const { data } = await gmail.users.messages.get(
        { userId, id, format: "full" },
        READ_OPTIONS
      )
      return messageBody(data.payload, max)
    },
    async threadLabels(threadId) {
      return (await threadMessages(threadId)).flatMap((message) => message.labelIds ?? [])
    },
    async sentInThread(threadId) {
      const sent = (await threadMessages(threadId)).filter((message) => message.labelIds?.includes(SENT_LABEL))
      return sent.flatMap((message) => (message.id ? [message.id] : []))
    },
    async listHistory(startHistoryId, pageToken) {
      const { data } = await gmail.users.history.list(
        { userId, startHistoryId, pageToken, maxResults: PAGE_SIZE },
        READ_OPTIONS
      )
      return toHistoryPage(data)
    },
  }
}
