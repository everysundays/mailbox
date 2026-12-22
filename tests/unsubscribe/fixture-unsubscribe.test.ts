import { expect, test, vi } from "vitest"
import { createFixtureSource } from "@/mail/fixtures"
import { OneClickError } from "@/unsubscribe/one-click-error"
import type { OneClickPost } from "@/unsubscribe/one-click-error"

function sourceWithFakePost(post: OneClickPost = async () => {}) {
  const fake = vi.fn(post)
  return { fake, source: createFixtureSource("normal", fake) }
}

async function clearSender(source: ReturnType<typeof createFixtureSource>, id: string) {
  const sender = (await source.archiveSenders()).senders.find((s) => s.id === id)
  if (!sender) throw new Error(`fixture sender ${id} is missing`)
  return sender
}

test("senders carry one mailbox per account with its way to unsubscribe", async () => {
  const { source } = sourceWithFakePost()
  const linkedin = await clearSender(source, "a1")
  expect(linkedin.unsubscribe.guarded).toBe(false)
  expect(linkedin.unsubscribe.mailboxes.map((m) => [m.account, m.way])).toEqual([
    ["user1@example.com", "one-click"],
    ["user2@example.com", "one-click"],
    ["user3@example.com", "mail"],
  ])
})

test("only the chosen accounts are unsubscribed and each status is recorded", async () => {
  const { source, fake } = sourceWithFakePost()
  const result = await source.unsubscribe({
    senderId: "n1",
    accounts: ["studio@example.com", "news@example.com"],
  })
  expect(fake).toHaveBeenCalledTimes(1)
  expect(fake).toHaveBeenCalledWith("https://jobs.example.com/unsubscribe/one-click")
  expect(result.outcomes.map((o) => [o.account, o.status.state])).toEqual([
    ["studio@example.com", "unsubscribed"],
    ["news@example.com", "waiting"],
  ])
  expect(source.unsubscribes.has("n1/me@example.com")).toBe(false)
  expect(source.unsubscribes.get("n1/news@example.com")?.state).toBe("waiting")
  expect(source.rules).toEqual([])
})

test("dropping a new sender sets the rule, trashes its mail and unsubscribes every account it reaches", async () => {
  const { source, fake } = sourceWithFakePost()
  const { outcomes, kept } = await source.dropSender("n1")
  expect(kept).toBe(0)
  expect(outcomes.map((o) => [o.account, o.status.state])).toEqual([
    ["me@example.com", "unsubscribed"],
    ["studio@example.com", "unsubscribed"],
    ["news@example.com", "waiting"],
  ])
  expect(fake).toHaveBeenCalledTimes(2)
  expect(source.rules).toEqual([{ senderId: "n1", rule: "drop" }])
  expect(source.trash).toEqual(["n1-0", "n1-1", "n1-2"])
})

test("a refused one-click is recorded as failed with its reason", async () => {
  const { source } = sourceWithFakePost(async () => {
    throw new OneClickError("redirect", "answered 302")
  })
  const error = vi.spyOn(console, "error").mockImplementation(() => {})
  const result = await source.unsubscribe({ senderId: "a4", accounts: ["user1@example.com"] })
  expect(result.outcomes[0].status).toMatchObject({ state: "failed", reason: "redirect" })
  expect(source.unsubscribes.get("a4/user1@example.com")).toMatchObject({ state: "failed", reason: "redirect" })
  expect(error).toHaveBeenCalled()
  error.mockRestore()
})

function messageChain(error: unknown): Array<string> {
  if (!(error instanceof Error)) return [String(error)]
  return [error.message, ...messageChain(error.cause ?? "")]
}

test("the failure log names the host and reason but no email address", async () => {
  const { source } = sourceWithFakePost(async (url) => {
    throw new OneClickError("http-status", `unsubscribe host ${new URL(url).hostname} answered 500`)
  })
  const error = vi.spyOn(console, "error").mockImplementation(() => {})
  await source.unsubscribe({ senderId: "n1", accounts: ["me@example.com"] })
  const logged = error.mock.calls.flat().flatMap(messageChain).join("\n")
  error.mockRestore()
  expect(logged).toContain("jobs.example.com answered 500")
  expect(logged).not.toContain("@")
})

test("guarded senders and senders Lh replied to are never unsubscribed", async () => {
  const { source, fake } = sourceWithFakePost()
  const summary = await source.archiveSenders()
  const guarded = summary.senders.filter((s) => s.unsubscribe.guarded).map((s) => s.id)
  expect(guarded.sort()).toEqual(["a2", "a5"])
  const bank = await source.unsubscribe({
    senderId: "a2",
    accounts: ["user1@example.com", "user2@example.com"],
  })
  const replied = await source.unsubscribe({ senderId: "a5", accounts: ["user1@example.com"] })
  expect(fake).not.toHaveBeenCalled()
  expect(source.rules).toEqual([])
  expect([...bank.outcomes, ...replied.outcomes].map((o) => o.status.reason)).toEqual(["guarded", "guarded", "guarded"])
})

test("accounts the sender does not mail and missing senders are ignored", async () => {
  const { source, fake } = sourceWithFakePost()
  const result = await source.unsubscribe({ senderId: "n1", accounts: ["stranger@example.com"] })
  expect(result.outcomes).toEqual([])
  expect((await source.unsubscribe({ senderId: "nobody", accounts: [] })).outcomes).toEqual([])
  expect(fake).not.toHaveBeenCalled()
})

test("every fixture mailbox is a fake example.com address", async () => {
  const { source } = sourceWithFakePost()
  const rows = (await source.archiveSenders()).senders
  const addresses = rows.flatMap((r) => r.unsubscribe.mailboxes.map((m) => m.account))
  expect(addresses.length).toBeGreaterThan(0)
  expect(addresses.every((a) => a.endsWith("@example.com"))).toBe(true)
})
