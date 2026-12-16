import { ProtocolError, ProtocolErrorCode } from "@modelcontextprotocol/server"
import { z } from "zod"

import type { WidgetHandle } from "./define"
import { localizeSchema } from "./flows"

/**
 * WIDGET PARAMETERS (web-map PAGE-6): a widget's optional `params`, a zod object of scalar fields, published as JSON
 * Schema in `_meta["com.clegra/web-map"].widget.params` and read back from the tile's URI query
 * (`webmap://widgets/<name>?status=open`). This file checks them (`defineApp`), writes them on the wire (`serve`) and
 * parses a read's query into the values `data` receives.
 */

type Json = Record<string, unknown>
const isObj = (v: unknown): v is Json => typeof v === "object" && v !== null && !Array.isArray(v)

const PARAM_KEY = /^[A-Za-z][A-Za-z0-9_]{0,40}$/
const MAX_PARAMS = 10
const MAX_ENUM = 50
const SCALARS = ["string", "number", "integer", "boolean"] as const
type Scalar = (typeof SCALARS)[number]

const cache = new WeakMap<object, Json>()

/** The params' JSON Schema as written (labels untranslated), or null for a widget without params. */
function rawSchema(w: WidgetHandle): Json | null {
  const params = w.config.params
  if (!params) return null
  let schema = cache.get(params)
  if (!schema) {
    const { $schema: _drop, ...rest } = z.toJSONSchema(params, { io: "input", unrepresentable: "any" }) as Json
    cache.set(params, (schema = rest))
  }
  return schema
}

const propertiesOf = (schema: Json): Record<string, Json> => (isObj(schema.properties) ? (schema.properties as Record<string, Json>) : {})

/** The names of a widget's params (none without params). */
export function widgetParamKeys(w: WidgetHandle): string[] {
  const schema = rawSchema(w)
  return schema ? Object.keys(propertiesOf(schema)) : []
}

/** Checks a widget's params (`defineApp`): at most 10 scalar fields with a key the host accepts, each labelled. */
export function checkWidget(w: WidgetHandle): void {
  const schema = rawSchema(w)
  if (!schema) return
  const where = `widget "${w.name}": params`
  if (schema.type !== "object") throw new Error(`${where}: a z.object of scalar fields`)
  const props = Object.entries(propertiesOf(schema))
  if (!props.length) throw new Error(`${where}: an empty object; leave params out instead`)
  if (props.length > MAX_PARAMS) throw new Error(`${where}: at most ${MAX_PARAMS} fields`)
  for (const [key, p] of props) {
    if (!PARAM_KEY.test(key)) throw new Error(`${where}: "${key}": a key is a letter then letters, digits or _, at most 41 characters`)
    if (!SCALARS.includes(p.type as Scalar)) throw new Error(`${where}: "${key}": string, number, integer, boolean or a string enum (one value, not null or a union)`)
    if (Array.isArray(p.enum) && (p.enum.length > MAX_ENUM || p.enum.some((v) => typeof v !== "string" && typeof v !== "number"))) throw new Error(`${where}: "${key}": an enum of at most ${MAX_ENUM} strings`)
    const titled = (typeof p.title === "string" && p.title.trim() !== "") || p.label !== undefined
    if (!titled) throw new Error(`${where}: "${key}": no label (.meta({ label })): the host shows it to the person who sets it`)
  }
}

/** `_meta["com.clegra/web-map"].widget.params` in one language: `{ type: "object", properties, required? }`, or null. */
export function widgetParamsMeta(w: WidgetHandle, locale: string, fallback: string): Json | null {
  const schema = rawSchema(w)
  return schema ? (localizeSchema(schema, locale, fallback) as Json) : null
}

const invalid = (uri: string, message: string) => new ProtocolError(ProtocolErrorCode.InvalidParams, `${uri}: ${message}`, { uri })

/**
 * The values `data` receives for a read of `uri`: its query's keys, each coerced from text by the declared type
 * (`"3"` → 3, `"true"` → true) and parsed by the params schema. Without params: `{}`, and a query is refused.
 */
export function widgetParamsOf(w: WidgetHandle, uri: URL): Record<string, unknown> {
  const schema = rawSchema(w)
  const props = schema ? propertiesOf(schema) : {}
  const raw: Record<string, unknown> = {}
  for (const [key, value] of uri.searchParams) {
    const p = props[key]
    if (!p) throw invalid(uri.href, `"${key}" is not a parameter of the widget`)
    if (Object.hasOwn(raw, key)) throw invalid(uri.href, `"${key}" is given twice`)
    raw[key] = coerce(p.type as Scalar, value)
  }
  if (!w.config.params) return {}
  const parsed = w.config.params.safeParse(raw)
  if (!parsed.success) throw invalid(uri.href, parsed.error.issues.map((i) => `${i.path.join(".") || "params"}: ${i.message}`).join("; "))
  return parsed.data as Record<string, unknown>
}

/** A query value as its declared type; a value that doesn't read as one stays text for the schema to refuse. */
function coerce(type: Scalar, value: string): unknown {
  if (type === "boolean") return value === "true" ? true : value === "false" ? false : value
  if (type === "number" || type === "integer") {
    const n = value.trim() === "" ? NaN : Number(value)
    return Number.isFinite(n) ? n : value
  }
  return value
}
