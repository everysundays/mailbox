import type { OAuth2Client } from "google-auth-library"
import { expect, test, vi } from "vitest"
import { createGmailApi } from "@/gmail/api"

function apiAnswering(data: object) {
  const request = vi.fn(async (_options: { timeout?: number }) => ({ data }))
  return { api: createGmailApi({ request } as unknown as OAuth2Client), request }
}

test("sending gives up when Gmail stays silent", async () => {
  const { api, request } = apiAnswering({ id: "sent-0" })
  expect(await api.sendMessage("raw", "thread")).toBe("sent-0")
  expect(request.mock.calls[0][0].timeout).toBe(60_000)
})

test("an answer without the id of the sent mail counts as a lost answer", async () => {
  await expect(apiAnswering({}).api.sendMessage("raw", "thread")).rejects.toThrow("no id")
})
