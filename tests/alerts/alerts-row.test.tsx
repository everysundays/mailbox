import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { afterEach, expect, test, vi } from "vitest"
import type { AlertDevice, AlertState } from "@/alerts/device"
import { createFixtureSource } from "@/mail/fixtures"
import { SettingsScreen } from "@/settings/settings-screen"

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

async function renderRow(state: AlertState, turnOn: AlertDevice["turnOn"] = async () => "on") {
  const source = createFixtureSource()
  const alerts = { state: async () => state, turnOn }
  render(<SettingsScreen initial={await source.accounts()} source={source} alerts={alerts} />)
  return within(screen.getByTestId("alerts-row"))
}

test("off shows a button, and a tap turns the alerts on", async () => {
  const row = await renderRow("off")
  expect(row.getByText("แจ้งเตือนเมื่อ mailbox หยุดทำงาน")).toBeTruthy()
  fireEvent.click(await row.findByRole("button", { name: "เปิด" }))
  expect(await row.findByText("เปิดอยู่")).toBeTruthy()
  expect(row.queryByRole("button")).toBeNull()
})

test.each([
  ["on", "เปิดอยู่"],
  ["impossible", "เปิดได้จากแอปที่ติดตั้งบนมือถือ"],
  ["blocked", "มือถือไม่อนุญาตให้แจ้งเตือน"],
  ["noWatcher", "ยังไม่มีตัวเฝ้า"],
] as const)("%s says so and has no button", async (state, text) => {
  const row = await renderRow(state)
  expect(await row.findByText(text)).toBeTruthy()
  expect(row.queryByRole("button")).toBeNull()
})

test("a failure leaves the button to try again", async () => {
  const logged = vi.spyOn(console, "error").mockImplementation(() => undefined)
  const row = await renderRow("off", async () => {
    throw new Error("no network")
  })
  fireEvent.click(await row.findByRole("button", { name: "เปิด" }))
  await waitFor(() => expect(logged).toHaveBeenCalled())
  expect(row.getByRole("button", { name: "เปิด" }).hasAttribute("disabled")).toBe(false)
})
