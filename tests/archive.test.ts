import { expect, test } from "vitest"
import { summarizeArchive, trashableIds } from "@/mail/archive"
import type { ArchiveMail } from "@/mail/archive"
import { ARCHIVE_SENDER_IDS, createFixtureSource } from "@/mail/fixtures"
import { canUnsubscribeAtOnce, senderMailbox } from "@/unsubscribe/model"

const mail = (id: string, senderId: string, extra: Partial<ArchiveMail> = {}): ArchiveMail => ({
  id,
  senderId,
  senderName: senderId,
  kind: "โฆษณา",
  account: "user1@example.com",
  subject: "",
  unread: true,
  repliedTo: false,
  ...extra,
})

test("a tap moves only the mail the page showed, not mail that became free after that", async () => {
  const source = createFixtureSource()
  const [sender] = (await source.archiveSenders()).senders.filter(({ trashable }) => trashable.length > 1)
  const shownIds = sender.trashable.slice(0, 1)
  const batch = await source.trashSender(sender.id, { alwaysDrop: false, shownIds })
  expect(batch.ids).toEqual(shownIds)
})

test("senders are ordered by count, most first", () => {
  const summary = summarizeArchive([mail("1", "a"), mail("2", "b"), mail("3", "b")])
  expect(summary.senders.map((s) => s.id)).toEqual(["b", "a"])
})

test("protected kinds and replied senders are never trashed", () => {
  const mails = [
    mail("1", "a", { kind: "ใบเสร็จ" }),
    mail("2", "a", { kind: "ธนาคาร" }),
    mail("3", "a", { repliedTo: true }),
    mail("4", "a"),
  ]
  expect(trashableIds(mails, "a")).toEqual(["4"])
  expect(summarizeArchive(mails).guarded).toBe(3)
})

test("the trash count on the button leaves out the guarded mail", async () => {
  const source = createFixtureSource()
  const before = await source.archiveSenders()
  const sender = before.senders.find((s) => s.kept > 0)
  if (!sender) throw new Error("fixtures need a sender with guarded mail")
  const batch = await source.trashSender(sender.id)
  expect(batch.ids).toHaveLength(sender.count - sender.kept)
  const after = await source.archiveSenders()
  expect(after.senders.find((s) => s.id === sender.id)?.count).toBe(sender.kept)
})

test("undo brings every trashed mail back", async () => {
  const source = createFixtureSource()
  const before = await source.archiveSenders()
  const batch = await source.trashSender(ARCHIVE_SENDER_IDS[0])
  await source.undoTrash(batch)
  expect(await source.archiveSenders()).toEqual(before)
  expect(source.trash).toHaveLength(0)
})

test("trashing a sender also remembers drop for new mail", async () => {
  const source = createFixtureSource()
  await source.trashSender(ARCHIVE_SENDER_IDS[0])
  expect(source.rules).toContainEqual({ senderId: ARCHIVE_SENDER_IDS[0], rule: "drop" })
})

test("mail of unknown kind is guarded until it is classified", () => {
  expect(trashableIds([mail("1", "a", { kind: "" })], "a")).toEqual([])
})

test("undo removes the drop rule that trashing added", async () => {
  const source = createFixtureSource()
  await source.undoTrash(await source.trashSender(ARCHIVE_SENDER_IDS[0]))
  expect(source.rules.some((r) => r.senderId === ARCHIVE_SENDER_IDS[0])).toBe(false)
})

test("undo restores the rule a sender had before", async () => {
  const source = createFixtureSource()
  const senderId = ARCHIVE_SENDER_IDS[0]
  await source.saveSenderRules([{ senderId, rule: "look" }])
  await source.undoTrash(await source.trashSender(senderId))
  expect(source.rules).toEqual([{ senderId, rule: "look" }])
})

test("undo only restores trashed mail of the batch's own sender", async () => {
  const source = createFixtureSource()
  const [first, second] = ARCHIVE_SENDER_IDS
  const batch = await source.trashSender(first)
  const other = await source.trashSender(second)
  await source.undoTrash({ senderId: first, ids: [...batch.ids, ...other.ids] })
  expect(source.trash).toEqual(other.ids)
})

test("a sender can be unsubscribed at once only when unguarded with an open one-click mailbox", () => {
  const oneClick = senderMailbox("user1@example.com", { way: "one-click", url: "https://x.example/u" })
  const link = senderMailbox("user2@example.com", { way: "link", url: "https://x.example/p" })
  const done = senderMailbox("user1@example.com", { way: "one-click", url: "https://x.example/u" }, { state: "unsubscribed", at: 1 })
  expect(canUnsubscribeAtOnce({ guarded: false, mailboxes: [link, oneClick] })).toBe(true)
  expect(canUnsubscribeAtOnce({ guarded: true, mailboxes: [oneClick] })).toBe(false)
  expect(canUnsubscribeAtOnce({ guarded: false, mailboxes: [link] })).toBe(false)
  expect(canUnsubscribeAtOnce({ guarded: false, mailboxes: [done, link] })).toBe(false)
  expect(canUnsubscribeAtOnce({ guarded: false, mailboxes: [] })).toBe(false)
})

test("trashing without always drop moves the mail and leaves the rules alone", async () => {
  const source = createFixtureSource()
  const senderId = ARCHIVE_SENDER_IDS[0]
  const before = await source.archiveSenders()
  const batch = await source.trashSender(senderId, { alwaysDrop: false })
  expect(source.trash).toEqual(batch.ids)
  expect(source.rules).toEqual([])
  await source.undoTrash(batch)
  expect(await source.archiveSenders()).toEqual(before)
  expect(source.rules).toEqual([])
})
