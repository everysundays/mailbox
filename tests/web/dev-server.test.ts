import path from "node:path"
import { afterAll, beforeAll, describe, expect, test } from "vitest"
import { BASE_PATH } from "@/base-path"
import {
  REPO_FILES,
  SERVER_SOURCE,
  SOURCE_SPELLINGS,
  SPELLINGS,
  VITE_BIN,
  contentOf,
  getRaw,
  startServer,
} from "./served-files"

const REPO = path.resolve(import.meta.dirname, "..", "..")

let server: Awaited<ReturnType<typeof startServer>> | undefined

function port() {
  return server?.port ?? 0
}

beforeAll(async () => {
  server = await startServer(
    process.execPath,
    (listenPort) => [
      VITE_BIN,
      "dev",
      "--port",
      String(listenPort),
      "--strictPort",
      "--bypass-lock",
    ],
    {}
  )
}, 60_000)

afterAll(() => {
  server?.stop()
})

describe("dev server", () => {
  test("serves the app and its modules under the base path", async () => {
    const home = await getRaw(port(), `${BASE_PATH}/`)
    expect(home.status).toBe(200)
    expect(home.body).toContain("<title>mailbox</title>")
    for (const module of ["@vite/client", "src/router.tsx", "manifest.json"]) {
      expect((await getRaw(port(), `${BASE_PATH}/${module}`)).status).toBe(200)
    }
  })

  test.each(REPO_FILES)("does not serve %s", async (file) => {
    const content = contentOf(file)
    const fsSpelling = `${BASE_PATH}/@fs${path.join(REPO, file)}`
    for (const requestPath of [
      ...SPELLINGS.map((spell) => spell(file)),
      fsSpelling,
    ]) {
      const reply = await getRaw(port(), requestPath)
      expect(reply.status, requestPath).not.toBe(200)
      expect(reply.body, requestPath).not.toContain(content)
    }
  })

  test("does not serve the raw source of src files", async () => {
    const content = contentOf(SERVER_SOURCE)
    for (const spell of SOURCE_SPELLINGS) {
      const reply = await getRaw(port(), spell(SERVER_SOURCE))
      expect(reply.status, spell(SERVER_SOURCE)).not.toBe(200)
      expect(reply.body, spell(SERVER_SOURCE)).not.toContain(content)
    }
  })
})
