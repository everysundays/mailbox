import { readFileSync } from "node:fs"
import { afterEach, expect, test } from "vitest"
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { Route as Root } from "@/routes/__root"
import { validateHomeSearch } from "@/routes/index"
import { HomeScreen } from "@/home/home-screen"
import { exampleComposer } from "@/mail/compose"
import { createFixtureSource } from "@/mail/fixtures"
import type { FixtureDay } from "@/mail/fixtures"
import { loadHome } from "@/mail/index"

afterEach(cleanup)

const DAY_LABEL = "พฤ. 17 ธ.ค."

async function renderHome(day: FixtureDay) {
  const source = createFixtureSource(day)
  const data = await loadHome(source)
  render(<HomeScreen data={data} day={DAY_LABEL} source={source} composer={exampleComposer} />)
  return { source, data }
}

test("normal day shows two people, finance and new senders", async () => {
  await renderHome("normal")
  expect(screen.getByRole("heading", { level: 1, name: "คน 2" })).toBeTruthy()
  expect(screen.getAllByTestId("person-card")).toHaveLength(2)
  expect(screen.getByText("ต้องดู")).toBeTruthy()
  expect(screen.getByText("จัดเก็บเอกสารการเงินแล้ว 9 ฉบับ · ค้นหาได้")).toBeTruthy()
  expect(screen.getByText("ใบเสร็จ 6 · โอนเงิน 2 · ธนาคาร 1")).toBeTruthy()
  expect(screen.getByRole("heading", { name: "ผู้ส่งใหม่ 3" })).toBeTruthy()
  expect(screen.getByText("ผู้ส่งที่จำไว้ จัดให้เองแล้ว 38 ฉบับ")).toBeTruthy()
  expect(screen.getAllByRole("button", { name: "ส่งร่างนี้" })).toHaveLength(2)
  expect(screen.getAllByRole("button", { name: "ไว้ทีหลัง" })).toHaveLength(2)
  expect(screen.getAllByRole("link", { name: "ดูใน Gmail" })).toHaveLength(2)
  expect(screen.getByRole("button", { name: "ใช้ตามนี้ และจำไว้" })).toBeTruthy()
})

test("AI-suggested rules are preselected and unsure senders stay blank", async () => {
  await renderHome("normal")
  const linkedin = screen.getByRole("radiogroup", { name: "LinkedIn" })
  expect(within(linkedin).getByRole("radio", { name: "ลบเสมอ" }).getAttribute("aria-checked")).toBe("true")
  const unsure = screen.getByRole("radiogroup", { name: "จดหมายข่าวดีไซน์" })
  expect(within(unsure).queryAllByRole("radio", { checked: true })).toHaveLength(0)
})

test("empty day shows no people, auto-handled split, finance and archive entry", async () => {
  await renderHome("empty")
  expect(screen.getByRole("heading", { level: 1, name: "ไม่มีเมลจากคน" })).toBeTruthy()
  expect(screen.queryAllByTestId("person-card")).toHaveLength(0)
  expect(screen.getByText("จัดให้เองแล้ว 38 ฉบับ จากผู้ส่งที่จำไว้")).toBeTruthy()
  expect(screen.getByText("ลบ 31 · เก็บ 7 · ไม่มีผู้ส่งใหม่")).toBeTruthy()
  expect(screen.getByTestId("finance")).toBeTruthy()
  expect(screen.getByText("ล้าง archive")).toBeTruthy()
  expect(screen.getByText("ยังเหลือ 1,313 ฉบับ")).toBeTruthy()
  expect(screen.getByRole("link", { name: "เริ่มล้าง" }).getAttribute("href")).toBe("/mailbox/archive")
})

test("apply and remember saves rules and removes those senders from new senders", async () => {
  const { source } = await renderHome("normal")
  const unsure = screen.getByRole("radiogroup", { name: "จดหมายข่าวดีไซน์" })
  fireEvent.click(screen.getByRole("button", { name: "ใช้ตามนี้ และจำไว้" }))
  await waitFor(() => expect(screen.queryByRole("radiogroup", { name: "LinkedIn" })).toBeNull())
  expect(screen.queryByRole("radiogroup", { name: "บัตรเครดิต" })).toBeNull()
  expect(unsure.isConnected).toBe(true)
  expect(source.rules).toEqual([
    { senderId: "n1", rule: "drop" },
    { senderId: "n2", rule: "drop" },
  ])
  expect((await source.newSenders()).map((s) => s.id)).toEqual(["n3"])
})

test("a sender with a saved rule never comes back as new", async () => {
  const source = createFixtureSource("normal")
  await source.saveSenderRules([{ senderId: "n3", rule: "keep" }])
  expect((await source.newSenders()).map((s) => s.id)).toEqual(["n1", "n2"])
})

test("gist is composed into a full reply that is shown and sent as seen", async () => {
  const { source } = await renderHome("normal")
  const card = screen.getAllByTestId("person-card")[0]
  const gist = within(card).getByPlaceholderText("พิมพ์แค่ใจความ")
  fireEvent.change(gist, { target: { value: "ส่งพฤหัส" } })
  await waitFor(() => expect(within(card).getByTestId("draft").textContent).toBe("สวัสดีครับ คุณนิด ส่งพฤหัส ครับ"))
  fireEvent.click(within(card).getByRole("button", { name: "ส่งร่างนี้" }))
  await waitFor(() => expect(source.sent).toEqual([{ mailId: "p1", body: "สวัสดีครับ คุณนิด ส่งพฤหัส ครับ" }]))
  await waitFor(() => expect(screen.getAllByTestId("person-card")).toHaveLength(1))
})

test("accounts are shown by email address only", async () => {
  await renderHome("normal")
  const line = screen.getByTestId("accounts-line").textContent
  expect(line).toContain("ใช้อยู่ 2 กล่อง · เงียบ 5")
  expect(line).toContain("work@example.com ต้องล็อกอินใหม่")
  expect(screen.getByRole("link", { name: "ล็อกอิน" })).toBeTruthy()
  const cards = screen.getAllByTestId("person-card").map((c) => c.textContent)
  expect(cards[0]).toContain("studio@example.com")
  expect(cards[1]).toContain("me@example.com")
  expect(document.body.textContent).not.toMatch(/ส่วนตัว|บริษัท/)
})

test("every fixture address is a fake example.com address", async () => {
  const source = createFixtureSource("normal")
  const accounts = await source.accounts()
  const people = await source.peopleMails()
  const addresses = [...accounts.map((a) => a.address), ...people.map((p) => p.account)]
  expect(addresses.every((a) => a.endsWith("@example.com"))).toBe(true)
})

test("only ?day=empty is accepted as a day search param", () => {
  expect(validateHomeSearch({ day: "empty" })).toEqual({ day: "empty" })
  expect(validateHomeSearch({ day: "x" })).toEqual({})
})

test("every page links the manifest and the mobile viewport", async () => {
  const head = await Root.options.head!({} as never)
  expect(head.links).toContainEqual({ rel: "manifest", href: "/mailbox/manifest.json" })
  expect(head.meta).toContainEqual({
    name: "viewport",
    content: "width=device-width, initial-scale=1, viewport-fit=cover",
  })
})

test("the installed app starts and stays under /mailbox/", () => {
  const manifestUrl = "https://example.com/mailbox/manifest.json"
  const manifest = JSON.parse(readFileSync("public/manifest.json", "utf8"))
  const resolve = (value: string) => new URL(value, manifestUrl).pathname
  expect(resolve(manifest.start_url)).toBe("/mailbox/")
  expect(resolve(manifest.scope)).toBe("/mailbox/")
  expect(resolve(manifest.icons[0].src)).toBe("/mailbox/favicon.ico")
})
