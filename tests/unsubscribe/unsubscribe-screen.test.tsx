import { afterEach, expect, test } from "vitest"
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { ArchiveScreen } from "@/archive/archive-screen"
import { HomeScreen } from "@/home/home-screen"
import { exampleComposer } from "@/mail/compose"
import { createFixtureSource } from "@/mail/fixtures"
import { loadHome } from "@/mail/index"

afterEach(cleanup)

async function renderHome() {
  const source = createFixtureSource("normal")
  render(<HomeScreen data={await loadHome(source)} day="พฤ. 17 ธ.ค." source={source} composer={exampleComposer} />)
  return source
}

test("new sender rows say how many accounts they reach and their unsubscribe state", async () => {
  await renderHome()
  const rows = screen.getAllByTestId("new-sender")
  expect(within(rows[0]).getByText("· 11 ฉบับ · แจ้งเตือนงาน").parentElement?.textContent).toBe("LinkedIn · 11 ฉบับ · แจ้งเตือนงาน")
  expect(within(rows[0]).getByText("งานใหม่ที่ตรงกับคุณ 24 ตำแหน่ง")).toBeTruthy()
  expect(within(rows[0]).getByText("ส่งเข้า 3 บัญชี")).toBeTruthy()
  expect(within(rows[1]).getByText("รับเครดิตเงินคืน 10% สุดสัปดาห์นี้")).toBeTruthy()
  expect(within(rows[0]).getByRole("button", { name: "เลิกรับ" })).toBeTruthy()
  expect(within(rows[1]).getByText("เลิกรับเองไม่ได้")).toBeTruthy()
  expect(within(rows[2]).getByText("เลิกรับแล้ว")).toBeTruthy()
})

test("the sheet lists each account by address with its way, then reports per account", async () => {
  const source = await renderHome()
  fireEvent.click(screen.getByRole("button", { name: "เลิกรับ" }))
  const sheet = await screen.findByRole("dialog")
  expect(within(sheet).getByText("เลิกรับ LinkedIn")).toBeTruthy()
  expect(within(sheet).getByText("ส่งเข้า 3 บัญชี เลือกบัญชีที่จะเลิกรับ")).toBeTruthy()
  expect(within(sheet).getByText("me@example.com")).toBeTruthy()
  expect(within(sheet).getByText("news@example.com")).toBeTruthy()
  expect(within(sheet).getAllByText("เลิกรับได้ทันที")).toHaveLength(2)
  expect(within(sheet).getByText("ส่งเมลเลิกรับ")).toBeTruthy()
  expect(within(sheet).getByRole("checkbox", { name: "ลบเสมอ เมลที่ยังส่งมา" }).getAttribute("aria-checked")).toBe("true")
  expect(document.body.textContent).not.toMatch(/ส่วนตัว|บริษัท|งานออกแบบ/)

  fireEvent.click(within(sheet).getByRole("checkbox", { name: /studio@example.com/ }))
  fireEvent.click(within(sheet).getByRole("button", { name: "เลิกรับ 2 บัญชี" }))

  const note = await screen.findByRole("status", { hidden: true })
  expect(note.textContent).toContain("เลิกรับ LinkedIn แล้ว 1 บัญชี")
  expect(note.textContent).toContain("news@example.com: ส่งเมลเลิกรับแล้ว รอผู้ส่งยืนยัน · ลบเสมอเปิดอยู่")
  expect(source.unsubscribes.get("n1/me@example.com")?.state).toBe("unsubscribed")
  expect(source.unsubscribes.has("n1/studio@example.com")).toBe(false)
  expect(source.rules).toEqual([{ senderId: "n1", rule: "drop" }])
  const linkedin = screen.getByRole("radiogroup", { name: "LinkedIn", hidden: true })
  expect(within(linkedin).getByRole("radio", { name: "ลบเสมอ", hidden: true }).getAttribute("aria-checked")).toBe("true")
})

test("archive rows use the same button and sheet, and guarded senders get none", async () => {
  const source = createFixtureSource()
  render(<ArchiveScreen initial={await source.archiveSenders()} source={source} />)
  expect(screen.getByText(/แจ้งเตือนงาน · ยังไม่อ่าน 214 · ส่งเข้า 3 บัญชี/)).toBeTruthy()
  expect(screen.getAllByRole("button", { name: "เลิกรับ" })).toHaveLength(3)
  fireEvent.click(screen.getAllByRole("button", { name: "เลิกรับ" })[1])
  const sheet = await screen.findByRole("dialog")
  fireEvent.click(within(sheet).getByRole("button", { name: "เลิกรับ 3 บัญชี" }))
  await waitFor(() => expect(screen.getByRole("status", { hidden: true }).textContent).toContain("เลิกรับ LinkedIn แล้ว 2 บัญชี"))
  expect(source.unsubscribes.get("a1/user3@example.com")?.state).toBe("waiting")
})
