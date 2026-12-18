import { afterEach, expect, test } from "vitest"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { FinanceScreen } from "@/finance/finance-screen"
import { FinanceKindScreen } from "@/finance/kind-screen"
import { HomeScreen } from "@/home/home-screen"
import { exampleComposer } from "@/mail/compose"
import { financeKindBySlug, financeShelves, latestFact } from "@/mail/finance"
import { createFixtureSource } from "@/mail/fixtures"
import { validateFinanceQuery } from "@/mail/gmail-remote"
import { loadHome } from "@/mail/index"

afterEach(cleanup)

const RECEIPT = financeKindBySlug("receipt")!

test("fixture shelves count every kind and agree with the home summary", async () => {
  const source = createFixtureSource()
  const summary = await source.financeSummary()
  const shelves = financeShelves(await source.financeDocuments({}))
  expect(shelves.map((s) => [s.kind, s.count])).toEqual([
    ["ใบเสร็จ", 6],
    ["โอนเงิน", 2],
    ["ธนาคาร", 1],
    ["ภาษี", 0],
  ])
  expect(shelves.reduce((sum, s) => sum + s.count, 0)).toBe(summary.filed)
  summary.byKind.forEach(({ kind, count }) =>
    expect(shelves.find((s) => s.kind === kind)?.count).toBe(count)
  )
  expect(shelves[0].latest?.fact).toBe("ใบเสร็จ 145 บาท")
})

test("text search finds shop, sender and amount across kinds, newest first", async () => {
  const source = createFixtureSource()
  expect((await source.financeDocuments({ text: "ร้านกาแฟ" })).map((d) => d.id)).toEqual(["d1", "d3"])
  expect((await source.financeDocuments({ text: "12000" })).map((d) => d.fact)).toEqual(["โอนเข้า 12,000 บาท"])
  expect((await source.financeDocuments({ text: "ธนาคาร" })).map((d) => d.kind)).toEqual(["ธนาคาร", "โอนเงิน", "โอนเงิน"])
  expect(await source.financeDocuments({ text: "ค่าเช่า" })).toEqual([])
})

test("search inside a kind stays inside that kind", async () => {
  const source = createFixtureSource()
  expect((await source.financeDocuments({ kind: "ใบเสร็จ", text: "บริการ" })).map((d) => d.from)).toEqual([
    "บริการคลาวด์",
    "บริการเพลง",
  ])
  expect(await source.financeDocuments({ kind: "โอนเงิน", text: "กาแฟ" })).toEqual([])
  expect(await source.financeDocuments({ kind: "ภาษี" })).toEqual([])
})

test("the finance page shows the must-look box by account address, four shelves and search", async () => {
  const source = createFixtureSource()
  const { actions } = await source.financeSummary()
  render(<FinanceScreen actions={actions} docs={await source.financeDocuments({})} source={source} />)
  expect(screen.getByRole("heading", { level: 1, name: "เอกสารการเงิน" })).toBeTruthy()
  expect(screen.getByRole("link", { name: "ย้อน" }).getAttribute("href")).toBe("/mailbox/")
  expect(screen.getByTestId("must-look").textContent).toContain("ธนาคาร · me@example.com")
  const shelves = screen.getAllByTestId("finance-shelf")
  expect(shelves.map((s) => s.getAttribute("href"))).toEqual([
    "/mailbox/money/receipt",
    "/mailbox/money/transfer",
    "/mailbox/money/bank",
    "/mailbox/money/tax",
  ])
  expect(shelves[0].textContent).toBe("ใบเสร็จ6ล่าสุด ร้านกาแฟ · 145 บาท")
  expect(shelves[1].textContent).toBe("โอนเงิน2ล่าสุด โอนเข้า 12,000 บาท")
  expect(shelves[2].textContent).toBe("ธนาคาร1ล่าสุด บัตรเครดิตครบกำหนด 20 ธ.ค.")
  expect(shelves[3].textContent).toBe("ภาษี0")
  expect(screen.queryAllByTestId("finance-document")).toHaveLength(0)
  fireEvent.change(screen.getByPlaceholderText("ค้นร้าน ผู้ส่ง หรือจำนวนเงิน"), { target: { value: "ร้านกาแฟ" } })
  await waitFor(() => expect(screen.getAllByTestId("finance-document")).toHaveLength(2))
  expect(screen.getByRole("link", { name: "ไม่พบที่หา? ค้นใน Gmail ด้วยคำเดิม" }).getAttribute("href")).toBe(
    `https://mail.google.com/mail/#search/${encodeURIComponent("ร้านกาแฟ")}`
  )
})

test("the must-look box is hidden when nothing needs action", async () => {
  const source = createFixtureSource()
  render(<FinanceScreen actions={[]} docs={await source.financeDocuments({})} source={source} />)
  expect(screen.queryByTestId("must-look")).toBeNull()
  expect(screen.queryByText("ต้องดู")).toBeNull()
})

test("a kind page lists one line per document and searches inside the kind", async () => {
  const source = createFixtureSource()
  render(<FinanceKindScreen kind={RECEIPT} docs={await source.financeDocuments({ kind: RECEIPT.kind })} source={source} />)
  expect(screen.getByRole("heading", { level: 1, name: "ใบเสร็จ 6" })).toBeTruthy()
  expect(screen.getByRole("link", { name: "ย้อน" }).getAttribute("href")).toBe("/mailbox/money")
  const rows = screen.getAllByTestId("finance-document")
  expect(rows).toHaveLength(6)
  expect(rows[0].textContent).toBe("ร้านกาแฟ · ใบเสร็จ 145 บาท16 ธ.ค. · me@example.com")
  expect(screen.getAllByRole("link", { name: "ดูใน Gmail" })).toHaveLength(6)
  fireEvent.change(screen.getByPlaceholderText("ค้นในใบเสร็จ"), { target: { value: "ธนาคาร" } })
  await waitFor(() => expect(screen.queryAllByTestId("finance-document")).toHaveLength(0))
  expect(screen.getByRole("heading", { level: 1, name: "ใบเสร็จ 6" })).toBeTruthy()
  expect(screen.getByText("ไม่พบที่หา? ค้นใน Gmail ด้วยคำเดิม")).toBeTruthy()
})

test("the home finance line opens the finance page", async () => {
  const source = createFixtureSource()
  render(<HomeScreen data={await loadHome(source)} day="พฤ. 17 ธ.ค." source={source} composer={exampleComposer} />)
  expect(
    screen.getByRole("link", { name: "จัดเก็บเอกสารการเงินแล้ว 9 ฉบับ · ค้นหาได้" }).getAttribute("href")
  ).toBe("/mailbox/money")
})

test("finance queries from the client are validated", () => {
  expect(validateFinanceQuery({ kind: "ภาษี", text: "x" })).toEqual({ kind: "ภาษี", text: "x" })
  expect(validateFinanceQuery({})).toEqual({ kind: undefined, text: undefined })
  expect(() => validateFinanceQuery({ text: 5 })).toThrow()
  expect(() => validateFinanceQuery(null)).toThrow()
})

test("a shelf's latest line names the shop and amount when the fact starts with the kind", () => {
  const base = { id: "x", date: 0, account: "me@example.com", gmailUrl: "" }
  expect(latestFact({ ...base, kind: "ใบเสร็จ", from: "ร้านกาแฟ", fact: "ใบเสร็จ 145 บาท" })).toEqual(["ร้านกาแฟ", "145 บาท"])
  expect(latestFact({ ...base, kind: "ใบเสร็จ", from: "ร้านกาแฟ", fact: "ใบเสร็จ" })).toEqual(["ร้านกาแฟ"])
  expect(latestFact({ ...base, kind: "โอนเงิน", from: "ธนาคาร", fact: "โอนเข้า 12,000 บาท" })).toEqual(["โอนเข้า 12,000 บาท"])
  expect(latestFact({ ...base, kind: "ใบเสร็จ", from: "ร้านกาแฟ", fact: "ใบเสร็จรับเงิน 145 บาท" })).toEqual(["ใบเสร็จรับเงิน 145 บาท"])
  expect(latestFact({ ...base, kind: "ภาษี", from: "กรมสรรพากร", fact: "ภาษีเงินได้ ยื่นสำเร็จ" })).toEqual(["ภาษีเงินได้ ยื่นสำเร็จ"])
  expect(latestFact({ ...base, kind: "โอนเงิน", from: "ธนาคาร", fact: "โอนเงินสำเร็จ 500 บาท" })).toEqual(["โอนเงินสำเร็จ 500 บาท"])
  expect(latestFact({ ...base, kind: "ใบเสร็จ", from: "", fact: "ใบเสร็จ 20 USD" })).toEqual(["ใบเสร็จ 20 USD"])
})
