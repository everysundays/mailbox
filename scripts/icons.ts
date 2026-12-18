import { readFileSync, writeFileSync } from "node:fs"
import path from "node:path"
import { Resvg } from "@resvg/resvg-js"

const PUBLIC_DIR = path.resolve(import.meta.dirname, "..", "public")

const ICONS = [
  { source: "icons/icon.svg", target: "icons/icon-192.png", size: 192 },
  { source: "icons/icon.svg", target: "icons/icon-512.png", size: 512 },
  {
    source: "icons/icon-maskable.svg",
    target: "icons/icon-maskable-512.png",
    size: 512,
  },
  {
    source: "icons/icon-maskable.svg",
    target: "apple-touch-icon.png",
    size: 180,
  },
]

function renderPng(svgFile: string, size: number) {
  const svg = readFileSync(path.join(PUBLIC_DIR, svgFile))
  return new Resvg(svg, { fitTo: { mode: "width", value: size } })
    .render()
    .asPng()
}

for (const icon of ICONS) {
  writeFileSync(
    path.join(PUBLIC_DIR, icon.target),
    renderPng(icon.source, icon.size)
  )
  console.log(`${icon.target} ${icon.size}x${icon.size}`)
}
