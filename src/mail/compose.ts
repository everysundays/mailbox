import type { PersonMail } from "@/mail/source"

export interface ReplyComposer {
  composeReply: (mail: PersonMail, gist: string) => Promise<string>
}

const POLITE_ENDING = "ครับ"
const GREETING_PREFIX = "สวัสดีครับ"

export const exampleComposer: ReplyComposer = {
  composeReply: async (mail, gist) => {
    const core = gist.trim()
    if (!core) return mail.draft
    const ending = core.endsWith(POLITE_ENDING) ? "" : ` ${POLITE_ENDING}`
    return `${GREETING_PREFIX} ${mail.from} ${core}${ending}`
  },
}
