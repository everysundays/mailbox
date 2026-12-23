import { execFile } from "node:child_process"
import path from "node:path"
import { promisify } from "node:util"
import { chromium } from "playwright-core"
import type { Browser, Page } from "playwright-core"
import { afterAll, afterEach, beforeAll, expect, test, vi } from "vitest"
import { BASE_PATH } from "@/base-path"
import { DOUBLE_TAP_MS } from "@/config"
import { accountIdFor, saveAccountFile } from "@/gmail/tokens"
import { FAKE_ADDRESS, FakeGmail, fakeMessage } from "../gmail/fake-gmail"
import { startServer } from "../web/served-files"
import { launchdEnv, makeAppFolder } from "./app-folder"
import { serveGmail } from "./gmail-server"

const run = promisify(execFile)
const MS_PER_MINUTE = 60_000
const PHONE = { width: 390, height: 844 }
const SMALL_PHONE = { width: 360, height: 640 }
const FINGER = 44
const MONTHS_AHEAD = 14
const SHEET_OPENING_MS = 800
const ACTIONS = ["ลบ", "archive", "ตอบกลับ", "ไปดู", "ลด priority", "snooze"]
const NAMES = ["Ann", "Ben", "Cat"]

const gmail = new FakeGmail(
  NAMES.map((name, index) =>
    fakeMessage(name, {
      internalDate: String(Date.now() - (index + 1) * MS_PER_MINUTE),
      headers: [
        { name: "From", value: `${name} <${name.toLowerCase()}@example.test>` },
        { name: "Subject", value: `ถาม ${name}` },
      ],
    })
  )
)
NAMES.forEach((name) => gmail.bodies.set(name, `ขอคำตอบหน่อยครับ kind-is-คน summary-is-สรุป-${name}`))

const folder = makeAppFolder({
  GOOGLE_CLIENT_ID: "fake-id",
  GOOGLE_CLIENT_SECRET: "fake-secret",
  GOOGLE_REDIRECT_URI: "http://127.0.0.1/callback",
  MAILBOX_SOURCE: "gmail",
})

let fake: Awaited<ReturnType<typeof serveGmail>>
let web: Awaited<ReturnType<typeof startServer>>
let browser: Browser
let page: Page

const openPage = () => page.goto(`http://127.0.0.1:${web.port}${BASE_PATH}/`, { waitUntil: "networkidle" })
const names = () => page.getByTestId("from").allTextContents()
const actions = () => page.getByTestId("mail-actions")
const waitOutDoubleTap = () => page.waitForTimeout(DOUBLE_TAP_MS)
const press = async (name: string) => {
  await waitOutDoubleTap()
  await actions().getByRole("button", { name }).click()
}
const openMail = (name: string) => page.getByRole("button", { name }).click()
const labels = (id: string) => gmail.messages.get(id)?.labelIds

beforeAll(async () => {
  fake = await serveGmail(gmail)
  saveAccountFile(path.join(folder.root, "accounts"), {
    accountId: accountIdFor(FAKE_ADDRESS),
    emailAddress: FAKE_ADDRESS,
    tokens: { access_token: "fake-access" },
  })
  await run("npm", ["run", "sync:once"], { cwd: folder.root, env: launchdEnv(folder.home, fake.port) })
  web = await startServer("npm", () => ["start"], { ...launchdEnv(folder.home, fake.port), HOST: "127.0.0.1" }, folder.root)
  browser = await chromium.launch({ channel: "chrome" })
  page = await browser.newPage({ viewport: PHONE })
}, 100_000)

afterEach(() => page.setViewportSize(PHONE))

afterAll(async () => {
  await browser.close()
  web.stop()
  fake.stop()
  folder.remove()
})

test.each([PHONE, SMALL_PHONE])("one mail is open with six buttons in one row, each big enough for a finger, at $width", async (size) => {
  await page.setViewportSize(size)
  await openPage()
  expect(await names()).toEqual(NAMES)
  expect(await actions().count()).toBe(1)
  expect(await actions().locator("> *").allTextContents()).toEqual(ACTIONS)
  const boxes = await Promise.all((await actions().locator("> *").all()).map((action) => action.boundingBox()))
  expect(new Set(boxes.map((box) => box?.y)).size).toBe(1)
  boxes.forEach((box) => expect(Math.min(box?.width ?? 0, box?.height ?? 0)).toBeGreaterThanOrEqual(FINGER))
  const spilling = await actions()
    .locator("> *")
    .evaluateAll((all) => all.filter((one) => one.scrollWidth > one.clientWidth).map((one) => one.textContent))
  expect(spilling).toEqual([])
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(size.width)
}, 60_000)

test("a mail trashed on the page is in the Gmail trash, and ย้อน puts it in the Inbox and on the page again", async () => {
  await openPage()
  await openMail("Ben")
  await press("ลบ")
  await page.getByRole("button", { name: "ย้อน" }).waitFor()
  expect(labels("Ben")).toEqual(["TRASH"])
  await openPage()
  expect(await names()).toEqual(["Ann", "Cat"])
  await openMail("Cat")
  await waitOutDoubleTap()
  await actions().getByRole("button", { name: "ลบ" }).dblclick()
  const undo = page.getByRole("button", { name: "ย้อน" })
  await undo.waitFor()
  await waitOutDoubleTap()
  await undo.click()
  expect(labels("Ann")).toEqual(["INBOX"])
  await vi.waitFor(() => expect(labels("Cat")).toEqual(["INBOX"]))
  await vi.waitFor(async () => expect(await names()).toEqual(["Ann", "Cat"]))
  await openPage()
  expect(await names()).toEqual(["Ann", "Cat"])
}, 60_000)

test("an archived mail is out of the Inbox and not in the trash, also when the page is opened again, until ย้อน", async () => {
  await openPage()
  await press("archive")
  const undo = page.getByRole("button", { name: "ย้อน" })
  await undo.waitFor()
  expect(labels("Ann")).toEqual([])
  const other = await browser.newPage({ viewport: PHONE })
  await other.goto(page.url(), { waitUntil: "networkidle" })
  expect(await other.getByTestId("from").allTextContents()).toEqual(["Cat"])
  await other.close()
  await waitOutDoubleTap()
  await undo.click()
  await vi.waitFor(() => expect(labels("Ann")).toEqual(["INBOX"]))
  await vi.waitFor(async () => expect(await names()).toEqual(["Ann", "Cat"]))
}, 60_000)

test("a lowered priority is remembered when the page is opened again", async () => {
  await openPage()
  const saved = page.waitForResponse((response) => response.request().method() === "POST")
  await press("ลด priority")
  await saved
  await openPage()
  expect(await names()).toEqual(["Cat", "Ann"])
  await page.getByRole("heading", { name: "priority ต่ำ 1" }).waitFor()
  await openMail("Ann")
  const raise = actions().getByRole("button", { name: "เลื่อน priority ขึ้น" })
  for (const size of [PHONE, SMALL_PHONE]) {
    await page.setViewportSize(size)
    expect(await raise.evaluate((one) => [one.scrollWidth <= one.clientWidth, one.scrollHeight <= one.clientHeight])).toEqual([true, true])
  }
}, 60_000)

test("the draft is above the field, can be written again, and is sent once even when pressed twice", async () => {
  await openPage()
  await press("ตอบกลับ")
  const field = page.getByRole("textbox")
  await field.fill("ได้")
  const draft = page.getByTestId("draft")
  await vi.waitFor(async () => expect(await draft.textContent()).toBe("ได้ครับ"), { timeout: 10_000 })
  const tooltip = await page.getByTestId("draft-tooltip").boundingBox()
  const typed = await field.boundingBox()
  expect((tooltip?.y ?? 0) + (tooltip?.height ?? 0)).toBeLessThanOrEqual(typed?.y ?? 0)
  expect(tooltip?.y).toBeGreaterThanOrEqual(0)
  await page.getByRole("button", { name: "เขียนใหม่" }).click()
  await vi.waitFor(async () => expect(await draft.textContent()).toBe("ยินดีครับ"), { timeout: 10_000 })
  await page.getByRole("button", { name: "ส่ง", exact: true }).dblclick()
  await vi.waitFor(async () => expect(await names()).toEqual(["Ann"]))
  expect(gmail.sent).toHaveLength(1)
  expect(gmail.sent[0].threadId).toBe("thread-Cat")
}, 60_000)

test("the month buttons stay under the finger, so pressing on in the same place never picks a day", async () => {
  await openPage()
  const before = await names()
  await press("snooze")
  const sheet = page.getByRole("dialog")
  const next = sheet.getByRole("button", { name: "ไปเดือนถัดไป" })
  const previous = sheet.getByRole("button", { name: "ไปเดือนก่อนหน้า" })
  await page.waitForTimeout(SHEET_OPENING_MS)
  const places = await Promise.all([next.boundingBox(), previous.boundingBox()])
  const rows = new Set<number>()
  for (const place of places) {
    for (let month = 0; month < MONTHS_AHEAD; month++) {
      await page.mouse.click(place!.x + place!.width / 2, place!.y + place!.height / 2)
      rows.add(await sheet.locator("tbody tr").filter({ has: page.locator("button") }).count())
      expect(await Promise.all([next.boundingBox(), previous.boundingBox()])).toEqual(places)
    }
  }
  expect([...rows]).toEqual(expect.arrayContaining([5, 6]))
  await sheet.getByRole("button", { name: "ยกเลิก" }).click()
  await sheet.waitFor({ state: "detached" })
  expect(await names()).toEqual(before)
}, 60_000)
