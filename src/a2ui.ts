import type { Context } from "./define"
import type { Label } from "./labels"

/**
 * A2UI OVER MCP (A2UI's guide «A2UI over MCP», https://a2ui.org/guides/a2ui-over-mcp/; A2UI v1.0): what an app's tool
 * results and records show people, as A2UI surfaces a host draws with its own components.
 *
 * - A tool's result carries A2UI as an embedded resource of type `application/a2ui+json` whose text is a JSON array
 *   of A2UI 1.0 messages, for the person (`annotations.audience: ["user"]`): `ToolResult.a2ui`.
 * - The layout may be a template: an `a2ui://<name>` resource holding `createSurface` and `updateComponents`, named
 *   by the tool (`_meta.ui.resourceUri` with `_meta.ui.mimeType` `application/a2ui+json`: `ToolConfig.a2ui`), the
 *   result then carrying only its data (`updateDataModel`). The host reads the template as the person and applies
 *   the result's messages to it.
 * - A record's resource carries its whole surface beside its JSON (`EntityConfig.a2ui`).
 * - A surface's events (a button's `action.event`, an edit of a host's catalog component) name one of the app's tools
 *   and their `context` is its arguments: the host calls that tool, with its own confirmation for a write, and applies
 *   the A2UI of the answer to the surface on screen.
 *
 * The SDK checks the messages' shape (A2UI 1.0, one surface) and nothing else: what a host can't draw it leaves to its
 * text and record cards.
 */

export const A2UI_MIME_TYPE = "application/a2ui+json"
export const A2UI_VERSION = "1.0"

/** One A2UI 1.0 message: `createSurface`, `updateComponents`, `updateDataModel` or `deleteSurface`, with `version: "1.0"`. */
export type A2uiMessage = { readonly version: "1.0" } & { readonly [key: string]: unknown }

/** A template's name: its resource is `a2ui://<name>`. */
export const A2UI_TEMPLATE_NAME = /^[A-Za-z0-9._~-]{1,100}$/

export type A2uiTemplateConfig = {
  name: string
  title?: Label
  /** The layout in the caller's language: `createSurface` and `updateComponents` (no data). */
  messages(ctx: Context): readonly A2uiMessage[] | Promise<readonly A2uiMessage[]>
}

export type A2uiTemplateHandle = { readonly kind: "a2ui-template"; readonly name: string; readonly config: A2uiTemplateConfig }

/** A layout the results of one or more tools are drawn with (`ToolConfig.a2ui`). */
export function defineA2uiTemplate(config: A2uiTemplateConfig): A2uiTemplateHandle {
  if (!A2UI_TEMPLATE_NAME.test(config.name)) throw new Error(`defineA2uiTemplate: name "${config.name}" must match ${A2UI_TEMPLATE_NAME}`)
  return Object.freeze({ kind: "a2ui-template" as const, name: config.name, config })
}

/** The template's resource URI. */
export const a2uiTemplateUri = (template: A2uiTemplateHandle) => `a2ui://${template.name}`

const MESSAGE_KINDS = ["createSurface", "updateComponents", "updateDataModel", "deleteSurface"] as const

/**
 * Checks messages before they are sent: a list of A2UI 1.0 messages, each of one known kind with its `surfaceId`, all
 * of one surface. Throws with `where` in the message (a mistake of the app's code, not the caller's).
 */
export function checkA2ui(messages: readonly A2uiMessage[], where: string): void {
  if (!Array.isArray(messages) || !messages.length) throw new Error(`${where}: A2UI is a non-empty list of messages`)
  let surface: string | null = null
  for (const [i, m] of messages.entries()) {
    if (!m || typeof m !== "object" || m.version !== A2UI_VERSION) throw new Error(`${where}: message ${i} is not A2UI ${A2UI_VERSION} (version "${A2UI_VERSION}")`)
    const kinds = MESSAGE_KINDS.filter((k) => k in m)
    if (kinds.length !== 1) throw new Error(`${where}: message ${i} must be exactly one of ${MESSAGE_KINDS.join(", ")}`)
    const body = m[kinds[0]!] as { surfaceId?: unknown } | null
    if (!body || typeof body !== "object" || typeof body.surfaceId !== "string" || !body.surfaceId) throw new Error(`${where}: message ${i} has no surfaceId`)
    if (surface !== null && body.surfaceId !== surface) throw new Error(`${where}: every message is of one surface ("${surface}", then "${body.surfaceId}")`)
    surface = body.surfaceId
  }
}

/** A tool result's A2UI as MCP content: an embedded resource for the person. */
export function a2uiContent(uri: string, messages: readonly A2uiMessage[]) {
  return { type: "resource" as const, resource: { uri, mimeType: A2UI_MIME_TYPE, text: JSON.stringify(messages) }, annotations: { audience: ["user" as const] } }
}

/** A record's surface (`EntityConfig.a2ui`): its whole surface for the record as the caller may see it, or none. */
export type RecordA2ui<R> = (record: R, ctx: Context) => readonly A2uiMessage[] | null | Promise<readonly A2uiMessage[] | null>

/** The tools' templates of an app, each once (two templates of one name are a mistake). */
export function templatesOf(tools: Iterable<{ name: string; config: { a2ui?: A2uiTemplateHandle } }>): Map<string, A2uiTemplateHandle> {
  const map = new Map<string, A2uiTemplateHandle>()
  for (const tool of tools) {
    const template = tool.config.a2ui
    if (!template) continue
    const known = map.get(template.name)
    if (known && known !== template) throw new Error(`defineApp: two A2UI templates are named "${template.name}" (tool "${tool.name}")`)
    map.set(template.name, template)
  }
  return map
}

