import {
  ASK_TIMEOUT_MS,
  HEALTH_PATH,
  LONGEST_RECHECK_MS,
  RECHECK_MS,
} from "./config"
import type { Condition } from "./folder"

type Answer = "healthy" | "unhealthy" | "silent"

export interface Surroundings {
  ownNetworkWorks: () => Promise<boolean>
  wait: (ms: number) => Promise<unknown>
  now: () => number
}

async function askHealth(appAddress: string): Promise<Answer> {
  try {
    const response = await fetch(`${appAddress}${HEALTH_PATH}`, {
      signal: AbortSignal.timeout(ASK_TIMEOUT_MS),
    })
    if (!response.ok) return "unhealthy"
    const { healthy } = (await response.json()) as { healthy?: unknown }
    return healthy === true ? "healthy" : "unhealthy"
  } catch {
    return "silent"
  }
}

export async function observe(
  appAddress: string,
  { ownNetworkWorks, wait, now }: Surroundings
): Promise<Condition | "unknown"> {
  if ((await askHealth(appAddress)) === "healthy") return "healthy"
  const startedAt = now()
  await wait(RECHECK_MS)
  const answer = await askHealth(appAddress)
  if (answer === "healthy") return "healthy"
  if (now() - startedAt > LONGEST_RECHECK_MS) return "unknown"
  if (answer === "unhealthy") return "stopped"
  return (await ownNetworkWorks()) ? "stopped" : "unknown"
}
