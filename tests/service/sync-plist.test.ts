import { execFileSync } from "node:child_process"
import { accessSync, constants } from "node:fs"
import path from "node:path"
import { expect, test } from "vitest"

const REPO = path.resolve(import.meta.dirname, "..", "..")
const SERVICE_SCRIPT = path.join(REPO, "scripts", "service.ts")
const PLACEHOLDER = /__[A-Z_]+__/

function renderedSync() {
  const xml = execFileSync(
    process.execPath,
    ["--import", "tsx", SERVICE_SCRIPT, "render", "sync"],
    { cwd: REPO, encoding: "utf8" }
  )
  const json = execFileSync("plutil", ["-convert", "json", "-o", "-", "-"], {
    input: xml,
    encoding: "utf8",
  })
  return { xml, plist: JSON.parse(json) as SyncPlist }
}

interface SyncPlist {
  ProgramArguments: Array<string>
  EnvironmentVariables: { PATH: string; MAILBOX_BACKUP_MACHINE: string }
  WorkingDirectory: string
  RunAtLoad: boolean
  KeepAlive: boolean
}

test("the sync agent starts at login, comes back when it stops, and finds node without the login shell", () => {
  const { xml, plist } = renderedSync()
  expect(xml).not.toMatch(PLACEHOLDER)
  expect(plist.RunAtLoad).toBe(true)
  expect(plist.KeepAlive).toBe(true)
  expect(plist.WorkingDirectory).toBe(REPO)
  const [npm, ...args] = plist.ProgramArguments
  expect(args).toEqual(["run", "sync:loop"])
  const nodeBin = path.dirname(npm)
  expect(plist.EnvironmentVariables.PATH.split(":")[0]).toBe(nodeBin)
  expect(plist.EnvironmentVariables.MAILBOX_BACKUP_MACHINE).toBe("jingjork")
  ;[npm, path.join(nodeBin, "node")].forEach((file) =>
    accessSync(file, constants.X_OK)
  )
})
