import { spawn } from "node:child_process"
import { mkdtempSync, rmSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, beforeEach, expect, test } from "vitest"
import { withStore } from "@/gmail/store"

const WRITER_SCRIPT = path.join(import.meta.dirname, "store-writer.ts")
const ACCOUNT_ID = "concurrent"
const WRITERS = ["web", "worker"]
const ROUNDS = 300

let dataDir: string

interface WriterExit {
  code: number | null
  stderr: string
}

function startWriter(writer: string) {
  return new Promise<WriterExit>((resolve) => {
    const child = spawn(
      process.execPath,
      ["--import", "tsx", WRITER_SCRIPT, dataDir, ACCOUNT_ID, writer, String(ROUNDS)],
      { stdio: ["ignore", "ignore", "pipe"] }
    )
    const stderr: Array<Buffer> = []
    child.stderr.on("data", (chunk: Buffer) => stderr.push(chunk))
    child.on("close", (code) =>
      resolve({ code, stderr: Buffer.concat(stderr).toString("utf8") })
    )
  })
}

beforeEach(() => {
  dataDir = mkdtempSync(path.join(os.tmpdir(), "mailbox-writers-"))
})

afterEach(() => rmSync(dataDir, { recursive: true, force: true }))

test("the web and the worker write one database at once without a lock error", async () => {
  const exits = await Promise.all(WRITERS.map(startWriter))

  exits.forEach((exit) => expect(exit).toEqual({ code: 0, stderr: "" }))
  withStore(dataDir, ACCOUNT_ID, (store) => {
    expect(store.messagesSince(0)).toHaveLength(WRITERS.length * ROUNDS)
    expect(store.senderRules().size).toBe(WRITERS.length * ROUNDS)
  })
}, 60_000)
