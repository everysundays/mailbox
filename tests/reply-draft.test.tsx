import { afterEach, beforeEach, expect, test, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { DRAFT_DELAY_MS } from "@/config"
import { PersonCard } from "@/home/person-card"
import type { ReplyComposer } from "@/mail/compose"
import type { PersonMail } from "@/mail/source"
import { waitOutDoubleTap } from "./after-double-tap"

const MAIL: PersonMail = {
  id: "m1",
  senderId: "nid@example.com",
  from: "คุณนิด",
  account: "me@example.com",
  ask: "ขอใบเสนอราคา",
  draft: "",
  gmailUrl: "https://mail.google.com/",
  lowPriority: false,
}

interface Request {
  gist: string
  previous?: string
  resolve: (draft: string) => void
  reject: (cause: Error) => void
}

function controlledComposer() {
  const requests: Array<Request> = []
  const composer: ReplyComposer = {
    composeReply: (_mail, gist, previous) =>
      new Promise<string>((resolve, reject) => {
        requests.push({ gist, previous, resolve, reject })
      }),
  }
  return { composer, requests }
}

function renderCard(composer: ReplyComposer, onSend = vi.fn(() => Promise.resolve())) {
  const card = (open: boolean, away = false) => (
    <PersonCard
      mail={MAIL}
      open={open}
      away={away}
      low={false}
      composer={composer}
      onOpen={vi.fn()}
      onSend={onSend}
      onTrash={vi.fn()}
      onPriority={vi.fn()}
      onSnooze={vi.fn()}
    />
  )
  const { rerender, unmount } = render(card(true))
  waitOutDoubleTap()
  fireEvent.click(button("ตอบกลับ"))
  return { onSend, unmount, setOpen: (open: boolean) => rerender(card(open)), setAway: (away: boolean) => rerender(card(true, away)) }
}

const button = (name: string) => screen.getByRole<HTMLButtonElement>("button", { name })
const field = () => screen.getByPlaceholderText<HTMLTextAreaElement>("พิมพ์แค่ใจความ")
const tooltip = () => screen.queryByTestId("draft-tooltip")
const shownDraft = () => screen.getByTestId("draft").textContent
const discard = () => screen.getAllByRole("button", { name: "ลบ" }).find((found) => tooltip()?.contains(found))!

function type(value: string) {
  fireEvent.change(field(), { target: { value } })
}

async function pass(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })
}

async function writeDraft(requests: Array<Request>, gist: string, draft: string) {
  type(gist)
  await pass(DRAFT_DELAY_MS)
  await act(async () => requests.at(-1)?.resolve(draft))
}

beforeEach(() => vi.useFakeTimers())

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

test("typing without a pause asks for one draft, of the last text, and shows the tooltip after the pause", async () => {
  const { composer, requests } = controlledComposer()
  renderCard(composer)
  for (const value of ["ส", "ส่ง", "ส่งพ", "ส่งพฤหัส"]) {
    type(value)
    await pass(DRAFT_DELAY_MS - 1)
  }
  expect(requests).toHaveLength(0)
  expect(tooltip()).toBeNull()
  await pass(1)
  expect(requests.map((request) => request.gist)).toEqual(["ส่งพฤหัส"])
  expect(shownDraft()).toBe("กำลังเขียน")
  expect(button("ส่ง").disabled).toBe(true)
})

test("no text and spaces only ask for nothing", async () => {
  const { composer, requests } = controlledComposer()
  renderCard(composer)
  type("  ")
  await pass(DRAFT_DELAY_MS)
  expect(requests).toHaveLength(0)
  expect(tooltip()).toBeNull()
})

test("an older draft that arrives after a newer one is never shown or sent", async () => {
  const { composer, requests } = controlledComposer()
  const { onSend } = renderCard(composer)
  type("ส่งพุธ")
  await pass(DRAFT_DELAY_MS)
  type("ส่งพฤหัส")
  await pass(DRAFT_DELAY_MS)
  await act(async () => requests[1].resolve("ร่าง พฤหัส"))
  await act(async () => requests[0].resolve("ร่าง พุธ"))
  expect(shownDraft()).toBe("ร่าง พฤหัส")
  await act(async () => fireEvent.click(button("ส่ง")))
  expect(onSend).toHaveBeenCalledWith(MAIL, "ร่าง พฤหัส")
})

test("changing the text takes the old draft away until the new one is written", async () => {
  const { composer, requests } = controlledComposer()
  renderCard(composer)
  await writeDraft(requests, "ส่งพุธ", "ร่าง พุธ")
  expect(button("ส่ง").disabled).toBe(false)
  type("ส่งพฤหัส")
  expect(tooltip()).toBeNull()
  await pass(DRAFT_DELAY_MS)
  expect(button("ส่ง").disabled).toBe(true)
  await act(async () => requests[1].resolve("ร่าง พฤหัส"))
  expect(shownDraft()).toBe("ร่าง พฤหัส")
  expect(button("ส่ง").disabled).toBe(false)
})

test("pressing send twice while it is being sent sends once, and the draft stays when sending fails", async () => {
  const { composer, requests } = controlledComposer()
  let finish = () => {}
  const { onSend } = renderCard(composer, vi.fn(() => new Promise<void>((resolve) => (finish = resolve))))
  await writeDraft(requests, "ได้", "ได้ครับ")
  fireEvent.click(button("ส่ง"))
  fireEvent.click(button("ส่ง"))
  expect(onSend).toHaveBeenCalledTimes(1)
  expect(field().readOnly).toBe(true)
  await act(async () => finish())
  expect(shownDraft()).toBe("ได้ครับ")
  expect(button("ส่ง").disabled).toBe(false)
})

test("เขียนใหม่ asks for another version of the same text and says which one was not wanted", async () => {
  const { composer, requests } = controlledComposer()
  renderCard(composer)
  await writeDraft(requests, "ได้", "ได้ครับ")
  fireEvent.click(button("เขียนใหม่"))
  expect(requests[1]).toMatchObject({ gist: "ได้", previous: "ได้ครับ" })
  expect(button("ส่ง").disabled).toBe(true)
  await act(async () => requests[1].resolve("ยินดีครับ"))
  expect(shownDraft()).toBe("ยินดีครับ")
  expect(field().value).toBe("ได้")
})

test("ลบ in the tooltip throws the draft and the text away and closes the field", async () => {
  const { composer, requests } = controlledComposer()
  const { onSend } = renderCard(composer)
  await writeDraft(requests, "ได้", "ได้ครับ")
  fireEvent.click(discard())
  expect(tooltip()).toBeNull()
  expect(screen.queryByRole("textbox")).toBeNull()
  waitOutDoubleTap()
  fireEvent.click(button("ตอบกลับ"))
  expect(field().value).toBe("")
  expect(onSend).not.toHaveBeenCalled()
})

test("a draft that fails says so, cannot be sent and can be written again", async () => {
  const errors = vi.spyOn(console, "error").mockImplementation(() => {})
  const { composer, requests } = controlledComposer()
  renderCard(composer)
  type("ส่งพฤหัส")
  await pass(DRAFT_DELAY_MS)
  await act(async () => requests[0].reject(new Error("offline")))
  expect(shownDraft()).toBe("เขียนไม่สำเร็จ")
  expect(button("ส่ง").disabled).toBe(true)
  expect(errors).toHaveBeenCalledTimes(1)
  expect(String(errors.mock.calls[0][0])).not.toContain("ส่งพฤหัส")
  fireEvent.click(button("เขียนใหม่"))
  await act(async () => requests[1].resolve("ร่าง พฤหัส"))
  expect(shownDraft()).toBe("ร่าง พฤหัส")
})

test("a reply under way is still there when the mail is closed and opened again", async () => {
  const { composer, requests } = controlledComposer()
  const { setOpen } = renderCard(composer)
  type("ได้")
  setOpen(false)
  expect(screen.queryByRole("textbox")).toBeNull()
  await pass(DRAFT_DELAY_MS)
  await act(async () => requests[0].resolve("ได้ครับ"))
  setOpen(true)
  expect(field().value).toBe("ได้")
  expect(shownDraft()).toBe("ได้ครับ")
})

test("a rewrite that fails still says which draft was not wanted when it is asked for again", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {})
  const { composer, requests } = controlledComposer()
  renderCard(composer)
  await writeDraft(requests, "ได้", "ได้ครับ")
  fireEvent.click(button("เขียนใหม่"))
  await act(async () => requests[1].reject(new Error("offline")))
  fireEvent.click(button("เขียนใหม่"))
  expect(requests[2]).toMatchObject({ gist: "ได้", previous: "ได้ครับ" })
})

test("a mail that is trashed or put off asks for no draft until it is back", async () => {
  const { composer, requests } = controlledComposer()
  const { setAway } = renderCard(composer)
  type("ได้")
  setAway(true)
  await pass(DRAFT_DELAY_MS)
  expect(requests).toHaveLength(0)
  setAway(false)
  await pass(DRAFT_DELAY_MS)
  expect(requests.map(({ gist }) => gist)).toEqual(["ได้"])
})

test("a card that leaves the page asks for no draft", async () => {
  const { composer, requests } = controlledComposer()
  const { unmount } = renderCard(composer)
  type("ได้")
  unmount()
  await pass(DRAFT_DELAY_MS)
  expect(requests).toHaveLength(0)
})
