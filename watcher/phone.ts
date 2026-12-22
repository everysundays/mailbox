import { fingerprintOf } from "../src/alerts/fingerprint"
import type { AlertSubscription } from "../src/alerts/model"
import { signOrder } from "../src/alerts/order"
import { ALERT_ORDER_PATH } from "../src/alerts/paths"
import { ASK_TIMEOUT_MS } from "./config"
import { loadKeys, loadSettings, loadState, savePhone } from "./folder"

type Log = (line: string) => void

const HTTP_OK = 200
const NOT_COPIED = "the phone address was not copied"

function order(folder: string, method: "GET" | "DELETE", fingerprint = "") {
  const { appAddress } = loadSettings(folder)
  const query = fingerprint && `?fingerprint=${fingerprint}`
  return fetch(`${appAddress}${ALERT_ORDER_PATH}${query}`, {
    method,
    headers: {
      authorization: signOrder(loadKeys(folder), { method, fingerprint }),
    },
    signal: AbortSignal.timeout(ASK_TIMEOUT_MS),
  })
}

async function copyPhone(folder: string, log: Log) {
  const response = await order(folder, "GET")
  if (!response.ok) log(`${NOT_COPIED}: mailbox answered ${response.status}`)
  if (response.status !== HTTP_OK) return
  const subscription = (await response.json()) as AlertSubscription
  const fingerprint = await fingerprintOf(subscription.endpoint)
  if (fingerprint === loadState(folder).gone) {
    await order(folder, "DELETE", fingerprint)
    return
  }
  savePhone(folder, subscription)
}

export async function refreshPhone(folder: string, log: Log) {
  try {
    await copyPhone(folder, log)
  } catch (error) {
    log(`${NOT_COPIED}: ${(error as Error).name}`)
  }
}
