import { ALERT_WORKER_PATH } from "@/alerts/paths"
import { fingerprintOf } from "@/alerts/fingerprint"
import type { AlertSettings } from "@/alerts/model"
import { alertSettingsFn, saveSubscriptionFn } from "@/alerts/remote"
import { appPath } from "@/base-path"

export type AlertState = "on" | "off" | "impossible" | "blocked" | "noWatcher"

export interface AlertDevice {
  state: () => Promise<AlertState>
  turnOn: () => Promise<AlertState>
}

export interface AlertRemote {
  settings: () => Promise<AlertSettings>
  save: (subscription: PushSubscriptionJSON) => Promise<unknown>
}

const INSTALLED_APP = "(display-mode: standalone)"

const serverRemote: AlertRemote = {
  settings: () => alertSettingsFn(),
  save: (subscription) => saveSubscriptionFn({ data: subscription }),
}

function canAlert() {
  return (
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window &&
    window.matchMedia(INSTALLED_APP).matches
  )
}

function keyBytes(publicKey: string) {
  const base64 = publicKey.replaceAll("-", "+").replaceAll("_", "/")
  return Uint8Array.from(atob(base64), (char) => char.charCodeAt(0))
}

function usesKey(subscription: PushSubscription, publicKey: string) {
  const used = new Uint8Array(subscription.options.applicationServerKey ?? [])
  return used.join() === keyBytes(publicKey).join()
}

async function currentSubscription() {
  const registration = await navigator.serviceWorker.getRegistration(
    appPath("/")
  )
  return registration?.pushManager.getSubscription()
}

async function subscribe(publicKey: string) {
  await navigator.serviceWorker.register(appPath(ALERT_WORKER_PATH))
  const { pushManager } = await navigator.serviceWorker.ready
  const old = await pushManager.getSubscription()
  await old?.unsubscribe()
  return pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: keyBytes(publicKey),
  })
}

export function createAlertDevice(remote = serverRemote): AlertDevice {
  const state = async (): Promise<AlertState> => {
    if (!canAlert()) return "impossible"
    const { publicKey, savedFingerprint } = await remote.settings()
    if (!publicKey) return "noWatcher"
    if (Notification.permission === "denied") return "blocked"
    if (Notification.permission !== "granted") return "off"
    const subscription = await currentSubscription()
    if (!subscription || !usesKey(subscription, publicKey)) return "off"
    const fingerprint = await fingerprintOf(subscription.endpoint)
    return fingerprint === savedFingerprint ? "on" : "off"
  }

  const turnOn = async (): Promise<AlertState> => {
    const permission = await Notification.requestPermission()
    if (permission !== "granted") return state()
    const { publicKey } = await remote.settings()
    if (!publicKey) return "noWatcher"
    await remote.save((await subscribe(publicKey)).toJSON())
    return state()
  }

  return { state, turnOn }
}
