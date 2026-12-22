import { createDecipheriv, createECDH, hkdfSync, randomBytes } from "node:crypto"
import { generateVAPIDKeys } from "web-push"
import type { AlertKeys } from "@/alerts/order"

const SALT_BYTES = 16
const KEY_ID_LENGTH_AT = 20
const SENDER_KEY_AT = 21
const TAG_BYTES = 16
const PADDING_START = 2

function derive(secret: Buffer, salt: Buffer, info: Buffer, bytes: number) {
  return Buffer.from(hkdfSync("sha256", secret, salt, info, bytes))
}

export function examplePhone(endpoint = "https://fcm.googleapis.com/fcm/send/example-phone") {
  const ecdh = createECDH("prime256v1")
  const auth = randomBytes(SALT_BYTES)
  const phoneKey = ecdh.generateKeys()

  const open = (body: Buffer) => {
    const salt = body.subarray(0, SALT_BYTES)
    const textAt = SENDER_KEY_AT + body[KEY_ID_LENGTH_AT]
    const senderKey = body.subarray(SENDER_KEY_AT, textAt)
    const info = Buffer.concat([Buffer.from("WebPush: info\0"), phoneKey, senderKey])
    const secret = derive(ecdh.computeSecret(senderKey), auth, info, 32)
    const key = derive(secret, salt, Buffer.from("Content-Encoding: aes128gcm\0"), 16)
    const nonce = derive(secret, salt, Buffer.from("Content-Encoding: nonce\0"), 12)
    const decipher = createDecipheriv("aes-128-gcm", key, nonce)
    decipher.setAuthTag(body.subarray(-TAG_BYTES))
    const text = Buffer.concat([decipher.update(body.subarray(textAt, -TAG_BYTES)), decipher.final()])
    return JSON.parse(text.toString("utf8", 0, text.lastIndexOf(PADDING_START))) as { title: string; tag: string }
  }

  const keys = { p256dh: phoneKey.toString("base64url"), auth: auth.toString("base64url") }
  return { subscription: { endpoint, keys }, open }
}

export function exampleKeys(): AlertKeys {
  return generateVAPIDKeys()
}
