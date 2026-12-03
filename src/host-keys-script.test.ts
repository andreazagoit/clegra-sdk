import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { describe, test } from "node:test"

import { HOST_KEYS_SCRIPT, HOST_KEYS_SCRIPT_HASH } from "./host-keys-script"
import { HOST_KEYS_PRESS, HOST_KEYS_READY, HOST_KEYS_SET } from "./page"

/** The script run in a page's window inside a frame, and its parent: what each posted, and a way to dispatch. */
function framedScript() {
  const target = new EventTarget()
  const posted: { message: unknown; origin: string }[] = []
  const parent = { postMessage: (message: unknown, origin: string) => void posted.push({ message, origin }) }
  const win = Object.assign(target, { parent })
  new Function("window", HOST_KEYS_SCRIPT)(win)
  const fromParent = (data: unknown, { origin = "https://clegra.example", source = parent as unknown } = {}) =>
    target.dispatchEvent(Object.assign(new Event("message"), { data, origin, source }))
  const key = (init: Record<string, unknown>) => {
    const event = Object.assign(new Event("keydown", { cancelable: true }), { key: "", code: "", ctrlKey: false, altKey: false, shiftKey: false, metaKey: false, ...init })
    target.dispatchEvent(event)
    return event.defaultPrevented
  }
  return { posted, fromParent, key }
}

describe("HOST_KEYS_SCRIPT (PAGE-8 as an inline script)", () => {
  test("its CSP hash is the hash of its text", () => {
    assert.equal(HOST_KEYS_SCRIPT_HASH, `'sha256-${createHash("sha256").update(HOST_KEYS_SCRIPT).digest("base64")}'`)
  })

  test("does what connectHost does: ready, the parent's keys only, a press back to the parent's origin", () => {
    const { posted, fromParent, key } = framedScript()
    assert.deepEqual(posted, [{ message: { type: HOST_KEYS_READY }, origin: "*" }])
    assert.equal(key({ key: "j", code: "KeyJ", metaKey: true }), false)
    fromParent({ type: HOST_KEYS_SET, keys: ["meta+j"] }, { source: {} })
    assert.equal(key({ key: "j", code: "KeyJ", metaKey: true }), false)
    fromParent({ type: HOST_KEYS_SET, keys: ["meta+j", "alt+1", "meta+/", "r", "shift+r"] })
    assert.equal(key({ key: "j", code: "KeyJ", metaKey: true }), true)
    assert.equal(key({ key: "¡", code: "Digit1", altKey: true }), true)
    assert.equal(key({ key: "/", code: "Digit7", metaKey: true, shiftKey: true }), true)
    assert.equal(key({ key: "r", code: "KeyR" }), false)
    assert.equal(key({ key: "c", code: "KeyC", metaKey: true }), false)
    assert.equal(key({ key: "j", code: "KeyJ", metaKey: true, isComposing: true }), false)
    assert.deepEqual(
      posted.slice(1).map((p) => [p.message, p.origin]),
      ["meta+j", "alt+1", "meta+/"].map((keys) => [{ type: HOST_KEYS_PRESS, keys }, "https://clegra.example"]),
    )
  })

  test("a page opened on its own does nothing", () => {
    const win = new EventTarget() as EventTarget & { parent?: unknown }
    win.parent = win
    new Function("window", HOST_KEYS_SCRIPT)(win)
  })
})
