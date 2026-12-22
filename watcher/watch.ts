import { PUSH_COPY } from "../src/alerts/copy"
import { fingerprintOf } from "../src/alerts/fingerprint"
import type { AlertSubscription } from "../src/alerts/model"
import {
  forgetPhone,
  loadKeys,
  loadPhone,
  loadSettings,
  loadState,
  saveState,
} from "./folder"
import type { Condition, WatcherState } from "./folder"
import { observe } from "./health"
import type { Surroundings } from "./health"
import { refreshPhone } from "./phone"
import type { SendPush } from "./push"

export interface Watch extends Surroundings {
  folder: string
  send: SendPush
  log: (line: string) => void
}

async function dropPhone(
  folder: string,
  state: WatcherState,
  phone: AlertSubscription
) {
  saveState(folder, { ...state, gone: await fingerprintOf(phone.endpoint) })
  forgetPhone(folder)
}

async function tell(watch: Watch, condition: Condition, state: WatcherState) {
  const { folder, send, now, log } = watch
  const changedAt = state.changedAt ?? now()
  const pending = { ...state, changedAt }
  const settled = { ...state, told: condition, changedAt: undefined }
  saveState(folder, pending)
  const phone = loadPhone(folder)
  if (!phone) {
    if (condition === "healthy") saveState(folder, settled)
    return log(`mailbox is ${condition}, but no phone has alerts on`)
  }
  const outcome = await send(loadKeys(folder), phone, {
    title: PUSH_COPY[condition],
    tag: `${condition}-${changedAt}`,
  })
  log(`mailbox is ${condition}, alert ${outcome}`)
  if (outcome === "sent") saveState(folder, settled)
  if (outcome === "gone")
    await dropPhone(folder, condition === "healthy" ? settled : pending, phone)
}

function nothingToTell(folder: string, state: WatcherState) {
  if (state.changedAt) saveState(folder, { ...state, changedAt: undefined })
}

export async function watchOnce(watch: Watch) {
  const { folder, log } = watch
  const condition = await observe(loadSettings(folder).appAddress, watch)
  if (condition === "unknown")
    return log("no answer from mailbox, but this machine was asleep or offline")
  await refreshPhone(folder, log)
  const state = loadState(folder)
  if (condition === state.told) return nothingToTell(folder, state)
  await tell(watch, condition, state)
}
