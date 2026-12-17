import { expect, test, vi } from "vitest"
import type { LookupAddress } from "node:dns"
import { isPublicAddress, pinnedLookup } from "@/unsubscribe/address-guard"
import { createOneClickPost } from "@/unsubscribe/one-click"
import type { PostTransport, ResolveAll } from "@/unsubscribe/one-click"
import { OneClickError } from "@/unsubscribe/one-click-error"

const PUBLIC: Array<LookupAddress> = [{ address: "93.184.215.14", family: 4 }]

function setup(status = 200, addresses: Array<LookupAddress> = PUBLIC) {
  const transport = vi.fn<PostTransport>(async () => status)
  const resolveAll = vi.fn<ResolveAll>(async () => addresses)
  return { transport, resolveAll, post: createOneClickPost({ transport, resolveAll }) }
}

async function reasonOf(promise: Promise<unknown>) {
  const error = await promise.then(
    () => undefined,
    (e: unknown) => e
  )
  return error instanceof OneClickError ? error.reason : error
}

test("one-click posts only the RFC 8058 body to the checked, pinned addresses", async () => {
  const { post, transport } = setup()
  await post("https://lists.example.com/u/1?t=abc")
  expect(transport).toHaveBeenCalledOnce()
  const [url, body, addresses] = transport.mock.calls[0]
  expect(url.href).toBe("https://lists.example.com/u/1?t=abc")
  expect(body).toBe("List-Unsubscribe=One-Click")
  expect(addresses).toEqual(PUBLIC)
})

test("only https on the default port without credentials is allowed", async () => {
  const { post, transport } = setup()
  expect(await reasonOf(post("http://lists.example.com/u"))).toBe("unsafe-url")
  expect(await reasonOf(post("mailto:u@lists.example.com"))).toBe("unsafe-url")
  expect(await reasonOf(post("https://user:pw@lists.example.com/u"))).toBe("unsafe-url")
  expect(await reasonOf(post("https://lists.example.com:8443/u"))).toBe("unsafe-url")
  expect(await reasonOf(post("not a url"))).toBe("unsafe-url")
  expect(transport).not.toHaveBeenCalled()
})

test.each([
  ["127.0.0.1", 4],
  ["10.1.2.3", 4],
  ["172.20.0.1", 4],
  ["192.168.1.1", 4],
  ["169.254.169.254", 4],
  ["100.64.0.1", 4],
  ["0.0.0.0", 4],
  ["::1", 6],
  ["fe80::1", 6],
  ["fd00::1", 6],
  ["::ffff:7f00:1", 6],
])("a host resolving to %s is blocked before any request", async (address, family) => {
  const { post, transport } = setup(200, [...PUBLIC, { address, family }])
  expect(await reasonOf(post("https://lists.example.com/u"))).toBe("blocked-host")
  expect(transport).not.toHaveBeenCalled()
})

test("private IP literals are blocked without a DNS lookup", async () => {
  const { post, transport, resolveAll } = setup()
  expect(await reasonOf(post("https://127.0.0.1/u"))).toBe("blocked-host")
  expect(await reasonOf(post("https://[::1]/u"))).toBe("blocked-host")
  expect(await reasonOf(post("https://[::ffff:10.0.0.1]/u"))).toBe("blocked-host")
  expect(resolveAll).not.toHaveBeenCalled()
  expect(transport).not.toHaveBeenCalled()
})

test("a host that resolves to nothing or fails to resolve is not posted to", async () => {
  expect(await reasonOf(setup(200, []).post("https://lists.example.com/u"))).toBe("blocked-host")
  const transport = vi.fn<PostTransport>(async () => 200)
  const failing = createOneClickPost({
    transport,
    resolveAll: async () => {
      throw new Error("ENOTFOUND")
    },
  })
  expect(await reasonOf(failing("https://lists.example.com/u"))).toBe("network")
  expect(transport).not.toHaveBeenCalled()
})

test("redirects are not followed and error statuses fail", async () => {
  expect(await reasonOf(setup(302).post("https://lists.example.com/u"))).toBe("redirect")
  expect(await reasonOf(setup(500).post("https://lists.example.com/u"))).toBe("http-status")
  expect(await reasonOf(setup(204).post("https://lists.example.com/u"))).toBeUndefined()
})

test("public addresses pass the guard and the pinned lookup returns only checked addresses", () => {
  expect(isPublicAddress("93.184.215.14")).toBe(true)
  expect(isPublicAddress("2606:4700::1111")).toBe(true)
  expect(isPublicAddress("localhost")).toBe(false)
  const lookup = pinnedLookup(PUBLIC)
  const all = vi.fn()
  lookup("lists.example.com", { all: true }, all)
  expect(all).toHaveBeenCalledWith(null, PUBLIC)
  const one = vi.fn()
  lookup("lists.example.com", {}, one)
  expect(one).toHaveBeenCalledWith(null, "93.184.215.14", 4)
})
