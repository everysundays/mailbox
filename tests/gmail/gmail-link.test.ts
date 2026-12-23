import { expect, test } from "vitest"
import { createFixtureSource } from "@/mail/fixtures"
import { gmailSearchUrl, gmailThreadUrl, gmailUrlForDevice } from "@/mail/gmail-link"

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

const ANDROID_PHONE = "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 Chrome/143.0.0.0 Mobile Safari/537.36"
const MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/143.0.0.0 Safari/537.36"

function readIntent(link: string) {
  const marker = link.lastIndexOf("#Intent;")
  const extras = link.slice(marker + "#Intent;".length).split(";")
  return {
    address: link.slice(0, marker),
    fields: Object.fromEntries(extras.filter((extra) => extra.includes("=")).map((extra) => extra.split("="))),
    end: extras.at(-1),
  }
}

test("on android a mail opens in chrome on that mail and falls back to the same web page", () => {
  const link = gmailUrlForDevice(gmailThreadUrl("someone@example.test", "18c0ffee"), ANDROID_PHONE)
  const { address, fields, end } = readIntent(link)
  expect(address).toBe("intent://mail.google.com/mail/?authuser=someone%40example.test#cv/All%20Mail/18c0ffee")
  expect(fields.scheme).toBe("https")
  expect(fields.package).toBe("com.android.chrome")
  expect(decodeURIComponent(fields["S.browser_fallback_url"])).toBe(
    "https://mail.google.com/mail/?authuser=someone%40example.test#cv/All%20Mail/18c0ffee"
  )
  expect(end).toBe("end")
  expect(new URL(link).href).toBe(link)
})

test("on android a search opens in chrome on the results, whatever was typed", () => {
  const { address, fields } = readIntent(gmailUrlForDevice(gmailSearchUrl(" a;b#Intent;end #all/ "), ANDROID_PHONE))
  const results = "mail.google.com/mail/#tl/search/a%3Bb%23Intent%3Bend%20%23all%2F"
  expect(address).toBe(`intent://${results}`)
  expect(decodeURIComponent(fields["S.browser_fallback_url"])).toBe(`https://${results}`)
})

test("on a computer the links stay as they are", () => {
  const thread = gmailThreadUrl("someone@example.test", "18c0ffee")
  expect(gmailUrlForDevice(thread, MAC)).toBe(thread)
  expect(gmailUrlForDevice(gmailSearchUrl("ร้าน"), MAC)).toBe(
    `https://mail.google.com/mail/#search/${encodeURIComponent("ร้าน")}`
  )
})
