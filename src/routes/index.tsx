import { createFileRoute } from "@tanstack/react-router"
import { useFreshPage } from "@/home/use-fresh-page"
import { MailScreen } from "@/home/mail-screen"
import { formatDay } from "@/home/format"
import { thaiDay } from "@/mail/day"
import { getComposer, getMailSource, loadHome } from "@/mail/index"
import type { FixtureDay } from "@/mail/fixtures"
import { configuredSourceName } from "@/mail/source-name"

interface HomeSearch {
  day?: FixtureDay
}

export function validateHomeSearch(
  search: Record<string, unknown>
): HomeSearch {
  return search.day === "empty" ? { day: "empty" } : {}
}

async function loadPage(day: FixtureDay = "normal") {
  const sourceName = await configuredSourceName()
  return {
    home: await loadHome(getMailSource({ day }, sourceName)),
    dayLabel: formatDay(new Date()),
    loadedDay: thaiDay(Date.now()),
    sourceName,
  }
}

export const Route = createFileRoute("/")({
  validateSearch: validateHomeSearch,
  gcTime: 0,
  loaderDeps: ({ search }) => ({ day: search.day ?? "normal" }),
  loader: ({ deps }) => loadPage(deps.day),
  component: HomeRoute,
})

function HomeRoute() {
  const { day } = Route.useSearch()
  const { home, dayLabel, sourceName } = useFreshPage(Route.useLoaderData(), () => loadPage(day))
  return (
    <MailScreen
      key={day ?? "normal"}
      data={home}
      day={dayLabel}
      source={getMailSource({ day }, sourceName)}
      composer={getComposer(sourceName)}
    />
  )
}
