import { createFileRoute, useRouter } from "@tanstack/react-router"
import { useNewDay } from "@/home/use-new-day"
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

export const Route = createFileRoute("/")({
  validateSearch: validateHomeSearch,
  gcTime: 0,
  loaderDeps: ({ search }) => ({ day: search.day ?? "normal" }),
  loader: async ({ deps }) => {
    const sourceName = await configuredSourceName()
    return {
      home: await loadHome(getMailSource({ day: deps.day }, sourceName)),
      dayLabel: formatDay(new Date()),
      loadedDay: thaiDay(Date.now()),
      sourceName,
    }
  },
  component: HomeRoute,
})

function HomeRoute() {
  const { home, dayLabel, loadedDay, sourceName } = Route.useLoaderData()
  const { day } = Route.useSearch()
  const router = useRouter()
  useNewDay(loadedDay, () => void router.invalidate())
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
