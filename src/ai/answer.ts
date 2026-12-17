const CODE_FENCE = /^```(?:json)?\s*([\s\S]*?)\s*```$/
export type Answer = Record<string, unknown>

export function contentFreeCause(error: unknown) {
  return new Error(error instanceof Error ? error.name : typeof error)
}

function describe(text: string) {
  return `${Array.from(text).length} characters`
}

function parseJson(text: string, context: string): unknown {
  try {
    return JSON.parse(text.trim().replace(CODE_FENCE, "$1"))
  } catch (cause) {
    throw new Error(`${context}: the AI answer is not JSON (${describe(text)})`, {
      cause: contentFreeCause(cause),
    })
  }
}

export function parseAnswer(text: string, context: string): Answer {
  const value = parseJson(text, context)
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    const shape = Array.isArray(value) ? "array" : typeof value
    throw new Error(`${context}: the AI answer is a JSON ${shape}, not an object`)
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
      `${context}: the AI answered "${name}" with a value outside ${choices.join(", ")} (${describe(value)})`
    )
  }
  return choice
}
