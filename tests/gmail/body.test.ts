import { expect, test } from "vitest"
import { BODY_MAX_CHARS } from "@/config"
import { messageBody } from "@/gmail/body"

const encode = (text: string) => Buffer.from(text, "utf8").toString("base64url")

const part = (mimeType: string, text: string, filename = "") => ({
  mimeType,
  filename,
  body: { data: encode(text) },
})

test("the body prefers the text/plain part of a multipart mail", () => {
  const payload = {
    mimeType: "multipart/alternative",
    parts: [part("text/plain", "สวัสดีค่ะ\n\nรบกวนส่งใบเสนอราคา"), part("text/html", "<p>html copy</p>")],
  }
  expect(messageBody(payload)).toBe("สวัสดีค่ะ รบกวนส่งใบเสนอราคา")
})

test("the body falls back to the text of the html part without tags, styles or scripts", () => {
  const html = "<html><style>p{color:red}</style><script>alert(1)</script><p>Hi&nbsp;Ann,</p><div>Lunch &amp; talk?</div></html>"
  const payload = { mimeType: "multipart/related", parts: [{ mimeType: "multipart/alternative", parts: [part("text/html", html)] }] }
  expect(messageBody(payload)).toBe("Hi Ann, Lunch & talk?")
})

test("attachments are not read as the body", () => {
  const payload = {
    mimeType: "multipart/mixed",
    parts: [part("text/plain", "see attached"), part("text/plain", "attachment text", "notes.txt")],
  }
  expect(messageBody(payload)).toBe("see attached")
})

test("a single-part mail is read from its own body", () => {
  expect(messageBody(part("text/plain", "just text"))).toBe("just text")
})

test("the body is capped before it goes to the AI", () => {
  const body = messageBody(part("text/plain", "ก".repeat(BODY_MAX_CHARS + 50)))
  expect(Array.from(body)).toHaveLength(BODY_MAX_CHARS)
})

test("a hostile html body of unclosed tags and hidden elements is read in bounded time", () => {
  const hostile = ["<".repeat(500_000), "<style>".repeat(100_000), "<script".repeat(100_000), "<head>x".repeat(100_000)]
  hostile.forEach((html) => {
    const started = performance.now()
    const body = messageBody(part("text/html", html))
    expect(performance.now() - started).toBeLessThan(200)
    expect(Array.from(body).length).toBeLessThanOrEqual(BODY_MAX_CHARS)
  })
})

test("a hostile text/plain body is read in bounded time", () => {
  const started = performance.now()
  const body = messageBody(part("text/plain", " \n".repeat(2_000_000) + "end"))
  expect(performance.now() - started).toBeLessThan(200)
  expect(body).toBe("")
})

test("an unclosed hidden element hides the rest of the html", () => {
  expect(messageBody(part("text/html", "<p>Hello</p><style>p{color:red}"))).toBe("Hello")
})

test("a numeric entity outside unicode does not break the body", () => {
  expect(messageBody(part("text/html", "<p>A&#99999999;B &#x41;</p>"))).toBe("A B A")
})

test("broken numeric entities never break the body", () => {
  expect(messageBody(part("text/html", "<p>A&#abc;B &#xZZ;C &#;D &#55296;E &#x1F600;</p>"))).toBe("A&#abc;B &#xZZ;C &#;D E 😀")
})

test("a hidden element after letters that change length in lower case still keeps the visible text", () => {
  const html = "İ".repeat(1000) + "<style>hidden</style>visible text here"
  expect(messageBody(part("text/html", html))).toBe("İ".repeat(1000) + " visible text here")
})

test("a mail with no text gives an empty body", () => {
  expect(messageBody(undefined)).toBe("")
  expect(messageBody({ mimeType: "image/png", filename: "a.png", body: { attachmentId: "x" } })).toBe("")
})
