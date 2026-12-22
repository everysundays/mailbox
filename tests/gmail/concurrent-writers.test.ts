import { mkdtempSync, rmSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, beforeEach, expect, test } from "vitest"
import { withStore } from "@/gmail/store"
import { runScript } from "./run-script"

const WRITER_SCRIPT = path.join(import.meta.dirname, "store-writer.ts")
const ACCOUNT_ID = "concurrent"
const WRITERS = ["web", "worker"]
const ROUNDS = 300

let dataDir: string

function startWriter(writer: string, accountId = ACCOUNT_ID) {
  return runScript(WRITER_SCRIPT, [dataDir, accountId, writer, String(ROUNDS)])
}

beforeEach(() => {
  dataDir = mkdtempSync(path.join(os.tmpdir(), "mailbox-writers-"))
})

afterEach(() => rmSync(dataDir, { recursive: true, force: true }))

test("the web and the worker write one database at once without a lock error", async () => {
  const exits = await Promise.all(WRITERS.map((writer) => startWriter(writer)))

  exits.forEach((exit) => expect(exit).toEqual({ code: 0, signal: null, stderr: "" }))
  withStore(dataDir, ACCOUNT_ID, (store) => {
    expect(store.messagesSince(0)).toHaveLength(WRITERS.length * ROUNDS)
    expect(store.senderRules().size).toBe(WRITERS.length * ROUNDS)
  })
}, 60_000)

test("the web and the worker write different accounts of the one database at once and nothing mixes", async () => {
  const exits = await Promise.all(WRITERS.map((writer) => startWriter(writer, writer)))

  exits.forEach((exit) => expect(exit).toEqual({ code: 0, signal: null, stderr: "" }))
  WRITERS.forEach((writer) =>
    withStore(dataDir, writer, (store) => {
      const senders = store.messagesSince(0).map((message) => message.sender)
      expect(senders).toEqual(Array(ROUNDS).fill(`${writer}@example.test`))
      expect(store.senderRules().size).toBe(WRITERS.length * ROUNDS)
    })
  )
}, 60_000)
