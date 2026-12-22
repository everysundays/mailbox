import { execFileSync, spawn } from "node:child_process"
import type { ChildProcess } from "node:child_process"
import { afterAll, beforeAll, describe, expect, test } from "vitest"
import { BASE_PATH } from "@/base-path"
import {
  ENV_FILE,
  REPO_FILES,
  SPELLINGS,
  freePort,
  getRaw,
  waitForServer,
  withContent,
} from "./served-files"

const BUILD_FILES = ["src/config.ts", "dist/server/server.js"]
const START_TIMEOUT_MS = 15_000

let port = 0
let server: ChildProcess | undefined

beforeAll(async () => {
  execFileSync("npx", ["vite", "build"], { stdio: "ignore" })
  port = await freePort()
  server = spawn(process.execPath, ["server/start.ts"], {
    env: { ...process.env, HOST: "127.0.0.1", PORT: String(port) },
    stdio: "ignore",
  })
  await waitForServer(port, START_TIMEOUT_MS)
}, 60_000)

afterAll(() => {
  server?.kill()
})

describe("production server", () => {
  test("serves the app and its client files under the base path", async () => {
    const home = await getRaw(port, `${BASE_PATH}/`)
    expect(home.status).toBe(200)
    expect(home.body).toContain("<title>mailbox</title>")

    const manifest = await getRaw(port, `${BASE_PATH}/manifest.json`)
    expect(manifest.status).toBe(200)
    expect(JSON.parse(manifest.body).start_url).toBeDefined()

    const asset = home.body.match(/\/mailbox\/assets\/[^"]+\.js/)?.[0]
    expect(asset).toBeDefined()
    expect((await getRaw(port, asset!)).status).toBe(200)
  })

  test.each([...withContent([...REPO_FILES, ...BUILD_FILES]), ENV_FILE])(
    "does not serve $file",
    async ({ file, content }) => {
      for (const spell of SPELLINGS) {
        const reply = await getRaw(port, spell(file))
        expect(reply.status, spell(file)).not.toBe(200)
        expect(reply.body, spell(file)).not.toContain(content)
      }
    }
  )
})
