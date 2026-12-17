import { aiRemoteComposer } from "@/ai/remote"
import { readMailSourceName } from "@/config"
import type { MailSourceName } from "@/config"
import { exampleComposer } from "@/mail/compose"
import type { ReplyComposer } from "@/mail/compose"
import { createFixtureSource } from "@/mail/fixtures"
import type { FixtureDay } from "@/mail/fixtures"
import type { MailSource } from "@/mail/source"
import { gmailRemoteSource } from "@/mail/gmail-remote"

export interface HomeData {
  accounts: Awaited<ReturnType<MailSource["accounts"]>>
  people: Awaited<ReturnType<MailSource["peopleMails"]>>
  finance: Awaited<ReturnType<MailSource["financeSummary"]>>
  newSenders: Awaited<ReturnType<MailSource["newSenders"]>>
  autoHandled: Awaited<ReturnType<MailSource["autoHandled"]>>
  archiveBacklog: number
}

export interface SourceOptions {
  day?: FixtureDay
}

const fixtureSources = new Map<FixtureDay, MailSource>()

function fixtureSource({ day = "normal" }: SourceOptions): MailSource {
  const existing = fixtureSources.get(day)
  if (existing) return existing
  const source = createFixtureSource(day)
  fixtureSources.set(day, source)
  return source
}

const SOURCE_FACTORIES: Record<
  MailSourceName,
  (options: SourceOptions) => MailSource
> = {
  fixtures: fixtureSource,
  gmail: () => gmailRemoteSource,
}

export function getMailSource(
  options: SourceOptions = {},
  name: MailSourceName = readMailSourceName()
): MailSource {
  return SOURCE_FACTORIES[name](options)
}

const COMPOSERS: Record<MailSourceName, ReplyComposer> = {
  fixtures: exampleComposer,
  gmail: aiRemoteComposer,
}

export function getComposer(
  name: MailSourceName = readMailSourceName()
): ReplyComposer {
  return COMPOSERS[name]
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
