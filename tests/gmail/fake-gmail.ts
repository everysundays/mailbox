import type { GmailApi, GmailMessage, HistoryPage } from "@/gmail/api"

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

export class FakeGmail implements GmailApi {
  messages = new Map<string, GmailMessage>()
  historyId = "100"
  pageSize = 2
  history: HistoryPage[] = []
  failWith: unknown
  historyFailure: unknown
  calls: string[] = []

  constructor(messages: GmailMessage[] = []) {
    messages.forEach((message) => this.messages.set(message.id, message))
  }

  private guard(call: string) {
    this.calls.push(call)
    if (this.failWith) throw this.failWith
  }

  async getProfile() {
    this.guard("getProfile")
    return { emailAddress: FAKE_ADDRESS, historyId: this.historyId }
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

  async getMessage(id: string) {
    this.guard("getMessage")
    const message = this.messages.get(id)
    if (!message) throw Object.assign(new Error("Not Found"), { status: 404 })
    return message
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
