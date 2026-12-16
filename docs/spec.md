# `@clegra/sdk` 0.4 — reference

A Clegra app is a **web app with a plain MCP server** (revision `2026-07-28`, served by the official
`@modelcontextprotocol/server` package) plus the small extensions and profiles in [extensions](extensions/README.md).
This page says what the SDK's definitions become on the wire and what `serve` answers. The rules themselves are in the
extension documents; this page links to them instead of repeating them.

Principle: **agents use MCP tools, interactive and in the background; pages are for people.** A record has one
address, its web URL, which is also its MCP resource URI. The person signs in once, on the app's own page: that one
OAuth login gives the client its MCP token and, by session transfer, a session of the app's pages in the client's own
browser context.

```ts
import { defineApp, serve } from "@clegra/sdk"
import { devSignIn } from "@clegra/sdk/signin"

export const app = defineApp({ name: "jobs", title: "Jobs", description: "Job requests", version: "1.0.0", entities: [job], tools: [getJob, completeJob], pages: [jobsPage, jobPage] })
export const served = serve(app, { origin: "http://localhost:3000", auth: { signIn: devSignIn(app) } })
```

## 1. Definitions

Each thing is defined once, usually one per file, and returns a frozen handle. Things refer to each other by handle.
Labels (`Label`) are a string or a map per language (`{ en: "Job", it: "Lavoro" }`); they are chosen per request by
`io.modelcontextprotocol/acceptLanguage`, else the HTTP `Accept-Language`, else the app's `locale` (default `en`). The
Server Card and the AI Catalog, read by plain HTTP, follow `Accept-Language` (§ routes).

### 1.1 `defineEntity`: a record type at its web URL

```ts
const job = defineEntity({
  name: "job",
  title: { en: "Job", it: "Lavoro" },
  plural: "Jobs",                                  // optional
  path: "/jobs/{id}",                              // URI Template on the app's origin: the record's web URL
  schema: z.object({
    id: z.string(),                                // no label: for clients and models only
    title: z.string().meta({ label: { en: "Title", it: "Titolo" } }),
    status: z.enum(["open", "done"]).meta({
      label: { en: "Status", it: "Stato" },
      values: { open: { en: "Open", it: "Aperto" }, done: { en: "Done", it: "Fatto" } },
    }),
    customer: z.string().meta({ label: { en: "Customer", it: "Cliente" } }),
    due: z.iso.date().meta({ label: { en: "Due", it: "Consegna" } }),
  }),
  card: { title: "title", subtitle: "customer", status: "status", date: "due" }, // REC-4 roles: title, subtitle, status, amount, date
  get: ({ id }, ctx) => jobs.find(ctx.person, id),                     // the record as this person may see it, or null
  list: (query, ctx) => jobs.list(ctx.person, query),                  // optional: { text?, cursor?, limit } → { rows, next? }
  contents: [{ type: "contact", fields: { name: "/customer" } }],      // optional, flows: the record as standard contents
  ttlMs: 30_000,                                                       // optional, REC-3
})
```

- `path` names one or more path variables (`/orgs/{org}/jobs/{id}`), each a field of `schema`; no query expression.
  The record's URL is the app's origin + the expanded path ([web-map](extensions/web-map.md) REC-1, REC-2).
- `get` receives the path variables. It is what `resources/read`, the bearer `GET` and every `on: "record"` tool use.
  Return `null` when the record does not exist or this person may not see it (ORG-4).
- **Fields for people.** A field with a `label` (zod's `.meta({ label })`: one text, or a map per locale) is one a
  person sees, under that name, on the generated pages (§5); a field without one (an id, an internal code, a raw value
  beside its words, another app's URL) stays in the record's JSON for clients and models. The value is written by the
  field's type in the person's language: `z.boolean()` as «Yes» / «No», a number with the locale's separators,
  `z.iso.date()` as a date, `z.iso.datetime()` and `z.date()` as a date and time, an enum's value by its `values`
  (`.meta({ values: { open: { en: "Open", it: "Aperto" } } })`, else the value itself), a list joined by commas.
  `.meta()` may sit inside or outside `.optional()` and `.nullable()`.

### 1.2 `defineTool`: what agents and clients call

```ts
const completeJob = defineTool({
  name: "job.complete",
  title: { en: "Complete job", it: "Completa lavoro" },
  description: "Closes a job as done",
  input: z.object({ id: z.string() }),
  annotations: { readOnly: false, destructive: false, idempotent: true },
  entity: job,
  on: "record",                                     // or "collection" (the default)
  recordArg: "id",                                  // the input holding the record's URL (default "id")
  page: jobPage,                                    // where a person does the same
  allow: (ctx) => ctx.person.tenant !== undefined,  // optional: refused when false
  run: async (input, ctx, record) => {
    await jobs.complete(record)
    ctx.changed(openJobs)                           // a badge, a widget, or any record URL
    return { records: [{ entity: job, record }], text: "Done" }
  },
})
```

- **Annotations** are the core's, kept truthful ([confirmation](extensions/confirmation.md) ACT-1): `{ readOnly: true,
  openWorld? }` or `{ readOnly: false, destructive, idempotent?, openWorld? }`. They become `readOnlyHint`,
  `destructiveHint`, `idempotentHint` and `openWorldHint` (`openWorld` defaults to false: the app's own data). A
  read-only tool is listed with `destructiveHint: false, idempotentHint: true`.
- **`output`** (optional) is the tool's `outputSchema`.
- **`on: "record"`**: the input `recordArg` carries the record's URL, or a bare id when the path has one variable
  (MAP-3). The SDK matches it against the entity's path, calls `get`, and passes the record as the third argument;
  a URL of another origin or entity is `invalid_input`, a missing record `not_found`.
- **`confirm`** (ACT-2: tools that send, pay, share, delete for good or change recipients): `{ message(input, ctx,
  record), values?(input, ctx, record) }`. `message` is the summary the person approves, from the app's own data;
  `values` are the resolved values the approval is bound to (CNF-4). A read-only tool cannot have it. See §4.
- **`flow`** ([flows](extensions/flows.md)): the tool as a block of a host's flows, with ready-made buttons.
  `flow: { block?: { title?, icon?, unattended?, accepts?: [{ type, map: { input: "standardField" }, mimeTypes? }],
  returns?: [{ type, fields: { standardField: "/json/pointer" } }] }, buttons?: [{ id, title?, on, prepare: "map" |
  "clegra", map?, hint?, confirm?, urlInput? }] }`, `on` one of `{ builtin: "conversations", content:
  "conversation" }` (any conversation of the host's messages), `{ url, recordType }` (another app's MCP endpoint and
  entity), `{ content: type }`, `{ widget }` (a handle of one of the app's own widgets: the button sits on its tile,
  `map` points into the widget's params, no `urlInput`). The input is closed (`z.strictObject`, nested objects too)
  and every property, nested ones too, is titled (FLW-20): `.meta({ title })` in one language, or `.meta({ label: {
  en, it } })`, served as `title` in the caller's language. `block.title` and a button's `title` default to the
  tool's title.
- **`visibility: "app"`** hides the tool from models (`_meta.ui.visibility: ["app"]`).
- **`a2ui`** (an A2UI template, §1.6) names the layout its results are drawn with (`_meta.ui.resourceUri`
  `a2ui://<name>`, `_meta.ui.mimeType` `application/a2ui+json`).
- **`allow(ctx)`**: whether this person may use the tool now; when false the call is `permission_denied`.
- **`run`** returns `{ data?, text?, records?, links?, a2ui? }` or nothing: `data` is `structuredContent`, `text` the
  text content (default the JSON of `data`), `records` become `resource_link`s at their web URLs, `links` (`{ url, name
  }`) `resource_link`s to pages (PAGE-3), `a2ui` (A2UI 1.0 messages of one surface, §1.6) an embedded resource for the
  person. Records a write returns are reported as changed. Throw `AppError(code, message,
  details?)` for an error the caller should see.

**The context** (`ctx`, also given to `get`, `list`, `allow`, badges, widgets):

| Member | What |
|---|---|
| `person` | `{ id, name, email?, tenant? }`, from the grant |
| `grant` | `{ id, clientId, clientName?, person, scopes }` |
| `locale`, `t(label)` | The caller's language and a label in it |
| `has(scope)` | Whether the grant holds a scope (a grant with no `web.*` scope reads only) |
| `origin`, `url(entity, record)` | The app's origin; a record's web URL |
| `changed(...what)` | Record URLs, badge or widget handles this call changed: `_meta["com.clegra/web-map"].changed` and `notifications/resources/updated` |
| `notify(n)` | A notification (§7) to `n.to` (person ids, default the caller) |
| `activity(a)` | A running activity (§7) |
| `flow` | For a call from a flow: `{ run, step, attempt, attended, source }` as the host passed it in `_meta["com.clegra/flows"]` (FLW-23; `source` `{ origin }`, `{ builtin }` or null); else null |

### 1.3 Pages, badges, widgets

```ts
const openJobs = defineBadge({ name: "open", value: (ctx) => jobs.countOpen(ctx.person) })
const jobsPage = definePage({ name: "jobs", title: "Jobs", path: "/jobs{?status}", role: "list", entity: job, nav: { section: "Work", order: 10 }, badge: openJobs, frame: true })
const jobPage = definePage({ name: "job", title: "Job", path: "/jobs/{id}", role: "record", entity: job, frame: true })
const tile = defineWidget({ name: "open-jobs", title: "Open jobs", sizes: ["small", "medium"], data: (ctx) => ({ title: "Open jobs", value: 12, url: `${ctx.origin}/jobs?status=open` }) })
const byStatus = defineWidget({
  name: "jobs-by-status", title: "Jobs", sizes: ["small"],
  params: z.object({ status: z.enum(["open", "done"]).meta({ label: { en: "Status", it: "Stato" } }), limit: z.number().int().optional().meta({ label: "Rows" }) }),
  data: (ctx, { status, limit }) => ({ title: `Jobs: ${status}`, value: jobs.count(ctx.person, status, limit) }),
})
```

- A page: `path` (URI Template, query expressions allowed at the end), `role` (`list`, `record`, `create`,
  `dashboard`, `settings`, `other`), `entity?`, `nav?: { section?, order }`, `tools?` (tool names: ordering only,
  MAP-1), `badge?`, `frame?` (default false: whether a client may frame it), `allow?(ctx)`.
- A badge: `value(ctx)` → number. A widget: `sizes`, `data(ctx, params)` → the tile payload of PAGE-6 (`title`,
  `value?`, `unit?`, `trend?`, `rows?`, `url?`). Both may have `allow`.
- A widget's `params?` (PAGE-6): a zod object of at most 10 scalar fields (`z.string()`, `z.number()`, `.int()`,
  `z.boolean()`, `z.enum([...])`; `.optional()` and `.default()` allowed), each with a label (`.meta({ label })`),
  set by the person who places the tile. The values arrive as the read's query (`webmap://widgets/<name>?status=open`)
  and `data` gets them parsed by the schema, typed; a value that doesn't fit is refused before `data` runs. Without
  `params`, `data` gets `{}` and a query is refused. `defineApp` checks the fields.

Pages are the app's own (any framework). For an app without a site, `serve(app, { pages: "generated" })` draws
read-only pages for its records and lists (§5).

A page with `frame: true` calls `connectHost()` from `@clegra/sdk/page` once in the browser (with Next.js, in
`instrumentation-client.ts`): inside a client's frame the client's own shortcuts keep working while the page has the
focus (web-map PAGE-8); opened on its own it does nothing. A page drawn as HTML on the server, with no bundle,
carries the same as an inline script: `<script>${HOST_KEYS_SCRIPT}</script>` before `</body>` and `script-src
${HOST_KEYS_SCRIPT_HASH}` in its CSP (both from `@clegra/sdk`). The generated pages (§5) carry it on their own.

### 1.4 `defineAgent`: an agent as a skill

```ts
const triage = defineAgent({ name: "triage", description: "Sorts new jobs", instructions: "…Markdown…", tools: [listJobs, getJob, completeJob], tier: "fast", maxSteps: 30, approval: { change: "ask" }, starters: ["What is open?"], schedules: [{ name: "morning", cron: "0 8 * * 1-5", starter: 0 }] })
```

Served by the official Skills extension as `skill://triage/SKILL.md` (frontmatter `name`, `description`,
`allowed-tools` from the tool handles, `metadata: { com.clegra/agent: agent.json }`, the instructions as body) and
`skill://triage/agent.json` (tier, maxSteps, approval, starters, schedules), each with its SHA-256 digest
([app agents](extensions/app-agents.md)). `agentDigest(files, tools)` computes the AGT-4 approval digest as a client
does; `agentFiles(app)` gives the folder's files.

### 1.5 `defineApp`

```ts
defineApp({ name, title, description, version, locale?, icons?, instructions?, entities, tools, pages, badges, widgets, agents,
  notifications: { "job.assigned": { title: "A job was assigned to you" } },
  sessionTransfer: { link: true } })                                  // optional: also the Clerk-compatible mode
```

It is pure: nothing is served. It checks everything at once and names the place of each problem: names unique and
well formed (app `[a-z][a-z0-9-]{1,39}`, skills `a-b-c`); an entity's path variables and card fields are schema
fields; the app's `title` and `description` 1 to 100 characters in every language (the Server Card's limits); a page's entity and badge, a tool's entity and page, an agent's tools are the app's own; `recordArg` is an
input; every path variable of a tool's page is an input or a variable of its record's path (MAP-2); a tool with
`flow` has a closed input with every property titled (FLW-20), maps naming real inputs and standard fields, well formed buttons; a notification `trigger` names one of the app's entities; a read-only tool is never
confirmed; an agent has 1 to 200 `maxSteps`, at most 6 starters, and schedules with five cron fields and a fixed
minute (no more often than hourly, AGT-8) that name an existing starter; `create_bound_browser_session` and
`create_browser_session` are reserved.

### 1.6 A2UI: what results and records show people

```ts
const jobCard = defineA2uiTemplate({ name: "job-card", title: "Job", messages: (ctx) => [
  { version: "1.0", createSurface: { surfaceId: "job", catalogId: "https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json" } },
  { version: "1.0", updateComponents: { surfaceId: "job", components: [
    { id: "root", component: "Card", child: "col" },
    { id: "col", component: "Column", children: ["title", "take"] },
    { id: "title", component: "Text", text: { "@path": "/title" } },
    { id: "take", component: "Button", child: "take-label", action: { event: { name: "job.take", context: { id: { "@path": "/url" } } } } },
    { id: "take-label", component: "Text", text: ctx.t({ en: "Take on", it: "Prendi in carico" }) },
  ] } },
] })
const getJob = defineTool({ /* … */ a2ui: jobCard, run: (_i, ctx, r) => ({ data: r, a2ui: [{ version: "1.0", updateDataModel: { surfaceId: "job", path: "/", value: r } }] }) })
defineEntity({ /* … */ a2ui: (record, ctx) => [/* the record's whole surface: createSurface with its components and dataModel */] })
```

A2UI over MCP (A2UI's guide, https://a2ui.org/guides/a2ui-over-mcp/; A2UI v1.0). A host that draws A2UI shows these
with its own components; any other client keeps the text and the record links.

- **A result's `a2ui`**: A2UI 1.0 messages (`createSurface`, `updateComponents`, `updateDataModel`, `deleteSurface`,
  each `version: "1.0"`, all of one surface) sent as one embedded resource (`{ type: "resource", resource: { uri,
  mimeType: "application/a2ui+json", text } }`, `annotations.audience: ["user"]`).
- **A template** (`defineA2uiTemplate({ name, title?, messages(ctx) })`): the resource `a2ui://<name>` of type
  `application/a2ui+json`, read in the caller's language (a layout, no data: kept by hosts for a few minutes); a tool
  names it with `a2ui`, and its results carry only their data. A host applies the result's messages to the template's.
- **A record's surface** (`defineEntity({ a2ui(record, ctx) })`): its whole surface (no template) as a second item of
  its resource's `contents`, beside its JSON; null for none.
- **Events**: a component's `action.event` names one of the app's tools and its `context` is the tool's arguments; the
  host calls the tool as the person (a write with its own confirmation) and applies the A2UI of the answer to the
  surface on screen, so a write's result usually carries the record's data again (`updateDataModel`).
- Checked when sent: A2UI 1.0, one kind per message, one surface; two templates of one name are refused by `defineApp`.

## 2. On the wire

| Definition | Becomes |
|---|---|
| The app | `server/discover`: `serverInfo` (name, version, title, description, icons), `instructions`, `capabilities.extensions`: `com.clegra/web-map` `{ revision: "0.2", origin }`; `com.clegra/flows` `{ revision: "0.1" }` when a tool has `flow`, an entity `contents` or a notification type `trigger`; `io.modelcontextprotocol/events` `{ delivery: ["webhook"] }` with notification types; `io.modelcontextprotocol/skills` with agents |
| A tool | A tool with its annotations, `_meta["com.clegra/web-map"]: { entity, on, recordArg?, page? }` (`page` an absolute URI Template), `_meta["com.clegra/flows"]: { block: { title, icon?, unattended?, accepts, returns }, buttons }` (titles translated; a button on a widget is `on: { widget: "<name>" }`); input properties with `.meta({ label })` carry it as `title` in the caller's language, `_meta.ui.visibility` when app-only, `_meta.ui.resourceUri` and `mimeType` with an A2UI template |
| An A2UI template | The resource `a2ui://<name>`, `mimeType: application/a2ui+json`: its messages in the caller's language |
| An entity | A resource template `uriTemplate: <origin><path>`, `mimeType: application/json`, `_meta["com.clegra/web-map"].record: { entity, get?, list?, card }` (`get`/`list`: its first read-only record and collection tools), `_meta["com.clegra/app-share"].shareAs`; reads are `cacheScope: private` with `ttlMs` |
| Pages | One resource, `webmap://pages`: `{ pages: [{ url, name, title, role, entity?, nav?, tools?, badge?, frame? }] }`, only those the person may open |
| A badge | The resource `webmap://badges/<name>`: `{ "value": n }` |
| A widget | The resource `webmap://widgets/<name>` with `_meta["com.clegra/web-map"].widget: { sizes, params? }` (`params` the JSON Schema object of its parameters, each labelled `title` in the caller's language): the tile payload. With params, also the template `webmap://widgets/<name>{?key,…}`: a read with them as the query, in any order |
| An agent | A skill (above) |
| Session transfer | The tools `create_bound_browser_session` (when the app has a login; hidden from models) and `create_browser_session` (with `sessionTransfer.link`), marker `_meta["com.clegra/session-transfer"]: { revision: "0.3", mode }` |
| Notification types | `events/list`, `events/subscribe`, `events/unsubscribe` (§7); with a `trigger`, the notification event type carries `_meta["com.clegra/flows"].triggers: [{ type, title, recordType, filters }]` |

Tool results carry `resource_link`s to records and pages, an embedded `application/a2ui+json` resource with `a2ui`,
and `_meta["com.clegra/web-map"].changed` for what changed. A record's resource adds its A2UI surface beside its JSON.

## 3. `serve(app, options)`

```ts
const served = serve(app, {
  origin: "https://jobs.example.com",   // default CLEGRA_PUBLIC_URL; required in production, never taken from a request there
  mcpPath: "/mcp",                      // default
  auth: { signIn },                     // the sign-in module, or { verify, authorizationServers, sessions?, revoke? }
  store,                                // MemoryStore by default; SqlStore for several instances
  audit: (entry) => {},                 // optional hook of the access log
  auditReads: true,                     // log reads too (default true)
  auditDays: 90,                        // how long the log is kept
  clientOrigins: ["https://app.example.com"],  // web origins that may frame `frame: true` pages and post a session redeem
  confirmWaitMs: 25_000,                // CNF-7: how long a retried confirmed call waits for the person
  pages: "generated",                   // the generated pages (default false)
  events: { fetch },                    // the fetch used for webhook delivery (tests)
  bus,                                  // the subscriptions/listen event bus (shared across instances)
  mcp: (server, ctx) => {},             // anything more on each request's McpServer (prompts, resources)
})
```

`auth` with an authorization server of the app's own ([auth.md](auth.md)):

| Member | What |
|---|---|
| `verify(token, request, { resource, scheme })` | Checks signature, expiry and `aud === resource` (the MCP URL); returns the `Grant` (`id` stable per grant: revocation keys on it) or null |
| `authorizationServers` | Named in the protected-resource metadata |
| `sessions?` | `{ read(request) → Person \| null, signInUrl?(returnTo, request) }`: the app's own browser session, born from the person's credentials. Needed for the confirmation page, session transfer, the access log and generated pages |
| `revoke?(grantId)` | Told when the SDK revokes a grant (the person chose «Decline and revoke») |

### Routes

| Route | What |
|---|---|
| `POST <mcpPath>` | MCP, revision `2026-07-28` (earlier revisions refused). Every request needs a token: none → `401` with `WWW-Authenticate: Bearer resource_metadata="…", scope="web.read"`; an invalid or revoked one → `401 error="invalid_token"` |
| `GET <mcpPath>/server-card` | The Server Card (SEP-2127), `application/mcp-server-card+json`: `{ $schema: "https://static.modelcontextprotocol.io/schemas/v1/server-card.schema.json", name: "<reversed host>/<app>", title, description, version, icons?, remotes: [{ type: "streamable-http", url }] }`. Nothing of the map (ORG-5) |
| `GET /.well-known/ai-catalog.json` | The AI Catalog v0.9, `application/ai-catalog+json`, the origin proof of ORG-1: `{ specVersion: "0.9", host: { displayName: <title> }, entries: [{ identifier: "urn:air:<host>:<app>:mcp", type: "application/mcp-server-card+json", url: "<origin><mcpPath>/server-card" }] }`. Both: CORS `*`, an hour's cache, an `ETag` (web-map ORG-6); `title`, `description` and `displayName` in the first language of the request's `Accept-Language` that the app's title or description is written in, else the app's `locale`, with `Content-Language` and `Vary: Accept-Language` |
| `GET /.well-known/oauth-protected-resource` and `…/oauth-protected-resource<mcpPath>` | RFC 9728: `resource`, `authorization_servers`, `scopes_supported` (`browser_session` only with the link mode), `bearer_methods_supported`, `resource_name` |
| `/oauth/*`, `/.well-known/oauth-authorization-server`, `/oauth/grants` | The sign-in module, with `auth.signIn` ([auth.md](auth.md)) |
| `GET`/`POST /session-transfer/<code>`, `POST /session-transfer/sign-out` | Session transfer (§6) |
| `GET`/`POST /confirm/<id>` | The confirmation page (§4) |
| `GET /access/log` | The signed-in person's access log as a JSON download (`{ keptDays, entries }`), from a session of their own credentials |
| `GET <record URL>` with `Authorization: Bearer` (or `DPoP`) | The record's JSON, the same as `resources/read`, with `Vary: Authorization` and `Cache-Control: private, no-store`; `401` with `WWW-Authenticate` for a bad token; `404` for none (REC-1) |
| `GET <record URL>`, `GET <list page>` without a token | With `pages: "generated"`: the generated page (§5). Otherwise not the SDK's: `served.handle` returns null and the app's own page answers |

### Scopes and step-up

Each tool needs one scope of the [access profile](extensions/access.md): read-only tools `web.read`, tools with
`confirm` `web.irreversible`, other changes `web.write`; the session tools their own (`bound_browser_session`,
`browser_session`). A call above the grant answers `403` with `WWW-Authenticate: Bearer error="insufficient_scope",
scope="…"` (the official package's `scopeChallenge`), so the client asks again (ACC-2). A revoked grant is refused at
once.

## 4. Confirmation

For a tool with `confirm` ([confirmation](extensions/confirmation.md)):

1. The call is digested: SHA-256 of the canonical JSON of tool, arguments, `client_id` and subject (CNF-2). A
   pending confirmation lives 5 minutes (CNF-6), with the app's `message` and `values`.
2. A client that declared URL-mode elicitation (`clientCapabilities.elicitation.url`) gets `resultType:
   "input_required"` with `inputRequests.confirm` (mode `url`, `url: <origin>/confirm/<id>`, the `message`) and
   `requestState: <id>`. `action: "accept"` alone runs nothing (CNF-1).
3. Any other client gets the tool error `confirmation_required` with `url`, `expiresAt` and a `resource_link` to the
   page (CNF-8); the same call repeated by the same subject and client, with the same arguments, runs once confirmed.
4. The page `/confirm/<id>` needs the app's own session of the token's subject (`auth.sessions`, or the sign-in's
   login), never a transferred one; it sends `frame-ancestors 'none'`, shows the message, every argument, the client
   and the start time, and offers «Confirm», «Decline» and «Not you? Decline and revoke» (which revokes the grant).
   Posts need the page's nonce and a same-origin request.
5. The retry runs the tool once; a repeat with the same `requestState` returns the first result (kept one hour). A
   retry while the person has not decided waits up to `confirmWaitMs` (CNF-7). Errors: `confirmation_declined`,
   `confirmation_expired`, `confirmation_stale` (the `values` changed, CNF-4).

The run and the decision are in the access log with the confirmation's id, digest and time.

## 5. Generated pages

With `pages: "generated"`, a `GET` without a bearer token on a record URL draws the record: its title, subtitle and
status (the card's roles) at the top, then every other field with a label (§1.1) under its label, its value written
for the person; fields without a label and empty values are left out. A `list` page of an entity with `list` draws a
table linking each record by its title, with a column per other card role (subtitle, status, date, amount) headed by
its field's label; on a narrow screen each row is the title over its other values. `serve` refuses an app whose card
names a field with no label for one of those columns. The pages are in the person's language (a transferred
session's, else the browser's `Accept-Language`, else the app's) and wear Clegra's design system (@clegra/ui's
colours, type and radii, light and dark), with no script but the one below and no UI library; so do the sign-in,
consent and confirmation pages and the transferred session's bar. The viewer is the app's own
session or a transferred one (with its banner); without either the page redirects to `sessions.signInUrl` (else
`401`). `frame-ancestors` is `clientOrigins` for `frame: true` pages, else `'none'`; a page clients may frame
carries `HOST_KEYS_SCRIPT` (PAGE-8), allowed by its hash in `script-src`, and no other script. They are read-only:
changes are tools.

## 6. Session transfer

The [profile](extensions/session-transfer.md), both modes. The tools return `{ url, expiresAt }`:

- **Strong** (`create_bound_browser_session { target, challenge }`, scope `bound_browser_session`, hidden from
  models): a 256-bit code for 60 seconds, bound to the grant, client, target and challenge. The client posts
  `verifier=…` to `url` in its browser context. There is no other way in: a `GET` shows no form (`400`, the code
  stays valid for the client), and a `POST` without the right verifier is refused and burns the code.
- **Clerk-compatible** (`create_browser_session { target }`, scope `browser_session`, only with
  `sessionTransfer.link`): a one-time link for 5 minutes, redeemed only through the interstitial («You are entering as
  X through Y, started at hh:mm. Continue / This is not me»).

`target` must be on the app's origin. A redeem is refused when another website initiated it (an `Origin` other than
the app's or a `clientOrigins` one), and never replaces another person's session (`409`, the code stays valid). The
result is the SDK's own **transferred session**: the cookie `__Host-clegra-transferred`, `Secure; HttpOnly; Path=/;
SameSite=Lax` (`SameSite=None; Partitioned` when redeemed in a frame), 1 hour idle, 8 hours at most, ended when the
grant is revoked. Then `303` to `target`. Secure means https, or outside production a loopback host (`localhost`,
`*.localhost`, `127.0.0.1`, `[::1]`: browsers' secure contexts), so a local stack frames it like production; over
other http the cookie is `clegra-transferred`, `SameSite=Lax`. A redeem `POST` with no form is refused like one without
its verifier (`400`; an unknown or used code `410`).

The app's pages read the viewer with `served.session(request)`: `{ person, transferred: null }` for the app's own
session, `{ person, transferred: { grant, clientId, clientName, scopes, locale } }` for a transferred one. They show
`served.banner(session, request)` (who, through which client, «Sign out») and enforce SES-6 on their own actions:
writes only with `web.write` in `transferred.scopes`, account-security actions only with the app's own session.
A transferred session's pages are in `transferred.locale` (SES-18): the language of the tool call that issued the code
(`ctx.locale`, the person's language in the client), never the browser context's `Accept-Language`; the banner and the
generated pages follow it. The app's own session keeps the browser's.

## 7. Notifications and activities

`defineApp({ notifications: { type: { title, trigger? } } })` declares the types (`trigger: { recordType, filters?: [{ field: "/pointer", title, kind: "text" | "number" | "date" | "boolean" }] }`: a flow can start on that type, [flows](extensions/flows.md); `recordType` is the entity at the notification's `url`); `ctx.notify({ type, title, body?, url, id?,
dedupe?, to? })` and `ctx.activity({ id, type, title, status?, progress?, state, url?, tools?, to? })` (or
`served.notify(to, n)` outside a call) emit `com.clegra.app.notification` and `com.clegra.app.activity`
([event types](extensions/event-types.md)). Delivery is by webhook: a client calls `events/subscribe { name,
arguments?: { types? }, delivery: { mode: "webhook", url, secret? } }` → `{ subscriptionId, secret }` (an https URL
that resolves to public addresses; loopback http only outside production) and `events/unsubscribe { subscriptionId
}`. Each occurrence `{ eventId, name, timestamp, data }` is posted with `webhook-id`, `webhook-timestamp` and
`webhook-signature: v1,<base64 HMAC-SHA256>` (Standard Webhooks), titles in the subscriber's language, cut to 120
characters (`body` to 500). `url` must be a page or record of the app (EVT-4). A `410` answer ends the subscription;
revoking the grant ends them all.

## 8. Access log and revocation

Every change, confirmation, session transfer and (unless `auditReads: false`) read is a line `{ time, person, grant,
client, kind, tool?, record?, outcome, confirmation?, target? }` kept `auditDays` in the store and passed to `audit`
(ACC-7). `served.log(person)` reads it; `/access/log` gives it to the person.

`served.revoke(grantId)` refuses the grant's tokens, ends its transferred sessions, cancels its pending
confirmations and its event subscriptions, and tells the authorization server (`signIn.revokeGrant`, or
`auth.revoke`). A revocation in the sign-in module (grants page, refresh reuse, RFC 7009) reaches `serve` the same way.

## 9. Errors

Tool errors are `isError: true` with `structuredContent.error: { code, message, … }`: `not_found`, `invalid_input`,
`permission_denied`, `conflict`, `rate_limited` (and your own `AppError` codes), `internal` (an unexpected exception:
logged, never shown), `insufficient_scope` (session tools), and the confirmation codes of §4. Protocol and HTTP errors
are MCP's and OAuth's.

## 10. Stores

`Store` is `get`, `set(key, value, ttl?)`, `add` (only if absent), `take` (read and delete), `delete`, `list(prefix)`,
each atomic. `MemoryStore` keeps one process; `SqlStore(query, { table? })` keeps one Postgres table:
`SqlStore.schema()` returns its idempotent `CREATE TABLE IF NOT EXISTS` (run it from your migrations) and `sweep()`
deletes expired rows (run it from a cron job). `query(text, params)` is one line over `pg`, `postgres` or PGlite.

## 11. The served app

| Member | What |
|---|---|
| `app` | The app |
| `fetch(request)` | Every route above; `404` for any other path |
| `handle(request)` | The same, `null` for a path that is not the SDK's |
| `origin(request?)`, `mcpUrl(request?)` | The public origin, the MCP URL |
| `session(request)`, `banner(session, request)` | §6 |
| `revoke(grant)`, `log(person)` | §8 |
| `changed(...what)` | `notifications/resources/updated` for record URLs, badges, widgets, from outside a call |
| `notify(to, n)` | §7 |
| `url(entity, record, request?)` | A record's web URL |

## 12. Adapters and testing

- `@clegra/sdk/node`: `listen(served, { port?, host?, log? })` on Node's HTTP server; `toNodeHandler(served)` for any
  Node server (given `next`, other paths go on).
- `@clegra/sdk/express`: `app.use(clegraMiddleware(served))` (no body parser before it on the SDK's routes).
- `@clegra/sdk/next`: `toNextHandlers(served, { mount?, publicUrl? })` for `app/api/clegra/[...path]/route.ts`;
  `withClegra(nextConfig, { mount?, signInPath? })` (or `clegraRewrites`) routes `/mcp`, the Server Card, the AI
  Catalog, the OAuth metadata, `/oauth/*`, `/session-transfer/*`, `/confirm/*` and `/access/log` to that route;
  `recordProxy({ mount? })` in `proxy.ts` rewrites bearer `GET`s of record paths to it (REC-1), leaving the pages
  alone.
- `@clegra/sdk/page` (browser): `connectHost(window?)` → `stop()`, PAGE-8's page side (§1.3); `matchCombo(combo,
  event)` and `parseCombo(combo)` read its key combinations; `HOST_KEYS_READY`, `HOST_KEYS_SET`, `HOST_KEYS_PRESS`
  name its messages.
- `@clegra/sdk/testing`: `testClient(served, { token, elicitation?, extensions?, language?, origin? })` speaks revision
  `2026-07-28` to `served.fetch` (`discover`, `listTools`, `call(name, args, { inputResponses?, requestState?, _meta?
  })`, `read`, `readJson`, `listResources`, `listTemplates`, `listSkills`, `rpc`); `confirmOnPage(served, url, cookie,
  decision?)` is the person's click on the confirmation page. Tokens come from `devSignIn(app).dev.token({ person,
  scopes })`.

## 13. Conformance: `npx @clegra/sdk check`

`npx @clegra/sdk check <url> --token <token> [--read-token <token>] [--confirm-call <JSON>]` runs the extensions'
conformance scenarios against a running app and prints the adoption level it finds ([levels](extensions/README.md)):
**A** (map: the settings object, tool `_meta`, record templates, the pages resource, the bearer `GET`, nothing public
but the card), **B1** (confirmed actions: the URL elicitation or the fallback for the call given), **B2** (hardened
access: step-up with a read-only token, the protected-resource metadata), **C** (one sign-in: the session-transfer
tool, the refusal without `challenge`, a strong-mode code useless without its verifier). A level is what the check finds, never a claim.
`npx @clegra/sdk init` sets up a Next.js app ([start-next.md](start-next.md)).
