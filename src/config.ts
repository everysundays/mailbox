export const ASK_MAX_CHARS = 60
export const SUMMARY_MAX_CHARS = 200
export const BODY_MAX_CHARS = 4000
export const BODY_SOURCE_MAX_CHARS = 100_000
export const GIST_MAX_CHARS = 2000
export const MAX_REPLY_CHARS = 20_000
export const DRAFT_DELAY_MS = 600
export const DOUBLE_TAP_MS = 400
export const DOUBLE_TAP_PX = 40
export const DISPLAY_LOCALE = "th-TH"
export const DISPLAY_TIME_ZONE = "Asia/Bangkok"
export const DEFAULT_MAIL_SOURCE = "fixtures"
export const MAIL_SOURCE_NAMES = ["fixtures", "gmail"] as const
export type MailSourceName = (typeof MAIL_SOURCE_NAMES)[number]

type Env = Record<string, string | undefined>

function processEnv(): Env {
  return typeof process === "undefined" ? {} : process.env
}

function isMailSourceName(name: string): name is MailSourceName {
  return (MAIL_SOURCE_NAMES as ReadonlyArray<string>).includes(name)
}

export function readMailSourceName(env: Env = processEnv()): MailSourceName {
  const name = env.MAILBOX_SOURCE || DEFAULT_MAIL_SOURCE
  if (!isMailSourceName(name)) {
    throw new Error(
      `Unknown MAILBOX_SOURCE "${name}", expected one of ${MAIL_SOURCE_NAMES.join(", ")}`
    )
  }
  return name
}
