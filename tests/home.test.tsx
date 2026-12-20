import { afterEach, expect, test } from "vitest"
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { Route as Root } from "@/routes/__root"
import { validateHomeSearch } from "@/routes/index"
import { HomeScreen } from "@/home/home-screen"
import { MailScreen } from "@/home/mail-screen"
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

test("normal day shows two people and new senders", async () => {
  await renderHome("normal")
  expect(screen.getByRole("heading", { level: 1, name: "คน 2" })).toBeTruthy()
  expect(screen.getAllByTestId("person-card")).toHaveLength(2)
  expect(screen.getByRole("heading", { name: "ผู้ส่งใหม่ 3" })).toBeTruthy()
  expect(screen.getByText("ผู้ส่งที่จำไว้ จัดให้เองแล้ว 38 ฉบับ")).toBeTruthy()
  expect(screen.getAllByRole("button", { name: "ตอบ" })).toHaveLength(2)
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

test("empty day shows no people and the auto-handled split", async () => {
  await renderHome("empty")
  expect(screen.getByRole("heading", { level: 1, name: "ไม่มีเมลจากคน" })).toBeTruthy()
  expect(screen.queryAllByTestId("person-card")).toHaveLength(0)
  expect(screen.getByText("จัดให้เองแล้ว 38 ฉบับ จากผู้ส่งที่จำไว้")).toBeTruthy()
  expect(screen.getByText("ลบ 31 · เก็บ 7 · ไม่มีผู้ส่งใหม่")).toBeTruthy()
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

test("a card shows ตอบ, ไว้ทีหลัง and ดูใน Gmail without the text box until ตอบ is pressed", async () => {
  await renderHome("normal")
  const [first, second] = screen.getAllByTestId("person-card")
  expect(screen.queryAllByRole("textbox")).toHaveLength(0)
  expect(screen.queryAllByTestId("draft")).toHaveLength(0)
  expect(screen.queryAllByRole("button", { name: "ส่งร่างนี้" })).toHaveLength(0)
  fireEvent.click(within(first).getByRole("button", { name: "ตอบ" }))
  expect(within(first).getByPlaceholderText("พิมพ์แค่ใจความ")).toBeTruthy()
  expect(within(first).getByTestId("draft")).toBeTruthy()
  expect(within(first).getByRole("button", { name: "ส่งร่างนี้" })).toBeTruthy()
  expect(within(first).queryByRole("button", { name: "ตอบ" })).toBeNull()
  expect(within(second).queryByRole("textbox")).toBeNull()
  expect(within(second).getByRole("button", { name: "ตอบ" })).toBeTruthy()
})

test("a card shows the whole summary, the sender name and the account on its own line", async () => {
  const { data } = await renderHome("normal")
  const card = screen.getAllByTestId("person-card")[0]
  const person = data.people[0]
  const ask = within(card).getByTestId("ask")
  expect(ask.textContent).toBe(person.ask)
  expect(Array.from(person.ask).length).toBeGreaterThan(60)
  expect(ask.textContent).not.toContain("…")
  expect(ask.className).not.toContain("truncate")
  expect(within(card).getByText(person.from).textContent).toBe(person.from)
  expect(within(card).getByText(person.account).textContent).toBe(person.account)
})

test("gist is composed into a full reply that is shown and sent as seen", async () => {
  const { source } = await renderHome("normal")
  const card = screen.getAllByTestId("person-card")[0]
  fireEvent.click(within(card).getByRole("button", { name: "ตอบ" }))
  const gist = within(card).getByPlaceholderText("พิมพ์แค่ใจความ")
  fireEvent.change(gist, { target: { value: "ส่งพฤหัส" } })
  await waitFor(() => expect(within(card).getByTestId("draft").textContent).toBe("สวัสดีครับ คุณนิด ส่งพฤหัส ครับ"))
  fireEvent.click(within(card).getByRole("button", { name: "ส่งร่างนี้" }))
  await waitFor(() => expect(source.sent).toEqual([{ mailId: "p1", body: "สวัสดีครับ คุณนิด ส่งพฤหัส ครับ" }]))
  await waitFor(() => expect(screen.getAllByTestId("person-card")).toHaveLength(1))
})

test("each card shows its account as a pill in the colour of that account's order", async () => {
  await renderHome("normal")
  const pills = screen.getAllByTestId("account").map((pill) => [pill.textContent, pill.className] as const)
  expect(pills[0][0]).toBe("studio@example.com")
  expect(pills[0][1]).toMatch(/\bbg-account-2\b/)
  expect(pills[1][0]).toBe("me@example.com")
  expect(pills[1][1]).toMatch(/\bbg-account-1\b/)
  pills.forEach(([, className]) => {
    expect(className).toMatch(/\brounded-full\b/)
    expect(className).toMatch(/\btext-account-foreground\b/)
  })
})

test("the mail header is the navy band with white text and light secondary text", async () => {
  await renderHome("normal")
  const header = screen.getByRole("heading", { level: 1, name: "คน 2" }).closest("header")!
  expect(header.className).toMatch(/\bbg-bar\b/)
  expect(header.className).toMatch(/\btext-bar-foreground\b/)
  expect(screen.getByTestId("accounts-line").className).toMatch(/\btext-bar-foreground\b/)
  expect(header.innerHTML).not.toMatch(/text-muted-foreground/)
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

test.each(["normal", "empty"] as const)(
  "the %s day home has no archive card, finance card or add-account link",
  async (day) => {
    await renderHome(day)
    expect(screen.queryByTestId("finance")).toBeNull()
    expect(screen.queryByText("ล้าง archive")).toBeNull()
    expect(screen.queryByText(/เอกสารการเงิน/)).toBeNull()
    expect(screen.queryByRole("link", { name: "เริ่มล้าง" })).toBeNull()
    expect(screen.queryByRole("link", { name: "เพิ่มบัญชี Gmail" })).toBeNull()
    expect(document.querySelector('a[href$="/archive"], a[href$="/money"], a[href$="/api/accounts/connect"]')).toBeNull()
  }
)

test("with no accounts the mail page is เมล with a ไปตั้งค่า button to /settings", async () => {
  const source = createFixtureSource("normal")
  const data = { ...(await loadHome(source)), accounts: [] }
  render(<MailScreen data={data} day={DAY_LABEL} source={source} composer={exampleComposer} />)
  expect(screen.getByRole("heading", { level: 1, name: "เมล" })).toBeTruthy()
  expect(screen.getByText("ยังไม่มีบัญชีเมล")).toBeTruthy()
  expect(screen.getByText("เพิ่มบัญชี Gmail ที่หน้าตั้งค่า แล้วเมลทุกบัญชีจะมารวมที่นี่")).toBeTruthy()
  expect(screen.getByRole("link", { name: "ไปตั้งค่า" }).getAttribute("href")).toBe("/mailbox/settings")
  expect(screen.queryAllByTestId("person-card")).toHaveLength(0)
})

test("with accounts the mail page is the home page", async () => {
  const source = createFixtureSource("normal")
  render(<MailScreen data={await loadHome(source)} day={DAY_LABEL} source={source} composer={exampleComposer} />)
  expect(screen.getByRole("heading", { level: 1, name: "คน 2" })).toBeTruthy()
  expect(screen.queryByRole("link", { name: "ไปตั้งค่า" })).toBeNull()
})
