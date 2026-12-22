import { afterEach, beforeEach, expect, test, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { DRAFT_DELAY_MS } from "@/config"
import { PersonCard } from "@/home/person-card"
import type { ReplyComposer } from "@/mail/compose"
import type { PersonMail } from "@/mail/source"

const MAIL: PersonMail = {
  id: "m1",
  from: "คุณนิด",
  account: "me@example.com",
  ask: "ขอใบเสนอราคา",
  draft: "",
  gmailUrl: "https://mail.google.com/",
}

interface Request {
  gist: string
  resolve: (draft: string) => void
}

function controlledComposer() {
  const requests: Array<Request> = []
  const composer: ReplyComposer = {
    composeReply: (_mail, gist) =>
      new Promise<string>((resolve) => {
        requests.push({ gist, resolve })
      }),
  }
  return { composer, requests }
}

function renderCard(composer: ReplyComposer) {
  const onSend = vi.fn()
  render(<PersonCard mail={MAIL} composer={composer} onSend={onSend} onLater={vi.fn()} />)
  fireEvent.click(screen.getByRole("button", { name: "ตอบ" }))
  return { onSend, gist: screen.getByPlaceholderText("พิมพ์แค่ใจความ") }
}

function type(field: HTMLElement, value: string) {
  fireEvent.change(field, { target: { value } })
}

async function pass(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })
}

function sendButton() {
  return screen.getByRole<HTMLButtonElement>("button", { name: "ส่งร่างนี้" })
}

beforeEach(() => vi.useFakeTimers())

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

test("typing without a pause asks for one draft, of the last text, after the pause", async () => {
  const { composer, requests } = controlledComposer()
  const { gist } = renderCard(composer)
  for (const value of ["ส", "ส่ง", "ส่งพ", "ส่งพฤหัส"]) {
    type(gist, value)
    await pass(DRAFT_DELAY_MS - 1)
  }
  expect(requests).toHaveLength(0)
  await pass(1)
  expect(requests.map((request) => request.gist)).toEqual(["ส่งพฤหัส"])
})

test("an older draft that arrives after a newer one is never shown or sent", async () => {
  const { composer, requests } = controlledComposer()
  const { gist, onSend } = renderCard(composer)
  type(gist, "ส่งพุธ")
  await pass(DRAFT_DELAY_MS)
  type(gist, "ส่งพฤหัส")
  await pass(DRAFT_DELAY_MS)
  expect(requests.map((request) => request.gist)).toEqual(["ส่งพุธ", "ส่งพฤหัส"])
  await act(async () => requests[1].resolve("ร่าง พฤหัส"))
  await act(async () => requests[0].resolve("ร่าง พุธ"))
  expect(screen.getByTestId("draft").textContent).toBe("ร่าง พฤหัส")
  fireEvent.click(sendButton())
  expect(onSend).toHaveBeenCalledWith(MAIL, "ร่าง พฤหัส")
})

test("the draft cannot be sent until it is written from the last typed text", async () => {
  const { composer, requests } = controlledComposer()
  const { gist, onSend } = renderCard(composer)
  type(gist, "ส่งพุธ")
  await pass(DRAFT_DELAY_MS)
  await act(async () => requests[0].resolve("ร่าง พุธ"))
  expect(sendButton().disabled).toBe(false)
  type(gist, "ส่งพฤหัส")
  expect(sendButton().disabled).toBe(true)
  fireEvent.click(sendButton())
  await pass(DRAFT_DELAY_MS)
  expect(sendButton().disabled).toBe(true)
  await act(async () => requests[1].resolve("ร่าง พฤหัส"))
  expect(sendButton().disabled).toBe(false)
  fireEvent.click(sendButton())
  expect(onSend).toHaveBeenCalledTimes(1)
  expect(onSend).toHaveBeenCalledWith(MAIL, "ร่าง พฤหัส")
})

test("a draft that fails keeps the card from sending an older draft", async () => {
  const composer: ReplyComposer = { composeReply: () => Promise.reject(new Error("offline")) }
  const errors = vi.spyOn(console, "error").mockImplementation(() => {})
  const { gist } = renderCard(composer)
  type(gist, "ส่งพฤหัส")
  await pass(DRAFT_DELAY_MS)
  expect(sendButton().disabled).toBe(true)
  expect(errors).toHaveBeenCalledTimes(1)
  expect(String(errors.mock.calls[0][0])).not.toContain("ส่งพฤหัส")
  errors.mockRestore()
})
