import { rmSync } from "node:fs"
import path from "node:path"
import { fingerprintOf } from "./fingerprint"
import type { AlertSettings, AlertSubscription } from "./model"
import { readPrivateJson, writePrivateJson } from "./private-file"

const PUBLIC_KEY_FILE = "alert-public-key.json"
const SUBSCRIPTION_FILE = "alert-subscription.json"

function publicKeyFile(dataDir: string) {
  return path.join(dataDir, PUBLIC_KEY_FILE)
}

function subscriptionFile(dataDir: string) {
  return path.join(dataDir, SUBSCRIPTION_FILE)
}

export function loadPublicKey(dataDir: string) {
  return readPrivateJson<{ publicKey: string }>(publicKeyFile(dataDir))
    ?.publicKey
}

export function savePublicKey(dataDir: string, publicKey: string) {
  writePrivateJson(publicKeyFile(dataDir), { publicKey })
}

export function loadSubscription(dataDir: string) {
  return readPrivateJson<AlertSubscription>(subscriptionFile(dataDir))
}

export function saveSubscription(
  dataDir: string,
  subscription: AlertSubscription
) {
  writePrivateJson(subscriptionFile(dataDir), subscription)
}

export async function savedFingerprint(dataDir: string) {
  const subscription = loadSubscription(dataDir)
  return subscription ? fingerprintOf(subscription.endpoint) : null
}

export async function forgetSubscription(dataDir: string, fingerprint: string) {
  if ((await savedFingerprint(dataDir)) === fingerprint)
    rmSync(subscriptionFile(dataDir), { force: true })
}

export function forgetAlerts(dataDir: string) {
  rmSync(subscriptionFile(dataDir), { force: true })
  rmSync(publicKeyFile(dataDir), { force: true })
}

export async function alertSettings(dataDir: string): Promise<AlertSettings> {
  return {
    publicKey: loadPublicKey(dataDir) ?? null,
    savedFingerprint: await savedFingerprint(dataDir),
  }
}
