import { expect, test } from "vitest"
import { shortenAsk } from "@/mail/text"
import { formatDay } from "@/home/format"
import { ASK_MAX_CHARS } from "@/config"

test("short asks stay as they are", () => {
  expect(shortenAsk("ขอใบเสนอราคา")).toBe("ขอใบเสนอราคา")
})

test("asks longer than 60 chars are cut to 60 with an ellipsis", () => {
  const long = "ก".repeat(ASK_MAX_CHARS + 10)
  const short = shortenAsk(long)
  expect(Array.from(short)).toHaveLength(ASK_MAX_CHARS)
  expect(short.endsWith("…")).toBe(true)
})

test("an ask of exactly 60 chars is not cut", () => {
  const exact = "a".repeat(ASK_MAX_CHARS)
  expect(shortenAsk(exact)).toBe(exact)
})

test("line breaks are folded into one line", () => {
  expect(shortenAsk("บรรทัดหนึ่ง\nบรรทัดสอง")).toBe("บรรทัดหนึ่ง บรรทัดสอง")
})

test("the header day reads like the design", () => {
  expect(formatDay(new Date("2026-12-17T05:00:00Z"))).toBe("พฤ. 17 ธ.ค.")
})
