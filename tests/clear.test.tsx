import { useState } from "react"
import { afterEach, expect, test } from "vitest"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { isRedirect } from "@tanstack/react-router"
import { ClearScreen } from "@/clear/clear-screen"
import type { ClearData } from "@/clear/clear-screen"
import { validateClearSearch } from "@/clear/view"
import type { ClearView } from "@/clear/view"
import { createFixtureSource } from "@/mail/fixtures"
import type { MailSource } from "@/mail/source"
import { Route as ArchiveRoute } from "@/routes/archive"
import { Route as MoneyRoute } from "@/routes/money.index"

afterEach(cleanup)

async function clearData(source: MailSource): Promise<ClearData> {
  const [archive, summary, docs] = await Promise.all([
    source.archiveSenders(),
    source.financeSummary(),
    source.financeDocuments({}),
  ])
  return { archive, actions: summary.actions, docs }
}

function Harness({ start, data, source }: { start: ClearView; data: ClearData; source: MailSource }) {
  const [view, setView] = useState(start)
  return <ClearScreen view={view} data={data} source={source} onView={setView} />
}

async function renderClear(start: ClearView = "archive") {
  const source = createFixtureSource()
  render(<Harness start={start} data={await clearData(source)} source={source} />)
  return source
}

test("the clear page is เคลียร์ with two full-width choices counting what each shows", async () => {
  await renderClear()
  expect(screen.getByRole("heading", { level: 1, name: "เคลียร์" })).toBeTruthy()
  const group = screen.getByRole("radiogroup", { name: "เคลียร์" })
  const choices = [...group.querySelectorAll("button")]
  expect(choices.map((c) => c.textContent)).toEqual(["ล้าง archive 1,313", "เอกสารการเงิน 9"])
  expect(screen.getByRole("radio", { name: "ล้าง archive 1,313" }).getAttribute("aria-checked")).toBe("true")
})

test("archive is shown first and can be trashed right on the clear page", async () => {
  const source = await renderClear()
  expect(screen.queryAllByRole("heading", { level: 1 })).toHaveLength(1)
  expect(screen.queryByRole("link", { name: "ย้อน" })).toBeNull()
  expect(screen.queryAllByTestId("finance-shelf")).toHaveLength(0)
  fireEvent.click(screen.getByRole("button", { name: "ลบ 577 + ลบเสมอ" }))
  await waitFor(() => expect(source.trash).toHaveLength(577))
  await waitFor(() => expect(screen.getByRole("radio", { name: /^ล้าง archive / }).textContent).not.toBe("ล้าง archive 1,313"))
})

test("switching to เอกสารการเงิน shows the finance shelves and search, and back to archive", async () => {
  await renderClear()
  fireEvent.click(screen.getByRole("radio", { name: "เอกสารการเงิน 9" }))
  await waitFor(() => expect(screen.getAllByTestId("finance-shelf")).toHaveLength(4))
  expect(screen.queryByRole("button", { name: "ลบ 577 + ลบเสมอ" })).toBeNull()
  expect(screen.queryAllByRole("heading", { level: 1 })).toHaveLength(1)
  expect(screen.queryByRole("link", { name: "ย้อน" })).toBeNull()
  fireEvent.change(screen.getByPlaceholderText("ค้นร้าน ผู้ส่ง หรือจำนวนเงิน"), { target: { value: "ร้านกาแฟ" } })
  await waitFor(() => expect(screen.getAllByTestId("finance-document")).toHaveLength(2))
  fireEvent.click(screen.getByRole("radio", { name: "ล้าง archive 1,313" }))
  await waitFor(() => expect(screen.getByRole("button", { name: "ลบ 577 + ลบเสมอ" })).toBeTruthy())
  expect(screen.queryAllByTestId("finance-shelf")).toHaveLength(0)
})

test("pressing the chosen view again keeps it chosen", async () => {
  await renderClear("money")
  const money = screen.getByRole("radio", { name: "เอกสารการเงิน 9" })
  fireEvent.click(money)
  expect(money.getAttribute("aria-checked")).toBe("true")
  expect(screen.getAllByTestId("finance-shelf")).toHaveLength(4)
})

test("the view search param is archive by default and money when asked", () => {
  expect(validateClearSearch({})).toEqual({ view: "archive" })
  expect(validateClearSearch({ view: "money" })).toEqual({ view: "money" })
  expect(validateClearSearch({ view: "x" })).toEqual({ view: "archive" })
})

test.each([
  ["/archive", ArchiveRoute, "archive"],
  ["/money", MoneyRoute, "money"],
] as const)("%s redirects to /clear?view=%s", (_path, route, view) => {
  let thrown: unknown
  try {
    route.options.beforeLoad!({} as never)
  } catch (error) {
    thrown = error
  }
  expect(isRedirect(thrown)).toBe(true)
  const { options } = thrown as { options: { to: string; search: unknown } }
  expect(options.to).toBe("/clear")
  expect(options.search).toEqual({ view })
})
