import { afterEach, expect, test } from "vitest"
import { cleanup, render, screen } from "@testing-library/react"
import { ArchiveScreen } from "@/archive/archive-screen"
import { createFixtureSource } from "@/mail/fixtures"

afterEach(cleanup)

test("archive rows name the way to unsubscribe with no unsubscribe button", async () => {
  const source = createFixtureSource()
  render(<ArchiveScreen initial={await source.archiveSenders()} source={source} />)
  expect(screen.getByText(/แจ้งเตือนงาน · ยังไม่อ่าน 214 · ส่งเข้า 3 บัญชี/)).toBeTruthy()
  expect(screen.queryByRole("button", { name: "เลิกรับ" })).toBeNull()
  expect(screen.getAllByText("เลิกรับได้ทันที")).toHaveLength(2)
  expect(screen.getAllByText("ต้องเปิดลิงก์เอง")).toHaveLength(1)
})
