import { afterEach, expect, test } from "vitest"
import { cleanup, render, screen } from "@testing-library/react"
import {
  Outlet,
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from "@tanstack/react-router"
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
    ["/", "/archive", "/money", "/money/$kind"].map((routePath) =>
      createRoute({
        getParentRoute: () => rootRoute,
        path: routePath,
        component: () => null,
      })
    )
  )
  const router = createRouter({
    routeTree,
    history: createMemoryHistory({ initialEntries: [path] }),
  })
  render(<RouterProvider router={router} />)
}

const CASES = [
  ["/", "หน้าแรก"],
  ["/archive", "ล้าง archive"],
  ["/money", "เอกสารการเงิน"],
  ["/money/receipt", "เอกสารการเงิน"],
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

test("the tabs link to home, archive and money", async () => {
  renderAt("/")
  const nav = await screen.findByRole("navigation", { name: "เมนูหลัก" })
  expect(
    [...nav.querySelectorAll("a")].map((a) => a.getAttribute("href"))
  ).toEqual(["/", "/archive", "/money"])
})
