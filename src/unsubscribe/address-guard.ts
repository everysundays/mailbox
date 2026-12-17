import { BlockList, isIP } from "node:net"
import type { LookupAddress } from "node:dns"
import type { LookupFunction } from "node:net"

const NON_PUBLIC_IPV4 = [
  "0.0.0.0/8",
  "10.0.0.0/8",
  "100.64.0.0/10",
  "127.0.0.0/8",
  "169.254.0.0/16",
  "172.16.0.0/12",
  "192.0.0.0/24",
  "192.0.2.0/24",
  "192.168.0.0/16",
  "198.18.0.0/15",
  "198.51.100.0/24",
  "203.0.113.0/24",
  "224.0.0.0/4",
  "240.0.0.0/4",
]

const NON_PUBLIC_IPV6 = [
  "::/127",
  "::ffff:0:0/96",
  "64:ff9b::/96",
  "100::/64",
  "2001:db8::/32",
  "2002::/16",
  "fc00::/7",
  "fe80::/10",
  "ff00::/8",
]

const IPV4 = 4
const BRACKETS = /^\[|\]$/g

function blockListOf(ranges: Array<string>, family: "ipv4" | "ipv6") {
  const list = new BlockList()
  ranges.forEach((range) => {
    const [network, prefix] = range.split("/")
    list.addSubnet(network, Number(prefix), family)
  })
  return list
}

const BLOCKED = {
  ipv4: blockListOf(NON_PUBLIC_IPV4, "ipv4"),
  ipv6: blockListOf(NON_PUBLIC_IPV6, "ipv6"),
}

export function bareHost(hostname: string) {
  return hostname.replace(BRACKETS, "")
}

export function isPublicAddress(address: string) {
  const family = isIP(address)
  if (family === 0) return false
  return family === IPV4 ? !BLOCKED.ipv4.check(address, "ipv4") : !BLOCKED.ipv6.check(address, "ipv6")
}

export function literalAddress(hostname: string): LookupAddress | undefined {
  const host = bareHost(hostname)
  const family = isIP(host)
  return family === 0 ? undefined : { address: host, family }
}

export function pinnedLookup(addresses: Array<LookupAddress>): LookupFunction {
  return (_hostname, options, callback) => {
    if (options.all) {
      callback(null, addresses)
      return
    }
    const [first] = addresses
    callback(null, first.address, first.family)
  }
}
