import { createFileRoute } from "@tanstack/react-router"
import { getMailSource } from "@/mail/index"
import { configuredSourceName } from "@/mail/source-name"
import { SettingsScreen } from "@/settings/settings-screen"

export const Route = createFileRoute("/settings")({
  loader: async () => {
    const sourceName = await configuredSourceName()
    try {
      return { accounts: await getMailSource({}, sourceName).accounts(), sourceName }
    } catch (cause) {
      throw new Error(`loading the accounts from the ${sourceName} source failed`, { cause })
    }
  },
  component: SettingsRoute,
})

function SettingsRoute() {
  const { accounts, sourceName } = Route.useLoaderData()
  return <SettingsScreen initial={accounts} source={getMailSource({}, sourceName)} />
}
