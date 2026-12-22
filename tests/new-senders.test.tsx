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
const button = (name: string) => screen.getByRole("button", { name })

async function open(name: string) {
  fireEvent.click(row(name))
  await screen.findAllByTestId("sender-mail")
}

test("a sender's name opens its mail newest first with subject, date, summary and ดูใน Gmail", async () => {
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
  expect(within(mails[0]).getByRole("link", { name: "ดูใน Gmail" }).getAttribute("href")).toContain("n1-0")
  expect(within(mails[2]).getByText("2 ธ.ค.")).toBeTruthy()
  fireEvent.click(row("LinkedIn"))
  expect(screen.queryAllByTestId("sender-mail")).toHaveLength(0)
})

test("under the mails are only บุคคล and, under จดหมายข่าว, เก็บไว้ and ลบและยกเลิกการรับ", async () => {
  await renderHome()
  await open("LinkedIn")
  const opened = screen.getAllByTestId("new-sender")[0]
  expect(within(opened).getAllByRole("button").slice(1).map((b) => b.textContent)).toEqual([
    "บุคคล",
    "เก็บไว้",
    "ลบและยกเลิกการรับ",
  ])
  expect(within(opened).getByText("จดหมายข่าว")).toBeTruthy()
  expect(document.body.textContent).not.toMatch(/เก็บเสมอ|ให้ดู|ลบเสมอ|เลิกรับ|ใช้ตามนี้/)
  expect(screen.queryAllByRole("radio")).toHaveLength(0)
})

test("a long sender opens with ten mails and the rest on a button", async () => {
  await renderHome()
  await open("บัตรเครดิต")
  expect(screen.getAllByTestId("sender-mail")).toHaveLength(10)
  fireEvent.click(button("ดูอีก 2 ฉบับ"))
  expect(screen.getAllByTestId("sender-mail")).toHaveLength(12)
})

test("บุคคล takes the sender off the list and shows its mail as person cards", async () => {
  const source = await renderHome()
  await open("สมชาย ใจดี")
  fireEvent.click(button("บุคคล"))
  await waitFor(() => expect(screen.getByRole("heading", { name: "ผู้ส่งใหม่ 2" })).toBeTruthy())
  expect(source.rules).toEqual([{ senderId: "n3", rule: "person" }])
  expect(screen.getAllByTestId("person-card")).toHaveLength(4)
  expect(screen.getAllByText("สมชาย ใจดี")).toHaveLength(2)
  expect(screen.queryByRole("status")).toBeNull()
})

test("a new person's mail that is gone when the page loads again leaves the page", async () => {
  const source = createFixtureSource("normal", async () => {})
  const page = (data: HomeData) => (
    <HomeScreen data={data} day="พฤ. 17 ธ.ค." source={source} composer={exampleComposer} />
  )
  const { rerender } = render(page(await loadHome(source)))
  await open("สมชาย ใจดี")
  fireEvent.click(button("บุคคล"))
  await waitFor(() => expect(screen.getAllByTestId("person-card")).toHaveLength(4))
  await source.sendReply("n3-0", "ได้")
  rerender(page(await loadHome(source)))
  expect(screen.getAllByTestId("person-card")).toHaveLength(3)
})

test("เก็บไว้ remembers the sender and removes it from the list at once", async () => {
  const source = await renderHome()
  await open("บัตรเครดิต")
  fireEvent.click(button("เก็บไว้"))
  await waitFor(() => expect(screen.getByRole("heading", { name: "ผู้ส่งใหม่ 2" })).toBeTruthy())
  expect(source.rules).toEqual([{ senderId: "n2", rule: "keep" }])
  expect(source.trash).toEqual([])
  expect(source.unsubscribes.has("n2/me@example.com")).toBe(false)
  expect(screen.queryAllByTestId("sender-mail")).toHaveLength(0)
})

test("ลบและยกเลิกการรับ says which account was not unsubscribed", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {})
  let calls = 0
  const source = await renderHome(async () => {
    calls += 1
    if (calls === 2) throw new OneClickError("http-status", "answered 500")
  })
  await open("LinkedIn")
  fireEvent.click(button("ลบและยกเลิกการรับ"))
  expect(button("กำลังยกเลิกการรับ").hasAttribute("disabled")).toBe(true)
  expect(button("บุคคล").hasAttribute("disabled")).toBe(true)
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
  fireEvent.click(button("ลบและยกเลิกการรับ"))
  await waitFor(() => expect(screen.getByRole("heading", { name: "ผู้ส่งใหม่ 2" })).toBeTruthy())
  expect(screen.queryByRole("status")).toBeNull()
  await open("บัตรเครดิต")
  fireEvent.click(button("ลบและยกเลิกการรับ"))
  const note = await screen.findByRole("status")
  expect(note.textContent).toContain("ยกเลิกการรับ บัตรเครดิต ไม่สำเร็จ")
  expect(note.textContent).toContain("me@example.com: ผู้ส่งไม่มีทางให้ยกเลิก")
})

test("a note says how many mails stay when guarded or unread mail is kept", async () => {
  const source = await renderHome()
  const drop = source.dropSender
  source.dropSender = async (senderId) => ({ ...(await drop(senderId)), kept: 11 })
  await open("สมชาย ใจดี")
  fireEvent.click(button("ลบและยกเลิกการรับ"))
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
  fireEvent.click(button("ลบและยกเลิกการรับ"))
  const note = await screen.findByRole("status")
  expect(note.textContent).toBe("บันทึก LinkedIn ไม่สำเร็จ")
  expect(screen.getByRole("heading", { name: "ผู้ส่งใหม่ 3" })).toBeTruthy()
  expect(button("ลบและยกเลิกการรับ").hasAttribute("disabled")).toBe(false)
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
