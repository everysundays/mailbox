import { HeadContent, Scripts, createRootRoute } from "@tanstack/react-router"

import { appPath } from "@/base-path"
import { TabBar } from "@/nav/tab-bar"
import appCss from "../styles.css?url"

export const Route = createRootRoute({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      {
        name: "viewport",
        content: "width=device-width, initial-scale=1, viewport-fit=cover",
      },
      { name: "theme-color", content: "#ffffff" },
      { title: "mailbox" },
    ],
    links: [
      { rel: "stylesheet", href: appCss },
      { rel: "manifest", href: appPath("/manifest.json") },
      { rel: "icon", href: appPath("/favicon.ico") },
    ],
  }),
  notFoundComponent: () => (
    <main className="mx-auto p-4 pt-16">
      <h1>404</h1>
    </main>
  ),
  shellComponent: RootDocument,
})

function RootDocument({ children }: { children: React.ReactNode }) {
  return (
    <html lang="th">
      <head>
        <HeadContent />
      </head>
      <body>
        {children}
        <TabBar />
        <Scripts />
      </body>
    </html>
  )
}
