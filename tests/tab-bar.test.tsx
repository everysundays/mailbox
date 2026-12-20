import { afterEach, expect, test } from "vitest"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import {
  Outlet,
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from "@tanstack/react-router"
import { BASE_PATH } from "@/base-path"
import { TabBar } from "@/nav/tab-bar"

afterEach(cleanup)

function renderAt(path: string) {
  const rootRoute = createRootRoute({
    component: () => (
      <>
        <Outlet />
        <TabBar />
      </>
    ),
  })
  const routeTree = rootRoute.addChildren(
    ["/", "/clear", "/money/$kind", "/settings"].map((routePath) =>
      createRoute({
        getParentRoute: () => rootRoute,
        path: routePath,
        component: () => null,
      })
    )
  )
  const router = createRouter({
    routeTree,
    basepath: BASE_PATH,
    history: createMemoryHistory({ initialEntries: [path] }),
  })
  render(<RouterProvider router={router} />)
  return router
}

const CASES = [
  ["/mailbox/", "เมล"],
  ["/mailbox/clear", "เคลียร์"],
  ["/mailbox/clear?view=money", "เคลียร์"],
  ["/mailbox/money/receipt", "เคลียร์"],
  ["/mailbox/settings", "ตั้งค่า"],
] as const

test.each(CASES)(
  "at %s only the %s tab is the current page",
  async (path, label) => {
    renderAt(path)
    const current = await screen.findByRole("link", { current: "page" })
    expect(current.textContent).toBe(label)
    expect(
      screen
        .getAllByRole("link")
        .filter((link) => link.getAttribute("aria-current") === "page")
    ).toHaveLength(1)
  }
)

test("the tabs are เมล, เคลียร์ and ตั้งค่า linking to /, /clear and /settings under /mailbox", async () => {
  renderAt("/mailbox/")
  const nav = await screen.findByRole("navigation", { name: "เมนูหลัก" })
  const links = [...nav.querySelectorAll("a")]
  expect(links.map((a) => a.textContent)).toEqual(["เมล", "เคลียร์", "ตั้งค่า"])
  expect(links.map((a) => a.getAttribute("href"))).toEqual(["/mailbox/", "/mailbox/clear", "/mailbox/settings"])
})

test("clicking a tab moves to its page under /mailbox", async () => {
  const router = renderAt("/mailbox/")
  fireEvent.click(await screen.findByRole("link", { name: "เคลียร์" }))
  await waitFor(() =>
    expect(router.state.location.pathname).toBe("/clear")
  )
  expect(router.history.location.pathname).toBe("/mailbox/clear")
})

test("the tab bar is navy, the open tab white and semibold, the others the light muted colour", async () => {
  renderAt("/mailbox/settings")
  const nav = await screen.findByRole("navigation", { name: "เมนูหลัก" })
  expect(nav.className).toMatch(/\bbg-bar\b/)
  const current = await screen.findByRole("link", { current: "page" })
  expect(current.dataset.status).toBe("active")
  expect(current.className).toMatch(/data-\[status=active\]:text-bar-foreground/)
  expect(current.className).toMatch(/data-\[status=active\]:font-semibold/)
  const others = screen.getAllByRole("link").filter((link) => link !== current)
  others.forEach((link) => {
    expect(link.dataset.status).toBeUndefined()
    expect(link.className).toMatch(/\btext-bar-muted\b/)
  })
})
