import { execFile } from "node:child_process"
import path from "node:path"
import { promisify } from "node:util"
import { chromium } from "playwright-core"
import type { Browser, Page } from "playwright-core"
import { afterAll, afterEach, beforeAll, expect, test, vi } from "vitest"
import { BASE_PATH } from "@/base-path"
import { senderRules } from "@/gmail/store"
import { accountIdFor, saveAccountFile } from "@/gmail/tokens"
import { FAKE_ADDRESS, FakeGmail, fakeMessage } from "../gmail/fake-gmail"
import { startServer } from "../web/served-files"
import { launchdEnv, makeAppFolder } from "./app-folder"
import { serveGmail } from "./gmail-server"

const run = promisify(execFile)
const MS_PER_MINUTE = 60_000
const MINUTES_PER_DAY = 1_440
const FINGER = 44
const PHONE = { width: 390, height: 844 }
const SMALL_PHONE = { width: 360, height: 640 }
const UNSUBSCRIBE_HOST = "https://stop.letters.example.test/unsubscribe"
const senderId = (name: string) => `${name.toLowerCase()}@letters.example.test`

const gmail = new FakeGmail()
const folder = makeAppFolder({
  GOOGLE_CLIENT_ID: "fake-id",
  GOOGLE_CLIENT_SECRET: "fake-secret",
  GOOGLE_REDIRECT_URI: "http://127.0.0.1/callback",
  MAILBOX_SOURCE: "gmail",
})
const dataDir = path.join(folder.root, "data")

let fake: Awaited<ReturnType<typeof serveGmail>>
let web: Awaited<ReturnType<typeof startServer>>
let browser: Browser
let page: Page

function receive(name: string, id: string, kind: string, minutesAgo: number, labelIds = ["INBOX"]) {
  gmail.messages.set(
    id,
    fakeMessage(id, {
      internalDate: String(Date.now() - minutesAgo * MS_PER_MINUTE),
      labelIds,
      headers: [
        { name: "From", value: `${name} <${senderId(name)}>` },
        { name: "Subject", value: `Subject ${id}` },
        { name: "List-Unsubscribe", value: `<${UNSUBSCRIBE_HOST}/${name === "Refuser" ? "refused" : id}>` },
        { name: "List-Unsubscribe-Post", value: "List-Unsubscribe=One-Click" },
      ],
    })
  )
  gmail.bodies.set(id, `kind-is-${kind} summary-is-สรุป-${id}`)
}

async function round() {
  await run("npm", ["run", "sync:once"], { cwd: folder.root, env: launchdEnv(folder.home, fake.port) })
}

const trashed = () => [...gmail.messages.values()].filter(({ labelIds }) => labelIds.includes("TRASH")).map(({ id }) => id)
const sender = (name: string) => page.getByRole("button", { name: `${name} ·` })
const openPage = () => page.goto(`http://127.0.0.1:${web.port}${BASE_PATH}/`, { waitUntil: "networkidle" })
const heading = (left: number) => page.getByRole("heading", { name: `ผู้ส่งใหม่ ${left}` }).waitFor()

async function choose(name: string, choice: string) {
  await sender(name).click()
  await page.getByTestId("sender-mail").first().waitFor()
  await page.getByRole("button", { name: choice, exact: true }).click()
  await sender(name).waitFor({ state: "detached" })
}

beforeAll(async () => {
  fake = await serveGmail(gmail)
  saveAccountFile(path.join(folder.root, "accounts"), {
    accountId: accountIdFor(FAKE_ADDRESS),
    emailAddress: FAKE_ADDRESS,
    tokens: { access_token: "fake-access" },
  })
  receive("Somchai", "letter", "จดหมายข่าว", 50)
  receive("Weekly", "weekly", "จดหมายข่าว", 40)
  receive("Shop", "sale-old", "โฆษณา", 30)
  receive("Shop", "sale-new", "โฆษณา", 5)
  receive("Shop", "sale-last-year", "โฆษณา", 400 * MINUTES_PER_DAY)
  receive("Shop", "sale-archived", "โฆษณา", 60 * MINUTES_PER_DAY, [])
  receive("Shop", "receipt", "ใบเสร็จ", 20)
  receive("Refuser", "advert", "โฆษณา", 10)
  await round()
  const env = { ...launchdEnv(folder.home, fake.port), HOST: "127.0.0.1" }
  web = await startServer("npm", () => ["start"], env, folder.root)
  browser = await chromium.launch({ channel: "chrome" })
  page = await browser.newPage({ viewport: PHONE })
}, 90_000)

afterEach(() => page.setViewportSize(PHONE))

afterAll(async () => {
  await browser.close()
  web.stop()
  fake.stop()
  folder.remove()
})

test("pressing a sender's name opens its mails, newest first, over the choices", async () => {
  await openPage()
  await heading(4)
  await sender("Shop").click()
  const mails = page.getByTestId("sender-mail")
  await mails.first().waitFor()
  expect(await mails.locator("a > span:nth-child(2)").allTextContents()).toEqual([
    "สรุป-sale-new",
    "สรุป-receipt",
    "สรุป-sale-old",
    "Subject sale-archived",
    "Subject sale-last-year",
  ])
  await sender("Shop").click()
  await mails.first().waitFor({ state: "detached" })
}, 30_000)

test.each([PHONE, SMALL_PHONE])("the open mail has three buttons in one row, each big enough for a finger, at $width", async (size) => {
  await page.setViewportSize(size)
  await openPage()
  await sender("Shop").click()
  const actions = page.getByTestId("sender-actions").locator("> *")
  await actions.first().waitFor()
  expect(await actions.allTextContents()).toEqual(["ลบทั้งหมด", "unsub", "เลื่อน priority ขึ้น"])
  const boxes = await Promise.all((await actions.all()).map((action) => action.boundingBox()))
  expect(new Set(boxes.map((box) => box?.y)).size).toBe(1)
  boxes.forEach((box) => expect(Math.min(box?.width ?? 0, box?.height ?? 0)).toBeGreaterThanOrEqual(FINGER))
  const spilling = await actions.evaluateAll((all) => all.filter((one) => one.scrollWidth > one.clientWidth).length)
  expect(spilling).toBe(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(size.width)
}, 30_000)

test("ลบทั้งหมด trashes old and archived adverts too, keeps the receipt, and ย้อน puts each mail back where it was", async () => {
  await openPage()
  await sender("Shop").click()
  await page.getByRole("button", { name: "ลบทั้งหมด" }).click()
  const note = page.getByRole("status")
  await note.waitFor()
  expect(await note.textContent()).toContain("ลบเมลของ Shop แล้ว 4 ฉบับ")
  expect(await note.textContent()).toContain("1 ฉบับ ไม่ได้ลบ")
  expect(trashed().sort()).toEqual(["sale-archived", "sale-last-year", "sale-new", "sale-old"])
  expect(fake.unsubscribed).toEqual([])
  await vi.waitFor(async () => expect(await sender("Shop").textContent()).toContain("1 ฉบับ"))
  await page.waitForTimeout(700)
  await page.getByRole("button", { name: "ย้อน" }).click()
  await vi.waitFor(async () => expect(await sender("Shop").textContent()).toContain("5 ฉบับ"))
  expect(trashed()).toEqual([])
  expect(gmail.messages.get("sale-new")?.labelIds).toEqual(["INBOX"])
  expect(gmail.messages.get("sale-archived")?.labelIds).toEqual([])
  expect([...senderRules(dataDir)]).toEqual([])
}, 30_000)

test("priority takes the sender off the list and puts its mail on a card", async () => {
  await choose("Somchai", "เลื่อน priority ขึ้น")
  await heading(3)
  const card = page.getByTestId("person-card")
  await card.waitFor()
  expect(await card.textContent()).toContain("สรุป-letter")
}, 30_000)

test("a raised sender still has the button to release it on a page opened later, and released it is a new sender again", async () => {
  await openPage()
  const release = page.getByRole("button", { name: "ปลด priority" })
  await release.click()
  await heading(4)
  expect(await page.getByTestId("person-card").count()).toBe(0)
  await openPage()
  await heading(4)
  await choose("Somchai", "เลื่อน priority ขึ้น")
  await release.waitFor()
}, 30_000)

test("unsub unsubscribes, trashes the adverts, old and archived ones too, keeps the receipt and takes the sender off the list", async () => {
  await choose("Shop", "unsub")
  await heading(2)
  expect(fake.unsubscribed).toEqual([{ path: "/unsubscribe/sale-new", body: "List-Unsubscribe=One-Click" }])
  await vi.waitFor(() => expect(trashed()).toEqual(["sale-old", "sale-new", "sale-last-year", "sale-archived"]), 10_000)
  expect(await page.getByRole("status").textContent()).toBe(
    "ยกเลิกการรับ Shop แล้วเมลที่กันไว้หรือยังไม่ได้อ่าน 1 ฉบับ ไม่ได้ลบ"
  )
}, 30_000)

test("a refused unsubscribe is shown on the page", async () => {
  await choose("Refuser", "unsub")
  const note = await page.getByRole("status").textContent()
  expect(note).toContain("ยกเลิกการรับ Refuser ไม่สำเร็จ")
  expect(note).toContain("ผู้ส่งตอบว่าไม่สำเร็จ")
  expect(await page.getByTestId("new-sender").count()).toBe(1)
}, 30_000)

test("the choices are remembered when the page opens again and for mail that comes after the next round", async () => {
  receive("Somchai", "letter-next", "จดหมายข่าว", 1)
  receive("Weekly", "weekly-next", "จดหมายข่าว", 1)
  receive("Shop", "sale-next", "โฆษณา", 1)
  gmail.history = [{ historyId: "101", changedIds: ["letter-next", "weekly-next", "sale-next"], deletedIds: [] }]
  await round()
  await openPage()
  await page.getByText("สรุป-letter-next").waitFor()
  expect(await page.getByTestId("person-card").count()).toBe(2)
  expect(await sender("Weekly").textContent()).toContain("2 ฉบับ")
  expect(await page.getByTestId("new-sender").count()).toBe(1)
  expect(trashed().sort()).toEqual([
    "advert",
    "sale-archived",
    "sale-last-year",
    "sale-new",
    "sale-next",
    "sale-old",
  ])
  expect(Object.fromEntries(senderRules(dataDir))).toEqual({
    [senderId("Somchai")]: "person",
    [senderId("Shop")]: "drop",
    [senderId("Refuser")]: "drop",
  })
}, 60_000)
