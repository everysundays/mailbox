import { existsSync } from "node:fs"
import path from "node:path"
import type { Connect, Plugin } from "vite"
import { BASE_PATH } from "../src/base-path.ts"

const WEB_SOURCE_DIRS = new Set(["src", "node_modules"])
const FS_PREFIX = "/@fs/"

function decodedPathname(requestUrl: string) {
  const [pathname] = requestUrl.split("?")
  try {
    return path.posix.resolve("/", decodeURIComponent(pathname))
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

export function isNonWebFile(root: string, requestUrl: string) {
  const pathname = decodedPathname(requestUrl)
  if (pathname === null) return true
  const file = requestedFile(root, withoutBase(pathname))
  const relative = path.relative(root, file)
  if (relative === "" || relative.startsWith("..") || path.isAbsolute(relative))
    return false
  const [topDir] = relative.split(path.sep)
  if (WEB_SOURCE_DIRS.has(topDir)) return false
  return existsSync(file)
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
