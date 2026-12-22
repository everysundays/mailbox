import { staticMiddleware } from "srvx/static"
import { BASE_PATH } from "../src/base-path.ts"

type Fetch = (request: Request) => Response | Promise<Response>

export type WebHandlerOptions = {
  clientDir: string
  renderApp: Fetch
}

const NOT_FOUND = { status: 404, headers: { "content-type": "text/plain" } }

function notFound() {
  return new Response("Not Found", NOT_FOUND)
}

function redirectToBase(url: URL) {
  return new Response(null, {
    status: 301,
    headers: { location: `${BASE_PATH}/${url.search}` },
  })
}

function withoutBase(request: Request, url: URL) {
  const stripped = new URL(url)
  stripped.pathname = url.pathname.slice(BASE_PATH.length)
  return new Request(stripped, request)
}

export function createWebHandler({ clientDir, renderApp }: WebHandlerOptions) {
  const serveClientFile = staticMiddleware({ dir: clientDir, dotfiles: false })

  return async (request: Request) => {
    const url = new URL(request.url)
    if (url.pathname === BASE_PATH) return redirectToBase(url)
    if (!url.pathname.startsWith(`${BASE_PATH}/`)) return notFound()
    return serveClientFile(withoutBase(request, url), () => renderApp(request))
  }
}
