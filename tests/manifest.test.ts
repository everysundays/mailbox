import { readFileSync } from "node:fs"
import { expect, test } from "vitest"
import { BASE_PATH } from "@/base-path"
import { Route as Root } from "@/routes/__root"

const MANIFEST_URL = `https://example.com${BASE_PATH}/manifest.json`
const PNG_SIGNATURE = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
])

type ManifestIcon = {
  src: string
  sizes: string
  type: string
  purpose: string
}

const manifest = JSON.parse(readFileSync("public/manifest.json", "utf8"))

function publicFile(appUrl: string) {
  const pathname = new URL(appUrl, MANIFEST_URL).pathname
  return `public${pathname.slice(BASE_PATH.length)}`
}

function pngSize(file: string) {
  const bytes = readFileSync(file)
  expect(bytes.subarray(0, 8)).toEqual(PNG_SIGNATURE)
  expect(bytes.toString("ascii", 12, 16)).toBe("IHDR")
  return `${bytes.readUInt32BE(16)}x${bytes.readUInt32BE(20)}`
}

test("the manifest installs mailbox as a standalone app under /mailbox/", () => {
  expect(manifest).toMatchObject({
    id: "/mailbox/",
    name: "mailbox",
    short_name: "mailbox",
    start_url: "/mailbox/",
    scope: "/mailbox/",
    display: "standalone",
    theme_color: "#0b2540",
    background_color: "#0b2540",
  })
})

test("the manifest lists the 192 and 512 icons and the maskable 512", () => {
  const icons = (manifest.icons as ManifestIcon[]).map(
    ({ src, sizes, purpose }) => ({
      src,
      sizes,
      purpose,
    })
  )
  expect(icons).toEqual([
    { src: "icons/icon-192.png", sizes: "192x192", purpose: "any" },
    { src: "icons/icon-512.png", sizes: "512x512", purpose: "any" },
    {
      src: "icons/icon-maskable-512.png",
      sizes: "512x512",
      purpose: "maskable",
    },
  ])
})

test("every manifest icon is a PNG of the size it claims", () => {
  for (const icon of manifest.icons as ManifestIcon[]) {
    expect(icon.type).toBe("image/png")
    expect(pngSize(publicFile(icon.src))).toBe(icon.sizes)
  }
})

test("every page links the apple touch icon and the manifest theme colour", async () => {
  const head = await Root.options.head!({} as never)
  const touchIcon = head.links?.find((link) => link?.rel === "apple-touch-icon")
  expect(touchIcon?.href).toBe(`${BASE_PATH}/apple-touch-icon.png`)
  expect(pngSize(publicFile(touchIcon!.href!))).toBe("180x180")
  expect(head.meta).toContainEqual({
    name: "theme-color",
    content: manifest.theme_color,
  })
})

test("the phone bars use the navy of the page header and tab bar", () => {
  const styles = readFileSync("src/styles.css", "utf8")
  expect(styles).toMatch(new RegExp(`--bar: ${manifest.theme_color};`))
  expect(manifest.background_color).toBe(manifest.theme_color)
})
