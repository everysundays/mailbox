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

type ParsedRequest = { pathname: string; query: URLSearchParams }

function parseRequest(requestUrl: string): ParsedRequest | null {
  const [pathname, query = ""] = requestUrl.split("?")
  try {
    return {
      pathname: path.posix.resolve("/", decodeURIComponent(pathname)),
      query: new URLSearchParams(query),
    }
  } catch {
    return null
  }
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

function isWebSourceFile(segments: string[], request: ParsedRequest) {
  const extension = path.extname(segments[segments.length - 1]).toLowerCase()
  if (hasHiddenSegment(segments)) return false
  if (!WEB_EXTENSIONS.has(extension)) return false
  return !asksForSource(request.query, extension)
}

export function isNonWebFile(root: string, requestUrl: string) {
  const request = parseRequest(requestUrl)
  if (request === null) return true
  const file = requestedFile(root, withoutBase(request.pathname))
  const relative = path.relative(root, file)
  if (relative === "" || relative.startsWith("..") || path.isAbsolute(relative))
    return false
  if (!existsSync(file)) return false
  const segments = relative.split(path.sep)
  if (!WEB_SOURCE_DIRS.has(segments[0])) return true
  return !isWebSourceFile(segments, request)
}

export function devFileGuard(): Plugin {
  return {
    name: "mailbox:dev-file-guard",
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
