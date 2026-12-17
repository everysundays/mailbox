import { createFileRoute } from "@tanstack/react-router"
import { FinanceScreen } from "@/finance/finance-screen"
import { getMailSource } from "@/mail/index"
import { configuredSourceName } from "@/mail/source-name"

export const Route = createFileRoute("/money/")({
  loader: async () => {
    const sourceName = await configuredSourceName()
    const source = getMailSource({}, sourceName)
    try {
      const [summary, docs] = await Promise.all([source.financeSummary(), source.financeDocuments({})])
      return { actions: summary.actions, docs, sourceName }
    } catch (cause) {
      throw new Error(`loading the finance documents from the ${sourceName} source failed`, { cause })
    }
  },
  component: FinanceRoute,
})

function FinanceRoute() {
  const { actions, docs, sourceName } = Route.useLoaderData()
  return <FinanceScreen actions={actions} docs={docs} source={getMailSource({}, sourceName)} />
}
