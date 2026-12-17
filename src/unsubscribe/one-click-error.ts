import type { FailReason } from "@/unsubscribe/model"

export type OneClickPost = (url: string) => Promise<void>

export class OneClickError extends Error {
  readonly reason: FailReason

  constructor(reason: FailReason, message: string, options?: ErrorOptions) {
    super(message, options)
    this.name = "OneClickError"
    this.reason = reason
  }
}

export function failReasonOf(error: unknown): FailReason {
  return error instanceof OneClickError ? error.reason : "network"
}
