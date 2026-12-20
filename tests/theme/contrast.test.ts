import { readFileSync } from "node:fs"
import { expect, test } from "vitest"

const styles = readFileSync("src/styles.css", "utf8")
const root = styles.slice(styles.indexOf(":root {"), styles.indexOf(".dark {"))

function token(name: string) {
  const found = root.match(new RegExp(`--${name}: (#[0-9a-f]{6});`))
  if (!found) throw new Error(`--${name} is not a hex colour in :root`)
  return found[1]
}

function luminance(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

function contrast(a: string, b: string) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

const PAIRS = [
  ["primary-foreground", "primary"],
  ["bar-foreground", "bar"],
  ["bar-muted", "bar"],
  ["account-foreground", "account-1"],
  ["account-foreground", "account-2"],
  ["account-foreground", "account-3"],
  ["account-foreground", "account-4"],
] as const

test.each(PAIRS)("text --%s on --%s reaches 4.5:1", (text, background) => {
  expect(contrast(token(text), token(background))).toBeGreaterThanOrEqual(4.5)
})

test("primary and ring are the blue, the bar is the navy, and the four account colours are in order", () => {
  expect(token("primary")).toBe("#2e6fd6")
  expect(token("ring")).toBe("#2e6fd6")
  expect(token("bar")).toBe("#0b2540")
  expect(["account-1", "account-2", "account-3", "account-4"].map(token)).toEqual([
    "#7c3aed",
    "#2e6fd6",
    "#0b7f6a",
    "#b45309",
  ])
})

test("every colour token is registered for tailwind classes", () => {
  const theme = styles.slice(styles.indexOf("@theme inline {"), styles.indexOf(":root {"))
  for (const name of ["bar", "bar-foreground", "bar-muted", "account-1", "account-2", "account-3", "account-4", "account-foreground"]) {
    expect(theme).toContain(`--color-${name}: var(--${name});`)
  }
})
