import { expect, test } from "vitest"
import { parseListUnsubscribe } from "@/unsubscribe/headers"

const ONE_CLICK = "List-Unsubscribe=One-Click"

test("an https URL with the RFC 8058 post header is one-click", () => {
  expect(parseListUnsubscribe("<mailto:u@lists.example.com>, <https://lists.example.com/u/1>", ONE_CLICK)).toEqual({
    way: "one-click",
    url: "https://lists.example.com/u/1",
  })
})

test("an https URL without the post header has to be opened by hand", () => {
  expect(parseListUnsubscribe("<https://lists.example.com/prefs>", "")).toEqual({
    way: "link",
    url: "https://lists.example.com/prefs",
  })
})

test("a mailto-only header asks for an unsubscribe mail", () => {
  expect(parseListUnsubscribe("<mailto:leave@lists.example.com?subject=unsubscribe>", ONE_CLICK)).toEqual({
    way: "mail",
    url: "mailto:leave@lists.example.com?subject=unsubscribe",
  })
})

test("folded whitespace inside a URI is ignored and several values are read", () => {
  const header = "<https://lists.example.com/\r\n  u/2>,\r\n <mailto:u@lists.example.com>"
  expect(parseListUnsubscribe(header, ` ${ONE_CLICK} `)).toEqual({
    way: "one-click",
    url: "https://lists.example.com/u/2",
  })
})

test("plain http and missing headers give no way to unsubscribe", () => {
  expect(parseListUnsubscribe("<http://lists.example.com/u/3>", ONE_CLICK)).toEqual({ way: "none" })
  expect(parseListUnsubscribe("", "")).toEqual({ way: "none" })
  expect(parseListUnsubscribe("https://lists.example.com/no-brackets", ONE_CLICK)).toEqual({ way: "none" })
})
