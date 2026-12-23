import { afterEach, expect, test, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { HomeScreen } from "@/home/home-screen"
import { exampleComposer } from "@/mail/compose"
import { createFixtureSource } from "@/mail/fixtures"
import { validateLowPriority, validateMailId } from "@/mail/gmail-remote"
import { loadHome } from "@/mail/index"
import type { PersonMail } from "@/mail/source"

const ACTIONS = ["ลบ", "ตอบกลับ", "ไปดู", "ลด priority", "snooze"]

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

function mail(id: string, from: string, lowPriority = false): PersonMail {
  return {
    id,
    senderId: `${from}@example.com`,
    from,
    account: "me@example.com",
    ask: `ถาม ${id}`,
    draft: "",
    gmailUrl: `https://mail.google.com/${id}`,
    lowPriority,
  }
}

const THREE = [mail("a", "หนึ่ง"), mail("b", "สอง"), mail("c", "สาม")]

async function renderHome(people: Array<PersonMail> = THREE) {
  const source = createFixtureSource("normal")
  const data = { ...(await loadHome(source)), people }
  render(<HomeScreen data={data} day="" source={source} composer={exampleComposer} />)
  return source
}

const cards = () => screen.getAllByTestId("person-card")
const names = () => cards().map((card) => within(card).getByTestId("from").textContent)
const openName = () => {
  const open = cards().filter((card) => within(card).queryByTestId("mail-actions"))
  expect(open).toHaveLength(1)
  return within(open[0]).getByTestId("from").textContent
}
const actions = () => [...screen.getByTestId("mail-actions").children].map((action) => action.textContent)
const press = (name: string) =>
  fireEvent.click(within(screen.getByTestId("mail-actions")).getByRole("button", { name }))
const openRow = (name: string) => fireEvent.click(screen.getByText(name))
const title = () => screen.getByRole("heading", { level: 1 }).textContent
const lowHeading = () => screen.queryByRole("heading", { name: /^priority ต่ำ/ })?.textContent
const settled = () => act(async () => new Promise((resolve) => setTimeout(resolve, 0)))
const isPressed = (name: string) => screen.getByRole("button", { name }).getAttribute("aria-pressed")

function failing() {
  vi.spyOn(console, "error").mockImplementation(() => {})
  return () => Promise.reject(new Error("no network"))
}

test("one mail is open, the first one to begin with, and a tap on another opens that one instead", async () => {
  await renderHome()
  expect(names()).toEqual(["หนึ่ง", "สอง", "สาม"])
  expect(openName()).toBe("หนึ่ง")
  openRow("สาม")
  expect(openName()).toBe("สาม")
  expect(names()).toEqual(["หนึ่ง", "สอง", "สาม"])
})

test("the open mail has the same five buttons in the same order, also while a reply is written and in the low group", async () => {
  await renderHome([...THREE, mail("d", "สี่", true)])
  expect(actions()).toEqual(ACTIONS)
  expect(screen.queryByRole("textbox")).toBeNull()
  press("ตอบกลับ")
  expect(actions()).toEqual(ACTIONS)
  expect(screen.getByRole("textbox")).toBeTruthy()
  openRow("สี่")
  expect(actions()).toEqual(ACTIONS)
  expect(screen.getByRole("link", { name: "ไปดู" }).getAttribute("href")).toBe("https://mail.google.com/d")
})

test("ลบ takes the mail away at once, opens the next one and ย้อน brings it back", async () => {
  const source = await renderHome()
  openRow("สอง")
  press("ลบ")
  expect(names()).toEqual(["หนึ่ง", "สาม"])
  expect(openName()).toBe("สาม")
  expect((await screen.findByRole("status")).textContent).toContain("ลบเมลของ สอง แล้ว")
  expect(source.trash).toEqual(["b"])
  fireEvent.click(screen.getByRole("button", { name: "ย้อน" }))
  await waitFor(() => expect(names()).toEqual(["หนึ่ง", "สอง", "สาม"]))
  expect(openName()).toBe("สอง")
  expect(source.trash).toEqual([])
  expect(screen.queryByRole("status")).toBeNull()
})

test("after the last mail in the list is trashed the first one is open, and after the only one none is", async () => {
  await renderHome(THREE.slice(0, 2))
  openRow("สอง")
  press("ลบ")
  expect(openName()).toBe("หนึ่ง")
  press("ลบ")
  await settled()
  expect(screen.queryAllByTestId("person-card")).toHaveLength(0)
  expect(title()).toBe("เมล")
})

test("a mail that cannot be trashed or brought back says so, and the first is on the page again", async () => {
  const source = await renderHome()
  const { trashMail } = source
  source.trashMail = failing()
  press("ลบ")
  await waitFor(() => expect(names()).toEqual(["หนึ่ง", "สอง", "สาม"]))
  expect(screen.getByRole("status").textContent).toBe("ลบเมลของ หนึ่ง ไม่สำเร็จ")
  source.trashMail = trashMail
  source.restoreMail = failing()
  openRow("หนึ่ง")
  press("ลบ")
  fireEvent.click(await screen.findByRole("button", { name: "ย้อน" }))
  await waitFor(() => expect(screen.getByRole("status").textContent).toBe("เอาเมลของ หนึ่ง กลับมาไม่สำเร็จ"))
  expect(names()).toEqual(["สอง", "สาม"])
})

test("ลด priority is a toggle: on and off with the same word, and the mail stays in its place while it is open", async () => {
  const source = await renderHome()
  expect(isPressed("ลด priority")).toBe("false")
  press("ลด priority")
  expect(isPressed("ลด priority")).toBe("true")
  expect(names()).toEqual(["หนึ่ง", "สอง", "สาม"])
  await settled()
  expect([...source.lowPriority]).toEqual(["หนึ่ง@example.com"])
  press("ลด priority")
  expect(isPressed("ลด priority")).toBe("false")
  await settled()
  expect([...source.lowPriority]).toEqual([])
})

test("a sender with low priority is in its own group at the end once another mail is opened, with all its mail", async () => {
  await renderHome([...THREE, mail("a2", "หนึ่ง")])
  press("ลด priority")
  expect(lowHeading()).toBe("priority ต่ำ 1")
  openRow("สอง")
  expect(names()).toEqual(["สอง", "สาม", "หนึ่ง", "หนึ่ง"])
  expect(lowHeading()).toBe("priority ต่ำ 2")
  expect(title()).toBe("เมล 2")
})

test("a sender lowered before is in the group when the page opens, and comes out when the toggle is turned off", async () => {
  await renderHome([mail("d", "สี่", true), ...THREE])
  expect(names()).toEqual(["หนึ่ง", "สอง", "สาม", "สี่"])
  openRow("สี่")
  expect(isPressed("ลด priority")).toBe("true")
  press("ลด priority")
  openRow("หนึ่ง")
  expect(names()).toEqual(["สี่", "หนึ่ง", "สอง", "สาม"])
  expect(lowHeading()).toBeUndefined()
})

test("a priority that cannot be saved goes back and says so", async () => {
  const source = await renderHome()
  source.setLowPriority = failing()
  press("ลด priority")
  await waitFor(() => expect(isPressed("ลด priority")).toBe("false"))
  expect(screen.getByRole("status").textContent).toBe("เปลี่ยน priority ของ หนึ่ง ไม่สำเร็จ")
})

test("quick presses are saved in the order they were made", async () => {
  const source = await renderHome()
  const saved: Array<boolean> = []
  const waits = [20, 0, 0]
  source.setLowPriority = async (_, low) => {
    await new Promise((resolve) => setTimeout(resolve, waits.shift()))
    saved.push(low)
  }
  press("ลด priority")
  press("ลด priority")
  press("ลด priority")
  await waitFor(() => expect(saved).toEqual([true, false, true]))
  expect(isPressed("ลด priority")).toBe("true")
})

async function writeReply() {
  press("ตอบกลับ")
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "ส่งพฤหัส" } })
  await waitFor(() => expect(screen.getByTestId("draft").textContent).toBe("สวัสดีครับ หนึ่ง ส่งพฤหัส ครับ"))
}

test("the reply is sent as shown, its mail leaves and the next one opens", async () => {
  const source = await renderHome()
  await writeReply()
  fireEvent.click(screen.getByRole("button", { name: "ส่ง" }))
  await waitFor(() => expect(names()).toEqual(["สอง", "สาม"]))
  expect(source.sent).toEqual([{ mailId: "a", body: "สวัสดีครับ หนึ่ง ส่งพฤหัส ครับ" }])
  expect(openName()).toBe("สอง")
})

test("a reply that is not sent says so and stays with its text", async () => {
  const source = await renderHome()
  source.sendReply = failing()
  await writeReply()
  fireEvent.click(screen.getByRole("button", { name: "ส่ง" }))
  expect((await screen.findByRole("status")).textContent).toBe("ส่งถึง หนึ่ง ไม่สำเร็จ")
  expect(openName()).toBe("หนึ่ง")
  expect(screen.getByTestId("draft").textContent).toBe("สวัสดีครับ หนึ่ง ส่งพฤหัส ครับ")
})

test("a reply that is sent after another mail was opened leaves that one open", async () => {
  const source = await renderHome()
  let finish = () => {}
  source.sendReply = () => new Promise<void>((resolve) => (finish = resolve))
  await writeReply()
  fireEvent.click(screen.getByRole("button", { name: "ส่ง" }))
  openRow("สาม")
  await act(async () => finish())
  expect(names()).toEqual(["สอง", "สาม"])
  expect(openName()).toBe("สาม")
})

test("the server takes only a mail id, and a sender with on or off", () => {
  expect(validateMailId("a")).toBe("a")
  ;["", null, 1, { id: "a" }].forEach((input) => expect(() => validateMailId(input)).toThrow("mail id"))
  expect(validateLowPriority({ senderId: "a", low: false, more: 1 })).toEqual({ senderId: "a", low: false })
  ;[null, { senderId: "", low: true }, { senderId: "a" }, { senderId: "a", low: "true" }].forEach((input) =>
    expect(() => validateLowPriority(input)).toThrow("priority needs")
  )
})
