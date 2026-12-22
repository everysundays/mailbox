import { spawn } from "node:child_process"
import { once } from "node:events"
import path from "node:path"
import { afterEach, expect, test, vi } from "vitest"
import { saveSenderRules } from "@/gmail/store"
import { makeBackupMachine } from "../backup/backup-machine"
import { launchdEnv, makeAppFolder } from "./app-folder"

const NO_GMAIL_PORT = 9

const machine = makeBackupMachine()
const folder = makeAppFolder({})

afterEach(() => {
  folder.remove()
  machine.remove()
})

async function workerUntil(env: Record<string, string>, ready: (output: string) => void) {
  const base = launchdEnv(folder.home, NO_GMAIL_PORT)
  const worker = spawn(process.execPath, ["--import", "tsx", "scripts/sync.ts"], {
    cwd: folder.root,
    env: { ...base, ...env, FAKE_ROOT: machine.at(), PATH: `${machine.at("bin")}:${base.PATH}` },
    stdio: ["ignore", "pipe", "inherit"],
  })
  let output = ""
  worker.stdout.on("data", (chunk: Buffer) => (output += chunk.toString("utf8")))
  try {
    await vi.waitFor(() => ready(output), { timeout: 20_000 })
  } finally {
    worker.kill()
    await once(worker, "exit")
  }
}

test("the running worker copies the database only when a machine is named for it", async () => {
  saveSenderRules(path.join(folder.root, "data"), [["news@shop.example.test", "drop"]])
  await workerUntil({}, (output) => expect(output).toContain("sync every"))
  expect(machine.calls()).toEqual([])
  await workerUntil({ MAILBOX_BACKUP_MACHINE: "jingjork" }, (output) =>
    expect(output).toContain("is on jingjork, 1 kept")
  )
  expect(machine.files()).toHaveLength(1)
}, 60_000)
