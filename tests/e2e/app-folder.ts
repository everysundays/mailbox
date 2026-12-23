import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { REPO } from "../web/served-files"

const COPIED = ["package.json"]
const LINKED = ["node_modules", "scripts", "server", "src", "dist", "tsconfig.json"]
const GOOGLE_TO_FAKE = path.join(import.meta.dirname, "google-to-fake.ts")
const EXECUTABLE = 0o755

const FAKE_CLAUDE = `#!${process.execPath}
const chunks = []
process.stdin.on("data", (chunk) => chunks.push(chunk))
process.stdin.on("end", () => {
  const prompt = Buffer.concat(chunks).toString("utf8")
  const [, kind] = prompt.match(/kind-is-([^\\s"\\\\]+)/) ?? []
  const [, summary] = prompt.match(/summary-is-([^\\s"\\\\]+)/) ?? []
  const heads = prompt.includes("Sort each numbered email")
    ? JSON.parse(prompt.slice(prompt.indexOf("<mail_data>\\n") + 12, prompt.lastIndexOf("</mail_data>")))
    : undefined
  const answer = heads
    ? Object.fromEntries(Object.keys(heads).map((number) => [number, heads[number].includes("sale-") ? "โฆษณา" : ""]))
    : prompt.includes('"reply"')
    ? { reply: prompt.includes('"previous"') ? "ยินดีครับ" : "ได้ครับ" }
    : prompt.includes("Suggest a rule")
    ? { rule: "look" }
    : prompt.includes("Say in Thai")
      ? { summary }
      : { kind, action: "", suspicious: false }
  console.log(JSON.stringify({ result: JSON.stringify(answer) }))
})
`

export function makeAppFolder(settings: Record<string, string>) {
  const root = mkdtempSync(path.join(os.tmpdir(), "mailbox-e2e-"))
  const home = path.join(root, "home")
  const claude = path.join(root, "claude")
  mkdirSync(home)
  COPIED.forEach((name) => copyFileSync(path.join(REPO, name), path.join(root, name)))
  LINKED.forEach((name) => symlinkSync(path.join(REPO, name), path.join(root, name)))
  writeFileSync(claude, FAKE_CLAUDE)
  chmodSync(claude, EXECUTABLE)
  const lines = Object.entries({ ...settings, MAILBOX_CLAUDE_PATH: claude })
  writeFileSync(path.join(root, ".env"), lines.map(([name, value]) => `${name}=${value}\n`).join(""))
  return { root, home, remove: () => rmSync(root, { recursive: true, force: true }) }
}

export function launchdEnv(home: string, gmailPort: number) {
  return {
    HOME: home,
    PATH: `${path.dirname(process.execPath)}:/usr/bin:/bin`,
    TMPDIR: os.tmpdir(),
    NODE_OPTIONS: `--import=${GOOGLE_TO_FAKE}`,
    FAKE_GMAIL_PORT: String(gmailPort),
  }
}
