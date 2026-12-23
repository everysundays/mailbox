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

test("a sender's name opens its mail newest first with subject, date and the summary of the open one", async () => {
  await renderHome()
  expect(screen.queryAllByTestId("sender-mail")).toHaveLength(0)
  expect(row("LinkedIn").getAttribute("aria-expanded")).toBe("false")
  await open("LinkedIn")
  expect(row("LinkedIn").getAttribute("aria-expanded")).toBe("true")
  expect(row("LinkedIn").textContent).toContain("LinkedIn · 3 ฉบับ")
  const mails = screen.getAllByTestId("sender-mail")
  expect(mails).toHaveLength(3)
  expect(within(mails[0]).getByText("งานใหม่ที่ตรงกับคุณ 24 ตำแหน่ง")).toBeTruthy()
  expect(within(mails[0]).getByText("20 ธ.ค.")).toBeTruthy()
  expect(within(mails[0]).getByText("มีตำแหน่งงานออกแบบใหม่ 24 ตำแหน่งในกรุงเทพ")).toBeTruthy()
  expect(within(mails[2]).getByText("2 ธ.ค.")).toBeTruthy()
  fireEvent.click(row("LinkedIn"))
  expect(screen.queryAllByTestId("sender-mail")).toHaveLength(0)
})

test("the open mail has unsub, ไปดู and priority under it, and a tap on another mail moves them there", async () => {
  await renderHome()
  await open("LinkedIn")
  const mails = screen.getAllByTestId("sender-mail")
  const bar = () => screen.getByTestId("sender-actions")
  const words = () => [...bar().children].map((action) => action.textContent)
  const goSee = () => within(bar()).getByRole("link", { name: "ไปดู" }).getAttribute("href")
  expect(mails[0].contains(bar())).toBe(true)
  expect(words()).toEqual(["unsub", "ไปดู", "เลื่อน priority ขึ้น"])
  expect(goSee()).toContain("n1-0")
  expect(screen.queryByText("มี 5 คนเปิดดูโปรไฟล์ในสัปดาห์นี้")).toBeNull()
  fireEvent.click(button(/^มีคนดูโปรไฟล์ของคุณ/))
  expect(mails[1].contains(bar())).toBe(true)
  expect(words()).toEqual(["unsub", "ไปดู", "เลื่อน priority ขึ้น"])
  expect(goSee()).toContain("n1-1")
  expect(screen.getByText("มี 5 คนเปิดดูโปรไฟล์ในสัปดาห์นี้")).toBeTruthy()
  expect(screen.queryByText("มีตำแหน่งงานออกแบบใหม่ 24 ตำแหน่งในกรุงเทพ")).toBeNull()
  expect(document.body.textContent).not.toMatch(/บุคคล|จดหมายข่าว|เก็บไว้|ดูใน Gmail|ลบและยกเลิกการรับ/)
  fireEvent.click(button(/^มีคนดูโปรไฟล์ของคุณ/))
  expect(screen.queryByTestId("sender-actions")).toBeNull()
})

test("a long sender opens with ten mails and the rest on a button", async () => {
  await renderHome()
  await open("บัตรเครดิต")
  expect(screen.getAllByTestId("sender-mail")).toHaveLength(10)
  fireEvent.click(button("ดูอีก 2 ฉบับ"))
  expect(screen.getAllByTestId("sender-mail")).toHaveLength(12)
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

test("when the mail cannot be opened the page says so", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {})
  const source = await renderHome()
  source.senderMails = async () => {
    throw new Error("offline")
  }
  fireEvent.click(row("LinkedIn"))
  expect(await screen.findByText("เปิดเมลไม่สำเร็จ")).toBeTruthy()
})
