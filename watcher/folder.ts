import { rmSync } from "node:fs"
import path from "node:path"
import type { AlertSubscription } from "../src/alerts/model"
import type { AlertKeys } from "../src/alerts/order"
import { readPrivateJson, writePrivateJson } from "../src/alerts/private-file"

export type Condition = "healthy" | "stopped"

export interface WatcherState {
  told: Condition
  changedAt?: number
  gone?: string
}

export interface WatcherSettings {
  appAddress: string
}

const FIRST_STATE: WatcherState = { told: "healthy" }

const keysFile = (folder: string) => path.join(folder, "keys.json")
const settingsFile = (folder: string) => path.join(folder, "settings.json")
const stateFile = (folder: string) => path.join(folder, "state.json")
const phoneFile = (folder: string) => path.join(folder, "subscription.json")

function required<T>(value: T | undefined) {
  if (value === undefined)
    throw new Error("the watcher is not installed: run npm run watcher:install")
  return value
}

export function findKeys(folder: string) {
  return readPrivateJson<AlertKeys>(keysFile(folder))
}

export function loadKeys(folder: string) {
  return required(findKeys(folder))
}

export function saveKeys(folder: string, keys: AlertKeys) {
  writePrivateJson(keysFile(folder), keys)
}

export function loadSettings(folder: string) {
  return required(readPrivateJson<WatcherSettings>(settingsFile(folder)))
}

export function saveSettings(folder: string, settings: WatcherSettings) {
  writePrivateJson(settingsFile(folder), settings)
}

export function loadState(folder: string) {
  const state = readPrivateJson<WatcherState>(stateFile(folder))
  return state?.told ? state : FIRST_STATE
}

export function saveState(folder: string, state: WatcherState) {
  writePrivateJson(stateFile(folder), state)
}

export function loadPhone(folder: string) {
  return readPrivateJson<AlertSubscription>(phoneFile(folder))
}

export function savePhone(folder: string, subscription: AlertSubscription) {
  writePrivateJson(phoneFile(folder), subscription)
}

export function forgetPhone(folder: string) {
  rmSync(phoneFile(folder), { force: true })
}
