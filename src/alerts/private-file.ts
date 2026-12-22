import {
  chmodSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from "node:fs"
import path from "node:path"

const PRIVATE_FILE_MODE = 0o600
const PRIVATE_FOLDER_MODE = 0o700

function isMissingOrBroken(error: unknown) {
  return (
    error instanceof SyntaxError ||
    (error as NodeJS.ErrnoException).code === "ENOENT"
  )
}

export function readPrivateJson<T>(file: string): T | undefined {
  try {
    return JSON.parse(readFileSync(file, "utf8")) as T
  } catch (error) {
    if (isMissingOrBroken(error)) return undefined
    throw error
  }
}

export function writePrivateJson(file: string, value: unknown) {
  mkdirSync(path.dirname(file), { recursive: true, mode: PRIVATE_FOLDER_MODE })
  const next = `${file}.${process.pid}.next`
  writeFileSync(next, JSON.stringify(value), { mode: PRIVATE_FILE_MODE })
  chmodSync(next, PRIVATE_FILE_MODE)
  renameSync(next, file)
}
