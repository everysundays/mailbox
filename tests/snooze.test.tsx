import { afterEach, beforeEach, expect, test, vi } from "vitest"
import { cleanup, fireEvent, render, renderHook, screen, waitFor, within } from "@testing-library/react"
import { HomeScreen } from "@/home/home-screen"
import { useNewDay } from "@/home/use-new-day"
import { exampleComposer } from "@/mail/compose"
import { thaiDay } from "@/mail/day"
import { createFixtureSource } from "@/mail/fixtures"
import { validateSnooze } from "@/mail/gmail-remote"
import { loadHome } from "@/mail/index"

const THAI_NOON = "2026-12-20T12:00:00+07:00"

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: Date.parse(THAI_NOON) })
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

async function renderHome(source = createFixtureSource("normal")) {
  render(<HomeScreen data={await loadHome(source)} day="อา. 20 ธ.ค." source={source} composer={exampleComposer} />)
  return source
}

function cardNames() {
  return screen.getAllByTestId("person-card").map((card) => card.querySelector("p")?.textContent)
}

async function openCalendar(card = 0) {
  fireEvent.click(within(screen.getAllByTestId("person-card")[card]).getByText("ไว้ทีหลัง"))
  return screen.findByRole("dialog")
}

function dayButton(sheet: HTMLElement, day: number) {
  return within(sheet).getByText(String(day)).closest("button")!
}

test("ไว้ทีหลัง opens a sheet with the heading, the sender, the Thai month and ยกเลิก, and the card stays", async () => {
  await renderHome()
  const sheet = await openCalendar()
  expect(within(sheet).getByRole("heading", { name: "เลือกวันที่ต้องการกลับมาดู" })).toBeTruthy()
  expect(within(sheet).getByText("คุณนิด")).toBeTruthy()
  expect(within(sheet).getByText("ธันวาคม 2569")).toBeTruthy()
  expect([...sheet.querySelectorAll("th")].map((head) => head.textContent)).toEqual(["อา", "จ", "อ", "พ", "พฤ", "ศ", "ส"])
  expect(within(sheet).getByRole("button", { name: "ยกเลิก" })).toBeTruthy()
  expect(cardNames()).toEqual(["คุณนิด", "คุณต้น"])
})

test("today and the days before it cannot be chosen, the days after it can", async () => {
  const source = await renderHome()
  const sheet = await openCalendar()
  const open = Array.from({ length: 31 }, (_, index) => index + 1).filter((day) => !dayButton(sheet, day).disabled)
  expect(open).toEqual([21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31])
  fireEvent.click(dayButton(sheet, 20))
  expect(source.snoozed.size).toBe(0)
  expect(cardNames()).toHaveLength(2)
})

test("one tap on a day closes the sheet, takes the card away and saves the day", async () => {
  const source = await renderHome()
  const sheet = await openCalendar()
  fireEvent.click(dayButton(sheet, 24))
  expect(cardNames()).toEqual(["คุณต้น"])
  expect(sheet.getAttribute("data-state")).toBe("closed")
  expect(source.snoozed).toEqual(new Map([["p1", "2026-12-24"]]))
  expect((await source.peopleMails()).map((mail) => mail.id)).toEqual(["p2"])
  vi.setSystemTime(Date.parse("2026-12-24T00:00:00+07:00"))
  expect((await source.peopleMails()).map((mail) => mail.id)).toEqual(["p1", "p2"])
})

test("the next month can be reached and chosen, the month before this one cannot", async () => {
  const source = await renderHome()
  const sheet = await openCalendar(1)
  const previous = within(sheet).getByRole("button", { name: "ไปเดือนก่อนหน้า" })
  expect(previous.getAttribute("aria-disabled")).toBe("true")
  fireEvent.click(within(sheet).getByRole("button", { name: "ไปเดือนถัดไป" }))
  expect(within(sheet).getByText("มกราคม 2570")).toBeTruthy()
  fireEvent.click(dayButton(sheet, 1))
  expect(source.snoozed).toEqual(new Map([["p2", "2027-01-01"]]))
})

test("on the last day of a month the calendar opens on the next one", async () => {
  vi.setSystemTime(Date.parse("2026-12-31T08:00:00+07:00"))
  await renderHome()
  const sheet = await openCalendar()
  expect(within(sheet).getByText("มกราคม 2570")).toBeTruthy()
  expect(dayButton(sheet, 1).disabled).toBe(false)
})

test("ยกเลิก closes the sheet, leaves the card in its place and saves nothing", async () => {
  const source = await renderHome()
  const sheet = await openCalendar()
  fireEvent.click(within(sheet).getByRole("button", { name: "ยกเลิก" }))
  expect(sheet.getAttribute("data-state")).toBe("closed")
  expect(cardNames()).toEqual(["คุณนิด", "คุณต้น"])
  expect(source.snoozed.size).toBe(0)
})

test("when the day cannot be saved the card is back in its place", async () => {
  const logged = vi.spyOn(console, "error").mockImplementation(() => undefined)
  const source = createFixtureSource("normal")
  source.snooze = async () => {
    throw new Error("no network")
  }
  await renderHome(source)
  fireEvent.click(dayButton(await openCalendar(), 24))
  expect(cardNames()).toEqual(["คุณต้น"])
  await waitFor(() => expect(cardNames()).toEqual(["คุณนิด", "คุณต้น"]))
  expect(logged).toHaveBeenCalledOnce()
})

test("a card that was put off is back on its day in a page that stayed open, and a typed gist is kept", async () => {
  const source = createFixtureSource("normal")
  const page = async () => (
    <HomeScreen data={await loadHome(source)} day="" source={source} composer={exampleComposer} />
  )
  const { rerender } = render(await page())
  fireEvent.click(dayButton(await openCalendar(), 24))
  fireEvent.click(screen.getByRole("button", { name: "ตอบ", hidden: true }))
  fireEvent.change(screen.getByPlaceholderText("พิมพ์แค่ใจความ"), { target: { value: "ได้" } })
  vi.setSystemTime(Date.parse("2026-12-23T23:59:59+07:00"))
  rerender(await page())
  expect(cardNames()).toEqual(["คุณต้น"])
  vi.setSystemTime(Date.parse("2026-12-24T00:00:00+07:00"))
  rerender(await page())
  expect(cardNames()).toEqual(["คุณนิด", "คุณต้น"])
  expect(screen.getByPlaceholderText<HTMLTextAreaElement>("พิมพ์แค่ใจความ").value).toBe("ได้")
})

test("a page that was left is loaded again when it is opened on another Thai day, not on the same one", () => {
  const onNewDay = vi.fn()
  renderHook(() => useNewDay("2026-12-20", onNewDay))
  const openAgainAt = (time: string) => {
    vi.setSystemTime(Date.parse(time))
    document.dispatchEvent(new Event("visibilitychange"))
  }
  openAgainAt("2026-12-20T23:59:59+07:00")
  expect(onNewDay).not.toHaveBeenCalled()
  openAgainAt("2026-12-21T00:00:00+07:00")
  expect(onNewDay).toHaveBeenCalledOnce()
})

test("on a phone set to another time zone today is still the day in Thailand", async () => {
  vi.stubEnv("TZ", "America/Los_Angeles")
  vi.setSystemTime(Date.parse("2026-12-21T00:30:00+07:00"))
  expect(new Date().getDate()).toBe(20)
  const source = await renderHome()
  const sheet = await openCalendar()
  expect(dayButton(sheet, 21).disabled).toBe(true)
  fireEvent.click(dayButton(sheet, 22))
  expect(source.snoozed).toEqual(new Map([["p1", "2026-12-22"]]))
})

test("a day is the day in Thailand", () => {
  expect(thaiDay(Date.parse("2026-12-24T16:59:59Z"))).toBe("2026-12-24")
  expect(thaiDay(Date.parse("2026-12-24T17:00:00Z"))).toBe("2026-12-25")
})

test("the server takes only a mail id with a real day", () => {
  expect(validateSnooze({ mailId: "p1", returnDay: "2026-12-24", more: 1 })).toEqual({ mailId: "p1", returnDay: "2026-12-24" })
  const refused = [
    null,
    { mailId: "", returnDay: "2026-12-24" },
    { mailId: "p1" },
    { mailId: "p1", returnDay: "2026-02-30" },
    { mailId: "p1", returnDay: "2026-12-24T00:00" },
    { mailId: "p1", returnDay: 20261224 },
  ]
  refused.forEach((input) => expect(() => validateSnooze(input)).toThrow("Putting a mail off needs"))
})
