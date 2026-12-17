import { createFileRoute } from "@tanstack/react-router"
import { HomeScreen } from "@/home/home-screen"
import { formatDay } from "@/home/format"
import { getComposer, getMailSource, loadHome } from "@/mail/index"
import type { FixtureDay } from "@/mail/fixtures"

interface HomeSearch {
  day?: FixtureDay
}

export function validateHomeSearch(search: Record<string, unknown>): HomeSearch {
  return search.day === "empty" ? { day: "empty" } : {}
}

export const Route = createFileRoute("/")({
  validateSearch: validateHomeSearch,
  loaderDeps: ({ search }) => ({ day: search.day ?? "normal" }),
  loader: async ({ deps }) => ({
    home: await loadHome(getMailSource(deps.day)),
    dayLabel: formatDay(new Date()),
  }),
  component: HomeRoute,
})

function HomeRoute() {
  const { home, dayLabel } = Route.useLoaderData()
  const { day } = Route.useSearch()
  return (
    <HomeScreen
      key={day ?? "normal"}
      data={home}
      day={dayLabel}
      source={getMailSource(day)}
      composer={getComposer()}
    />
  )
}
