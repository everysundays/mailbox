import { spawn } from "node:child_process"
import type { ChildProcess } from "node:child_process"
import { readFileSync } from "node:fs"
import http from "node:http"
import net from "node:net"
import path from "node:path"
import { BASE_PATH } from "@/base-path"

export const REPO = path.resolve(import.meta.dirname, "..", "..")
export const VITE_BIN = "node_modules/vite/bin/vite.js"
const START_TIMEOUT_MS = 30_000

const UNREADABLE_CONTENT = new Map([[".env.example", "GOOGLE_CLIENT_ID="]])

export const REPO_FILES = [
  "README.md",
  ".env.example",
  "package.json",
  "package-lock.json",
  "tsconfig.json",
  "vite.config.ts",
  "server/start.ts",
  "scripts/service.ts",
  "launchd/co.everysundays.mailbox.sync.plist",
  "node_modules/.package-lock.json",
  "node_modules/vite/package.json",
  "node_modules/.bin/vite",
  "dist/server/server.js",
]

function withExtension(file: string, extension: string) {
  return file.slice(0, file.length - path.extname(file).length) + extension
}

export const SERVER_SOURCE = "src/gmail/oauth.ts"
export const SOURCE_SPELLINGS = [
  (file: string) => `${BASE_PATH}/${file}?raw`,
  (file: string) => `${BASE_PATH}/${file}?import`,
  (file: string) => `${BASE_PATH}/${file}?import&raw`,
  (file: string) => `${BASE_PATH}/${withExtension(file, ".js")}?raw`,
  (file: string) => `${BASE_PATH}/${withExtension(file, "")}?raw`,
  (file: string) => `${BASE_PATH}/@id${REPO}/${file}?raw`,
]

export const SPELLINGS = [
  (file: string) => `${BASE_PATH}/${file}`,
  (file: string) => `${BASE_PATH}/${file}?raw`,
  (file: string) => `${BASE_PATH}/src/../${file}`,
  (file: string) => `${BASE_PATH}/%2e%2e/${file}`,
  (file: string) => `/${file}`,
  (file: string) => `${BASE_PATH}/${withExtension(file, ".js")}`,
  (file: string) => `${BASE_PATH}/${withExtension(file, ".js")}?raw`,
  (file: string) => `${BASE_PATH}/${withExtension(file, "")}?raw`,
  (file: string) => `${BASE_PATH}/@id${REPO}/${file}`,
  (file: string) => `${BASE_PATH}/@id${REPO}/${file}?raw`,
]

export type Reply = { status: number; body: string }

function longestLine(file: string) {
  return readFileSync(file, "utf8")
    .split("\n")
    .reduce((longest, line) => (line.length > longest.length ? line : longest))
}

export function contentOf(file: string) {
  return UNREADABLE_CONTENT.get(file) ?? longestLine(file)
}

function freePort() {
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

async function waitForServer(port: number) {
  const deadline = Date.now() + START_TIMEOUT_MS
  while (Date.now() < deadline) {
    try {
      return await getRaw(port, `${BASE_PATH}/`)
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 100))
    }
  }
  throw new Error(`no server on port ${port} after ${START_TIMEOUT_MS} ms`)
}

export async function startServer(
  command: string,
  args: (port: number) => string[],
  env: NodeJS.ProcessEnv,
  cwd = REPO
) {
  const port = await freePort()
  const server: ChildProcess = spawn(command, args(port), {
    cwd,
    env: { ...process.env, ...env, PORT: String(port) },
    stdio: "ignore",
    detached: true,
  })
  const stop = () => {
    if (server.exitCode === null) process.kill(-server.pid!, "SIGTERM")
  }
  try {
    await waitForServer(port)
  } catch (error) {
    stop()
    throw error
  }
  return { port, stop }
}
