import type { z } from "zod"

import type { EntityHandle } from "./define"
import { localize, type Label } from "./labels"

/**
 * A RECORD'S FIELDS FOR PEOPLE (spec §3, the generated pages): which fields of an entity's schema a person sees, under
 * which name, and how each value is written. A field is shown when it has a `label` (zod's `.meta({ label })`, a
 * string or a map per locale); the rest (ids, internal codes, a raw value beside its label) stay in the record's JSON
 * for clients and models and never reach a page. A value is written by its schema: a boolean as «Yes»/«No», a number,
 * an ISO date (`z.iso.date()`) or date-time (`z.iso.datetime()`, `z.date()`) in the person's locale, an enum's value
 * by its `values` words (`.meta({ values: { open: { en: "Open", it: "Aperto" } } })`), a list joined.
 */

/** How a field's value is written. */
export type FieldKind = "text" | "number" | "boolean" | "date" | "datetime" | "enum" | "list"

/** A field a person sees: its key in the record, its label and how its value is written. */
export type FieldSpec = { key: string; label: Label; kind: FieldKind; values?: Readonly<Record<string, Label>> }

type Node = { _zod: { def: { type: string; format?: string; innerType?: Node; element?: Node } }; meta?: () => Record<string, unknown> | undefined }

/** The wrappers that keep the value's own type inside (`.optional()`, `.nullable()`, `.default()`…). */
const WRAPPERS = new Set(["optional", "nullable", "default", "prefault", "readonly", "nonoptional", "catch"])

/** The field's metadata (outer `.meta()` first) and its inner type. */
function unwrap(schema: Node): { meta: Record<string, unknown>; node: Node } {
  const meta: Record<string, unknown> = {}
  let node = schema
  for (;;) {
    for (const [k, v] of Object.entries(node.meta?.() ?? {})) if (!(k in meta)) meta[k] = v
    const inner = node._zod.def.innerType
    if (!WRAPPERS.has(node._zod.def.type) || !inner) return { meta, node }
    node = inner
  }
}

function kindOf(node: Node): FieldKind {
  const { type, format } = node._zod.def
  if (type === "boolean") return "boolean"
  if (type === "number" || type === "int" || type === "bigint") return "number"
  if (type === "date") return "datetime"
  if (type === "enum" || type === "literal") return "enum"
  if (type === "array" || type === "set") return "list"
  if (type === "string" && format === "date") return "date"
  if (type === "string" && format === "datetime") return "datetime"
  return "text"
}

const isLabel = (v: unknown): v is Label => typeof v === "string" || (typeof v === "object" && v !== null && !Array.isArray(v) && Object.values(v).every((x) => typeof x === "string"))

/** The fields of a schema that have a label, in the schema's order. */
export function fieldsOf(schema: z.ZodObject): FieldSpec[] {
  const out: FieldSpec[] = []
  for (const [key, field] of Object.entries(schema.shape)) {
    const { meta, node } = unwrap(field as unknown as Node)
    if (!isLabel(meta.label)) continue
    const values = meta.values
    const spec: FieldSpec = { key, label: meta.label, kind: kindOf(node) }
    if (typeof values === "object" && values !== null && Object.values(values).every(isLabel)) spec.values = values as Record<string, Label>
    out.push(spec)
  }
  return out
}

/** The field of an entity named `key`, when it has a label. */
export function fieldOf(entity: EntityHandle, key: string): FieldSpec | null {
  return fieldsOf(entity.config.schema).find((f) => f.key === key) ?? null
}

const WORDS = {
  en: { yes: "Yes", no: "No" },
  it: { yes: "Sì", no: "No" },
} as const

const wordsOf = (locale: string) => (locale.toLowerCase().startsWith("it") ? WORDS.it : WORDS.en)

/** An ISO day (`2026-12-10`) or instant, as a Date; null when it is not one. */
function dateOf(value: unknown): Date | null {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value
  if (typeof value !== "string") return null
  const day = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  const d = day ? new Date(Date.UTC(Number(day[1]), Number(day[2]) - 1, Number(day[3]))) : new Date(value)
  return Number.isNaN(d.getTime()) ? null : d
}

/**
 * A field's value written for a person in `locale` (`fallback`: the app's locale); "" for none. `compact`: a date in
 * its short numeric form (a list's cell: «10/12/26»), else the medium one (a record page: «10 dic 2026»).
 */
export function formatValue(field: Pick<FieldSpec, "kind" | "values">, value: unknown, locale: string, fallback: string, options: { compact?: boolean } = {}): string {
  if (value === null || value === undefined || value === "") return ""
  const dateStyle = options.compact ? "short" : "medium"
  switch (field.kind) {
    case "boolean":
      return typeof value === "boolean" ? wordsOf(locale)[value ? "yes" : "no"] : String(value)
    case "number":
      return typeof value === "number" ? new Intl.NumberFormat(locale).format(value) : String(value)
    case "date": {
      const d = dateOf(value)
      return d ? new Intl.DateTimeFormat(locale, { dateStyle, timeZone: "UTC" }).format(d) : String(value)
    }
    case "datetime": {
      const d = dateOf(value)
      return d ? new Intl.DateTimeFormat(locale, { dateStyle, timeStyle: "short" }).format(d) : String(value)
    }
    case "enum": {
      const words = field.values?.[String(value)]
      return words === undefined ? String(value) : localize(words, locale, fallback)
    }
    case "list":
      return Array.isArray(value) ? value.map((v) => (typeof v === "object" && v !== null ? JSON.stringify(v) : String(v))).join(", ") : String(value)
    default:
      return typeof value === "object" ? JSON.stringify(value) : String(value)
  }
}

/**
 * The generated pages' rule, checked when they are served: every card role a list page shows as a column
 * (subtitle, status, date, amount) names a field with a label. Returns the problems, each naming its place.
 */
export function cardLabelProblems(entity: EntityHandle): string[] {
  const labelled = new Set(fieldsOf(entity.config.schema).map((f) => f.key))
  const card = entity.config.card
  return (["subtitle", "status", "date", "amount"] as const)
    .filter((role) => card[role] !== undefined && !labelled.has(card[role]!))
    .map((role) => `entity "${entity.name}": card.${role} "${card[role]}" has no label: give the field one (.meta({ label: { en, it } }))`)
}
