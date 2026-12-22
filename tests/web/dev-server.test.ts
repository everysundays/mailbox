import path from "node:path"
import { createServer } from "vite"
import type { ViteDevServer } from "vite"
import { afterAll, beforeAll, describe, expect, test } from "vitest"
import { BASE_PATH } from "@/base-path"
import {
  ENV_FILE,
  REPO_FILES,
  SPELLINGS,
  freePort,
  getRaw,
  withContent,
} from "./served-files"

const REPO = path.resolve(import.meta.dirname, "..", "..")

let port = 0
let server: ViteDevServer | undefined

beforeAll(async () => {
  port = await freePort()
  server = await createServer({
    configFile: path.join(REPO, "vite.config.ts"),
    logLevel: "silent",
    server: { host: "127.0.0.1", port, strictPort: true, hmr: false },
  })
  await server.listen()
}, 60_000)

afterAll(async () => {
  await server?.close()
})

describe("dev server", () => {
  test("serves the app and its modules under the base path", async () => {
    const home = await getRaw(port, `${BASE_PATH}/`)
    expect(home.status).toBe(200)
    expect(home.body).toContain("<title>mailbox</title>")
    expect((await getRaw(port, `${BASE_PATH}/@vite/client`)).status).toBe(200)
    expect((await getRaw(port, `${BASE_PATH}/src/router.tsx`)).status).toBe(200)
    expect((await getRaw(port, `${BASE_PATH}/manifest.json`)).status).toBe(200)
  })

  test.each([...withContent(REPO_FILES), ENV_FILE])(
    "does not serve $file",
    async ({ file, content }) => {
      const fsSpelling = `${BASE_PATH}/@fs${path.join(REPO, file)}`
      for (const requestPath of [
        ...SPELLINGS.map((spell) => spell(file)),
        fsSpelling,
      ]) {
        const reply = await getRaw(port, requestPath)
        expect(reply.status, requestPath).not.toBe(200)
        expect(reply.body, requestPath).not.toContain(content)
      }
    }
  )
})
