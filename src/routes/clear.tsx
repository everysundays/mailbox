import { createFileRoute } from "@tanstack/react-router"
import { ClearScreen } from "@/clear/clear-screen"
import { validateClearSearch } from "@/clear/view"
import { getMailSource } from "@/mail/index"
import { configuredSourceName } from "@/mail/source-name"

export const Route = createFileRoute("/clear")({
  validateSearch: validateClearSearch,
  loader: async () => {
    const sourceName = await configuredSourceName()
    const source = getMailSource({}, sourceName)
    try {
      const [archive, summary, docs] = await Promise.all([
        source.archiveSenders(),
        source.financeSummary(),
        source.financeDocuments({}),
      ])
      return { data: { archive, actions: summary.actions, docs }, sourceName }
    } catch (cause) {
      throw new Error(`loading the clear page from the ${sourceName} source failed`, { cause })
    }
  },
  component: ClearRoute,
})

function ClearRoute() {
  const { data, sourceName } = Route.useLoaderData()
  const { view } = Route.useSearch()
  const navigate = Route.useNavigate()
  return (
    <ClearScreen
      view={view}
      data={data}
      source={getMailSource({}, sourceName)}
      onView={(next) => void navigate({ search: { view: next }, replace: true })}
    />
  )
}
