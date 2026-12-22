import { expect, test } from "vitest"
import { createFixtureSource } from "@/mail/fixtures"
import { gmailThreadUrl } from "@/mail/gmail-link"

test("a gmail thread link selects the account by its address", () => {
  expect(gmailThreadUrl("someone@example.test", "18c0ffee")).toBe(
    "https://mail.google.com/mail/?authuser=someone%40example.test#all/18c0ffee"
  )
})

test("an account address with characters that need encoding stays one parameter", () => {
  expect(gmailThreadUrl("me+shop&x=1@example.test", "abc")).toBe(
    "https://mail.google.com/mail/?authuser=me%2Bshop%26x%3D1%40example.test#all/abc"
  )
})

test("fixture person cards and finance documents link to gmail with their own account", async () => {
  const source = createFixtureSource()
  const links = [...(await source.peopleMails()), ...(await source.financeDocuments({}))]
  expect(links.length).toBeGreaterThan(0)
  links.forEach(({ account, gmailUrl }) =>
    expect(new URL(gmailUrl).searchParams.get("authuser")).toBe(account)
  )
})
