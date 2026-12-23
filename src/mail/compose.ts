import type { PersonMail } from "@/mail/source"

export interface ReplyComposer {
  composeReply: (mail: PersonMail, gist: string, previous?: string) => Promise<string>
}

const POLITE_ENDING = "ครับ"
const GREETING_PREFIX = "สวัสดีครับ"
const OTHER_PREFIX = "เรียน"

export const exampleComposer: ReplyComposer = {
  composeReply: async (mail, gist, previous) => {
    const core = gist.trim()
    if (!core) return mail.draft
    const ending = core.endsWith(POLITE_ENDING) ? "" : ` ${POLITE_ENDING}`
    const prefix = previous?.startsWith(GREETING_PREFIX) ? OTHER_PREFIX : GREETING_PREFIX
    return `${prefix} ${mail.from} ${core}${ending}`
  },
}
