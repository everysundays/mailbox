import { createMemoryHistory } from "@tanstack/react-router"
import { expect, test, vi } from "vitest"
import { getMailSource } from "@/mail/index"
import { getRouter } from "@/router"

vi.mock("@/mail/source-name", () => ({ configuredSourceName: async () => "fixtures" }))

test("the mail page never opens with a card that was answered before leaving it", async () => {
  const router = getRouter()
  router.update({ ...router.options, history: createMemoryHistory({ initialEntries: ["/"] }) })
  const people = () => router.state.matches.find((match) => match.routeId === "/")?.loaderData?.home.people

  await router.load()
  const [answered, ...others] = people() ?? []
  await getMailSource().sendReply(answered.id, "ok")
  await router.navigate({ to: "/settings" })
  expect(people()).toBeUndefined()
  await router.navigate({ to: "/" })
  expect(people()).toEqual(others)
})

test("the mail page never opens with a card that was put off before leaving it", async () => {
  const router = getRouter()
  router.update({ ...router.options, history: createMemoryHistory({ initialEntries: ["/"] }) })
  const people = () => router.state.matches.find((match) => match.routeId === "/")?.loaderData?.home.people

  await router.load()
  const [snoozed, ...others] = people() ?? []
  await getMailSource().snooze(snoozed.id, "9999-12-31")
  await router.navigate({ to: "/settings" })
  await router.navigate({ to: "/" })
  expect(people()).toEqual(others)
})
