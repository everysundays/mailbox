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
    basepath: BASE_PATH,
    history: createMemoryHistory({ initialEntries: [path] }),
  })
  render(<RouterProvider router={router} />)
  return router
}

const CASES = [
  ["/mailbox/", "หน้าแรก"],
  ["/mailbox/archive", "ล้าง archive"],
  ["/mailbox/money", "เอกสารการเงิน"],
  ["/mailbox/money/receipt", "เอกสารการเงิน"],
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

test("the tabs link to home, archive and money under /mailbox", async () => {
  renderAt("/mailbox/")
  const nav = await screen.findByRole("navigation", { name: "เมนูหลัก" })
  expect(
    [...nav.querySelectorAll("a")].map((a) => a.getAttribute("href"))
  ).toEqual(["/mailbox/", "/mailbox/archive", "/mailbox/money"])
})

test("clicking a tab moves to its page under /mailbox", async () => {
  const router = renderAt("/mailbox/")
  fireEvent.click(await screen.findByRole("link", { name: "เอกสารการเงิน" }))
  await waitFor(() =>
    expect(router.state.location.pathname).toBe("/money")
  )
  expect(router.history.location.pathname).toBe("/mailbox/money")
})
