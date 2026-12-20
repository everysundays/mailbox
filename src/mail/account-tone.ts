import type { Account } from "@/mail/source"

export const ACCOUNT_TONES = ["bg-account-1", "bg-account-2", "bg-account-3", "bg-account-4"] as const

export type AccountTone = (typeof ACCOUNT_TONES)[number]

export function accountTone(order: number): AccountTone {
  return ACCOUNT_TONES[order % ACCOUNT_TONES.length]
}

export function accountToneFor(accounts: Array<Account>, address: string): AccountTone | undefined {
  const order = accounts.findIndex((account) => account.address === address)
  return order < 0 ? undefined : accountTone(order)
}
