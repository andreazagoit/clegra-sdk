# Flows: an app's tools as blocks, buttons and triggers

| | |
|---|---|
| **Kind** | Extension. Identifier `com.clegra/flows` (reverse-DNS prefix of `@clegra/sdk`) |
| **Status** | Draft 0.1, Experimental. `revision: "0.1"` |
| **Requires** | MCP `2026-07-28` (where `capabilities.extensions` exists) |
| **Uses, when present** | `com.clegra/web-map` (record types, record URLs, origin proof ORG-1); the Events extension and the [event types](event-types.md) note (triggers); the [confirmation](confirmation.md) guide |
| **Starts from** | Workflow tools' trigger-and-action chains; schema.org types and property names; JSON Schema `title`; IANA media types |
| **Offered to** | No group exists. Only after it runs in Clegra's own apps ([the index](README.md), «Process») |

MUST, SHOULD and MAY as in RFC 2119. «Host» is the client that holds the person's apps side by side (a workspace)
and runs flows; «app» the MCP server whose tools a flow calls; «source» the app or built-in part a flow started
from. Terms and the family: [the index](README.md).

## 1. What it is

A **flow** is a trigger and a chain of blocks, built by a person in the host (or ready-made by an app) and run by
the host. A trigger is a person pressing a button on a source (an email conversation, an app's record, a file,
selected text), a person pressing «Run», a time, a new email, or an event an app announces. A block is a condition,
an AI step, a confirmation, a notification, or **one tool of one app**. Between blocks pass **standard contents**
(§3): a conversation, a contact, a file, a record reference.

This extension is what an app says so that a host can use it in flows:

- **A block** (on the tool): the tool can be a step of a flow. It says its block's title and icon, whether it may
  run with nobody present, the default map from standard contents to its inputs (`accepts`), and what its result
  gives the blocks after it (`returns`).
- **Buttons** (on the tool): ready-made flows that end in this tool, drawn where the person is: under any
  conversation of the host's messages (email, internal chat, a messaging connector), on another app's record, or on
  content of a type. «Create quote» under an email is one.
- **Contents** (on the record template): what the app's records are as standard contents.
- **Triggers** (on the notification event type): which of the app's notification types a flow can start on, and
  the record fields a person may filter on.

Apps never call each other: the host reads sources as the person and calls each block's tool with that app's own
token. Outside a host that supports this extension the declarations are ignored and the tools stay ordinary tools.

Example: an ERP (with its own MCP server and its own OAuth) declares `create_quote` as a block, with a button under
email conversations: the host's AI step reads the conversation, finds the customer and the items in the ERP, the
person confirms, and the host calls `create_quote`. A jobs app's «New job» is a block too; a flow «new email from
a supplier with a PDF → save it in the documents app → notify» uses no AI at all.

## 2. Negotiation and wire

Server in `server/discover`, client in `_meta["io.modelcontextprotocol/clientCapabilities"]` of each request:
`"extensions": { "com.clegra/flows": { "revision": "0.1" } }`. Declarations sit in `_meta["com.clegra/flows"]` of
tools, record templates and the notification event type, read with `tools/list`, `resources/templates/list` and
`events/list` as the signed-in person, in the person's language (`acceptLanguage`).

**A block, with its buttons**, on the tool:

```json
{ "name": "create_quote", "title": "Create quote",
  "inputSchema": { "type": "object", "additionalProperties": false, "required": ["customer", "lines"], "properties": {
    "customer": { "type": "string", "title": "Customer" },
    "subject":  { "type": "string", "title": "Subject" },
    "lines":    { "type": "array", "title": "Lines", "items": { "type": "object", "additionalProperties": false,
                  "required": ["description", "quantity"], "properties": {
                    "description": { "type": "string", "title": "Description" },
                    "quantity": { "type": "number", "title": "Quantity" },
                    "price": { "type": "number", "title": "Price" } } } },
    "notes":    { "type": "string", "title": "Notes" },
    "source_url": { "type": "string", "title": "Link to the source" } } },
  "annotations": { "readOnlyHint": false, "destructiveHint": false, "openWorldHint": false },
  "_meta": { "com.clegra/flows": {
    "block": {
      "title": "Create quote",
      "icon": "https://erp.example.com/icons/quote.svg",
      "unattended": true,
      "accepts": [
        { "type": "conversation", "map": { "subject": "headline", "source_url": "url" } },
        { "type": "contact", "map": { "customer": "name" } },
        { "type": "text", "map": { "notes": "text" } } ],
      "returns": [
        { "type": "record", "fields": { "url": "/quote/url", "name": "/quote/code" } } ]
    },
    "buttons": [
      { "id": "quote-from-mail", "title": "Create quote",
        "on": { "builtin": "conversations", "content": "conversation" },
        "prepare": "clegra", "hint": "Find the customer and the items asked for; one line per item.",
        "confirm": true },
      { "id": "quote-from-job", "title": "Create quote",
        "on": { "url": "https://jobs.example.com/mcp", "recordType": "job" },
        "prepare": "map", "map": { "customer": "/customer/name", "subject": "/title", "lines": "/materials" },
        "urlInput": "source_url" },
      { "id": "quote-from-tile", "title": "Create quote",
        "on": { "widget": "open-orders" },
        "prepare": "map", "map": { "customer": "/customer" } } ] } } }
```

| Member | Meaning |
|---|---|
| `block.title`, `block.icon` | The block's name (at most 80 characters, translated by the app) and an https icon, in the host's list of blocks. |
| `block.unattended` | `true`: the tool may be called with nobody present (a schedule, a new email, an app's event). `false` or absent: only in runs a person started. |
| `block.accepts[]` | For one standard content type (§3), the default map: tool input (key) ← standard field (value, a dotted path into §3's fields: `sender.email`, `attachment[0]`). `mimeTypes` narrows `file` and `document` (wildcards as `image/*`). |
| `block.returns[]` | What the result gives later blocks: a standard content type and, per standard field (key), a JSON Pointer (RFC 6901) into the result's `structuredContent` (value). Without it the block gives only a `record` and a `link` for each `resource_link` of the result. |
| `buttons[].id` | Unique among the tool's buttons: lowercase letters, digits and `-`. |
| `buttons[].title` | The button's label, at most 80 characters, translated by the app. |
| `buttons[].on` | Where the button is drawn: `{ "builtin": "conversations", "content": "conversation" }` (the host's messages, on any conversation: email, internal chat, a messaging connector; `channel` says which); `{ "url": <another app's MCP endpoint>, "recordType": <its entity> }` (that app's records); `{ "content": <type> }` (anything the host offers as `file`, `text`, `link`, `contact`, `event` or `document`); `{ "widget": <name> }` (one of this app's own tiles, web-map PAGE-6, by the name in its URI `webmap://widgets/<name>`: the button is drawn on the tile wherever the person placed it). |
| `buttons[].prepare` | `"map"`: the inputs come from the map alone (`buttons[].map` for a record, else `block.accepts` for the source's type). `"clegra"`: an AI step of the host prepares the inputs from the source (its output is «the inputs of this tool»), and the flow then uses AI. |
| `buttons[].map` | With a record or widget source and `prepare: "map"`: tool input (key) ← JSON Pointer into the source record (value). A widget's record is its parameters as the person set them on the tile (PAGE-6), `{}` for a tile without any. |
| `buttons[].hint` | With `prepare: "clegra"`: words for that AI step, at most 500 characters. |
| `buttons[].confirm` | `true`: a confirmation block before the tool. |
| `buttons[].urlInput` | The tool input that receives the source's URL. Without it the URL does not pass. A widget has none: not with `on.widget`. |

The tool called is always the tool that carries the declaration.

**Contents**, on the record template. Every record is also `record` and `link` without saying so.

```json
{ "uriTemplate": "https://jobs.example.com/jobs/{id}", "name": "job", "title": "Job",
  "_meta": { "com.clegra/flows": { "contents": [
    { "type": "contact", "fields": { "name": "/customer/name", "vatID": "/customer/vat_id" } },
    { "type": "text", "fields": { "text": "/description" } } ] } } }
```

`contents[].fields`: standard field (key) ← JSON Pointer into the record (value).

**Triggers**, on the `com.clegra.app.notification` event type of `events/list` ([event types](event-types.md)):

```json
{ "name": "com.clegra.app.notification", "…": "…",
  "_meta": { "com.clegra/flows": { "triggers": [
    { "type": "order.created", "title": "New order", "recordType": "order",
      "filters": [ { "field": "/customer/name", "title": "Customer", "kind": "text" },
                   { "field": "/total", "title": "Total", "kind": "number" } ] } ] } } }
```

| Member | Meaning |
|---|---|
| `triggers[].type` | One of the app's notification types (the payload's `type`). |
| `triggers[].title` | The trigger's name for people, translated by the app. |
| `triggers[].recordType` | The entity of the record at the notification's `url` (a web-map record template of the app). |
| `triggers[].filters[]` | The record's fields a person may filter on: `field` a JSON Pointer into the record, `title` its label, `kind` one of `text`, `number`, `date`, `boolean`. |

**A call from a flow** carries, in the request's `_meta`:

```json
{ "com.clegra/flows": { "run": "8c1d…", "step": "51aa…", "attempt": 1, "attended": true,
                        "source": { "builtin": "conversations" } } }
```

`run` and `step` are the host's ids; `attempt` counts from 1; `attended` says a person started the run and is
there; `source` is `{ "builtin": <id> }`, `{ "origin": <the source app's origin> }`, or absent when the flow did not
start from a source (a schedule, «Run»).

## 3. Standard contents

What passes between blocks, with schema.org's names for types and fields:

| Type | schema.org | Standard fields |
|---|---|---|
| `text` | Text | `text` |
| `link` | URL | `url`, `name` |
| `file` | MediaObject | `file` (`name`, `encodingFormat`, `contentSize`, `fileRef`) |
| `message` | EmailMessage | `headline`, `text`, `sender` (a participant), `recipient[]` (participants), `dateSent`, `url`, `attachment[]` (files) |
| `conversation` | Conversation | `headline`, `channel`, `message[]` (oldest first, each a `message`), `attachment[]` (every file of every message, each with `messageIndex`), `participant[]`, `sender` (the first message's), `text` (all messages as plain text, quoted parts removed), `url` |
| `contact` | Person / Organization | `name`, `email`, `telephone`, `vatID`, `address`, `url` |
| `event` | Event | `name`, `startDate`, `endDate`, `location`, `description`, `attendee[]` (`name`, `email`), `url` |
| `document` | DigitalDocument | `name`, `text`, `file`, `url` |
| `record` | Thing (a reference) | `url`, `name`, `recordType`, `origin` |

A participant is `name`, `email`, `telephone`, `identifier` (the person's handle on the channel, such as a
Telegram username or an internal chat's user id), each optional. A conversation's `channel` says where it is held:
`email`, `internal` (the host's own chat between people), `telegram`, `whatsapp`, or another connector's id; absent
means `email`. A conversation outside email may have no `headline` and no `email` for its participants.

Values: dates and times ISO 8601; text plain; `email` addresses only; lists JSON arrays. A file inside a run is a
`fileRef`, the host's reference to the bytes; when a tool input receives a file the host passes it as
`{ name, encodingFormat, contentSize, content }` with `content` in base64, at most 10 MB, until a files extension
of MCP is final (open point). A receiver of `record` gets a reference and MUST NOT fetch its URL (web-map REC-5).

## 4. Rules

**The chain**

- **FLW-1 One concept.** An app declares blocks and buttons, never «actions» or «automations» of its own: a button
  is a ready-made flow with a button trigger that ends in the tool.
- **FLW-2 AI is a fact of the chain.** A flow uses AI when, and only when, it contains an AI step (a button with
  `prepare: "clegra"` makes one). Conditions, maps, tool calls, confirmations and notifications are plain code.
- **FLW-3 No fallback.** A flow with an AI step is not offered and does not run where no AI is available to its
  person; it is never run «without its AI step».
- **FLW-4 People never see the wire.** The host shows no schema field name, JSON path, tool name or key: every
  input by its `title` (FLW-20), every piece of data of an earlier block by the field's name in the person's
  language.
- **FLW-5 The app's rules stay the app's.** A block's call is an ordinary `tools/call` with the app's token, under
  its annotations, the grant's scopes, the organization's tool policy and the app's own confirmation
  ([confirmation](confirmation.md)). A flow is never a lower bar.
- **FLW-6 A flow never sends email.** A host has no «send email» block; an AI step may prepare a draft where the
  person's mail tools allow it, and a person sends. A tool that sends, pays, shares or deletes for good is confirmed
  by the app on its own page (ACT-2) in a flow too; the run waits for that confirmation.

**Contents and maps**

- **FLW-10 From a message the source is the conversation.** A button on a conversation, and a new-email trigger,
  give a `conversation`: every message of the thread and every attachment, with its `channel`. A new-email trigger
  also gives the `message` that arrived.
- **FLW-11 Files stay with the host.** Inside a run a file is a `fileRef`; its bytes are read only when a call
  needs them, as the run's person, at most 10 MB each.
- **FLW-12 Every value has a provenance.** A value that came from a source (an email, another app's record) is a
  third party's: marked untrusted for a model, and passed to a receiving app with its origin (FLW-23).
- **FLW-13 Defaults come from the app.** When a block is placed after a node, the host prefills its inputs from the
  tool's `accepts` for the contents that node gives. The person may change every binding.
- **FLW-14 Validated, never coerced.** A map that names an input the closed schema lacks makes that entry ignored.
  At run the resolved values are checked against the tool's `inputSchema` as they are; a mismatch fails the step
  and names the input by its title. A path that resolves to nothing leaves that input empty.
- **FLW-15 A dialog only when something is missing.** When a person starts a flow, the host asks only for inputs
  the map left empty and that are required, by their titles.

**Declarations**

- **FLW-20 Labels are required.** A tool is a block only when its `inputSchema` is closed
  (`additionalProperties: false`, nested objects included) and **every** property, nested ones included, has a
  `title`. Titles are translated by the app. A tool without them is not a block and has no buttons: the host never
  shows a raw name (FLW-4).
- **FLW-21 The host builds the button's flow.** For each `buttons[]` entry of an installed app the host keeps one
  ready-made flow: the button, then an AI step when `prepare` is `"clegra"`, then a confirmation when `confirm` is
  true, then the tool. A person may hide it, or duplicate it to change it; it changes with the declaration and goes
  with the app. A declaration that fails these rules is dropped, with a line for the administrator.
- **FLW-22 Both apps, identity by proof.** A button on another app's record is drawn only when the person has both
  apps and the record's app is the MCP endpoint `on.url` names (scheme, host, port and path equal after
  normalization), and `recordType` is an entity of that app's web-map record templates. No app is offered a button
  on its own records. A built-in id (`mail`) names only the host's own parts: no app can claim one. A button
  `on.widget` is the opposite case: it is drawn only on the declaring app's own tile of that name; the flow's source
  is that tile (the installation and the widget's name) and its record data the tile's parameters.
- **FLW-23 Provenance on the call.** Each call from a flow carries `_meta["com.clegra/flows"]` with `run`, `step`,
  `attempt`, `attended` and, when the flow started from a source, `source`. The receiver stores text that came from
  a source with that origin and treats it as untrusted wherever an agent later reads it; `run` + `step` is a stable
  key it may use to refuse a duplicate.
- **FLW-24 With nobody present only when the app says so.** A tool without `unattended: true` is called only in a
  run a person started. A declaration is never given to a model as an instruction; `hint` is a third party's text,
  placed below the host's own rules.
- **FLW-25 Triggers carry no personal data.** The occurrence is the ordinary notification payload (EVT-2); the host
  reads the record at its `url` as the run's person, tests the trigger's filters itself, and never sends them to
  the app.

## 5. A complete example

1. *A button.* The person reads an email conversation in the host's messages. Under the sender the host draws «Create
   quote» with the ERP's icon (the ERP's `quote-from-mail` button).
2. The press starts a run. Its AI step reads the conversation (marked as a third party's words) and the ERP's read
   tools, asks the person what it cannot find, and proposes the quote in the ERP's own words.
3. The confirmation block shows the proposal; the person presses «Create quote». The host calls `create_quote`
   with the ERP's token and `_meta["com.clegra/flows"]: { run, step, attempt: 1, attended: true, source: { builtin:
   "conversations" } }`.
4. The ERP stores the subject and notes as text from the email, creates the quote, returns a `resource_link` to
   `https://erp.example.com/quotes/1207` and `structuredContent.quote`; by `returns` the next blocks get a `record`
   with its URL and code.
5. *A trigger.* Another flow starts on the ERP's «New order» notifications whose total is above 1,000: the host
   reads the order at the notification's `url`, tests the filter, and notifies the sales team. No AI is used.

## 6. Security

The risk is a confused deputy between apps, now also with nobody present: text written by someone else into an
email or a record ends up in another app, or a hostile app pulls data out of others. What keeps it safe: a person
built or turned on each flow and saw its map (FLW-4, FLW-13); the app says per tool whether it may run unattended
(FLW-24); the organization's tool policy and the app's own confirmation still apply (FLW-5, FLW-6); a source's text
keeps its provenance (FLW-12, FLW-23); identity is by proof (FLW-22); maps leave nothing coerced (FLW-14); and no
declaration is an instruction to a model (FLW-24).

## 7. Conformance scenarios

1. A tool with an open input, or with a property without `title`, is not offered as a block and has no buttons
   (FLW-20).
2. A map naming a missing input makes that entry ignored; values are validated, never coerced (FLW-14).
3. A tool without `unattended: true` is never called in a run nobody started (FLW-24).
4. A block the app confirms still asks for its confirmation, and the run waits for it (FLW-5, FLW-6).
5. The receiver gets `_meta["com.clegra/flows"]` with the run, the step and the source (FLW-23).
6. A button whose `on.url` differs from every connected endpoint, or an app claiming `mail`, shows nothing
   (FLW-22).
7. A flow with an AI step is not offered where no AI is available (FLW-3).

**In `@clegra/sdk`** (from 0.4.0-next.9): a tool's `flow: { block, buttons }`, an entity's `contents` and a
notification type's `trigger: { recordType, filters }` are written next to them; an input's title is the zod
`.meta({ title })` (one language) or `.meta({ label: { en, it } })` (translated, served as `title` in the caller's
language). `defineApp` checks FLW-20, the maps (keys are inputs, values standard fields; `returns` and record maps
JSON Pointers; `urlInput` an input) and the buttons (a button `on: { widget }` takes the handle `defineWidget`
returned, one of the app's widgets, and is written `{ "widget": "<name>" }`; its map points into the widget's
`params`); `serve` puts the declarations in `_meta["com.clegra/flows"]`
and the settings object in `server/discover`. The handler sees a flow's call as `ctx.flow`
(`{ run, step, attempt, attended, source } | null`).

## 8. Process and open issues

Maintainers, reference implementation and the path to an official repository: [the index](README.md), «Process».

Open: (1) files beyond 10 MB, waiting for MCP's files work; (2) more built-in ids (calendar, contacts, files) and
who assigns them; (3) standard **actions** beyond content types (a schema.org action type, so a host could offer
«create a quote in whichever app I use»); (4) whether `accepts` should allow a small value transform.

## Appendix. JSON Schemas (draft 2020-12; the `$id` is a placeholder)

```json
{
  "$id": "https://example.org/com.clegra/flows/0.1", "$defs": {
    "type": { "enum": ["text", "link", "file", "message", "conversation", "contact", "event", "document", "record"] },
    "fields": { "type": "object", "additionalProperties": { "type": "string" } },
    "block": { "type": "object", "required": ["title", "accepts", "returns"], "properties": {
      "title": { "type": "string", "maxLength": 80 }, "icon": { "type": "string", "format": "uri" },
      "unattended": { "type": "boolean" },
      "accepts": { "type": "array", "items": { "type": "object", "required": ["type", "map"], "properties": {
        "type": { "$ref": "#/$defs/type" }, "map": { "$ref": "#/$defs/fields" },
        "mimeTypes": { "type": "array", "items": { "type": "string" } } } } },
      "returns": { "type": "array", "items": { "type": "object", "required": ["type", "fields"], "properties": {
        "type": { "$ref": "#/$defs/type" }, "fields": { "$ref": "#/$defs/fields" } } } } } },
    "button": { "type": "object", "required": ["id", "title", "on", "prepare"], "properties": {
      "id": { "type": "string", "pattern": "^[a-z0-9][a-z0-9-]{0,63}$" }, "title": { "type": "string", "maxLength": 80 },
      "on": { "oneOf": [
        { "type": "object", "required": ["builtin", "content"], "additionalProperties": false, "properties": {
          "builtin": { "const": "conversations" }, "content": { "const": "conversation" } } },
        { "type": "object", "required": ["url", "recordType"], "additionalProperties": false, "properties": {
          "url": { "type": "string", "format": "uri", "pattern": "^https://" }, "recordType": { "type": "string" } } },
        { "type": "object", "required": ["content"], "additionalProperties": false, "properties": {
          "content": { "enum": ["file", "text", "link", "contact", "event", "document"] } } },
        { "type": "object", "required": ["widget"], "additionalProperties": false, "properties": {
          "widget": { "type": "string", "pattern": "^[A-Za-z0-9_.-]{1,100}$" } } } ] },
      "prepare": { "enum": ["map", "clegra"] }, "map": { "$ref": "#/$defs/fields" },
      "hint": { "type": "string", "maxLength": 500 }, "confirm": { "type": "boolean" }, "urlInput": { "type": "string" } } },
    "tool": { "type": "object", "required": ["block", "buttons"], "properties": {
      "block": { "$ref": "#/$defs/block" }, "buttons": { "type": "array", "items": { "$ref": "#/$defs/button" } } } },
    "record": { "type": "object", "properties": { "contents": { "type": "array", "items": {
      "type": "object", "required": ["type", "fields"], "properties": {
        "type": { "$ref": "#/$defs/type" }, "fields": { "$ref": "#/$defs/fields" } } } } } },
    "eventType": { "type": "object", "properties": { "triggers": { "type": "array", "items": {
      "type": "object", "required": ["type", "title", "recordType", "filters"], "properties": {
        "type": { "type": "string" }, "title": { "type": "string" }, "recordType": { "type": "string" },
        "filters": { "type": "array", "items": { "type": "object", "required": ["field", "title", "kind"], "properties": {
          "field": { "type": "string" }, "title": { "type": "string" },
          "kind": { "enum": ["text", "number", "date", "boolean"] } } } } } } } } },
    "request": { "type": "object", "required": ["run", "step", "attempt", "attended"], "properties": {
      "run": { "type": "string" }, "step": { "type": "string" }, "attempt": { "type": "integer", "minimum": 1 },
      "attended": { "type": "boolean" },
      "source": { "oneOf": [
        { "type": "object", "required": ["builtin"], "properties": { "builtin": { "type": "string" } } },
        { "type": "object", "required": ["origin"], "properties": { "origin": { "type": "string", "format": "uri" } } } ] } } }
  }
}
```

References: schema.org (types and properties); JSON Schema (`title`); IANA media types; RFC 6901; MCP tools,
resources and the Events extension.
