import { expect, test, vi } from "vitest"
import { createFixtureSource } from "@/mail/fixtures"
import { OneClickError } from "@/unsubscribe/one-click-error"
import type { OneClickPost } from "@/unsubscribe/one-click-error"

function sourceWithFakePost(post: OneClickPost = async () => {}) {
  const fake = vi.fn(post)
  return { fake, source: createFixtureSource("normal", fake) }
}

async function newSender(source: ReturnType<typeof createFixtureSource>, id: string) {
  const sender = (await source.newSenders()).find((s) => s.id === id)
  if (!sender) throw new Error(`fixture new sender ${id} is missing`)
  return sender
}

test("new senders carry one mailbox per account with its way to unsubscribe", async () => {
  const { source } = sourceWithFakePost()
  const linkedin = await newSender(source, "n1")
  expect(linkedin.unsubscribe.guarded).toBe(false)
  expect(linkedin.unsubscribe.mailboxes.map((m) => [m.account, m.way])).toEqual([
    ["me@example.com", "one-click"],
    ["studio@example.com", "one-click"],
    ["news@example.com", "mail"],
  ])
  expect((await newSender(source, "n2")).unsubscribe.mailboxes.map((m) => m.way)).toEqual(["none"])
  expect((await newSender(source, "n3")).unsubscribe.mailboxes[0].status?.state).toBe("unsubscribed")
})

test("only the chosen accounts are unsubscribed and each status is recorded", async () => {
  const { source, fake } = sourceWithFakePost()
  const result = await source.unsubscribe({
    senderId: "n1",
    accounts: ["studio@example.com", "news@example.com"],
    dropAfter: false,
  })
  expect(fake).toHaveBeenCalledTimes(1)
  expect(fake).toHaveBeenCalledWith("https://jobs.example.com/unsubscribe/one-click")
  expect(result.outcomes.map((o) => [o.account, o.status.state])).toEqual([
    ["studio@example.com", "unsubscribed"],
    ["news@example.com", "waiting"],
  ])
  const after = await newSender(source, "n1")
  expect(after.unsubscribe.mailboxes.map((m) => m.status?.state)).toEqual([undefined, "unsubscribed", "waiting"])
  expect(source.rules).toEqual([])
})

test("ticking drop-always sets the drop rule after unsubscribing", async () => {
  const { source } = sourceWithFakePost()
  await source.unsubscribe({ senderId: "n1", accounts: ["me@example.com"], dropAfter: true })
  expect(source.rules).toEqual([{ senderId: "n1", rule: "drop" }])
})

test("a refused one-click is recorded as failed with its reason", async () => {
  const { source } = sourceWithFakePost(async () => {
    throw new OneClickError("redirect", "answered 302")
  })
  const error = vi.spyOn(console, "error").mockImplementation(() => {})
  const result = await source.unsubscribe({ senderId: "a4", accounts: ["user1@example.com"], dropAfter: false })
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
  await source.unsubscribe({ senderId: "n1", accounts: ["me@example.com"], dropAfter: false })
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
    dropAfter: true,
  })
  const replied = await source.unsubscribe({ senderId: "a5", accounts: ["user1@example.com"], dropAfter: false })
  expect(fake).not.toHaveBeenCalled()
  expect(source.rules).toEqual([])
  expect([...bank.outcomes, ...replied.outcomes].map((o) => o.status.reason)).toEqual(["guarded", "guarded", "guarded"])
})

test("accounts the sender does not mail and missing senders are ignored", async () => {
  const { source, fake } = sourceWithFakePost()
  const result = await source.unsubscribe({ senderId: "n1", accounts: ["stranger@example.com"], dropAfter: false })
  expect(result.outcomes).toEqual([])
  expect((await source.unsubscribe({ senderId: "nobody", accounts: [], dropAfter: false })).outcomes).toEqual([])
  expect(fake).not.toHaveBeenCalled()
})

test("every fixture mailbox is a fake example.com address", async () => {
  const { source } = sourceWithFakePost()
  const rows = [...(await source.newSenders()), ...(await source.archiveSenders()).senders]
  const addresses = rows.flatMap((r) => r.unsubscribe.mailboxes.map((m) => m.account))
  expect(addresses.length).toBeGreaterThan(0)
  expect(addresses.every((a) => a.endsWith("@example.com"))).toBe(true)
})
