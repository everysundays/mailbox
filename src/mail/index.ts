import { DEFAULT_MAIL_SOURCE } from "@/config"
import { exampleComposer } from "@/mail/compose"
import type { ReplyComposer } from "@/mail/compose"
import { createFixtureSource } from "@/mail/fixtures"
import type { FixtureDay } from "@/mail/fixtures"
import type { MailSource } from "@/mail/source"

export interface HomeData {
  accounts: Awaited<ReturnType<MailSource["accounts"]>>
  people: Awaited<ReturnType<MailSource["peopleMails"]>>
  finance: Awaited<ReturnType<MailSource["financeSummary"]>>
  newSenders: Awaited<ReturnType<MailSource["newSenders"]>>
  autoHandled: Awaited<ReturnType<MailSource["autoHandled"]>>
  archiveBacklog: number
}

const SOURCE_FACTORIES: Record<string, (day: FixtureDay) => MailSource> = {
  fixtures: createFixtureSource,
}

const cache = new Map<string, MailSource>()

function configuredSourceName(): string {
  const env = typeof process === "undefined" ? undefined : process.env.MAILBOX_SOURCE
  return env ?? DEFAULT_MAIL_SOURCE
}

export function getMailSource(day: FixtureDay = "normal"): MailSource {
  const name = configuredSourceName()
  const key = `${name}:${day}`
  const cached = cache.get(key)
  if (cached) return cached
  const factory = SOURCE_FACTORIES[name] as ((d: FixtureDay) => MailSource) | undefined
  if (!factory) throw new Error(`unknown MAILBOX_SOURCE "${name}"`)
  const source = factory(day)
  cache.set(key, source)
  return source
}

export function getComposer(): ReplyComposer {
  return exampleComposer
}

export async function loadHome(source: MailSource): Promise<HomeData> {
  try {
    const [accounts, people, finance, newSenders, autoHandled, archiveBacklog] = await Promise.all([
      source.accounts(),
      source.peopleMails(),
      source.financeSummary(),
      source.newSenders(),
      source.autoHandled(),
      source.archiveBacklog(),
    ])
    return { accounts, people, finance, newSenders, autoHandled, archiveBacklog }
  } catch (cause) {
    throw new Error("loading the home screen from the mail source failed", { cause })
  }
}
