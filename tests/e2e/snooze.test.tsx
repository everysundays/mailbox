import { execFile } from "node:child_process"
import path from "node:path"
import { promisify } from "node:util"
import { afterAll, beforeAll, expect, test } from "vitest"
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import { BASE_PATH } from "@/base-path"
import { DOUBLE_TAP_MS } from "@/config"
import { accountIdFor, saveAccountFile } from "@/gmail/tokens"
import { HomeScreen } from "@/home/home-screen"
import { exampleComposer } from "@/mail/compose"
import { createFixtureSource } from "@/mail/fixtures"
import { loadHome } from "@/mail/index"
import { FAKE_ADDRESS, FakeGmail, fakeMessage } from "../gmail/fake-gmail"
import { getRaw, startServer } from "../web/served-files"
import { callApp } from "./app-call"
import { launchdEnv, makeAppFolder } from "./app-folder"
import { serveGmail } from "./gmail-server"

const run = promisify(execFile)
const AHEAD_CLOCK = path.join(import.meta.dirname, "ahead-clock.ts")
const DAY_MS = 24 * 60 * 60_000
const THAI_OFFSET_MS = 7 * 60 * 60_000
const DAYS_AWAY = 10
const MAIL_ID = "quote"
const SUMMARY = "ขอใบเสนอราคา"

const gmail = new FakeGmail([
  fakeMessage(MAIL_ID, {
    internalDate: String(Date.now() - 5 * DAY_MS),
    headers: [
      { name: "From", value: "Friend <friend@example.test>" },
      { name: "Subject", value: "Quote" },
    ],
  }),
])
gmail.bodies.set(MAIL_ID, `kind-is-คน summary-is-${SUMMARY}`)

const folder = makeAppFolder({
  GOOGLE_CLIENT_ID: "fake-id",
  GOOGLE_CLIENT_SECRET: "fake-secret",
  GOOGLE_REDIRECT_URI: "http://127.0.0.1/callback",
  MAILBOX_SOURCE: "gmail",
})

let fake: Awaited<ReturnType<typeof serveGmail>>
let web: Awaited<ReturnType<typeof startServer>> | undefined

function thaiMidnight(daysFromNow: number) {
  const thaiNow = Date.now() + THAI_OFFSET_MS
  return thaiNow - (thaiNow % DAY_MS) - THAI_OFFSET_MS + daysFromNow * DAY_MS
}

function envAt(time: number) {
  const env = launchdEnv(folder.home, fake.port)
  return {
    ...env,
    NODE_OPTIONS: `${env.NODE_OPTIONS} --import=${AHEAD_CLOCK}`,
    FAKE_CLOCK_AHEAD_MS: String(time - Date.now()),
    HOST: "127.0.0.1",
  }
}

async function round(time: number) {
  await run("npm", ["run", "sync:once"], { cwd: folder.root, env: envAt(time) })
}

async function openAppAt(time: number) {
  web?.stop()
  web = await startServer("npm", () => ["start"], envAt(time), folder.root)
  return mailPage()
}

async function mailPage() {
  const page = await getRaw(web?.port ?? 0, `${BASE_PATH}/`)
  expect(page.status).toBe(200)
  return page.body
}

async function pressLaterAndPick(returnTime: number) {
  const { port } = web!
  const example = createFixtureSource("normal")
  const saved: Array<Promise<void>> = []
  const source = {
    ...example,
    snooze: (mailId: string, returnDay: string) => {
      const saving = callApp(port, "snoozeFn", { mailId, returnDay })
      saved.push(saving)
      return saving
    },
  }
  const data = await loadHome(source)
  const people = [{ ...data.people[0], id: MAIL_ID }]
  render(<HomeScreen data={{ ...data, people }} day="" source={source} composer={exampleComposer} />)
  await new Promise((resolve) => setTimeout(resolve, DOUBLE_TAP_MS))
  fireEvent.click(screen.getByRole("button", { name: "snooze" }))
  const sheet = await screen.findByRole("dialog")
  const wanted = new Date(returnTime + THAI_OFFSET_MS)
  const month = new Intl.DateTimeFormat("th-TH", { month: "long", year: "numeric", timeZone: "UTC" }).format(wanted)
  if (!within(sheet).queryByText(month)) fireEvent.click(within(sheet).getByRole("button", { name: "ไปเดือนถัดไป" }))
  expect(within(sheet).getByText(month)).toBeTruthy()
  fireEvent.click(within(sheet).getByText(String(wanted.getUTCDate())))
  expect(screen.queryAllByTestId("person-card")).toHaveLength(0)
  expect(saved).toHaveLength(1)
  await saved[0]
}

beforeAll(async () => {
  fake = await serveGmail(gmail)
  saveAccountFile(path.join(folder.root, "accounts"), {
    accountId: accountIdFor(FAKE_ADDRESS),
    emailAddress: FAKE_ADDRESS,
    tokens: { access_token: "fake-access" },
  })
})

afterAll(() => {
  cleanup()
  web?.stop()
  fake.stop()
  folder.remove()
})

test("a mail put off in the calendar is away from the built app until the chosen day begins in Thailand", async () => {
  const returnTime = thaiMidnight(DAYS_AWAY)
  await round(Date.now())
  expect(await openAppAt(Date.now())).toContain(SUMMARY)

  await pressLaterAndPick(returnTime)
  expect(await mailPage()).not.toContain(SUMMARY)
  expect(await openAppAt(Date.now())).not.toContain(SUMMARY)

  await round(returnTime - 30 * 60_000)
  expect(await openAppAt(returnTime - 30 * 60_000)).not.toContain(SUMMARY)
  expect(await openAppAt(returnTime + 1000)).toContain(SUMMARY)
}, 100_000)
