const CODE_FENCE = /^```(?:json)?\s*([\s\S]*?)\s*```$/
const PREVIEW_CHARS = 200

export type Answer = Record<string, unknown>

function preview(text: string) {
  return JSON.stringify(text.slice(0, PREVIEW_CHARS))
}

function parseJson(text: string, context: string): unknown {
  try {
    return JSON.parse(text.trim().replace(CODE_FENCE, "$1"))
  } catch (cause) {
    throw new Error(`${context}: the AI answer is not JSON: ${preview(text)}`, { cause })
  }
}

export function parseAnswer(text: string, context: string): Answer {
  const value = parseJson(text, context)
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error(`${context}: the AI answer is not a JSON object: ${preview(text)}`)
  }
  return value as Answer
}

export function stringField(answer: Answer, name: string, context: string): string {
  const value = answer[name]
  if (typeof value !== "string") {
    throw new Error(`${context}: the AI answer has no text field "${name}"`)
  }
  return value
}

export function booleanField(answer: Answer, name: string, context: string): boolean {
  const value = answer[name]
  if (typeof value !== "boolean") {
    throw new Error(`${context}: the AI answer has no true/false field "${name}"`)
  }
  return value
}

export function choiceField<T extends string>(
  answer: Answer,
  name: string,
  choices: ReadonlyArray<T>,
  context: string
): T {
  const value = stringField(answer, name, context)
  const choice = choices.find((allowed) => allowed === value)
  if (choice === undefined) {
    throw new Error(
      `${context}: the AI answered "${name}" = ${preview(value)}, expected one of ${choices.join(", ")}`
    )
  }
  return choice
}
