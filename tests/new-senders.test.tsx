import { afterEach, expect, test, vi } from "vitest"
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { formatMailDate } from "@/home/format"
import { HomeScreen } from "@/home/home-screen"
import { exampleComposer } from "@/mail/compose"
import { createFixtureSource } from "@/mail/fixtures"
import { loadHome } from "@/mail/index"
import type { HomeData } from "@/mail/index"
import { OneClickError } from "@/unsubscribe/one-click-error"
import type { OneClickPost } from "@/unsubscribe/one-click-error"

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

async function renderHome(post?: OneClickPost) {
  const source = createFixtureSource("normal", post ?? (async () => {}))
  const data = await loadHome(source)
  render(<HomeScreen data={data} day="พฤ. 17 ธ.ค." source={source} composer={exampleComposer} />)
  return source
}

const row = (name: string) => screen.getByRole("button", { name: new RegExp(`^${name}`) })
const button = (name: string | RegExp) => screen.getByRole("button", { name })

async function open(name: string) {
  fireEvent.click(row(name))
  await screen.findAllByTestId("sender-mail")
}

const closedMails = (name: string) => within(row(name)).queryAllByTestId("closed-mail").map((mail) => mail.textContent)
const noted = async () => (await screen.findByRole("status")).textContent
const sendersLeft = (n: number) =>
  waitFor(() => expect(screen.getByRole("heading", { name: `ผู้ส่งใหม่ ${n}` })).toBeTruthy())

test("a sender with more than one mail shows each as a bullet, newest first, seven at most, without a tap", async () => {
  await renderHome()
  expect(closedMails("LinkedIn")).toEqual([
    "•มีตำแหน่งงานออกแบบใหม่ 24 ตำแหน่งในกรุงเทพ",
    "•มี 5 คนเปิดดูโปรไฟล์ในสัปดาห์นี้",
    "•คนที่รู้จัก 3 คนเปลี่ยนงานใหม่",
  ])
  expect(closedMails("บัตรเครดิต")).toHaveLength(7)
  expect(row("บัตรเครดิต").textContent).toContain("· 12 ฉบับ")
  expect(closedMails("บัตรเครดิต")[0]).toBe("•รับเครดิตเงินคืน 15% เมื่อจองโรงแรมถึงสิ้นเดือนนี้")
  expect(screen.queryAllByTestId("sender-mail")).toHaveLength(0)
})

test("one mail is a line without a bullet, with its subject while there is no summary", async () => {
  const source = createFixtureSource("normal", async () => {})
  source.newSenders = async () => [
    { id: "one", name: "ร้านหนังสือ", count: 1, newest: [{ id: "m", subject: "ลด 30%", summary: "", date: 0, gmailUrl: "" }] },
  ]
  render(<HomeScreen data={await loadHome(source)} day="พฤ. 17 ธ.ค." source={source} composer={exampleComposer} />)
  expect(row("ร้านหนังสือ").textContent).toBe("ร้านหนังสือ · 1 ฉบับลด 30%")
})

test("a tap on the name opens the mails as links to Gmail with their dates, over one bar of three buttons", async () => {
  await renderHome()
  expect(row("LinkedIn").getAttribute("aria-expanded")).toBe("false")
  await open("LinkedIn")
  expect(row("LinkedIn").getAttribute("aria-expanded")).toBe("true")
  expect(closedMails("LinkedIn")).toEqual([])
  const mails = screen.getAllByTestId("sender-mail")
  expect(mails.map((mail) => mail.textContent)).toEqual([
    "•มีตำแหน่งงานออกแบบใหม่ 24 ตำแหน่งในกรุงเทพ20 ธ.ค.",
    "•มี 5 คนเปิดดูโปรไฟล์ในสัปดาห์นี้12 ธ.ค.",
    "•คนที่รู้จัก 3 คนเปลี่ยนงานใหม่2 ธ.ค.",
  ])
  expect(mails.map((mail) => within(mail).getByRole("link").getAttribute("href"))).toEqual([
    expect.stringContaining("n1-0"),
    expect.stringContaining("n1-1"),
    expect.stringContaining("n1-2"),
  ])
  const bar = screen.getByTestId("sender-actions")
  expect([...bar.children].map((action) => action.textContent)).toEqual(["ลบทั้งหมด", "unsub", "เลื่อน priority ขึ้น"])
  fireEvent.click(row("LinkedIn"))
  expect(screen.queryAllByTestId("sender-mail")).toHaveLength(0)
  expect(screen.queryByTestId("sender-actions")).toBeNull()
})

test("a long sender opens with seven mails and the rest on a button, which can be pressed again when it fails", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {})
  const source = await renderHome()
  const read = source.senderMails
  source.senderMails = () => Promise.reject(new Error("offline"))
  await open("บัตรเครดิต")
  expect(screen.getAllByTestId("sender-mail")).toHaveLength(7)
  fireEvent.click(button("ดูอีก 5 ฉบับ"))
  expect(await screen.findByText("เปิดเมลไม่สำเร็จ")).toBeTruthy()
  source.senderMails = read
  fireEvent.click(button("ดูอีก 5 ฉบับ"))
  await waitFor(() => expect(screen.getAllByTestId("sender-mail")).toHaveLength(12))
  expect(screen.queryByRole("button", { name: /^ดูอีก/ })).toBeNull()
})

test("ลบทั้งหมด trashes every mail of the sender, not only the shown ones, without unsub or a rule, and ย้อน brings all back", async () => {
  const source = await renderHome()
  await open("บัตรเครดิต")
  fireEvent.click(button("ลบทั้งหมด"))
  expect(button("กำลังลบ").hasAttribute("disabled")).toBe(true)
  expect(button("unsub").hasAttribute("disabled")).toBe(true)
  expect(await noted()).toBe("ลบเมลของ บัตรเครดิต แล้ว 12 ฉบับย้อน")
  await sendersLeft(2)
  expect(source.trash).toHaveLength(12)
  expect(source.rules).toEqual([])
  expect(source.unsubscribes.size).toBe(0)
  fireEvent.click(button("ย้อน"))
  expect(await noted()).toBe("กำลังเอาเมลของ บัตรเครดิต กลับมา")
  await sendersLeft(3)
  await waitFor(() => expect(screen.queryByRole("status")).toBeNull())
  expect(source.trash).toEqual([])
  expect(row("บัตรเครดิต").textContent).toContain("· 12 ฉบับ")
})

test("mail that arrives after ลบทั้งหมด brings the sender back to the list", async () => {
  const source = createFixtureSource("normal", async () => {})
  const page = (data: HomeData) => (
    <HomeScreen data={data} day="พฤ. 17 ธ.ค." source={source} composer={exampleComposer} />
  )
  const { rerender } = render(page(await loadHome(source)))
  await open("บัตรเครดิต")
  fireEvent.click(button("ลบทั้งหมด"))
  await sendersLeft(2)
  source.trash.splice(source.trash.indexOf("n2-0"), 1)
  rerender(page(await loadHome(source)))
  await sendersLeft(3)
  expect(row("บัตรเครดิต").textContent).toContain("· 1 ฉบับ")
})

test("ลบทั้งหมด says how many mails it kept and the sender stays with them", async () => {
  const source = await renderHome()
  const trashAll = source.emptySender
  source.emptySender = async (senderId) => {
    const emptied = await trashAll(senderId)
    source.trash.splice(source.trash.indexOf("n1-1"), 1)
    return { ...emptied, ids: ["n1-0", "n1-2"], kept: 1 }
  }
  await open("LinkedIn")
  fireEvent.click(button("ลบทั้งหมด"))
  expect(await noted()).toBe("ลบเมลของ LinkedIn แล้ว 2 ฉบับเมลที่กันไว้หรือยังไม่ได้อ่าน 1 ฉบับ ไม่ได้ลบย้อน")
  await waitFor(() => expect(row("LinkedIn").textContent).toContain("· 1 ฉบับ"))
})

test("ลบทั้งหมด with only kept mail deletes nothing, says so and has nothing to undo", async () => {
  const source = await renderHome()
  source.emptySender = async (senderId) => ({ senderId, ids: [], inboxIds: [], kept: 3, left: 0 })
  await open("LinkedIn")
  fireEvent.click(button("ลบทั้งหมด"))
  expect(await noted()).toBe("ไม่ได้ลบเมลของ LinkedInเมลที่กันไว้หรือยังไม่ได้อ่าน 3 ฉบับ ไม่ได้ลบ")
  await sendersLeft(3)
})

test("a ลบทั้งหมด that fails, or fails halfway, says so and the sender stays", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {})
  const source = await renderHome()
  source.emptySender = () => Promise.reject(new Error("offline"))
  await open("LinkedIn")
  fireEvent.click(button("ลบทั้งหมด"))
  expect(await noted()).toBe("ลบเมลของ LinkedIn ไม่สำเร็จ")
  await waitFor(() => expect(button("ลบทั้งหมด").hasAttribute("disabled")).toBe(false))
  source.emptySender = async (senderId) => {
    source.trash.push("n1-0")
    return { senderId, ids: ["n1-0"], inboxIds: ["n1-0"], kept: 0, left: 2 }
  }
  fireEvent.click(button("ลบทั้งหมด"))
  await waitFor(async () => expect(await noted()).toBe("ลบเมลของ LinkedIn ได้ 1 ฉบับ ที่เหลือลบไม่สำเร็จย้อน"))
  await waitFor(() => expect(row("LinkedIn").textContent).toContain("· 2 ฉบับ"))
  await sendersLeft(3)
})

test("a ย้อน that fails says so and can be pressed again", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {})
  const source = await renderHome()
  const refill = source.refillSender
  source.refillSender = () => Promise.reject(new Error("offline"))
  await open("LinkedIn")
  fireEvent.click(button("ลบทั้งหมด"))
  await sendersLeft(2)
  fireEvent.click(await screen.findByRole("button", { name: "ย้อน" }))
  await waitFor(async () => expect(await noted()).toBe("เอาเมลของ LinkedIn กลับมาไม่สำเร็จย้อน"))
  source.refillSender = refill
  fireEvent.click(button("ย้อน"))
  await sendersLeft(3)
  expect(source.trash).toEqual([])
})

test("undo that brings only some mail back says so, shows those on top again and can be pressed again", async () => {
  const source = await renderHome()
  const refill = source.refillSender
  source.refillSender = async (emptied) => {
    await refill({ ...emptied, ids: ["n1-0"] })
    return { ids: ["n1-0"], left: 2 }
  }
  await open("LinkedIn")
  fireEvent.click(button("ลบทั้งหมด"))
  await sendersLeft(2)
  fireEvent.click(await screen.findByRole("button", { name: "ย้อน" }))
  await waitFor(async () => expect(await noted()).toBe("เอาเมลของ LinkedIn กลับมาไม่สำเร็จย้อน"))
  await waitFor(() => expect(row("LinkedIn").textContent).toContain("· 1 ฉบับ"))
  source.refillSender = refill
  fireEvent.click(button("ย้อน"))
  await waitFor(() => expect(row("LinkedIn").textContent).toContain("· 3 ฉบับ"))
  expect(source.trash).toEqual([])
})

test("no other sender can be moved while mail is being brought back, so the next ย้อน is not lost", async () => {
  const source = await renderHome()
  const refill = source.refillSender
  let finish = () => {}
  source.refillSender = async (emptied) => {
    await new Promise<void>((resolve) => (finish = resolve))
    return refill(emptied)
  }
  await open("LinkedIn")
  fireEvent.click(button("ลบทั้งหมด"))
  await sendersLeft(2)
  fireEvent.click(await screen.findByRole("button", { name: "ย้อน" }))
  await open("บัตรเครดิต")
  expect(button("ลบทั้งหมด").hasAttribute("disabled")).toBe(true)
  finish()
  await waitFor(() => expect(button("ลบทั้งหมด").hasAttribute("disabled")).toBe(false))
  fireEvent.click(button("ลบทั้งหมด"))
  await waitFor(async () => expect(await noted()).toBe("ลบเมลของ บัตรเครดิต แล้ว 12 ฉบับย้อน"))
})

test("ย้อน is offered only when the list has been read again, so two moves never overlap", async () => {
  const source = await renderHome()
  const read = source.newSenders
  let finish = () => {}
  source.newSenders = async () => {
    await new Promise<void>((resolve) => (finish = resolve))
    return read()
  }
  await open("LinkedIn")
  fireEvent.click(button("ลบทั้งหมด"))
  await sendersLeft(2)
  expect(await noted()).toBe("ลบเมลของ LinkedIn แล้ว 3 ฉบับ")
  finish()
  await waitFor(async () => expect(await noted()).toBe("ลบเมลของ LinkedIn แล้ว 3 ฉบับย้อน"))
})

test("a sender stays after a halfway failure even when the list no longer finds new mail from it", async () => {
  const source = await renderHome()
  const read = source.newSenders
  source.emptySender = async (senderId) => ({ senderId, ids: ["n1-0"], inboxIds: ["n1-0"], kept: 0, left: 2 })
  source.newSenders = async () => (await read()).filter(({ id }) => id !== "n1")
  await open("LinkedIn")
  fireEvent.click(button("ลบทั้งหมด"))
  await waitFor(() => expect(closedMails("LinkedIn")).toHaveLength(2))
  await waitFor(() => expect(button("ย้อน")).toBeTruthy())
  expect(row("LinkedIn").textContent).toContain("· 2 ฉบับ")
})

test("mail on top of a sender whose mail was all trashed leaves the top, and comes back with ย้อน", async () => {
  const source = createFixtureSource("normal", async () => {})
  const data = await loadHome(source)
  const onTop = { ...data.people[0], id: "n1-0", senderId: "n1", from: "LinkedIn" }
  render(
    <HomeScreen data={{ ...data, people: [...data.people, onTop] }} day="พฤ. 17 ธ.ค." source={source} composer={exampleComposer} />
  )
  const cards = data.people.length + 1
  expect(screen.getAllByTestId("person-card")).toHaveLength(cards)
  fireEvent.click(screen.getAllByRole("button", { name: /^LinkedIn ·/ })[0])
  fireEvent.click(button("ลบทั้งหมด"))
  await waitFor(() => expect(screen.getAllByTestId("person-card")).toHaveLength(cards - 1))
  fireEvent.click(await screen.findByRole("button", { name: "ย้อน" }))
  await waitFor(() => expect(screen.getAllByTestId("person-card")).toHaveLength(cards))
})

test("priority takes the sender off the list and shows its mail as person cards", async () => {
  const source = await renderHome()
  await open("สมชาย ใจดี")
  fireEvent.click(button("เลื่อน priority ขึ้น"))
  await waitFor(() => expect(screen.getByRole("heading", { name: "ผู้ส่งใหม่ 2" })).toBeTruthy())
  expect(source.rules).toEqual([{ senderId: "n3", rule: "person" }])
  expect(screen.getAllByTestId("person-card")).toHaveLength(4)
  expect(screen.getAllByText("สมชาย ใจดี")).toHaveLength(2)
  expect(screen.queryByRole("status")).toBeNull()
})

test("a raised sender can be released: its mail leaves the top and it is a new sender again, ready to be raised", async () => {
  const source = await renderHome()
  const raise = async () => {
    await open("สมชาย ใจดี")
    fireEvent.click(button("เลื่อน priority ขึ้น"))
    await waitFor(() => expect(screen.getAllByTestId("person-card")).toHaveLength(4))
  }
  const firstOfSender = () => screen.getAllByText("สมชาย ใจดี")[0]
  await raise()
  fireEvent.click(firstOfSender())
  fireEvent.click(button("ปลด priority"))
  await waitFor(() => expect(screen.getByRole("heading", { name: "ผู้ส่งใหม่ 3" })).toBeTruthy())
  expect(screen.getAllByTestId("person-card")).toHaveLength(2)
  expect(source.rules).toEqual([])
  expect(screen.queryByRole("status")).toBeNull()
  await raise()
  fireEvent.click(firstOfSender())
  expect(button("ปลด priority")).toBeTruthy()
})

test("a released sender is on the list again also when the list cannot be read anew", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {})
  const source = await renderHome()
  await open("สมชาย ใจดี")
  fireEvent.click(button("เลื่อน priority ขึ้น"))
  await waitFor(() => expect(screen.getAllByTestId("person-card")).toHaveLength(4))
  source.newSenders = () => Promise.reject(new Error("no network"))
  fireEvent.click(screen.getAllByText("สมชาย ใจดี")[0])
  fireEvent.click(button("ปลด priority"))
  await waitFor(() => expect(screen.getByRole("heading", { name: "ผู้ส่งใหม่ 3" })).toBeTruthy())
})

test("a raise that fails says so and leaves the sender where it is", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {})
  const source = await renderHome()
  source.saveSenderRules = () => Promise.reject(new Error("no network"))
  await open("สมชาย ใจดี")
  fireEvent.click(button("เลื่อน priority ขึ้น"))
  expect((await screen.findByRole("status")).textContent).toContain("สมชาย ใจดี")
  expect(screen.getByRole("heading", { name: "ผู้ส่งใหม่ 3" })).toBeTruthy()
  expect(screen.getAllByTestId("person-card")).toHaveLength(2)
  expect(button("เลื่อน priority ขึ้น").hasAttribute("disabled")).toBe(false)
})

test("raising a sender takes its low priority off", async () => {
  const source = await renderHome()
  source.lowPriority.add("n3")
  await open("สมชาย ใจดี")
  fireEvent.click(button("เลื่อน priority ขึ้น"))
  await waitFor(() => expect(screen.getAllByTestId("person-card")).toHaveLength(4))
  expect([...source.lowPriority]).toEqual([])
  expect(screen.queryByRole("heading", { name: /^priority ต่ำ/ })).toBeNull()
})

test("a new person's mail that is gone when the page loads again leaves the page", async () => {
  const source = createFixtureSource("normal", async () => {})
  const page = (data: HomeData) => (
    <HomeScreen data={data} day="พฤ. 17 ธ.ค." source={source} composer={exampleComposer} />
  )
  const { rerender } = render(page(await loadHome(source)))
  await open("สมชาย ใจดี")
  fireEvent.click(button("เลื่อน priority ขึ้น"))
  await waitFor(() => expect(screen.getAllByTestId("person-card")).toHaveLength(4))
  await source.sendReply("n3-0", "ได้")
  rerender(page(await loadHome(source)))
  expect(screen.getAllByTestId("person-card")).toHaveLength(3)
})

test("unsub says which account was not unsubscribed", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {})
  let calls = 0
  const source = await renderHome(async () => {
    calls += 1
    if (calls === 2) throw new OneClickError("http-status", "answered 500")
  })
  await open("LinkedIn")
  fireEvent.click(button("unsub"))
  expect(button("กำลัง unsub").hasAttribute("disabled")).toBe(true)
  expect(button("เลื่อน priority ขึ้น").hasAttribute("disabled")).toBe(true)
  const note = await screen.findByRole("status")
  expect(note.textContent).toContain("ยกเลิกการรับ LinkedIn ได้ 1 จาก 3 บัญชี")
  expect(note.textContent).toContain("studio@example.com: ผู้ส่งตอบว่าไม่สำเร็จ")
  expect(note.textContent).toContain("news@example.com: ต้องส่งเมลขอยกเลิกเอง")
  expect(note.textContent).not.toContain("me@example.com:")
  expect(source.rules).toEqual([{ senderId: "n1", rule: "drop" }])
  expect(source.trash).toEqual(["n1-0", "n1-1", "n1-2"])
  expect(screen.getByRole("heading", { name: "ผู้ส่งใหม่ 2" })).toBeTruthy()
  fireEvent.click(within(note).getByRole("button"))
  expect(screen.queryByRole("status")).toBeNull()
})

test("no note when every account was unsubscribed, and a plain one when none was", async () => {
  await renderHome()
  await open("สมชาย ใจดี")
  fireEvent.click(button("unsub"))
  await waitFor(() => expect(screen.getByRole("heading", { name: "ผู้ส่งใหม่ 2" })).toBeTruthy())
  expect(screen.queryByRole("status")).toBeNull()
  await open("บัตรเครดิต")
  fireEvent.click(button("unsub"))
  const note = await screen.findByRole("status")
  expect(note.textContent).toContain("ยกเลิกการรับ บัตรเครดิต ไม่สำเร็จ")
  expect(note.textContent).toContain("me@example.com: ผู้ส่งไม่มีทางให้ยกเลิก")
})

test("a note says how many mails stay when guarded or unread mail is kept", async () => {
  const source = await renderHome()
  const drop = source.dropSender
  source.dropSender = async (senderId) => ({ ...(await drop(senderId)), kept: 11 })
  await open("สมชาย ใจดี")
  fireEvent.click(button("unsub"))
  const note = await screen.findByRole("status")
  expect(note.textContent).toBe("ยกเลิกการรับ สมชาย ใจดี แล้วเมลที่กันไว้หรือยังไม่ได้อ่าน 11 ฉบับ ไม่ได้ลบ")
})

test("mail of another year shows its year", () => {
  const today = new Date(Date.UTC(2026, 11, 22))
  expect(formatMailDate(new Date(Date.UTC(2026, 11, 20)), today)).toBe("20 ธ.ค.")
  expect(formatMailDate(new Date(Date.UTC(2025, 11, 20)), today)).toBe("20 ธ.ค. 68")
})

test("a choice that could not be saved says so and the sender stays", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {})
  const source = await renderHome()
  source.dropSender = async () => {
    throw new Error("offline")
  }
  await open("LinkedIn")
  fireEvent.click(button("unsub"))
  const note = await screen.findByRole("status")
  expect(note.textContent).toBe("บันทึก LinkedIn ไม่สำเร็จ")
  expect(screen.getByRole("heading", { name: "ผู้ส่งใหม่ 3" })).toBeTruthy()
  expect(button("unsub").hasAttribute("disabled")).toBe(false)
})
