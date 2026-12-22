import { createServerFn } from "@tanstack/react-start"
import { validateSubscription } from "@/alerts/model"

async function savedAlerts() {
  const { readGmailConfig } = await import("@/gmail/config")
  const saved = await import("@/alerts/saved")
  return { ...saved, dataDir: readGmailConfig().dataDir }
}

export const alertSettingsFn = createServerFn().handler(async () => {
  const { alertSettings, dataDir } = await savedAlerts()
  return alertSettings(dataDir)
})

export const saveSubscriptionFn = createServerFn({ method: "POST" })
  .validator(validateSubscription)
  .handler(async ({ data }) => {
    const { saveSubscription, dataDir } = await savedAlerts()
    saveSubscription(dataDir, data)
  })
