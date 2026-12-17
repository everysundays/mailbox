import { afterEach, expect, test } from "vitest"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { ArchiveScreen } from "@/archive/archive-screen"
import { createFixtureSource } from "@/mail/fixtures"

afterEach(cleanup)

async function renderArchive() {
  const source = createFixtureSource()
  render(<ArchiveScreen initial={await source.archiveSenders()} source={source} />)
  return source
}

test("archive lists senders by count with the guard box and trash counts net of guarded", async () => {
  await renderArchive()
  expect(screen.getByRole("heading", { level: 1, name: "ล้าง archive" })).toBeTruthy()
  expect(screen.getByText("1,313 ฉบับ · เรียงผู้ส่งตามจำนวน")).toBeTruthy()
  expect(screen.getByText(/กันแล้ว 47 ฉบับ/)).toBeTruthy()
  expect(screen.getByRole("button", { name: "ลบ 577 + ลบเสมอ" })).toBeTruthy()
  expect(screen.getByText("user1@example.com · user2@example.com · user3@example.com")).toBeTruthy()
})

test("trash collapses the row with undo, and undo brings it back", async () => {
  const source = await renderArchive()
  fireEvent.click(screen.getByRole("button", { name: "ลบ 577 + ลบเสมอ" }))
  await waitFor(() => expect(screen.getByText("ลบ แจ้งเตือนจากบริการ 37 ราย 577 ฉบับ + ลบเสมอ")).toBeTruthy())
  expect(source.trash).toHaveLength(577)
  fireEvent.click(screen.getByRole("button", { name: "ย้อน" }))
  await waitFor(() => expect(screen.getByRole("button", { name: "ลบ 577 + ลบเสมอ" })).toBeTruthy())
  expect(source.trash).toHaveLength(0)
})

test("skip hides a sender without trashing, preview shows subjects", async () => {
  const source = await renderArchive()
  fireEvent.click(screen.getAllByRole("button", { name: "ดูก่อน" })[0])
  expect(screen.getByText("มีการเข้าสู่ระบบใหม่ #1")).toBeTruthy()
  fireEvent.click(screen.getAllByRole("button", { name: "ข้าม" })[0])
  expect(screen.queryByRole("button", { name: "ลบ 577 + ลบเสมอ" })).toBeNull()
  expect(source.trash).toHaveLength(0)
})
