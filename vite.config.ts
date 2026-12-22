import { defineConfig } from "vite"
import type { Connect, Plugin } from "vite"
import { tanstackStart } from "@tanstack/react-start/plugin/vite"
import viteReact from "@vitejs/plugin-react"
import tailwindcss from "@tailwindcss/vite"
import { BASE_PATH } from "./src/base-path.ts"
import { builtCommit } from "./server/built-commit.ts"
import { devFileGuard } from "./server/dev-file-guard.ts"

const HOST = "127.0.0.1"
const PORT = 3000
const fixedAddress = { host: HOST, port: PORT, strictPort: true }

const redirectBareBase: Connect.NextHandleFunction = (req, res, next) => {
  const [pathname] = (req.url ?? "").split("?")
  if (pathname !== BASE_PATH) return next()
  res.writeHead(301, { Location: req.url!.replace(BASE_PATH, `${BASE_PATH}/`) })
  res.end()
}

function bareBaseRedirect(): Plugin {
  return {
    name: "mailbox:bare-base-redirect",
    configureServer: (server) => {
      server.middlewares.use(redirectBareBase)
    },
    configurePreviewServer: (server) => {
      server.middlewares.use(redirectBareBase)
    },
  }
}

export default defineConfig({
  base: `${BASE_PATH}/`,
  server: fixedAddress,
  preview: fixedAddress,
  define: {
    "import.meta.env.MAILBOX_COMMIT": JSON.stringify(
      builtCommit(import.meta.dirname)
    ),
  },
  resolve: { tsconfigPaths: true },
  plugins: [
    devFileGuard(),
    bareBaseRedirect(),
    tailwindcss(),
    tanstackStart(),
    viteReact(),
  ],
})
