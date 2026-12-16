import type { z } from "zod"

import type { A2uiMessage, A2uiTemplateHandle, RecordA2ui } from "./a2ui"
import type { Label } from "./labels"

declare module "zod" {
  interface GlobalMeta {
    /**
     * A label for people, translated. An input's (flows FLW-20): served as the JSON Schema `title` in the caller's
     * language. A record's field (an entity's schema): the field's name on the generated pages, which show only the
     * fields that have one (./fields.ts).
     */
    label?: Label
    /** An enum's values in words for people, per value (a record's field on the generated pages, an input's options). */
    values?: Readonly<Record<string, Label>>
  }
}

// ------------------------------------------------------------------ who is calling

/** A person, as the app's own sign-in knows them. `tenant`: their organization or workspace in the app, when it has them. */
export type Person = { id: string; name: string; email?: string; tenant?: string }

/**
 * A grant (access profile): one client acting for one person with the scopes the person consented to, until revoked.
 * What `auth.verify` returns for a valid access token.
 */
export type Grant = {
  /** The grant's id: revoking it refuses its tokens, ends its transferred sessions and cancels its confirmations. */
  id: string
  /** The OAuth client (a Client ID Metadata Document URL, usually). */
  clientId: string
  /** The client's display name, when known. */
  clientName?: string
  person: Person
  scopes: readonly string[]
}

/** What every handler gets. */
export type Context = {
  readonly person: Person
  readonly grant: Grant
  /** The person's language for this call (`io.modelcontextprotocol/acceptLanguage`), else the app's. */
  readonly locale: string
  /** A label in the caller's language. */
  t(label: Label | undefined): string
  /** Whether the grant holds `scope` (access profile §1; a grant with none of the `web.*` scopes reads only). */
  has(scope: string): boolean
  /** The app's public origin (web-map `origin`). */
  readonly origin: string
  /** The web URL of a record of the app (its MCP resource URI, web-map REC-1). */
  url(entity: EntityHandle, record: Record<string, unknown>): string
  /** Says what this call changed (record URLs, badge or widget handles): clients redraw them (web-map REC-2, PAGE-7). */
  changed(...what: (string | BadgeHandle | WidgetHandle)[]): void
  /** A notification (event type `com.clegra.app.notification`) to people of the app (default the caller). */
  notify(notification: NotificationInput): Promise<void>
  /** Something happening now (event type `com.clegra.app.activity`). */
  activity(activity: ActivityInput): Promise<void>
  /** The flow run that made this call (flows FLW-23), else null: text that came from its `source` is a third party's. */
  readonly flow: FlowCall | null
}

/** A call from a flow (flows FLW-23): `run` + `step` is a stable key to refuse a duplicate; `source` where its data came from. */
export type FlowCall = { run: string; step: string; attempt: number; attended: boolean; source: { builtin: string } | { origin: string } | null }

/** EVT-2: `title` generic by default, `body` absent unless the person turned it on; `url` a page or record of the app. */
export type NotificationInput = { type: string; title: Label; body?: Label; url: string; id?: string; dedupe?: string; to?: string[] }
export type ActivityInput = { id: string; type: string; title: Label; status?: Label; progress?: number; state: "running" | "waiting" | "done" | "failed" | "cancelled"; url?: string; tools?: ToolHandle[]; to?: string[] }

// ------------------------------------------------------------------ entities: records at their web URLs

/** The card roles (web-map REC-4): which fields of the record play them. */
export type Card<Fields extends string = string> = { title: Fields; subtitle?: Fields; status?: Fields; amount?: Fields; date?: Fields }

/** The standard contents of flows: what passes between blocks, with schema.org's names for their fields. */
export type ContentType = "text" | "link" | "file" | "message" | "conversation" | "contact" | "event" | "document" | "record"
/** Flows: what a record is as standard contents (`contents`): standard field ← JSON Pointer into the record. */
export type RecordContents = { type: ContentType; fields: Record<string, string> }

export type ListQuery = { text?: string; cursor?: string; limit: number }

export type EntityConfig<S extends z.ZodObject> = {
  name: string
  title: Label
  plural?: Label
  description?: Label
  /** The record's web URL relative to the app's origin, a URI Template (`/jobs/{id}`): every variable is a field of the record. */
  path: string
  /**
   * The record's JSON. A field with a `label` (`.meta({ label: { en, it } })`) is shown to people on the generated pages
   * under that name, its value written by its type (`z.iso.date()`, `z.boolean()`, an enum with `.meta({ values })`…);
   * a field without one (an id, an internal code, a raw value beside its words) is for clients and models only.
   */
  schema: S
  /** The card's roles; with the generated pages, subtitle, status, date and amount must name fields with a label. */
  card: Card<Extract<keyof z.infer<S>, string>>
  /** One record by its template's variables, as the caller may see it: null when there is none or they may not see it. */
  get(vars: Record<string, string>, ctx: Context): Promise<z.infer<S> | null> | z.infer<S> | null
  /** The records the caller may see (the generated list page; tools you write may use it too). */
  list?(query: ListQuery, ctx: Context): Promise<{ rows: z.infer<S>[]; next?: string }> | { rows: z.infer<S>[]; next?: string }
  /** What its records are as standard contents (flows): what a flow started on one of them reads. */
  contents?: RecordContents[]
  /** How long a client may show a read record before reading it again (REC-3), default 30 000 ms. */
  ttlMs?: number
  /**
   * The record drawn for people (A2UI over MCP, ./a2ui.ts): its whole surface, A2UI 1.0 messages of one surface, sent
   * beside its JSON when its resource is read. Null: none for this record.
   */
  a2ui?: RecordA2ui<z.infer<S>>
}

export type EntityHandle<S extends z.ZodObject = z.ZodObject> = { readonly kind: "entity"; readonly name: string; readonly config: EntityConfig<S> }

export function defineEntity<S extends z.ZodObject>(config: EntityConfig<S>): EntityHandle<S> {
  return Object.freeze({ kind: "entity" as const, name: config.name, config })
}

// ------------------------------------------------------------------ tools

/** The core tool annotations, kept truthful (confirmation guide ACT-1). Writes say whether they destroy. */
export type ToolAnnotations = { readOnly: true; openWorld?: boolean } | { readOnly: false; destructive: boolean; idempotent?: boolean; openWorld?: boolean }

/** Flows: for one standard content type, the default map tool input (key) ← standard field (value, a dotted path). */
export type FlowAccept = { type: ContentType; map: Record<string, string>; mimeTypes?: string[] }
/** Flows: what the result gives later blocks: per standard field, a JSON Pointer into the result's `structuredContent`. */
export type FlowReturn = { type: ContentType; fields: Record<string, string> }
/** Flows: the tool as a block of the flow editor (FLW-20: a closed input with every property titled). */
export type FlowBlock = {
  /** The block's name in the editor, at most 80 characters; default the tool's title. */
  title?: Label
  icon?: string
  /** The tool may be called with nobody present (schedule, new message, event); default false. */
  unattended?: boolean
  accepts?: FlowAccept[]
  returns?: FlowReturn[]
}
/**
 * Where a ready-made button is drawn: any conversation of the host's messages (email, internal chat, a messaging
 * connector), another app's record (its MCP endpoint), content of a type, or one of this app's own widgets (its params
 * are the source's data: `map` points into them).
 */
export type FlowButtonSource =
  | { builtin: "conversations"; content: "conversation" }
  | { url: string; recordType: string }
  | { content: "file" | "text" | "link" | "contact" | "event" | "document" }
  | { widget: WidgetHandle }
/** Flows: a ready-made flow with a button trigger that ends in this tool. */
export type FlowButton = {
  /** Unique among the tool's buttons: lowercase letters, digits and `-`. */
  id: string
  /** The button's label, at most 80 characters; default the block's title. */
  title?: Label
  on: FlowButtonSource
  /** `map`: the inputs come from the map alone; `clegra`: an AI step prepares them (the flow then uses AI). */
  prepare: "map" | "clegra"
  /** With a record or widget source and `prepare: "map"`: tool input ← JSON Pointer into the record (a widget's: its params). */
  map?: Record<string, string>
  /** With `prepare: "clegra"`: words for that AI step, at most 500 characters (a third party's text for the host). */
  hint?: string
  /** A confirmation block before the tool. */
  confirm?: boolean
  /** The input that receives the source's URL (not on a widget: it has none). */
  urlInput?: string
}
/** Flows (`com.clegra/flows`): the tool as a block, and its ready-made buttons. */
export type ToolFlow = { block?: FlowBlock; buttons?: FlowButton[] }

/**
 * The app's own confirmation (confirmation guide ACT-2): for a tool that sends, pays, shares, deletes for good or
 * changes recipients. `message` is the summary the person approves, from the app's own data; `values` the resolved
 * values it is bound to (CNF-4: if they differ when the tool runs, the call is refused as stale).
 */
export type ConfirmConfig<I, R> = {
  message(input: I, ctx: Context, record: R): string | Promise<string>
  values?(input: I, ctx: Context, record: R): Record<string, unknown> | Promise<Record<string, unknown>>
}

/** What a tool returns: data for clients (`structuredContent`), a text for models, the records it made or touched. */
export type ToolResult = {
  data?: Record<string, unknown>
  text?: string
  /** Records returned or changed, as `resource_link`s at their web URLs (REC-2). */
  records?: { entity: EntityHandle; record: Record<string, unknown> }[]
  /** Pages or other URLs to offer the person (PAGE-3). */
  links?: { url: string; name: string }[]
  /**
   * What the result shows people (A2UI over MCP, ./a2ui.ts): A2UI 1.0 messages of one surface, sent as an embedded
   * resource for the person. With the tool's template (`a2ui`), usually only the data (`updateDataModel`).
   */
  a2ui?: readonly A2uiMessage[]
}

type RecordOf<E> = E extends EntityHandle<infer S> ? z.infer<S> : undefined

export type ToolConfig<I extends z.ZodObject, E extends EntityHandle | undefined> = {
  name: string
  title: Label
  description: Label
  input: I
  output?: z.ZodObject
  annotations: ToolAnnotations
  /** The record type the tool works on (web-map §3). */
  entity?: E
  /** One `record` (its URL, or a bare id, is in `recordArg`) or the `collection`. Default `collection`. */
  on?: "record" | "collection"
  /** With `on: "record"`: the input holding the record's URL, default `id`. */
  recordArg?: string
  /** The page where a person does or sees the same thing. */
  page?: PageHandle
  confirm?: ConfirmConfig<z.infer<I>, RecordOf<E>>
  /** Flows: the tool as a block of flows, with its ready-made buttons. Needs a closed input, every property titled. */
  flow?: ToolFlow
  /** The A2UI template its results are drawn with (`_meta.ui.resourceUri`, an `a2ui://` resource: ./a2ui.ts). */
  a2ui?: A2uiTemplateHandle
  /** `"app"`: hidden from models (`_meta.ui.visibility`), for the client's own UI. */
  visibility?: "app"
  /** Whether this person may use the tool now; a tool they may not use is not listed (ORG-4). */
  allow?(ctx: Context): boolean | Promise<boolean>
  run(input: z.infer<I>, ctx: Context, record: RecordOf<E>): Promise<ToolResult | void> | ToolResult | void
}

export type ToolHandle = { readonly kind: "tool"; readonly name: string; readonly config: ToolConfig<z.ZodObject, EntityHandle | undefined> }

export function defineTool<I extends z.ZodObject, E extends EntityHandle | undefined = undefined>(config: ToolConfig<I, E>): ToolHandle {
  return Object.freeze({ kind: "tool" as const, name: config.name, config: config as unknown as ToolHandle["config"] })
}

// ------------------------------------------------------------------ pages, badges, widgets

export type PageRole = "list" | "record" | "create" | "dashboard" | "settings" | "other"

export type PageConfig = {
  name: string
  title: Label
  /** The page's URL relative to the app's origin, a URI Template (`/jobs{?status}`). */
  path: string
  role: PageRole
  entity?: EntityHandle
  nav?: { section?: Label; order: number }
  /** Tool names to order or pick among the page's tools (MAP-1: the tools' `page` is authoritative). */
  tools?: string[]
  badge?: BadgeHandle
  /** Whether the app allows this page in a client's frame (default false). */
  frame?: boolean
  allow?(ctx: Context): boolean | Promise<boolean>
}

export type PageHandle = { readonly kind: "page"; readonly name: string; readonly config: PageConfig }

export function definePage(config: PageConfig): PageHandle {
  return Object.freeze({ kind: "page" as const, name: config.name, config })
}

/** A counter on a page's navigation entry (PAGE-5): the resource `webmap://badges/<name>`, `{ value }`. */
export type BadgeConfig = { name: string; title?: Label; value(ctx: Context): number | Promise<number>; allow?(ctx: Context): boolean | Promise<boolean> }
export type BadgeHandle = { readonly kind: "badge"; readonly name: string; readonly config: BadgeConfig }

export function defineBadge(config: BadgeConfig): BadgeHandle {
  return Object.freeze({ kind: "badge" as const, name: config.name, config })
}

/** The minimal tile payload (PAGE-6) any client can draw. */
export type Tile = {
  title: string
  value?: number | string
  unit?: string
  trend?: "up" | "down" | "flat"
  rows?: { title: string; subtitle?: string; status?: string; amount?: string; date?: string; url?: string }[]
  url?: string
}

export type WidgetSize = "small" | "medium" | "large"
/** A widget's parameters as its `data` receives them: the params schema's output, `{}` without one. */
export type WidgetParamsOf<P extends z.ZodObject | undefined> = P extends z.ZodObject ? z.infer<P> : Record<string, never>
export type WidgetConfig<P extends z.ZodObject | undefined = undefined> = {
  name: string
  title: Label
  description?: Label
  sizes: WidgetSize[]
  /**
   * The tile's parameters (PAGE-6), set by the person who places it: a zod object of at most 10 scalar fields (string,
   * number, integer, boolean, a string enum; optional or with a default allowed), each with a `label`
   * (`.meta({ label })`). Published as JSON Schema in `_meta["com.clegra/web-map"].widget.params`; the host reads the
   * tile at `webmap://widgets/<name>?key=value`, and `data` receives the values parsed by this schema.
   */
  params?: P
  data(ctx: Context, params: WidgetParamsOf<P>): Tile | Promise<Tile>
  allow?(ctx: Context): boolean | Promise<boolean>
}
export type WidgetHandle = { readonly kind: "widget"; readonly name: string; readonly config: WidgetConfig<z.ZodObject | undefined> }

export function defineWidget<P extends z.ZodObject | undefined = undefined>(config: WidgetConfig<P>): WidgetHandle {
  return Object.freeze({ kind: "widget" as const, name: config.name, config: config as unknown as WidgetHandle["config"] })
}

// ------------------------------------------------------------------ agents (app-agents profile)

export type AgentSchedule = { name: string; title?: string; cron: string; timezone?: string; starter: number }

export type AgentConfig = {
  /** The skill's name: lowercase letters, digits and hyphens. */
  name: string
  description: string
  /** The instructions (the body of `SKILL.md`), Markdown. */
  instructions: string
  /** The only tools it may call (`allowed-tools`). */
  tools: ToolHandle[]
  tier?: "fast" | "standard" | "strong"
  maxSteps?: number
  approval?: { change: "ask" | "always" }
  starters?: string[]
  schedules?: AgentSchedule[]
}

export type AgentHandle = { readonly kind: "agent"; readonly name: string; readonly config: AgentConfig }

export function defineAgent(config: AgentConfig): AgentHandle {
  return Object.freeze({ kind: "agent" as const, name: config.name, config })
}

// ------------------------------------------------------------------ the app

export type Icon = { src: string; mimeType?: string; sizes?: string[]; theme?: "light" | "dark" }

/** Flows: a field of the event's record a person may filter on (`field`: a JSON Pointer into the record). */
export type TriggerFilter = { field: string; title: Label; kind: "text" | "number" | "date" | "boolean" }
/** A notification type; with `trigger`, a flow trigger on the record at the notification's `url` (an entity of the app). */
export type NotificationType = { title: Label; trigger?: { recordType: string; filters?: TriggerFilter[] } }

export type AppConfig = {
  /** The app's id: lowercase letters, digits and `-`. */
  name: string
  title: Label
  description: Label
  version: string
  /** The app's own locale (tool names stay stable; titles follow the caller), default `en`. */
  locale?: string
  icons?: Icon[]
  /** Instructions for models (`server/discover`). */
  instructions?: string
  entities?: EntityHandle[]
  tools?: ToolHandle[]
  pages?: PageHandle[]
  badges?: BadgeHandle[]
  widgets?: WidgetHandle[]
  agents?: AgentHandle[]
  /** The app's notification types (event type note): the `type`s `ctx.notify` may use; with `trigger`, a flow can start on one. */
  notifications?: Record<string, NotificationType>
  /** Session transfer (profile): the strong mode is on whenever `serve` has `sessions`; `link: true` also offers the Clerk-compatible mode (SES-12). */
  sessionTransfer?: { link?: boolean }
}
