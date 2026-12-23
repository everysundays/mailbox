import type { GmailApi, GmailMessage, HistoryPage } from "@/gmail/api"
import { BODY_MAX_CHARS } from "@/config"
import { oneLine } from "@/mail/text"

export const FAKE_ADDRESS = "someone@example.test"

export function fakeMessage(
  id: string,
  overrides: Partial<GmailMessage> = {}
): GmailMessage {
  return {
    id,
    threadId: `thread-${id}`,
    labelIds: ["INBOX"],
    snippet: `snippet ${id}`,
    internalDate: String(Date.UTC(2026, 11, 1)),
    historyId: "1",
    headers: [
      { name: "From", value: `Sender ${id} <news@shop.example.test>` },
      { name: "Subject", value: `Subject ${id}` },
      {
        name: "List-Unsubscribe",
        value: `<https://shop.example.test/u/${id}>`,
      },
    ],
    ...overrides,
  }
}

function readRaw(raw: string) {
  const [head, body] = Buffer.from(raw, "base64url").toString("utf8").split("\r\n\r\n")
  const headers = head
    .split("\r\n")
    .filter((line) => /^[\w-]+: /.test(line))
    .map((line) => ({ name: line.slice(0, line.indexOf(":")), value: line.slice(line.indexOf(":") + 2) }))
  return { headers, text: oneLine(Buffer.from(body, "base64").toString("utf8")) }
}

export class FakeGmail implements GmailApi {
  messages = new Map<string, GmailMessage>()
  historyId = "100"
  pageSize = 2
  history: HistoryPage[] = []
  failWith: unknown
  historyFailure: unknown
  calls: string[] = []
  sent: Array<{ raw: string; threadId: string }> = []
  bodies = new Map<string, string>()
  emailAddress = FAKE_ADDRESS

  constructor(messages: GmailMessage[] = []) {
    messages.forEach((message) => this.messages.set(message.id, message))
  }

  private guard(call: string) {
    this.calls.push(call)
    if (this.failWith) throw this.failWith
  }

  async getProfile() {
    this.guard("getProfile")
    return { emailAddress: this.emailAddress, historyId: this.historyId }
  }

  async listMessageIds(pageToken?: string) {
    this.guard("listMessageIds")
    const ids = [...this.messages.keys()]
    const start = Number(pageToken ?? 0)
    const end = start + this.pageSize
    return {
      ids: ids.slice(start, end),
      nextPageToken: end < ids.length ? String(end) : undefined,
    }
  }

  async trashMessage(id: string) {
    this.guard("trashMessage")
    this.relabel(id, (labels) => [...labels.filter((l) => l !== "TRASH" && l !== "INBOX"), "TRASH"])
  }

  async untrashMessage(id: string) {
    this.guard("untrashMessage")
    this.relabel(id, (labels) => labels.filter((l) => l !== "TRASH"))
  }

  async archiveMessage(id: string) {
    this.guard("archiveMessage")
    this.changeLabels(id, [], ["INBOX"])
  }

  async returnToInbox(id: string) {
    this.guard("returnToInbox")
    this.changeLabels(id, ["INBOX"], ["TRASH"])
  }

  changeLabels(id: string, added: string[], removed: string[]) {
    this.relabel(id, (labels) => [...labels.filter((l) => !removed.includes(l) && !added.includes(l)), ...added])
  }

  async sendMessage(raw: string, threadId: string) {
    this.guard("sendMessage")
    const id = `sent-${this.sent.length}`
    this.sent.push({ raw, threadId })
    const { headers, text } = readRaw(raw)
    this.messages.set(id, fakeMessage(id, { threadId, labelIds: ["SENT"], headers }))
    this.bodies.set(id, text)
    return id
  }

  private relabel(id: string, change: (labels: string[]) => string[]) {
    const message = this.messages.get(id)
    if (!message) throw Object.assign(new Error("Not Found"), { status: 404 })
    this.messages.set(id, { ...message, labelIds: change(message.labelIds) })
  }

  async getMessage(id: string) {
    this.guard("getMessage")
    const message = this.messages.get(id)
    if (!message) throw Object.assign(new Error("Not Found"), { status: 404 })
    return message
  }

  async getMessageBody(id: string, max = BODY_MAX_CHARS) {
    this.guard("getMessageBody")
    if (!this.messages.has(id)) throw Object.assign(new Error("Not Found"), { status: 404 })
    return Array.from(this.bodies.get(id) ?? "").slice(0, max).join("")
  }

  async threadLabels(threadId: string) {
    this.guard("threadLabels")
    return [...this.messages.values()]
      .filter((message) => message.threadId === threadId)
      .flatMap((message) => message.labelIds)
  }

  async sentInThread(threadId: string) {
    this.guard("sentInThread")
    return [...this.messages.values()]
      .filter((message) => message.threadId === threadId && message.labelIds.includes("SENT"))
      .map((message) => message.id)
  }

  async listHistory(_startHistoryId: string, pageToken?: string) {
    this.guard("listHistory")
    if (this.historyFailure) throw this.historyFailure
    const index = Number(pageToken ?? 0)
    const page = this.history[index] ?? {
      historyId: this.historyId,
      changedIds: [],
      deletedIds: [],
    }
    const next = index + 1 < this.history.length ? String(index + 1) : undefined
    return { ...page, nextPageToken: next }
  }
}
