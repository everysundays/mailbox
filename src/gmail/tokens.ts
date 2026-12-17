import { createHash } from "node:crypto"
import {
  chmodSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from "node:fs"
import path from "node:path"

export const TOKEN_FILE_MODE = 0o600
const ACCOUNTS_DIR_MODE = 0o700
const TOKEN_FILE_EXTENSION = ".json"
const ACCOUNT_ID_LENGTH = 16

export interface StoredTokens {
  access_token?: string | null
  refresh_token?: string | null
  expiry_date?: number | null
  scope?: string
  token_type?: string | null
  id_token?: string | null
}

export interface AccountFile {
  accountId: string
  emailAddress: string
  tokens: StoredTokens
}

export function accountIdFor(emailAddress: string) {
  return createHash("sha256")
    .update(emailAddress.trim().toLowerCase())
    .digest("hex")
    .slice(0, ACCOUNT_ID_LENGTH)
}

export function tokenFilePath(accountsDir: string, accountId: string) {
  return path.join(accountsDir, `${accountId}${TOKEN_FILE_EXTENSION}`)
}

export function saveAccountFile(accountsDir: string, account: AccountFile) {
  mkdirSync(accountsDir, { recursive: true, mode: ACCOUNTS_DIR_MODE })
  const file = tokenFilePath(accountsDir, account.accountId)
  writeFileSync(file, JSON.stringify(account), { mode: TOKEN_FILE_MODE })
  chmodSync(file, TOKEN_FILE_MODE)
  return file
}

export function loadAccountFile(
  accountsDir: string,
  accountId: string
): AccountFile {
  const file = tokenFilePath(accountsDir, accountId)
  try {
    return JSON.parse(readFileSync(file, "utf8")) as AccountFile
  } catch (error) {
    throw new Error(`Cannot read token file for account ${accountId}`, {
      cause: error,
    })
  }
}

export function listAccountIds(accountsDir: string) {
  try {
    return readdirSync(accountsDir)
      .filter((name) => name.endsWith(TOKEN_FILE_EXTENSION))
      .map((name) => name.slice(0, -TOKEN_FILE_EXTENSION.length))
      .sort()
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return []
    throw new Error(`Cannot list accounts in ${accountsDir}`, { cause: error })
  }
}
