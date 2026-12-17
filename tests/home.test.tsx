import { afterEach, expect, test } from "vitest"
import { cleanup, render, screen } from "@testing-library/react"
import { Home } from "@/routes/index"
import { Route as Root } from "@/routes/__root"

afterEach(cleanup)

test("home shows mailbox", () => {
  render(<Home />)
  expect(screen.getByRole("heading", { name: "mailbox" })).toBeTruthy()
  expect(screen.getByRole("button")).toBeTruthy()
})

test("every page links the manifest and the mobile viewport", async () => {
  const head = await Root.options.head!({} as never)
  expect(head.links).toContainEqual({ rel: "manifest", href: "/manifest.json" })
  expect(head.meta).toContainEqual({
    name: "viewport",
    content: "width=device-width, initial-scale=1",
  })
})
