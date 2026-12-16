import type { ContentType, EntityHandle, FlowCall, NotificationType, RecordContents, ToolHandle } from "./define"
import { localize, type Label } from "./labels"
import { widgetParamKeys } from "./widgets"

/**
 * FLOWS (extension `com.clegra/flows`, docs/extensions/flows.md): a tool as a block of a host's flows, its ready-made
 * buttons, what a record is as standard contents, and notification types a flow can start on. This file checks the
 * declarations (`defineApp`), writes them on the wire (`serve`) and reads a flow call's provenance (FLW-23).
 */

export const FLOWS = "com.clegra/flows"
export const FLOWS_REVISION = "0.1"

/** The standard fields of each content type (FLW §2), the first segment of a dotted path. */
export const CONTENT_FIELDS: Record<ContentType, readonly string[]> = {
  text: ["text"],
  link: ["url", "name"],
  file: ["file"],
  message: ["headline", "text", "sender", "recipient", "dateSent", "url", "attachment"],
  conversation: ["headline", "channel", "message", "attachment", "participant", "sender", "text", "url"],
  contact: ["name", "email", "telephone", "vatID", "address", "url"],
  event: ["name", "startDate", "endDate", "location", "description", "attendee", "url"],
  document: ["name", "text", "file", "url"],
  record: ["url", "name", "recordType", "origin"],
}

const BUTTON_CONTENTS = ["file", "text", "link", "contact", "event", "document"]
const BUTTON_ID = /^[a-z0-9][a-z0-9-]{0,63}$/
const FILTER_KINDS = ["text", "number", "date", "boolean"]

type Json = Record<string, unknown>
const isObj = (v: unknown): v is Json => typeof v === "object" && v !== null && !Array.isArray(v)

/** The standard field a dotted path starts with (`sender.email` → `sender`, `attachment[0].name` → `attachment`). */
const headOf = (path: string) => path.split(".")[0]!.replace(/\[\d+\]$/, "")

function checkField(where: string, type: ContentType, path: string): void {
  if (!/^[A-Za-z]+(\[\d+\])?(\.[A-Za-z]+(\[\d+\])?)*$/.test(path)) throw new Error(`${where}: "${path}" is not a dotted path of standard fields`)
  if (!CONTENT_FIELDS[type].includes(headOf(path))) throw new Error(`${where}: "${path}" is not a standard field of ${type}`)
}

function checkType(where: string, type: string): asserts type is ContentType {
  if (!Object.hasOwn(CONTENT_FIELDS, type)) throw new Error(`${where}: "${type}" is not a standard content type`)
}

function checkPointer(where: string, pointer: string): void {
  if (typeof pointer !== "string" || !pointer.startsWith("/")) throw new Error(`${where}: "${pointer}" must be a JSON Pointer (/a/b)`)
}

function checkTitle(where: string, label: Label | undefined): void {
  if (label === undefined) return
  const texts = typeof label === "string" ? [label] : Object.values(label)
  if (!texts.length || texts.some((t) => typeof t !== "string" || !t.trim() || t.length > 80)) throw new Error(`${where}: 1 to 80 characters in every language`)
}

/** An input's label as written: the JSON Schema `title`, or the translated `label` of zod's `.meta()`. */
const titled = (node: Json) => (typeof node.title === "string" && node.title.trim() !== "") || node.label !== undefined

/**
 * FLW-20: every object closed and every property, nested ones included, titled. Returns the problems, each naming the
 * property's path (`lines[].quantity`).
 */
export function labelProblems(schema: Json): string[] {
  const problems: string[] = []
  const walk = (node: Json, path: string, own: boolean) => {
    const branches = [...(Array.isArray(node.anyOf) ? node.anyOf : []), ...(Array.isArray(node.oneOf) ? node.oneOf : []), ...(Array.isArray(node.allOf) ? node.allOf : [])].filter(isObj)
    if (own && !titled(node) && !branches.some(titled)) problems.push(`${path}: no title`)
    for (const n of [node, ...branches]) {
      if (isObj(n.properties)) {
        if (n.additionalProperties !== false) problems.push(`${path || "the input"}: not closed (z.strictObject)`)
        for (const [key, child] of Object.entries(n.properties)) if (isObj(child)) walk(child, path ? `${path}.${key}` : key, true)
      }
      if (isObj(n.items)) walk(n.items, `${path}[]`, false)
    }
  }
  walk(schema, "", false)
  if (schema.additionalProperties !== false && !problems.some((p) => p.startsWith("the input"))) problems.unshift("the input: not closed (z.strictObject)")
  return problems
}

/** Checks a tool's `flow` against its input's JSON Schema (`defineApp`). */
export function checkToolFlow(where: string, c: ToolHandle["config"], schema: Json, output: Json | null): void {
  const flow = c.flow
  if (!flow) return
  const problems = labelProblems(schema)
  if (problems.length) throw new Error(`${where}: a tool with flow has a closed input and every property titled (flows FLW-20): ${problems.join("; ")}`)
  const props = Object.keys(isObj(schema.properties) ? schema.properties : {})
  const block = flow.block ?? {}
  checkTitle(`${where}: flow.block.title`, block.title)
  if (block.icon !== undefined && !/^https:\/\//.test(block.icon)) throw new Error(`${where}: flow.block.icon must be an https URL`)
  for (const a of block.accepts ?? []) {
    checkType(`${where}: flow.block.accepts`, a.type)
    if (a.mimeTypes && a.type !== "file" && a.type !== "document") throw new Error(`${where}: flow.block.accepts ${a.type}: mimeTypes narrow only file and document`)
    for (const [input, field] of Object.entries(a.map)) {
      if (!props.includes(input)) throw new Error(`${where}: flow.block.accepts ${a.type}: "${input}" is not an input of the tool`)
      checkField(`${where}: flow.block.accepts ${a.type}`, a.type, field)
    }
  }
  const outputProps = output && isObj(output.properties) ? Object.keys(output.properties) : null
  for (const r of block.returns ?? []) {
    checkType(`${where}: flow.block.returns`, r.type)
    for (const [field, pointer] of Object.entries(r.fields)) {
      checkField(`${where}: flow.block.returns ${r.type}`, r.type, field)
      checkPointer(`${where}: flow.block.returns ${r.type}.${field}`, pointer)
      const head = decodeURIComponent(pointer.split("/")[1] ?? "").replace(/~1/g, "/").replace(/~0/g, "~")
      if (outputProps && !outputProps.includes(head)) throw new Error(`${where}: flow.block.returns ${r.type}.${field}: "${pointer}" is not in the tool's output`)
    }
  }
  const ids = new Set<string>()
  for (const b of flow.buttons ?? []) {
    const at = `${where}: flow button "${b.id}"`
    if (!BUTTON_ID.test(b.id)) throw new Error(`${at}: the id is lowercase letters, digits and -`)
    if (ids.has(b.id)) throw new Error(`${at}: two buttons share the id`)
    ids.add(b.id)
    checkTitle(`${at}: title`, b.title)
    const on = b.on as Json
    let content: string | null = null
    // A record's fields, or a widget's params, the map may point into (null: any field of the other app's record).
    let fields: string[] | null = null
    if ("widget" in on) {
      const w = on.widget as { kind?: unknown; name?: unknown } | undefined
      if (!isObj(w) || w.kind !== "widget" || typeof w.name !== "string") throw new Error(`${at}: on.widget is a widget of the app (defineWidget's handle)`)
      if (b.urlInput !== undefined) throw new Error(`${at}: urlInput: a widget has no URL to give`)
      fields = widgetParamKeys(on.widget as Parameters<typeof widgetParamKeys>[0])
    } else if ("builtin" in on) {
      if (on.builtin !== "conversations" || on.content !== "conversation") throw new Error(`${at}: a built-in source is { builtin: "conversations", content: "conversation" }`)
      content = "conversation"
    } else if ("url" in on) {
      if (typeof on.url !== "string" || (!/^https:\/\//.test(on.url) && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(on.url))) throw new Error(`${at}: on.url "${String(on.url)}" must be an https MCP endpoint URL`)
      if (typeof on.recordType !== "string" || !on.recordType) throw new Error(`${at}: on.recordType names the other app's record type`)
    } else if ("content" in on) {
      if (!BUTTON_CONTENTS.includes(String(on.content))) throw new Error(`${at}: on.content is one of ${BUTTON_CONTENTS.join(", ")}`)
      content = String(on.content)
    } else throw new Error(`${at}: on is { builtin }, { url, recordType }, { content } or { widget }`)
    if (b.prepare !== "map" && b.prepare !== "clegra") throw new Error(`${at}: prepare is "map" or "clegra"`)
    if (b.map) {
      if (content !== null) throw new Error(`${at}: map is for a record or widget source; content sources use flow.block.accepts`)
      if (b.prepare !== "map") throw new Error(`${at}: map is for prepare "map"`)
      for (const [input, pointer] of Object.entries(b.map)) {
        if (!props.includes(input)) throw new Error(`${at}: map: "${input}" is not an input of the tool`)
        checkPointer(`${at}: map.${input}`, pointer)
        const head = decodeURIComponent(pointer.split("/")[1] ?? "").replace(/~1/g, "/").replace(/~0/g, "~")
        if (fields && !fields.includes(head)) throw new Error(`${at}: map.${input}: "${pointer}" is not a parameter of the widget`)
      }
    }
    if (b.prepare === "map") {
      if (content === null && !b.map) throw new Error(`${at}: prepare "map" on a record or a widget needs its map`)
      if (content !== null && !(block.accepts ?? []).some((a) => a.type === content)) throw new Error(`${at}: prepare "map" on ${content} needs flow.block.accepts for ${content}`)
    }
    if (b.hint !== undefined) {
      if (b.prepare !== "clegra") throw new Error(`${at}: hint is for prepare "clegra"`)
      if (!b.hint.trim() || b.hint.length > 500) throw new Error(`${at}: hint, 1 to 500 characters`)
    }
    if (b.urlInput !== undefined && !props.includes(b.urlInput)) throw new Error(`${at}: urlInput "${b.urlInput}" is not an input of the tool`)
  }
}

/** Checks an entity's `contents` (`defineApp`). */
export function checkContents(where: string, contents: readonly RecordContents[] | undefined): void {
  for (const s of contents ?? []) {
    checkType(`${where}: contents`, s.type)
    for (const [field, pointer] of Object.entries(s.fields)) {
      checkField(`${where}: contents ${s.type}`, s.type, field)
      checkPointer(`${where}: contents ${s.type}.${field}`, pointer)
    }
  }
}

/** Checks the notification types' `trigger` (`defineApp`): the record type is one of the app's entities. */
export function checkTriggers(types: Record<string, NotificationType> | undefined, entities: ReadonlyMap<string, EntityHandle>): void {
  for (const [type, n] of Object.entries(types ?? {})) {
    if (!n.trigger) continue
    const where = `notification "${type}": trigger`
    if (!entities.has(n.trigger.recordType)) throw new Error(`${where}: recordType "${n.trigger.recordType}" is not one of the app's entities`)
    for (const f of n.trigger.filters ?? []) {
      checkPointer(`${where}: filter`, f.field)
      checkTitle(`${where}: filter ${f.field}`, f.title)
      if (!FILTER_KINDS.includes(f.kind)) throw new Error(`${where}: filter ${f.field}: kind is one of ${FILTER_KINDS.join(", ")}`)
    }
  }
}

/** Whether the app declares anything of the extension (then `server/discover` offers it). */
export function declaresFlows(tools: Iterable<{ config: { flow?: unknown } }>, entities: Iterable<{ config: { contents?: unknown[] } }>, types: Record<string, NotificationType> | undefined): boolean {
  return [...tools].some((t) => t.config.flow) || [...entities].some((e) => e.config.contents?.length) || Object.values(types ?? {}).some((n) => n.trigger)
}

/** The tool's `_meta["com.clegra/flows"]` in one language. */
export function toolFlowMeta(c: ToolHandle["config"], t: (l: Label | undefined) => string): Json | null {
  const flow = c.flow
  if (!flow) return null
  const block = flow.block ?? {}
  const title = t(block.title ?? c.title)
  return {
    block: {
      title,
      ...(block.icon ? { icon: block.icon } : {}),
      ...(block.unattended !== undefined ? { unattended: block.unattended } : {}),
      accepts: (block.accepts ?? []).map((a) => ({ type: a.type, map: a.map, ...(a.mimeTypes ? { mimeTypes: a.mimeTypes } : {}) })),
      returns: (block.returns ?? []).map((r) => ({ type: r.type, fields: r.fields })),
    },
    buttons: (flow.buttons ?? []).map((b) => ({
      id: b.id,
      title: b.title ? t(b.title) : title,
      on: "widget" in b.on ? { widget: b.on.widget.name } : b.on,
      prepare: b.prepare,
      ...(b.map ? { map: b.map } : {}),
      ...(b.hint ? { hint: b.hint } : {}),
      ...(b.confirm !== undefined ? { confirm: b.confirm } : {}),
      ...(b.urlInput ? { urlInput: b.urlInput } : {}),
    })),
  }
}

/** The notification event type's `_meta["com.clegra/flows"].triggers` in one language, or null without any. */
export function triggersMeta(types: Record<string, NotificationType>, locale: string, fallback: string): Json | null {
  const triggers = Object.entries(types)
    .filter(([, n]) => n.trigger)
    .map(([type, n]) => ({
      type,
      title: localize(n.title, locale, fallback),
      recordType: n.trigger!.recordType,
      filters: (n.trigger!.filters ?? []).map((f) => ({ field: f.field, title: localize(f.title, locale, fallback), kind: f.kind })),
    }))
  return triggers.length ? { triggers } : null
}

/** FLW-23: the flow run a call carries in `_meta["com.clegra/flows"]`, or null when it is not a flow's call. */
export function flowCallOf(meta: unknown): FlowCall | null {
  const m = isObj(meta) ? meta[FLOWS] : undefined
  if (!isObj(m) || typeof m.run !== "string" || typeof m.step !== "string") return null
  const s = m.source
  const source = isObj(s) && typeof s.builtin === "string" ? { builtin: s.builtin } : isObj(s) && typeof s.origin === "string" ? { origin: s.origin } : null
  return { run: m.run, step: m.step, attempt: typeof m.attempt === "number" ? m.attempt : 1, attended: m.attended === true, source }
}

/** The JSON Schema with each translated `label` served as `title` in the caller's language (FLW-20). */
export function localizeSchema(schema: unknown, locale: string, fallback: string): unknown {
  if (Array.isArray(schema)) return schema.map((x) => localizeSchema(x, locale, fallback))
  if (!isObj(schema)) return schema
  const out: Json = {}
  for (const [key, value] of Object.entries(schema)) {
    if (key === "label" || (key === "values" && Array.isArray(schema.enum))) continue
    out[key] = key === "properties" && isObj(value) ? Object.fromEntries(Object.entries(value).map(([k, v]) => [k, localizeSchema(v, locale, fallback)])) : localizeSchema(value, locale, fallback)
  }
  if (schema.label !== undefined) out.title = localize(schema.label as Label, locale, fallback)
  return out
}

type Standard = { readonly "~standard": { validate: (value: unknown) => unknown; jsonSchema: { input(options: unknown): unknown; output(options: unknown): unknown } } }
const labelled = new WeakMap<object, Map<string, Standard>>()

/**
 * The tool's input schema as `tools/list` serves it to one caller: validation is the schema's own; its JSON Schema
 * has each `label` served as `title` in the caller's language (FLW-20).
 */
export function labelledSchema<S extends object>(schema: S, locale: string, fallback: string): S {
  let byLocale = labelled.get(schema)
  if (!byLocale) labelled.set(schema, (byLocale = new Map()))
  let out = byLocale.get(locale)
  if (!out) {
    const std = (schema as unknown as Standard)["~standard"]
    out = {
      "~standard": {
        ...std,
        validate: (value: unknown) => std.validate(value),
        jsonSchema: {
          input: (options: unknown) => localizeSchema(std.jsonSchema.input(options), locale, fallback),
          output: (options: unknown) => localizeSchema(std.jsonSchema.output(options), locale, fallback),
        },
      },
    }
    byLocale.set(locale, out)
  }
  return out as unknown as S
}
