import { afterEach, expect, test } from "vitest"
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { createFixtureSource } from "@/mail/fixtures"
import type { MailSource } from "@/mail/source"
import { SettingsScreen } from "@/settings/settings-screen"

afterEach(cleanup)

async function renderSettings(source: MailSource = createFixtureSource()) {
  render(<SettingsScreen initial={await source.accounts()} source={source} />)
  return source
}

function emptySource(): MailSource {
  return { ...createFixtureSource(), accounts: async () => [] }
}

test("lists every account with its sign, address, state and row button", async () => {
  await renderSettings()
  expect(screen.getByRole("heading", { level: 1, name: "ตั้งค่า" })).toBeTruthy()
  expect(screen.getByRole("heading", { level: 2, name: "บัญชีเมล 8" })).toBeTruthy()
  expect(screen.getByRole("link", { name: "เพิ่มบัญชีเมล" }).getAttribute("href")).toBe("/mailbox/api/accounts/connect")
  const rows = screen.getAllByTestId("account-row")
  expect(rows).toHaveLength(8)
  const me = within(rows[0])
  expect(me.getByRole("img", { name: "ใช้อยู่" }).textContent).toBe("●")
  expect(me.getByText("me@example.com")).toBeTruthy()
  expect(me.getByText("ใช้อยู่")).toBeTruthy()
  expect(me.getByRole("button", { name: "เอาออก" })).toBeTruthy()
  const old = within(rows[2])
  expect(old.getByRole("img", { name: "เงียบ" }).textContent).toBe("○")
  expect(old.getByText("เงียบ")).toBeTruthy()
  const work = within(rows[7])
  expect(work.getByRole("img", { name: "หลุดล็อกอิน" }).textContent).toBe("!")
  expect(work.getByText("work@example.com")).toBeTruthy()
  expect(work.getByText("หลุดล็อกอิน")).toBeTruthy()
  expect(work.queryByText("ต้องล็อกอินใหม่")).toBeNull()
  expect(work.getByRole("link", { name: "ล็อกอิน" }).getAttribute("href")).toBe("https://accounts.example.com/login")
  expect(work.queryByRole("button", { name: "เอาออก" })).toBeNull()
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
