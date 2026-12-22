const XML_ENTITIES = new Map([
  ["&", "&amp;"],
  ["<", "&lt;"],
  [">", "&gt;"],
  ['"', "&quot;"],
  ["'", "&apos;"],
])

function escapeXml(value: string) {
  return value.replace(/[&<>"']/g, (char) => XML_ENTITIES.get(char) ?? char)
}

export function fillPlist(template: string, values: Record<string, string>) {
  return Object.entries(values).reduce(
    (plist, [name, value]) =>
      plist.replaceAll(`__${name}__`, () => escapeXml(value)),
    template
  )
}
