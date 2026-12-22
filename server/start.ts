import path from "node:path"
import { pathToFileURL } from "node:url"
import { serve } from "srvx"
import { createWebHandler } from "./web-handler.ts"

const DEFAULT_HOST = "127.0.0.1"
const DEFAULT_PORT = 3000
const BUILD_DIR = path.resolve(import.meta.dirname, "..", "dist")
const CLIENT_DIR = path.join(BUILD_DIR, "client")
const SERVER_ENTRY = path.join(BUILD_DIR, "server", "server.js")

const app = await import(pathToFileURL(SERVER_ENTRY).href)

serve({
  hostname: process.env.HOST || DEFAULT_HOST,
  port: Number(process.env.PORT) || DEFAULT_PORT,
  fetch: createWebHandler({
    clientDir: CLIENT_DIR,
    renderApp: app.default.fetch,
  }),
})
