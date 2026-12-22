import { sendNotification } from "web-push"
import type { AlertSubscription } from "../src/alerts/model"
import type { AlertKeys } from "../src/alerts/order"
import { PUSH_CONTACT, PUSH_TIMEOUT_MS } from "./config"

export interface Push {
  title: string
  tag: string
}

export type PushOutcome = "sent" | "gone" | "failed"

export type SendPush = (
  keys: AlertKeys,
  subscription: AlertSubscription,
  push: Push
) => Promise<PushOutcome>

const GONE_STATUSES = [404, 410]

function reasonOf(error: unknown) {
  const { statusCode, code } = error as { statusCode?: number; code?: string }
  return statusCode ?? code ?? "no answer"
}

export function createPushSender(log: (line: string) => void): SendPush {
  return async (keys, subscription, push) => {
    try {
      await sendNotification(subscription, JSON.stringify(push), {
        vapidDetails: { subject: PUSH_CONTACT, ...keys },
        urgency: "high",
        timeout: PUSH_TIMEOUT_MS,
      })
      return "sent"
    } catch (error) {
      const reason = reasonOf(error)
      log(`the push service refused the alert: ${reason}`)
      return GONE_STATUSES.includes(Number(reason)) ? "gone" : "failed"
    }
  }
}
