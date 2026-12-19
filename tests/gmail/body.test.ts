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

test("a mail with no text gives an empty body", () => {
  expect(messageBody(undefined)).toBe("")
  expect(messageBody({ mimeType: "image/png", filename: "a.png", body: { attachmentId: "x" } })).toBe("")
})
