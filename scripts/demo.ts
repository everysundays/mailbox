import { spawnSync } from "node:child_process"
import { existsSync, mkdtempSync, rmSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { BASE_PATH } from "../src/base-path"

const REPO = path.resolve(import.meta.dirname, "..")
const BUILT_SERVER = path.join(REPO, "dist", "server", "server.js")
const HOST = "127.0.0.1"
const PORT = process.env.PORT || "3100"
const PRIVATE_SETTING = /^(GOOGLE|MAILBOX)_/

const root = mkdtempSync(path.join(os.tmpdir(), "mailbox-demo-"))
process.on("exit", () => rmSync(root, { recursive: true, force: true }))

for (const name of Object.keys(process.env)) {
  if (PRIVATE_SETTING.test(name)) delete process.env[name]
}
Object.assign(process.env, {
  HOST,
  PORT,
  MAILBOX_SOURCE: "fixtures",
  MAILBOX_ACCOUNTS_DIR: path.join(root, "accounts"),
  MAILBOX_DATA_DIR: path.join(root, "data"),
})
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => process.exit(0))
}

if (!existsSync(BUILT_SERVER)) {
  const { status } = spawnSync("npm", ["run", "build"], { cwd: REPO, stdio: "inherit" })
  if (status !== 0) process.exit(1)
}
await import("../server/start")
console.log(`mailbox demo with example mail: http://${HOST}:${PORT}${BASE_PATH}/`)
