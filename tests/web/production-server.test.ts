import { execFileSync } from "node:child_process"
import { afterAll, beforeAll, describe, expect, test } from "vitest"
import { BASE_PATH } from "@/base-path"
import {
  REPO_FILES,
  SPELLINGS,
  VITE_BIN,
  contentOf,
  getRaw,
  startServer,
} from "./served-files"

const BUILD_FILES = ["src/config.ts", "dist/server/server.js"]

let server: Awaited<ReturnType<typeof startServer>> | undefined

function port() {
  return server?.port ?? 0
}

beforeAll(async () => {
  execFileSync(process.execPath, [VITE_BIN, "build"], { stdio: "ignore" })
  server = await startServer(() => ["server/start.ts"], { HOST: "127.0.0.1" })
}, 60_000)

afterAll(() => {
  server?.stop()
})

describe("production server", () => {
  test("serves the app and its client files under the base path", async () => {
    const home = await getRaw(port(), `${BASE_PATH}/`)
    expect(home.status).toBe(200)
    expect(home.body).toContain("<title>mailbox</title>")

    const manifest = await getRaw(port(), `${BASE_PATH}/manifest.json`)
    expect(manifest.status).toBe(200)
    expect(JSON.parse(manifest.body).start_url).toBeDefined()

    const asset = home.body.match(/\/mailbox\/assets\/[^"]+\.js/)?.[0]
    expect(asset).toBeDefined()
    expect((await getRaw(port(), asset!)).status).toBe(200)
  })

  test.each([...REPO_FILES, ...BUILD_FILES])(
    "does not serve %s",
    async (file) => {
      const content = contentOf(file)
      for (const spell of SPELLINGS) {
        const reply = await getRaw(port(), spell(file))
        expect(reply.status, spell(file)).not.toBe(200)
        expect(reply.body, spell(file)).not.toContain(content)
      }
    }
  )
})
