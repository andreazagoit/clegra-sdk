// AN APP'S PAGE INSIDE A CLIENT'S FRAME: the client's keys reach it (web-map PAGE-8, docs/extensions/web-map.md §5).
// A page a client shows in a frame has the keyboard while it has the focus, so the client's own keys (its assistant,
// its apps, its list of shortcuts) would stop at the frame. `connectHost()` asks the frame's parent which key
// combinations it owns, and posts each press of one back to it instead of handling it. Nothing else crosses: no
// identity, no token, no other key; a page opened on its own (not in a frame) does nothing. Browser only. A page drawn
// as HTML on the server, with no bundle of its own, carries the same as an inline script (`HOST_KEYS_SCRIPT` of
// `@clegra/sdk`, host-keys-script.ts); the SDK's generated pages do it by themselves.

/** The messages of PAGE-8, by `type`. */
export const HOST_KEYS_READY = "com.clegra/host-keys.ready"
export const HOST_KEYS_SET = "com.clegra/host-keys.set"
export const HOST_KEYS_PRESS = "com.clegra/host-keys.press"
/** At most this many combinations are kept of a `set`. */
export const HOST_KEYS_MAX = 200

/** `ctrl+alt+shift+meta+<key>`, modifiers in that order, each at most once; the key a letter, a digit, a key name or one character. */
const COMBO = /^(ctrl\+)?(alt\+)?(shift\+)?(meta\+)?([a-z0-9]+|[^a-z0-9\s])$/

type Combo = { ctrl: boolean; alt: boolean; shift: boolean; meta: boolean; key: string }

/** A combination as PAGE-8 writes it (`meta+j`, `ctrl+alt+arrowdown`, `meta+/`), or null when it isn't one or has no ⌘, Ctrl or ⌥. */
export function parseCombo(value: unknown): Combo | null {
  if (typeof value !== "string" || value.length > 40) return null
  const found = COMBO.exec(value)
  if (!found) return null
  const [, ctrl, alt, shift, meta, key] = found
  const combo = { ctrl: Boolean(ctrl), alt: Boolean(alt), shift: Boolean(shift), meta: Boolean(meta), key: key! }
  // Without ⌘, Ctrl or ⌥ a key is typing: always the page's.
  return combo.ctrl || combo.alt || combo.meta ? combo : null
}

/** The shape of a key event this reads (KeyboardEvent has it). */
export type KeyLike = { key: string; code?: string; ctrlKey: boolean; altKey: boolean; shiftKey: boolean; metaKey: boolean; isComposing?: boolean }

/**
 * Whether a key press is the combination (PAGE-8): ⌘, Ctrl and ⌥ exactly as written; a letter or a digit by its
 * physical key (`code`: ⌥ changes the character a Mac types) with Shift as written; a key name (`arrowdown`) by `key`
 * with Shift as written; one character (`/`) by `key`, Shift then asked only when written (it may be what types it).
 */
export function matchCombo(combo: string | Combo, event: KeyLike): boolean {
  const k = typeof combo === "string" ? parseCombo(combo) : combo
  if (!k || event.isComposing) return false
  if (event.metaKey !== k.meta || event.ctrlKey !== k.ctrl || event.altKey !== k.alt) return false
  const code = event.code ?? ""
  if (/^[a-z0-9]$/.test(k.key)) {
    const pressed = code.startsWith("Key") ? code.slice(3).toLowerCase() : code.startsWith("Digit") ? code.slice(5) : event.key.toLowerCase()
    return pressed === k.key && event.shiftKey === k.shift
  }
  if (k.key.length > 1) return event.key.toLowerCase() === k.key && event.shiftKey === k.shift
  return event.key === k.key && (k.shift ? event.shiftKey : true)
}

/** What `connectHost` needs of the page's window (the real `window` by default; a test passes its own). */
export type HostWindow = Pick<Window, "addEventListener" | "removeEventListener"> & {
  parent: Pick<Window, "postMessage"> | null
}

/**
 * Connects the page to the client framing it (PAGE-8): says it is ready, keeps the combinations the parent sends
 * (`set`, again on every change), and turns a press of one into a `press` to the parent, the page's own handlers never
 * seeing it. Returns the way to stop. Not in a frame (or without a window): does nothing.
 *
 * Call it once on every page the app allows in a frame; with Next.js, in `instrumentation-client.ts`.
 */
export function connectHost(win: HostWindow | undefined = typeof window === "undefined" ? undefined : window): () => void {
  const parent = win?.parent
  if (!win || !parent || (parent as unknown) === win) return () => {}
  let owned: { combo: Combo; keys: string }[] = []
  let hostOrigin: string | null = null

  const onMessage = (event: MessageEvent) => {
    if (event.source !== parent) return
    const data = event.data as { type?: unknown; keys?: unknown } | null
    if (!data || data.type !== HOST_KEYS_SET || !Array.isArray(data.keys)) return
    hostOrigin = event.origin
    owned = data.keys
      .slice(0, HOST_KEYS_MAX)
      .map((keys) => ({ keys, combo: parseCombo(keys) }))
      .filter((entry): entry is { keys: string; combo: Combo } => entry.combo !== null)
  }
  const onKey = (event: KeyboardEvent) => {
    if (!hostOrigin || !owned.length) return
    const hit = owned.find((entry) => matchCombo(entry.combo, event))
    if (!hit) return
    // The client's key: the page doesn't act on it too.
    event.preventDefault()
    event.stopPropagation()
    parent.postMessage({ type: HOST_KEYS_PRESS, keys: hit.keys }, hostOrigin)
  }

  win.addEventListener("message", onMessage as EventListener)
  // Capture: before the page's own handlers.
  win.addEventListener("keydown", onKey as EventListener, { capture: true })
  // Nothing in it but its type: the parent's origin isn't known yet.
  parent.postMessage({ type: HOST_KEYS_READY }, "*")
  return () => {
    win.removeEventListener("message", onMessage as EventListener)
    win.removeEventListener("keydown", onKey as EventListener, { capture: true })
  }
}
