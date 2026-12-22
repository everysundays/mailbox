import { existsSync } from "node:fs"
import path from "node:path"
import type { Connect, Plugin } from "vite"
import { BASE_PATH } from "../src/base-path.ts"

const WEB_SOURCE_DIRS = new Set(["src", "node_modules"])
const ALLOWED_DOT_DIRS = new Set([".vite"])
const SCRIPT_EXTENSIONS = new Set([
  ".js",
  ".mjs",
  ".cjs",
  ".jsx",
  ".ts",
  ".mts",
  ".cts",
  ".tsx",
])
const WEB_EXTENSIONS = new Set([
  ...SCRIPT_EXTENSIONS,
  ".css",
  ".map",
  ".woff",
  ".woff2",
  ".ttf",
  ".otf",
  ".svg",
  ".png",
  ".jpg",
  ".jpeg",
  ".gif",
  ".webp",
  ".avif",
  ".ico",
])
const FS_PREFIX = "/@fs/"
const BROWSER_ENVIRONMENT = "client"
const UNSERVED_CODE = "ERR_LOAD_URL"

type FileRequest = { file: string; query: URLSearchParams }

function splitQuery(url: string) {
  const [pathname, query = ""] = url.split("?")
  return { pathname, query: new URLSearchParams(query) }
}

function withoutBase(pathname: string) {
  return pathname.startsWith(`${BASE_PATH}/`)
    ? pathname.slice(BASE_PATH.length)
    : pathname
}

function requestedFile(root: string, pathname: string) {
  return pathname.startsWith(FS_PREFIX)
    ? path.resolve(pathname.slice(FS_PREFIX.length - 1))
    : path.join(root, pathname)
}

function parseRequestUrl(root: string, requestUrl: string): FileRequest | null {
  const { pathname, query } = splitQuery(requestUrl)
  try {
    const decoded = path.posix.resolve("/", decodeURIComponent(pathname))
    return { file: requestedFile(root, withoutBase(decoded)), query }
  } catch {
    return null
  }
}

function hasHiddenSegment(segments: string[]) {
  return segments.some(
    (segment) => segment.startsWith(".") && !ALLOWED_DOT_DIRS.has(segment)
  )
}

function asksForSource(query: URLSearchParams, extension: string) {
  return (
    query.has("raw") ||
    (query.has("import") && SCRIPT_EXTENSIONS.has(extension))
  )
}

function isWebFile(root: string, { file, query }: FileRequest) {
  const relative = path.relative(root, file)
  if (relative.startsWith("..") || path.isAbsolute(relative)) return false
  const segments = relative.split(path.sep)
  const extension = path.extname(file).toLowerCase()
  if (!WEB_SOURCE_DIRS.has(segments[0])) return false
  if (hasHiddenSegment(segments)) return false
  if (!WEB_EXTENSIONS.has(extension)) return false
  return !asksForSource(query, extension)
}

export function isNonWebFile(root: string, requestUrl: string) {
  const request = parseRequestUrl(root, requestUrl)
  if (request === null) return true
  if (request.file === root || !existsSync(request.file)) return false
  return !isWebFile(root, request)
}

export function isNonWebModule(root: string, id: string) {
  const { pathname, query } = splitQuery(id)
  if (!path.isAbsolute(pathname) || !existsSync(pathname)) return false
  return !isWebFile(root, { file: pathname, query })
}

function requestGuard(): Plugin {
  return {
    name: "mailbox:dev-request-guard",
    apply: "serve",
    configureServer: (server) => {
      const root = server.config.root
      const guard: Connect.NextHandleFunction = (req, res, next) => {
        if (!isNonWebFile(root, req.url ?? "")) return next()
        res.writeHead(404, { "content-type": "text/plain" })
        res.end("Not Found")
      }
      server.middlewares.use(guard)
    },
  }
}

function browserModuleGuard(): Plugin {
  let root = ""
  return {
    name: "mailbox:dev-browser-module-guard",
    apply: "serve",
    enforce: "pre",
    applyToEnvironment: (environment) =>
      environment.name === BROWSER_ENVIRONMENT,
    configResolved: (config) => {
      root = config.root
    },
    load: (id) => {
      if (isNonWebModule(root, id))
        throw Object.assign(new Error("Not Found"), { code: UNSERVED_CODE })
      return null
    },
  }
}

export function devFileGuard(): Plugin[] {
  return [requestGuard(), browserModuleGuard()]
}
