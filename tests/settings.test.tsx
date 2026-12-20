import { afterEach, expect, test, vi } from "vitest"
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { createFixtureSource } from "@/mail/fixtures"
import type { Account, MailSource } from "@/mail/source"
import { SYNC_POLL_MS, SettingsScreen } from "@/settings/settings-screen"

afterEach(cleanup)

async function renderSettings(source: MailSource = createFixtureSource()) {
  render(<SettingsScreen initial={await source.accounts()} source={source} />)
  return source
}

function emptySource(): MailSource {
  return { ...createFixtureSource(), accounts: async () => [] }
}

test("lists every account with its sign and address only, and its row button", async () => {
  await renderSettings()
  expect(screen.getByRole("heading", { level: 1, name: "ตั้งค่า" })).toBeTruthy()
  expect(screen.getByRole("heading", { level: 2, name: "บัญชีเมล 8" })).toBeTruthy()
  expect(screen.getByRole("link", { name: "เพิ่มบัญชีเมล" }).getAttribute("href")).toBe("/mailbox/api/accounts/connect")
  const rows = screen.getAllByTestId("account-row")
  expect(rows).toHaveLength(8)
  const me = within(rows[0])
  expect(me.getByRole("img", { name: "ใช้อยู่" }).textContent).toBe("")
  expect(me.getByText("me@example.com")).toBeTruthy()
  expect(me.queryByText("ใช้อยู่")).toBeNull()
  expect(me.getByRole("button", { name: "เอาออก" })).toBeTruthy()
  const old = within(rows[2])
  expect(old.getByRole("img", { name: "เงียบ" }).textContent).toBe("")
  expect(old.queryByText("เงียบ")).toBeNull()
  const work = within(rows[7])
  expect(work.getByRole("img", { name: "หลุดล็อกอิน" }).textContent).toBe("!")
  expect(work.getByRole("img", { name: "หลุดล็อกอิน" }).className).toMatch(/\btext-destructive\b/)
  expect(work.queryByTestId("account-dot")).toBeNull()
  expect(work.getByText("work@example.com")).toBeTruthy()
  expect(work.queryByText("หลุดล็อกอิน")).toBeNull()
  expect(work.queryByText("ต้องล็อกอินใหม่")).toBeNull()
  expect(work.getByRole("link", { name: "ล็อกอิน" }).getAttribute("href")).toBe("https://accounts.example.com/login")
  expect(work.queryByRole("button", { name: "เอาออก" })).toBeNull()
})

test("each account dot takes its colour by account order and fades when quiet", async () => {
  await renderSettings()
  const dots = screen.getAllByTestId("account-dot").map((dot) => dot.className)
  expect(dots).toHaveLength(7)
  expect(dots[0]).toMatch(/\bbg-account-1\b/)
  expect(dots[1]).toMatch(/\bbg-account-2\b/)
  expect(dots[2]).toMatch(/\bbg-account-3\b/)
  expect(dots[3]).toMatch(/\bbg-account-4\b/)
  expect(dots[4]).toMatch(/\bbg-account-1\b/)
  expect(dots[0]).not.toMatch(/opacity/)
  expect(dots[1]).not.toMatch(/opacity/)
  dots.slice(2).forEach((dot) => expect(dot).toMatch(/\bopacity-45\b/))
})

test("the settings header is the navy band with white text", async () => {
  await renderSettings()
  const header = screen.getByRole("heading", { level: 1, name: "ตั้งค่า" }).closest("header")!
  expect(header.className).toMatch(/\bbg-bar\b/)
  expect(header.className).toMatch(/\btext-bar-foreground\b/)
})

test("every button and link on the page is at least 44px tall", async () => {
  await renderSettings()
  const controls = [...screen.getAllByRole("button"), ...screen.getAllByRole("link")]
  controls.forEach((control) => expect(control.className).toMatch(/\bh-11\b/))
})

test("asking to remove opens the bottom drawer and cancel keeps the account", async () => {
  const source = await renderSettings()
  const shop = screen.getAllByTestId("account-row")[3]
  fireEvent.click(within(shop).getByRole("button", { name: "เอาออก" }))
  const dialog = await screen.findByRole("dialog")
  expect(within(dialog).getByText("เอา shop@example.com ออกจาก mailbox?")).toBeTruthy()
  expect(within(dialog).getByText("mailbox จะเลิกดึงเมลบัญชีนี้ เมลใน Gmail ยังอยู่ครบ")).toBeTruthy()
  expect(within(dialog).getByRole("button", { name: "เอาออก" }).dataset.variant).toBe("destructive")
  fireEvent.click(within(dialog).getByRole("button", { name: "ยกเลิก" }))
  await waitFor(() => expect(screen.queryByText("เอา shop@example.com ออกจาก mailbox?")).toBeNull())
  expect(screen.getAllByTestId("account-row")).toHaveLength(8)
  expect((await source.accounts()).map((a) => a.address)).toContain("shop@example.com")
})

test("confirming remove takes the account off the list", async () => {
  const source = await renderSettings()
  const shop = screen.getAllByTestId("account-row")[3]
  fireEvent.click(within(shop).getByRole("button", { name: "เอาออก" }))
  const dialog = await screen.findByRole("dialog")
  fireEvent.click(within(dialog).getByRole("button", { name: "เอาออก" }))
  await waitFor(() => expect(screen.queryByText("เอา shop@example.com ออกจาก mailbox?")).toBeNull())
  expect(screen.getByText("บัญชีเมล 7")).toBeTruthy()
  expect(screen.getAllByTestId("account-row")).toHaveLength(7)
  expect(screen.queryByText("shop@example.com")).toBeNull()
  expect((await source.accounts()).map((a) => a.address)).not.toContain("shop@example.com")
})

test("the fixture source refuses an account id it does not have", async () => {
  const source = createFixtureSource()
  await expect(source.removeAccount("missing")).rejects.toThrow(/No connected account/)
  expect(await source.accounts()).toHaveLength(8)
})

test("with no account the page shows บัญชีเมล 0 and the add button only", async () => {
  await renderSettings(emptySource())
  expect(screen.getByRole("heading", { level: 2, name: "บัญชีเมล 0" })).toBeTruthy()
  expect(screen.getByRole("link", { name: "เพิ่มบัญชีเมล" })).toBeTruthy()
  expect(screen.queryAllByTestId("account-row")).toHaveLength(0)
})

test("an account still on its first sync shows a spinning icon until the next read says it finished", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  try {
    const syncing: Account = { id: "new", address: "new@example.com", state: "quiet", syncing: true }
    const done: Account = { ...syncing, state: "ok", syncing: false }
    let reads = 0
    const source: MailSource = {
      ...createFixtureSource(),
      accounts: async () => (reads++ === 0 ? [syncing] : [done]),
    }
    await renderSettings(source)
    const row = within(screen.getByTestId("account-row"))
    const icon = row.getByRole("img", { name: "กำลังดึงเมล" })
    expect(icon.querySelector("svg.animate-spin")).toBeTruthy()
    await vi.advanceTimersByTimeAsync(SYNC_POLL_MS)
    await waitFor(() => expect(row.getByTestId("account-dot").className).toMatch(/\bbg-account-1\b/))
    expect(row.queryByRole("img", { name: "กำลังดึงเมล" })).toBeNull()
  } finally {
    vi.useRealTimers()
  }
})
