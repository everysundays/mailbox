import { mkdtempSync, rmSync } from "node:fs"
import http from "node:http"
import type { AddressInfo } from "node:net"
import os from "node:os"
import path from "node:path"
import type { AlertKeys } from "@/alerts/order"
import { savePublicKey } from "@/alerts/saved"
import { answerWatcher } from "@/alerts/watcher-orders"
import { BASE_PATH } from "@/base-path"
import { exampleKeys } from "../alerts/example-phone"
import { saveKeys, saveSettings } from "../../watcher/folder"

export type AppMode = "healthy" | "old-mail" | "bad-gateway" | "silent"

const HEALTH_STATUS = new Map<AppMode, number>([
  ["healthy", 200],
  ["old-mail", 503],
  ["bad-gateway", 502],
])

export async function startFakeApp() {
  const root = mkdtempSync(path.join(os.tmpdir(), "mailbox-watcher-"))
  const dataDir = path.join(root, "singkal")
  const folder = path.join(root, "jingjork")
  const keys: AlertKeys = exampleKeys()
  const answers: Array<AppMode> = []
  let mode: AppMode = "healthy"

  const server = http.createServer((request, response) => {
    const url = `http://${request.headers.host}${request.url}`
    const now = answers.shift() ?? mode
    if (now === "silent") return request.socket.destroy()
    if (request.url === `${BASE_PATH}/api/health`) {
      response.writeHead(HEALTH_STATUS.get(now) ?? 500)
      return response.end(JSON.stringify({ healthy: now === "healthy" }))
    }
    const headers = { authorization: request.headers.authorization ?? "" }
    void answerWatcher(new Request(url, { method: request.method, headers }), dataDir).then(async (answer) => {
      response.writeHead(answer.status)
      response.end(await answer.text())
    })
  })
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve))
  const { port } = server.address() as AddressInfo

  savePublicKey(dataDir, keys.publicKey)
  saveKeys(folder, keys)
  saveSettings(folder, { appAddress: `http://127.0.0.1:${port}${BASE_PATH}` })

  return {
    root,
    dataDir,
    folder,
    keys,
    turn: (next: AppMode) => {
      mode = next
    },
    answerOnce: (...once: Array<AppMode>) => answers.push(...once),
    stop: () => {
      server.closeAllConnections()
      server.close()
      rmSync(root, { recursive: true, force: true })
    },
  }
}
