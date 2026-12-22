import { readFileSync } from "node:fs"
import http from "node:http"
import net from "node:net"
import { BASE_PATH } from "@/base-path"

export const ENV_FILE = { file: ".env.example", content: "GOOGLE_CLIENT_ID=" }

export const REPO_FILES = [
  "README.md",
  "package.json",
  "package-lock.json",
  "tsconfig.json",
  "vite.config.ts",
  "server/start.ts",
  "scripts/service.ts",
  "launchd/co.everysundays.mailbox.sync.plist",
]

export const SPELLINGS = [
  (file: string) => `${BASE_PATH}/${file}`,
  (file: string) => `${BASE_PATH}/${file}?raw`,
  (file: string) => `${BASE_PATH}/src/../${file}`,
  (file: string) => `${BASE_PATH}/%2e%2e/${file}`,
  (file: string) => `/${file}`,
]

export type Reply = { status: number; body: string }

function longestLine(file: string) {
  return readFileSync(file, "utf8")
    .split("\n")
    .reduce((longest, line) => (line.length > longest.length ? line : longest))
}

export function withContent(files: string[]) {
  return files.map((file) => ({ file, content: longestLine(file) }))
}

export function freePort() {
  return new Promise<number>((resolve, reject) => {
    const probe = net.createServer()
    probe.once("error", reject)
    probe.listen(0, "127.0.0.1", () => {
      const address = probe.address()
      const port = typeof address === "object" && address ? address.port : 0
      probe.close(() => resolve(port))
    })
  })
}

export function getRaw(port: number, requestPath: string) {
  return new Promise<Reply>((resolve, reject) => {
    const request = http.get(
      { host: "127.0.0.1", port, path: requestPath },
      (response) => {
        const chunks: Buffer[] = []
        response.on("data", (chunk: Buffer) => chunks.push(chunk))
        response.on("end", () =>
          resolve({
            status: response.statusCode ?? 0,
            body: Buffer.concat(chunks).toString("utf8"),
          })
        )
      }
    )
    request.once("error", reject)
  })
}

export async function waitForServer(port: number, timeoutMs: number) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    try {
      return await getRaw(port, `${BASE_PATH}/`)
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 100))
    }
  }
  throw new Error(`no server on port ${port} after ${timeoutMs} ms`)
}
