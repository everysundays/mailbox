import { afterEach, expect, test, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { DOUBLE_TAP_MS, DOUBLE_TAP_PX } from "@/config"
import { HomeScreen } from "@/home/home-screen"
import { exampleComposer } from "@/mail/compose"
import { createFixtureSource } from "@/mail/fixtures"
import { validateLowPriority, validateMailId } from "@/mail/gmail-remote"
import { loadHome } from "@/mail/index"
import type { PersonMail } from "@/mail/source"

const ACTIONS = ["ลบ", "archive", "ตอบกลับ", "ไปดู", "ลด priority", "snooze"]

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

function mail(id: string, from: string, lowPriority = false, raised = false): PersonMail {
  return {
    id,
    senderId: `${from}@example.com`,
    from,
    account: "me@example.com",
    ask: `ถาม ${id}`,
    draft: "",
    gmailUrl: `https://mail.google.com/${id}`,
    lowPriority,
    raised,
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
const action = (name: string) => within(screen.getByTestId("mail-actions")).getByRole("button", { name })
const press = (name: string) => fireEvent.click(action(name))
const SPOT = { x: 40, y: 280 }
const tap = (button: HTMLElement, { x, y } = SPOT) => fireEvent.click(button, { detail: 1, clientX: x, clientY: y })
const openRow = (name: string) => fireEvent.click(screen.getByText(name))
const title = () => screen.getByRole("heading", { level: 1 }).textContent
const lowHeading = () => screen.queryByRole("heading", { name: /^priority ต่ำ/ })?.textContent
const settled = () => act(async () => new Promise((resolve) => setTimeout(resolve, 0)))
const LOWER = "ลด priority"
const RAISE = "เลื่อน priority ขึ้น"
const RELEASE = "ปลด priority"
const priorityWord = () => actions()[4]
const pressPriority = () => press(priorityWord())

const notes = () => screen.queryAllByRole("status").map((note) => note.textContent)
const pressUndo = () => fireEvent.click(screen.getByRole("button", { name: "ย้อน" }))
const closeNote = (text: string) => fireEvent.click(screen.getByRole("button", { name: text }))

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

test("the open mail has the same six buttons in the same order, also while a reply is written and in the low group", async () => {
  await renderHome([...THREE, mail("d", "สี่", true)])
  expect(actions()).toEqual(ACTIONS)
  expect(screen.queryByRole("textbox")).toBeNull()
  press("ตอบกลับ")
  expect(actions()).toEqual(ACTIONS)
  expect(screen.getByRole("textbox")).toBeTruthy()
  openRow("สี่")
  expect(actions()).toEqual(ACTIONS.map((word) => (word === LOWER ? RAISE : word)))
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

test("archive takes the mail away at once without trashing it, opens the next one and ย้อน brings it back", async () => {
  const source = await renderHome()
  openRow("สอง")
  press("archive")
  expect(names()).toEqual(["หนึ่ง", "สาม"])
  expect(openName()).toBe("สาม")
  await waitFor(() => expect(notes()).toEqual(["archive เมลของ สอง แล้วย้อน"]))
  expect([...source.archived]).toEqual(["b"])
  expect(source.trash).toEqual([])
  pressUndo()
  await waitFor(() => expect(names()).toEqual(["หนึ่ง", "สอง", "สาม"]))
  expect(openName()).toBe("สอง")
  expect([...source.archived]).toEqual([])
  expect(notes()).toEqual([])
})

test("an archived sample mail is off the page when it is opened again, until it is brought back", async () => {
  const source = createFixtureSource("normal")
  const listed = async () => (await loadHome(source)).people.map(({ id }) => id)
  expect(await listed()).toEqual(["p1", "p2"])
  await source.archiveMail("p1")
  expect(await listed()).toEqual(["p2"])
  await source.restoreMail("p1")
  expect(await listed()).toEqual(["p1", "p2"])
})

test("a mail that cannot be archived is on the page again and the page says so", async () => {
  const source = await renderHome()
  source.archiveMail = failing()
  press("archive")
  await waitFor(() => expect(names()).toEqual(["หนึ่ง", "สอง", "สาม"]))
  expect(notes()).toEqual(["archive เมลของ หนึ่ง ไม่สำเร็จ"])
})

test("one mail archived and one trashed are brought back one by one, the last one first", async () => {
  await renderHome()
  press("archive")
  await settled()
  press("ลบ")
  await waitFor(() => expect(notes()).toEqual(["ลบเมลของ สอง แล้วย้อน"]))
  pressUndo()
  await waitFor(() => expect(notes()).toEqual(["archive เมลของ หนึ่ง แล้วย้อน"]))
  pressUndo()
  await waitFor(() => expect(names()).toEqual(["หนึ่ง", "สอง", "สาม"]))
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

test("the priority button says what a press does: lower, then raise again, and the mail stays in its place while it is open", async () => {
  const source = await renderHome()
  expect(priorityWord()).toBe(LOWER)
  pressPriority()
  expect(priorityWord()).toBe(RAISE)
  expect(names()).toEqual(["หนึ่ง", "สอง", "สาม"])
  await settled()
  expect([...source.lowPriority]).toEqual(["หนึ่ง@example.com"])
  pressPriority()
  expect(priorityWord()).toBe(LOWER)
  await settled()
  expect([...source.lowPriority]).toEqual([])
})

test("a sender with low priority is in its own group at the end once another mail is opened, with all its mail", async () => {
  await renderHome([...THREE, mail("a2", "หนึ่ง")])
  pressPriority()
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
  expect(priorityWord()).toBe(RAISE)
  pressPriority()
  openRow("หนึ่ง")
  expect(names()).toEqual(["สี่", "หนึ่ง", "สอง", "สาม"])
  expect(lowHeading()).toBeUndefined()
})

test("a priority that cannot be saved goes back and says so", async () => {
  const source = await renderHome()
  source.setLowPriority = failing()
  pressPriority()
  await waitFor(() => expect(priorityWord()).toBe(LOWER))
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
  pressPriority()
  pressPriority()
  pressPriority()
  await waitFor(() => expect(saved).toEqual([true, false, true]))
  expect(priorityWord()).toBe(RAISE)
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

test("when another text was sent before, the mail leaves and the page says the last text was not sent", async () => {
  const source = await renderHome()
  source.sendReply = async () => "other-text-sent-before"
  await writeReply()
  fireEvent.click(screen.getByRole("button", { name: "ส่ง" }))
  await waitFor(() => expect(names()).toEqual(["สอง", "สาม"]))
  expect(notes()).toEqual(["ส่งถึง หนึ่ง ไปก่อนหน้านี้แล้ว ข้อความล่าสุดไม่ได้ส่ง"])
})

test("a reply that is sent after another mail was opened leaves that one open", async () => {
  const source = await renderHome()
  let finish = () => {}
  source.sendReply = () => new Promise((resolve) => (finish = () => resolve("sent")))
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
  tap(action("ลบ"))
  tap(action("ลบ"))
  await settled()
  expect(names()).toEqual(["สอง", "สาม"])
  expect(source.trash).toEqual(["a"])
})

test("a tap in another place, or in the same place a little later, does its work", async () => {
  vi.useFakeTimers({ toFake: ["Date"] })
  await renderHome()
  tap(action("ลบ"))
  tap(action(LOWER), { x: SPOT.x + DOUBLE_TAP_PX + 1, y: SPOT.y })
  expect(priorityWord()).toBe(RAISE)
  tap(action("ลบ"))
  expect(names()).toEqual(["สาม"])
  vi.setSystemTime(Date.now() + DOUBLE_TAP_MS)
  tap(action("ลบ"))
  expect(screen.queryAllByTestId("person-card")).toHaveLength(0)
})

test("the same button can be pressed twice quickly, so a toggle goes on and off", async () => {
  await renderHome()
  tap(action(priorityWord()))
  tap(action(priorityWord()))
  expect(priorityWord()).toBe(LOWER)
})

test("a tap that throws the draft away does not also press the button under it", async () => {
  await renderHome()
  await writeReply()
  tap(within(screen.getByTestId("draft-tooltip")).getByRole("button", { name: "ลบ" }))
  tap(action(priorityWord()))
  expect(priorityWord()).toBe(LOWER)
})

test("a double tap that closes a note does not also press what was under the note", async () => {
  await renderHome()
  press("ลบ")
  tap(await screen.findByRole("button", { name: "ลบเมลของ หนึ่ง แล้ว" }))
  tap(action("ลบ"))
  expect(notes()).toEqual([])
  expect(names()).toEqual(["สอง", "สาม"])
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
  tap(screen.getByRole("button", { name: "ย้อน" }))
  tap(screen.getByRole("button", { name: "ย้อน" }))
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
  pressPriority()
  pressPriority()
  pressPriority()
  await settled()
  expect([...source.lowPriority]).toEqual(["หนึ่ง@example.com"])
  expect(priorityWord()).toBe(RAISE)
})

test("a reply sent late opens the mail after it as the list is now", async () => {
  const source = await renderHome([...THREE, mail("d", "สี่")])
  const { ask, waiting } = answers()
  source.sendReply = () => ask().then(() => "sent")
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

test("two mails brought back one right after the other on a new day are both on the page", async () => {
  const source = createFixtureSource("normal")
  const data = await loadHome(source)
  const page = (people: Array<PersonMail>) => (
    <HomeScreen data={{ ...data, people }} day="" source={source} composer={exampleComposer} />
  )
  const { rerender } = render(page(THREE))
  press("ลบ")
  await settled()
  press("ลบ")
  await settled()
  rerender(page(THREE.slice(2)))
  const { ask, waiting } = answers()
  source.restoreMail = ask
  pressUndo()
  pressUndo()
  await act(async () => waiting[0].resolve())
  await act(async () => waiting[1].resolve())
  expect(names()).toEqual(["หนึ่ง", "สอง", "สาม"])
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
  pressPriority()
  pressPriority()
  pressPriority()
  await settled()
  await act(async () => waiting[0].reject(new Error("no network")))
  expect(priorityWord()).toBe(RAISE)
})

test("a last press that fails goes back to what was saved, not to the opposite of the press", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {})
  const source = await renderHome()
  const { ask, waiting } = answers()
  source.setLowPriority = ask
  for (const _ of [1, 2, 3]) pressPriority()
  for (const index of [0, 1, 2]) {
    await settled()
    await act(async () => (index === 0 ? waiting[index].resolve() : waiting[index].reject(new Error("no network"))))
  }
  expect(priorityWord()).toBe(RAISE)
  pressPriority()
  await settled()
  await act(async () => waiting[3].reject(new Error("no network")))
  expect(priorityWord()).toBe(RAISE)
})

const RAISED = [mail("r1", "ห้า", false, true), mail("r2", "ห้า", false, true)]

test("a raised sender's mail has a button to release it, and it says so on a page opened later", async () => {
  await renderHome([...RAISED, ...THREE])
  expect(priorityWord()).toBe(RELEASE)
  openRow("หนึ่ง")
  expect(priorityWord()).toBe(LOWER)
})

test("a raised sender that is low as well is raised again first", async () => {
  const source = await renderHome([mail("r1", "ห้า", true, true)])
  expect(priorityWord()).toBe(RAISE)
  pressPriority()
  await settled()
  expect([...source.lowPriority]).toEqual([])
  expect(priorityWord()).toBe(RELEASE)
})

test("a release that fails puts all the sender's mail back and says so", async () => {
  const source = await renderHome([...RAISED, ...THREE])
  source.releaseSender = failing()
  pressPriority()
  expect(names()).toEqual(["หนึ่ง", "สอง", "สาม"])
  expect(openName()).toBe("หนึ่ง")
  await waitFor(() => expect(names()).toEqual(["ห้า", "ห้า", "หนึ่ง", "สอง", "สาม"]))
  expect(notes()).toEqual(["เปลี่ยน priority ของ ห้า ไม่สำเร็จ"])
  openRow("หนึ่ง")
  expect(names()).toHaveLength(5)
})

test("mail of a released sender that is on the page by itself stays, with the button to lower it", async () => {
  const source = await renderHome([...RAISED, ...THREE])
  source.releaseSender = async () => {}
  source.peopleMails = async () => [{ ...RAISED[1], raised: false }]
  pressPriority()
  await waitFor(() => expect(names()).toEqual(["ห้า", "หนึ่ง", "สอง", "สาม"]))
  openRow("ห้า")
  expect(priorityWord()).toBe(LOWER)
})

test("a mail trashed before its sender was released does not come back on top when the trash is undone", async () => {
  const source = await renderHome([...RAISED, ...THREE])
  const { ask, waiting } = answers()
  source.trashMail = ask
  press("ลบ")
  openRow("ห้า")
  pressPriority()
  await waitFor(() => expect(names()).toEqual(["หนึ่ง", "สอง", "สาม"]))
  await settled()
  await act(async () => waiting[0].resolve())
  pressUndo()
  await settled()
  expect(names()).toEqual(["หนึ่ง", "สอง", "สาม"])
  expect(notes()).toEqual([])
})
