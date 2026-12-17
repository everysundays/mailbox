import { createFileRoute, notFound } from "@tanstack/react-router"
import { FinanceKindScreen } from "@/finance/kind-screen"
import { financeKindBySlug } from "@/mail/finance"
import { getMailSource } from "@/mail/index"
import { configuredSourceName } from "@/mail/source-name"

export const Route = createFileRoute("/money/$kind")({
  loader: async ({ params }) => {
    const kind = financeKindBySlug(params.kind)
    if (!kind) throw notFound()
    const sourceName = await configuredSourceName()
    try {
      return { kind, docs: await getMailSource({}, sourceName).financeDocuments({ kind: kind.kind }), sourceName }
    } catch (cause) {
      throw new Error(`loading the ${kind.slug} documents from the ${sourceName} source failed`, { cause })
    }
  },
  component: FinanceKindRoute,
})

function FinanceKindRoute() {
  const { kind, docs, sourceName } = Route.useLoaderData()
  return <FinanceKindScreen kind={kind} docs={docs} source={getMailSource({}, sourceName)} />
}
