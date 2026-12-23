import { afterEach, expect, test, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { HomeScreen } from "@/home/home-screen"
import { exampleComposer } from "@/mail/compose"
import { createFixtureSource } from "@/mail/fixtures"
import { validateLowPriority, validateMailId } from "@/mail/gmail-remote"
import { loadHome } from "@/mail/index"
import type { PersonMail } from "@/mail/source"
import { waitOutDoubleTap } from "./after-double-tap"

const ACTIONS = ["ลบ", "ตอบกลับ", "ไปดู", "ลด priority", "snooze"]

afterEach(() => {
  cleanup()
  vi.useRealTimers()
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
const tap = (name: string) =>
  fireEvent.click(within(screen.getByTestId("mail-actions")).getByRole("button", { name }))
const press = (name: string) => {
  waitOutDoubleTap()
  tap(name)
}
const openRow = (name: string) => fireEvent.click(screen.getByText(name))
const title = () => screen.getByRole("heading", { level: 1 }).textContent
const lowHeading = () => screen.queryByRole("heading", { name: /^priority ต่ำ/ })?.textContent
const settled = () => act(async () => new Promise((resolve) => setTimeout(resolve, 0)))
const isPressed = (name: string) => screen.getByRole("button", { name }).getAttribute("aria-pressed")

const notes = () => screen.queryAllByRole("status").map((note) => note.textContent)
const pressUndo = () => {
  waitOutDoubleTap()
  fireEvent.click(screen.getByRole("button", { name: "ย้อน" }))
}
const closeNote = (text: string) => {
  waitOutDoubleTap()
  fireEvent.click(screen.getByRole("button", { name: text }))
}

function answers() {
  const waiting: Array<{ resolve: () => void; reject: (cause: Error) => void }> = []
  return {
    waiting,
    ask: () => new Promise<void>((resolve, reject) => void waiting.push({ resolve, reject })),
  }
}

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
  pressUndo()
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
  await screen.findByRole("button", { name: "ย้อน" })
  pressUndo()
  await waitFor(() => expect(notes()).toEqual(["เอาเมลของ หนึ่ง กลับมาไม่สำเร็จ", "ลบเมลของ หนึ่ง แล้วย้อน"]))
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

async function writeReply(name = "หนึ่ง") {
  press("ตอบกลับ")
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "ส่งพฤหัส" } })
  await waitFor(() => expect(screen.getByTestId("draft").textContent).toBe(`สวัสดีครับ ${name} ส่งพฤหัส ครับ`))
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

test("a second tap in the same place does nothing to the mail that has just opened there", async () => {
  const source = await renderHome()
  press("ลบ")
  tap("ลบ")
  tap("ลด priority")
  await settled()
  expect(names()).toEqual(["สอง", "สาม"])
  expect(source.trash).toEqual(["a"])
  expect(isPressed("ลด priority")).toBe("false")
})

test("a tap that throws the draft away does not also press the button under it", async () => {
  await renderHome()
  await writeReply()
  const discard = within(screen.getByTestId("draft-tooltip")).getByRole("button", { name: "ลบ" })
  fireEvent.click(discard)
  tap("ลด priority")
  expect(isPressed("ลด priority")).toBe("false")
})

test("every trashed mail can be brought back, the last one trashed first, whatever answer comes first", async () => {
  const source = await renderHome()
  const { ask, waiting } = answers()
  source.trashMail = ask
  press("ลบ")
  press("ลบ")
  await act(async () => waiting[1].resolve())
  await act(async () => waiting[0].resolve())
  expect(notes()).toEqual(["ลบเมลของ สอง แล้วย้อน"])
  pressUndo()
  fireEvent.click(screen.getByRole("button", { name: "ย้อน" }))
  await waitFor(() => expect(names()).toEqual(["สอง", "สาม"]))
  expect(notes()).toEqual(["ลบเมลของ หนึ่ง แล้วย้อน"])
  pressUndo()
  await waitFor(() => expect(names()).toEqual(["หนึ่ง", "สอง", "สาม"]))
  expect(notes()).toEqual([])
})

test("a failure stays on the page beside ย้อน until it is closed, also when another mail is trashed after it", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {})
  const source = await renderHome()
  const { ask, waiting } = answers()
  source.trashMail = ask
  press("ลบ")
  press("ลบ")
  await act(async () => waiting[0].reject(new Error("no network")))
  await act(async () => waiting[1].resolve())
  expect(notes()).toEqual(["ลบเมลของ หนึ่ง ไม่สำเร็จ", "ลบเมลของ สอง แล้วย้อน"])
  closeNote("ลบเมลของ หนึ่ง ไม่สำเร็จ")
  expect(notes()).toEqual(["ลบเมลของ สอง แล้วย้อน"])
})

test("a reply being written is still there when its mail could not be trashed", async () => {
  const source = await renderHome()
  source.trashMail = failing()
  await writeReply()
  press("ลบ")
  await waitFor(() => expect(names()).toEqual(["หนึ่ง", "สอง", "สาม"]))
  openRow("หนึ่ง")
  expect(screen.getByRole<HTMLTextAreaElement>("textbox").value).toBe("ส่งพฤหัส")
})

test("the priority shown is the one saved when an earlier press fails and the last one does not", async () => {
  const source = await renderHome()
  const { setLowPriority } = source
  const fail = failing()
  source.setLowPriority = vi.fn(setLowPriority).mockImplementationOnce(fail)
  press("ลด priority")
  press("ลด priority")
  press("ลด priority")
  await settled()
  expect([...source.lowPriority]).toEqual(["หนึ่ง@example.com"])
  expect(isPressed("ลด priority")).toBe("true")
})

test("a reply sent late opens the mail after it as the list is now", async () => {
  const source = await renderHome([...THREE, mail("d", "สี่")])
  const { ask, waiting } = answers()
  source.sendReply = ask
  openRow("สอง")
  await writeReply("สอง")
  fireEvent.click(screen.getByRole("button", { name: "ส่ง" }))
  openRow("สาม")
  press("ลบ")
  openRow("สอง")
  await act(async () => waiting[0].resolve())
  expect(names()).toEqual(["หนึ่ง", "สี่"])
  expect(openName()).toBe("สี่")
})

test("a failure of a mail that has left the page is gone with it", async () => {
  const source = await renderHome()
  source.sendReply = failing()
  await writeReply()
  fireEvent.click(screen.getByRole("button", { name: "ส่ง" }))
  await waitFor(() => expect(notes()).toEqual(["ส่งถึง หนึ่ง ไม่สำเร็จ"]))
  press("ลบ")
  await settled()
  expect(notes()).toEqual(["ลบเมลของ หนึ่ง แล้วย้อน"])
})

test("a mail brought back after the page has loaded a new day without it is on the page", async () => {
  const source = createFixtureSource("normal")
  const data = await loadHome(source)
  const page = (people: Array<PersonMail>) => (
    <HomeScreen data={{ ...data, people }} day="" source={source} composer={exampleComposer} />
  )
  const { rerender } = render(page(THREE))
  press("ลบ")
  await settled()
  rerender(page(THREE.slice(1)))
  pressUndo()
  await waitFor(() => expect(names()).toEqual(["หนึ่ง", "สอง", "สาม"]))
  expect(openName()).toBe("หนึ่ง")
})

test("while saves are slow the priority shown is that of the last press, also when the first one fails", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {})
  const source = await renderHome()
  const { ask, waiting } = answers()
  source.setLowPriority = ask
  press("ลด priority")
  press("ลด priority")
  press("ลด priority")
  await settled()
  await act(async () => waiting[0].reject(new Error("no network")))
  expect(isPressed("ลด priority")).toBe("true")
})

test("a last press that fails goes back to what was saved, not to the opposite of the press", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {})
  const source = await renderHome()
  const { ask, waiting } = answers()
  source.setLowPriority = ask
  for (const _ of [1, 2, 3]) press("ลด priority")
  for (const index of [0, 1, 2]) {
    await settled()
    await act(async () => (index === 0 ? waiting[index].resolve() : waiting[index].reject(new Error("no network"))))
  }
  expect(isPressed("ลด priority")).toBe("true")
  press("ลด priority")
  await settled()
  await act(async () => waiting[3].reject(new Error("no network")))
  expect(isPressed("ลด priority")).toBe("true")
})
