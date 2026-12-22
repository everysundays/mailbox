import { afterEach, expect, test } from "vitest"
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { ArchiveScreen } from "@/archive/archive-screen"
import { summarizeArchive } from "@/mail/archive"
import type { ArchiveMail, UnsubscribeLookup } from "@/mail/archive"
import { createFixtureSource } from "@/mail/fixtures"
import { parseListUnsubscribe } from "@/unsubscribe/headers"
import { canUnsubscribeAtOnce, senderMailbox } from "@/unsubscribe/model"
import { OneClickError } from "@/unsubscribe/one-click-error"

afterEach(cleanup)

async function renderArchive() {
  const source = createFixtureSource()
  render(<ArchiveScreen initial={await source.archiveSenders()} source={source} />)
  return source
}

test("archive lists senders by count with the guard box and trash counts net of guarded", async () => {
  await renderArchive()
  expect(screen.queryByRole("heading", { level: 1 })).toBeNull()
  expect(screen.getByText(/^เรียงผู้ส่งตามจำนวน · กันไว้ไม่ลบ: .* · กันแล้ว 47 ฉบับ$/)).toBeTruthy()
  expect(screen.getByRole("button", { name: "ลบ 577 + ลบเสมอ" })).toBeTruthy()
  expect(screen.getByText("user1@example.com · user2@example.com · user3@example.com")).toBeTruthy()
})

test("trash collapses the row with undo, and undo brings it back", async () => {
  const source = await renderArchive()
  fireEvent.click(screen.getByRole("button", { name: "ลบ 577 + ลบเสมอ" }))
  await waitFor(() => expect(screen.getByText("ลบ แจ้งเตือนจากบริการ 37 ราย 577 ฉบับ + ลบเสมอ")).toBeTruthy())
  expect(source.trash).toHaveLength(577)
  fireEvent.click(screen.getByRole("button", { name: "ย้อน" }))
  await waitFor(() => expect(screen.getByRole("button", { name: "ลบ 577 + ลบเสมอ" })).toBeTruthy())
  expect(source.trash).toHaveLength(0)
})

test("a trashed row stays in its place, faded and unchanged, and its primary slot no longer acts on any sender", async () => {
  const source = await renderArchive()
  const before = screen.getAllByTestId("archive-sender")
  const [first, second] = before
  const firstText = first.querySelector(".opacity-40, div")?.textContent
  const nextButton = within(second).getByRole("button", { name: "ลบ 253 + ลบเสมอ" })
  fireEvent.click(within(first).getByRole("button", { name: "ลบ 577 + ลบเสมอ" }))
  await waitFor(() => expect(within(first).getByText("ลบ แจ้งเตือนจากบริการ 37 ราย 577 ฉบับ + ลบเสมอ")).toBeTruthy())
  const after = screen.getAllByTestId("archive-sender")
  expect(after).toEqual(before)
  const faded = first.querySelector(".opacity-40")
  expect(faded?.textContent).toBe(firstText)
  const slot = within(first).getByTestId("archive-done").firstElementChild as HTMLElement
  expect(slot.tagName).toBe("P")
  expect(slot.closest("button")).toBeNull()
  fireEvent.click(slot)
  expect(within(second).getByRole("button", { name: "ลบ 253 + ลบเสมอ" })).toBe(nextButton)
  expect(nextButton.hasAttribute("disabled")).toBe(false)
  expect(source.trash).toHaveLength(577)
  expect(source.rules).toHaveLength(1)
})

test("undo brings the row back in its place, and a second quick press on ย้อน does nothing", async () => {
  const source = await renderArchive()
  const count = screen.getAllByTestId("archive-sender").length
  fireEvent.click(screen.getByRole("button", { name: "ลบ 577 + ลบเสมอ" }))
  const first = screen.getAllByTestId("archive-sender")[0]
  const undo = await within(first).findByRole("button", { name: "ย้อน" })
  fireEvent.click(undo)
  fireEvent.click(undo)
  await waitFor(() => expect(within(screen.getAllByTestId("archive-sender")[0]).getByRole("button", { name: "ลบ 577 + ลบเสมอ" })).toBeTruthy())
  expect(screen.getAllByTestId("archive-sender")).toHaveLength(count)
  expect(source.trash).toHaveLength(0)
})

test("skip hides a sender without trashing, preview shows subjects", async () => {
  const source = await renderArchive()
  fireEvent.click(screen.getAllByRole("button", { name: "ดูก่อน" })[0])
  expect(screen.getByText("มีการเข้าสู่ระบบใหม่ #1")).toBeTruthy()
  fireEvent.click(screen.getAllByRole("button", { name: "ข้าม" })[0])
  expect(screen.queryByRole("button", { name: "ลบ 577 + ลบเสมอ" })).toBeNull()
  expect(source.trash).toHaveLength(0)
})

function row(name: string) {
  const found = screen.getAllByTestId("archive-sender").find((r) => within(r).queryByText(name))
  if (!found) throw new Error(`no archive row for ${name}`)
  return found
}

test("one-click senders get ลบ N + เลิกรับ, link-only and guarded senders keep ลบ N + ลบเสมอ", async () => {
  await renderArchive()
  expect(within(row("LinkedIn")).getByRole("button", { name: "ลบ 214 + เลิกรับ" })).toBeTruthy()
  expect(within(row("จดหมายข่าว 12 ราย")).getByRole("button", { name: "ลบ 140 + เลิกรับ" })).toBeTruthy()
  expect(within(row("โฆษณาจากร้านค้า 22 ราย")).getByRole("button", { name: "ลบ 253 + ลบเสมอ" })).toBeTruthy()
  expect(within(row("แจ้งเตือนจากบริการ 37 ราย")).getByRole("button", { name: "ลบ 577 + ลบเสมอ" })).toBeTruthy()
  expect(within(row("บัตรเครดิต")).getByRole("button", { name: "ลบ 82 + ลบเสมอ" })).toBeTruthy()
})

test("the row corner names the way to unsubscribe, with no unsubscribe button, and nothing for guarded senders", async () => {
  await renderArchive()
  expect(screen.queryByRole("button", { name: "เลิกรับ" })).toBeNull()
  expect(within(row("LinkedIn")).getByText("เลิกรับได้ทันที").className).toContain("text-xs text-muted-foreground")
  expect(within(row("จดหมายข่าว 12 ราย")).getByText("เลิกรับได้ทันที")).toBeTruthy()
  expect(within(row("โฆษณาจากร้านค้า 22 ราย")).getByText("ต้องเปิดลิงก์เอง")).toBeTruthy()
  ;["แจ้งเตือนจากบริการ 37 ราย", "บัตรเครดิต"].forEach((name) =>
    expect(row(name).textContent).not.toMatch(/เลิกรับได้ทันที|ต้องเปิดลิงก์เอง|ส่งเมลเลิกรับ|เลิกรับเองไม่ได้|เลิกรับแล้ว/)
  )
})

test("a sender with no unsubscribe header says so and keeps ลบ N + ลบเสมอ", async () => {
  const mails: Array<ArchiveMail> = [1, 2].map((i) => ({
    id: `x${i}`,
    senderId: "x",
    senderName: "ร้านไม่มีหัว",
    kind: "โฆษณา",
    account: "user1@example.com",
    subject: `ลด #${i}`,
    unread: true,
    repliedTo: false,
  }))
  const lookup: UnsubscribeLookup = () => ({
    guarded: false,
    mailboxes: [senderMailbox("user1@example.com", parseListUnsubscribe("", ""))],
  })
  render(<ArchiveScreen initial={summarizeArchive(mails, lookup)} source={createFixtureSource()} />)
  expect(screen.getByRole("button", { name: "ลบ 2 + ลบเสมอ" })).toBeTruthy()
  expect(screen.getByText("เลิกรับเองไม่ได้")).toBeTruthy()
})

test("ลบ N + เลิกรับ trashes the mail, unsubscribes every account and sets no always drop rule", async () => {
  const source = await renderArchive()
  fireEvent.click(screen.getByRole("button", { name: "ลบ 140 + เลิกรับ" }))
  await waitFor(() => expect(screen.getByText("ลบ จดหมายข่าว 12 ราย 140 ฉบับ + เลิกรับ 1 บัญชี")).toBeTruthy())
  expect(source.trash).toHaveLength(140)
  expect(source.unsubscribes.get("a4/user1@example.com")?.state).toBe("unsubscribed")
  expect(source.rules).toEqual([])
})

test("ลบ N + เลิกรับ counts only accounts that unsubscribed, and a mail-only account waits", async () => {
  const source = await renderArchive()
  fireEvent.click(screen.getByRole("button", { name: "ลบ 214 + เลิกรับ" }))
  await waitFor(() => expect(screen.getByText("ลบ LinkedIn 214 ฉบับ + เลิกรับ 2 บัญชี")).toBeTruthy())
  expect(source.unsubscribes.get("a1/user1@example.com")?.state).toBe("unsubscribed")
  expect(source.unsubscribes.get("a1/user2@example.com")?.state).toBe("unsubscribed")
  expect(source.unsubscribes.get("a1/user3@example.com")?.state).toBe("waiting")
  expect(source.rules).toEqual([])
})

test("undo after ลบ N + เลิกรับ brings every mail back but keeps the unsubscribe", async () => {
  const source = await renderArchive()
  const before = await source.archiveSenders()
  fireEvent.click(screen.getByRole("button", { name: "ลบ 140 + เลิกรับ" }))
  fireEvent.click(await screen.findByRole("button", { name: "ย้อน" }))
  await waitFor(() => expect(within(row("จดหมายข่าว 12 ราย")).getByText("เลิกรับแล้ว")).toBeTruthy())
  expect(source.trash).toHaveLength(0)
  expect((await source.archiveSenders()).senders.map((s) => [s.id, s.count])).toEqual(before.senders.map((s) => [s.id, s.count]))
  expect(source.unsubscribes.get("a4/user1@example.com")?.state).toBe("unsubscribed")
  expect(within(row("จดหมายข่าว 12 ราย")).getByRole("button", { name: "ลบ 140 + ลบเสมอ" })).toBeTruthy()
  expect(source.rules).toEqual([])
})

test("when no account unsubscribes, ลบ N + เลิกรับ falls back to always drop, and undo removes it", async () => {
  const source = createFixtureSource("normal", async () => {
    throw new OneClickError("http-status", "the sender answered 500")
  })
  render(<ArchiveScreen initial={await source.archiveSenders()} source={source} />)
  fireEvent.click(screen.getByRole("button", { name: "ลบ 140 + เลิกรับ" }))
  await waitFor(() => expect(screen.getByText("ลบ จดหมายข่าว 12 ราย 140 ฉบับ + ลบเสมอ")).toBeTruthy())
  expect(source.unsubscribes.get("a4/user1@example.com")?.state).toBe("failed")
  expect(source.rules).toEqual([{ senderId: "a4", rule: "drop" }])
  fireEvent.click(screen.getByRole("button", { name: "ย้อน" }))
  await waitFor(() => expect(source.trash).toHaveLength(0))
  expect(source.rules).toEqual([])
})

function slowOneClickSource() {
  const posts: Array<string> = []
  let release: () => void = () => {}
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  const source = createFixtureSource("normal", async (url) => {
    posts.push(url)
    await gate
  })
  const batches: Array<number> = []
  const trashSender = source.trashSender
  source.trashSender = async (senderId, options) => {
    const batch = await trashSender(senderId, options)
    batches.push(batch.ids.length)
    return batch
  }
  return { source, posts, batches, release: () => release() }
}

test("a press asks to delete exactly the mails its number counts, with and without stopping the mail", async () => {
  const source = createFixtureSource()
  const archive = await source.archiveSenders()
  const shown = archive.senders.filter(({ trashable }) => trashable.length > 0)
  const asked = new Map<string, Array<string> | undefined>()
  const trashSender = source.trashSender
  source.trashSender = (senderId, options) => {
    asked.set(senderId, options?.shownIds)
    return trashSender(senderId, options)
  }
  render(<ArchiveScreen initial={archive} source={source} />)
  for (const { id, count, kept, trashable } of shown) {
    const button = screen.getAllByRole("button", { name: /^ลบ \d/ })[0]
    expect(button.textContent).toContain(String(count - kept))
    await waitFor(() => expect(button).toHaveProperty("disabled", false))
    fireEvent.click(button)
    await waitFor(() => expect(asked.get(id)).toEqual(trashable))
  }
  expect(shown.some(({ unsubscribe }) => canUnsubscribeAtOnce(unsubscribe))).toBe(true)
  expect(shown.some(({ unsubscribe }) => !canUnsubscribeAtOnce(unsubscribe))).toBe(true)
})

test("a double press runs once, keeps every trashed id in the done line, and undo restores them all", async () => {
  const { source, posts, batches, release } = slowOneClickSource()
  render(<ArchiveScreen initial={await source.archiveSenders()} source={source} />)
  const button = screen.getByRole("button", { name: "ลบ 140 + เลิกรับ" })
  fireEvent.click(button)
  fireEvent.click(button)
  release()
  await waitFor(() => expect(screen.getByText("ลบ จดหมายข่าว 12 ราย 140 ฉบับ + เลิกรับ 1 บัญชี")).toBeTruthy())
  expect(posts).toHaveLength(1)
  expect(batches).toEqual([140])
  expect(source.trash).toHaveLength(140)
  fireEvent.click(screen.getByRole("button", { name: "ย้อน" }))
  await waitFor(() => expect(source.trash).toHaveLength(0))
})

test("while a press runs, the primary buttons of other rows do nothing", async () => {
  const { source, posts, batches, release } = slowOneClickSource()
  render(<ArchiveScreen initial={await source.archiveSenders()} source={source} />)
  fireEvent.click(screen.getByRole("button", { name: "ลบ 140 + เลิกรับ" }))
  const other = screen.getByRole("button", { name: "ลบ 214 + เลิกรับ" })
  expect(other.hasAttribute("disabled")).toBe(true)
  fireEvent.click(other)
  fireEvent.click(screen.getByRole("button", { name: "ลบ 253 + ลบเสมอ" }))
  release()
  await waitFor(() => expect(screen.getByText("ลบ จดหมายข่าว 12 ราย 140 ฉบับ + เลิกรับ 1 บัญชี")).toBeTruthy())
  expect(posts).toHaveLength(1)
  expect(batches).toEqual([140])
  expect(source.unsubscribes.has("a1/user1@example.com")).toBe(false)
  expect(source.rules).toEqual([])
  await waitFor(() => expect(screen.getByRole("button", { name: "ลบ 214 + เลิกรับ" }).hasAttribute("disabled")).toBe(false))
})
