import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { RouterProvider, createMemoryHistory } from "@tanstack/react-router"
import { afterEach, beforeEach, expect, test, vi } from "vitest"
import { getMailSource } from "@/mail/index"
import { getRouter } from "@/router"
import { waitOutDoubleTap } from "./after-double-tap"

vi.mock("@/mail/source-name", () => ({ configuredSourceName: async () => "fixtures" }))

let router: ReturnType<typeof getRouter>

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: Date.parse("2026-12-20T12:00:00+07:00") })
  await getMailSource().snooze("p1", "2026-12-21")
  router = getRouter()
  router.update({ ...router.options, history: createMemoryHistory({ initialEntries: ["/"] }) })
  render(<RouterProvider router={router} />)
  await screen.findAllByTestId("person-card")
  expect(cardNames()).toEqual(["คุณต้น"])
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

function cardNames() {
  return screen.getAllByTestId("person-card").map((card) => within(card).getByTestId("from").textContent)
}

async function openAgainAt(time: string) {
  vi.setSystemTime(Date.parse(time))
  await act(async () => {
    document.dispatchEvent(new Event("visibilitychange"))
    await new Promise((resolve) => setTimeout(resolve, 20))
  })
}

test("a page left open brings the card back when it is opened on the chosen Thai day, and loads nothing before", async () => {
  const read = vi.spyOn(getMailSource(), "peopleMails")
  await openAgainAt("2026-12-20T23:59:59+07:00")
  expect(read).not.toHaveBeenCalled()
  await openAgainAt("2026-12-21T00:00:00+07:00")
  await waitFor(() => expect(cardNames()).toEqual(["คุณนิด", "คุณต้น"]))
  await openAgainAt("2026-12-21T08:00:00+07:00")
  expect(read).toHaveBeenCalledOnce()
})

test("opened on a new day without a network the page stays, and the next opening brings the card back", async () => {
  const failure = vi.spyOn(console, "error").mockImplementation(() => {})
  vi.spyOn(getMailSource(), "peopleMails").mockRejectedValueOnce(new TypeError("Failed to fetch"))
  await openAgainAt("2026-12-21T07:00:00+07:00")
  expect(failure).toHaveBeenCalledOnce()
  expect(cardNames()).toEqual(["คุณต้น"])
  await openAgainAt("2026-12-21T07:01:00+07:00")
  await waitFor(() => expect(cardNames()).toEqual(["คุณนิด", "คุณต้น"]))
})

test("a reply being typed is kept when its mail would leave the page on the new day", async () => {
  const [card] = screen.getAllByTestId("person-card")
  waitOutDoubleTap()
  fireEvent.click(within(card).getByRole("button", { name: "ตอบกลับ" }))
  const field = screen.getByPlaceholderText<HTMLTextAreaElement>("พิมพ์แค่ใจความ")
  fireEvent.change(field, { target: { value: "ได้" } })
  vi.spyOn(getMailSource(), "peopleMails").mockResolvedValue([])
  await openAgainAt("2026-12-21T07:00:00+07:00")
  expect(cardNames()).toEqual(["คุณต้น"])
  expect(field.isConnected && field.value).toBe("ได้")
  fireEvent.change(field, { target: { value: "" } })
  await openAgainAt("2026-12-21T07:01:00+07:00")
  await waitFor(() => expect(screen.queryAllByTestId("person-card")).toEqual([]))
})

test("a reply being typed is kept on the new day also while another mail is open", async () => {
  await openAgainAt("2026-12-21T07:00:00+07:00")
  await waitFor(() => expect(cardNames()).toEqual(["คุณนิด", "คุณต้น"]))
  const [first, second] = screen.getAllByTestId("person-card")
  waitOutDoubleTap()
  fireEvent.click(within(first).getByRole("button", { name: "ตอบกลับ" }))
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "ได้" } })
  fireEvent.click(within(second).getByRole("button", { expanded: false }))
  vi.spyOn(getMailSource(), "peopleMails").mockResolvedValue([])
  await openAgainAt("2026-12-22T07:00:00+07:00")
  expect(cardNames()).toEqual(["คุณนิด", "คุณต้น"])
})

test("a page loaded by the เมล tab takes the place of the one loaded on the new day", async () => {
  await openAgainAt("2026-12-21T07:00:00+07:00")
  await waitFor(() => expect(cardNames()).toEqual(["คุณนิด", "คุณต้น"]))
  await getMailSource().snooze("p1", "2026-12-24")
  await act(() => router.invalidate())
  await waitFor(() => expect(cardNames()).toEqual(["คุณต้น"]))
})
