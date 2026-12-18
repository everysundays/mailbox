import type { FinanceDocument, FinanceQuery } from "@/mail/source"

export interface FinanceKind {
  slug: string
  kind: string
}

export const FINANCE_KINDS: ReadonlyArray<FinanceKind> = [
  { slug: "receipt", kind: "ใบเสร็จ" },
  { slug: "transfer", kind: "โอนเงิน" },
  { slug: "bank", kind: "ธนาคาร" },
  { slug: "tax", kind: "ภาษี" },
]

export const FINANCE_KIND_NAMES: ReadonlyArray<string> = FINANCE_KINDS.map((k) => k.kind)

const DIGIT_GROUPING = /,/g

export function isFinanceKind(kind: string) {
  return FINANCE_KINDS.some((k) => k.kind === kind)
}

export function financeKindBySlug(slug: string): FinanceKind | undefined {
  return FINANCE_KINDS.find((k) => k.slug === slug)
}

function searchable(text: string) {
  return text.toLocaleLowerCase().replace(DIGIT_GROUPING, "").trim()
}

function matchesText(doc: FinanceDocument, text: string) {
  return searchable(`${doc.from} ${doc.fact}`).includes(searchable(text))
}

export function findFinanceDocuments(
  docs: Array<FinanceDocument>,
  { kind, text = "" }: FinanceQuery
): Array<FinanceDocument> {
  return docs
    .filter((doc) => !kind || doc.kind === kind)
    .filter((doc) => matchesText(doc, text))
    .sort((a, b) => b.date - a.date)
}

export interface FinanceShelf {
  slug: string
  kind: string
  count: number
  latest?: FinanceDocument
}

export function financeShelves(docs: Array<FinanceDocument>): Array<FinanceShelf> {
  return FINANCE_KINDS.map(({ slug, kind }) => {
    const ofKind = findFinanceDocuments(docs, { kind })
    return { slug, kind, count: ofKind.length, latest: ofKind.at(0) }
  })
}

export function latestFact(doc: FinanceDocument): Array<string> {
  const startsWithKind = doc.fact === doc.kind || doc.fact.startsWith(`${doc.kind} `)
  if (!startsWithKind || !doc.from) return [doc.fact]
  const rest = doc.fact.slice(doc.kind.length).trim()
  return rest ? [doc.from, rest] : [doc.from]
}
