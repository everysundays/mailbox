import { expect, test } from "vitest"
import { ACCOUNT_TONES, accountTone, accountToneFor } from "@/mail/account-tone"
import type { Account } from "@/mail/source"

const accounts: Array<Account> = ["a", "b", "c", "d", "e", "f"].map((id) => ({
  id,
  address: `${id}@example.com`,
  state: "ok",
}))

test("the four account colours go in order and start over after the fourth", () => {
  expect(ACCOUNT_TONES).toEqual(["bg-account-1", "bg-account-2", "bg-account-3", "bg-account-4"])
  expect([0, 1, 2, 3, 4, 5, 8].map(accountTone)).toEqual([
    "bg-account-1",
    "bg-account-2",
    "bg-account-3",
    "bg-account-4",
    "bg-account-1",
    "bg-account-2",
    "bg-account-1",
  ])
})

test("an address takes the colour of its account's place in the list", () => {
  expect(accountToneFor(accounts, "a@example.com")).toBe("bg-account-1")
  expect(accountToneFor(accounts, "d@example.com")).toBe("bg-account-4")
  expect(accountToneFor(accounts, "e@example.com")).toBe("bg-account-1")
  expect(accountToneFor(accounts, "missing@example.com")).toBeUndefined()
})
