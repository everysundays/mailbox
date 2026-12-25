import { renderToString } from "react-dom/server"
import { afterEach, expect, test, vi } from "vitest"
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import { FinanceScreen } from "@/finance/finance-screen"
import { HomeScreen } from "@/home/home-screen"
import { exampleComposer } from "@/mail/compose"
import { createFixtureSource } from "@/mail/fixtures"
import { GmailAnchor } from "@/mail/gmail-anchor"
import { loadHome } from "@/mail/index"

const ANDROID_PHONE = "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 Chrome/143.0.0.0 Mobile Safari/537.36"
const OPENS_ON_THE_MAIL = /^https:\/\/mail\.google\.com\/mail\/\?authuser=[^#]+#cv\/All%20Mail\/[^#]+$/
const WEB_LINK = "https://mail.google.com/mail/?authuser=someone%40example.test#all/18c0ffee"

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

const onAndroid = () => vi.spyOn(navigator, "userAgent", "get").mockReturnValue(ANDROID_PHONE)

const pageInBrowser = (link: HTMLElement) =>
  decodeURIComponent(link.getAttribute("href")!.match(/^intent:.*;S\.browser_fallback_url=([^;]+);end$/)![1])

const seeLinks = () => screen.getAllByRole("link", { name: /^(ไปดู|ดูใน Gmail)$/ })

function expectMailLinks(links: Array<HTMLElement>, count: number) {
  expect(links).toHaveLength(count)
  links.forEach((link) => {
    expect(pageInBrowser(link)).toMatch(OPENS_ON_THE_MAIL)
    expect(link.getAttribute("target")).toBe("_blank")
    expect(link.getAttribute("rel")).toBe("noreferrer")
  })
}

test("on android the open mail and new senders open their mail in the browser", async () => {
  onAndroid()
  const source = createFixtureSource("normal")
  render(<HomeScreen data={await loadHome(source)} day="พฤ. 17 ธ.ค." source={source} composer={exampleComposer} />)
  expectMailLinks(seeLinks(), 1)
  fireEvent.click(screen.getByRole("button", { name: /^LinkedIn/ }))
  const mails = await screen.findAllByTestId("sender-mail")
  expectMailLinks(mails.map((mail) => within(mail).getByRole("link")), 3)
})

test("on android finance documents open their mail and the search line opens the results", async () => {
  onAndroid()
  const source = createFixtureSource()
  render(<FinanceScreen actions={[]} docs={await source.financeDocuments({})} source={source} />)
  fireEvent.change(screen.getByPlaceholderText("ค้นร้าน ผู้ส่ง หรือจำนวนเงิน"), { target: { value: "ร้านกาแฟ" } })
  const search = await screen.findByRole("link", { name: "ไม่พบที่หา? ค้นใน Gmail ด้วยคำเดิม" })
  expect(pageInBrowser(search)).toBe(`https://mail.google.com/mail/#tl/search/${encodeURIComponent("ร้านกาแฟ")}`)
  expectMailLinks(seeLinks(), screen.getAllByTestId("finance-document").length)
})

test("the server and a computer give the plain web link", () => {
  expect(renderToString(<GmailAnchor href={WEB_LINK}>x</GmailAnchor>)).toContain(`href="${WEB_LINK}"`)
  render(<GmailAnchor href={WEB_LINK}>x</GmailAnchor>)
  expect(screen.getByRole("link").getAttribute("href")).toBe(WEB_LINK)
})
