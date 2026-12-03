import assert from "node:assert/strict"
import { describe, test } from "node:test"

import { connectHost, HOST_KEYS_PRESS, HOST_KEYS_READY, HOST_KEYS_SET, matchCombo, parseCombo, type HostWindow } from "./page"

const press = (init: Partial<{ key: string; code: string; ctrlKey: boolean; altKey: boolean; shiftKey: boolean; metaKey: boolean; isComposing: boolean }>) => ({
  key: "",
  code: "",
  ctrlKey: false,
  altKey: false,
  shiftKey: false,
  metaKey: false,
  ...init,
})

describe("PAGE-8 combinations", () => {
  test("parsed in the fixed order, only with ⌘, Ctrl or ⌥", () => {
    assert.deepEqual(parseCombo("meta+j"), { ctrl: false, alt: false, shift: false, meta: true, key: "j" })
    assert.deepEqual(parseCombo("ctrl+alt+arrowdown"), { ctrl: true, alt: true, shift: false, meta: false, key: "arrowdown" })
    assert.deepEqual(parseCombo("meta++")?.key, "+")
    for (const bad of ["j", "shift+r", "escape", "meta+ctrl+j", "META+J", "meta+j+k", "", 7, null]) assert.equal(parseCombo(bad), null, String(bad))
  })

  test("letters and digits by the physical key, Shift as written", () => {
    assert.equal(matchCombo("meta+j", press({ key: "j", code: "KeyJ", metaKey: true })), true)
    assert.equal(matchCombo("meta+j", press({ key: "J", code: "KeyJ", metaKey: true, shiftKey: true })), false)
    assert.equal(matchCombo("meta+j", press({ key: "j", code: "KeyJ", ctrlKey: true })), false)
    // ⌥1 types «¡» on a Mac: the key under the finger counts.
    assert.equal(matchCombo("alt+1", press({ key: "¡", code: "Digit1", altKey: true })), true)
    assert.equal(matchCombo("ctrl+alt+shift+meta+s", press({ key: "s", code: "KeyS", ctrlKey: true, altKey: true, shiftKey: true, metaKey: true })), true)
  })

  test("a character by itself: Shift may be what types it", () => {
    // «/» is Shift+7 on an Italian keyboard.
    assert.equal(matchCombo("meta+/", press({ key: "/", code: "Digit7", metaKey: true, shiftKey: true })), true)
    assert.equal(matchCombo("meta+/", press({ key: "/", code: "Slash", metaKey: true })), true)
    assert.equal(matchCombo("ctrl+alt+arrowup", press({ key: "ArrowUp", ctrlKey: true, altKey: true })), true)
    assert.equal(matchCombo("ctrl+alt+arrowup", press({ key: "ArrowUp", ctrlKey: true, altKey: true, shiftKey: true })), false)
    assert.equal(matchCombo("meta+j", press({ key: "j", code: "KeyJ", metaKey: true, isComposing: true })), false)
  })
})

/** A page's window in a frame, and its parent: what each posted, and a way to dispatch. */
function framed() {
  const target = new EventTarget()
  const posted: { message: unknown; origin: string }[] = []
  const parent = { postMessage: (message: unknown, origin: string) => void posted.push({ message, origin }) }
  const win = Object.assign(target, { parent }) as unknown as HostWindow & EventTarget
  const fromParent = (data: unknown, { origin = "https://clegra.example", source = parent as unknown } = {}) =>
    target.dispatchEvent(Object.assign(new Event("message"), { data, origin, source }))
  const key = (init: Parameters<typeof press>[0]) => {
    const event = Object.assign(new Event("keydown", { cancelable: true }), press(init))
    let stopped = false
    event.stopPropagation = () => void (stopped = true)
    target.dispatchEvent(event)
    return { prevented: event.defaultPrevented, stopped }
  }
  return { win, posted, fromParent, key }
}

describe("connectHost", () => {
  test("says it is ready, then forwards only the parent's combinations to the parent's origin", () => {
    const { win, posted, fromParent, key } = framed()
    const stop = connectHost(win)
    assert.deepEqual(posted, [{ message: { type: HOST_KEYS_READY }, origin: "*" }])
    // Before the parent said which keys are its own: the page keeps every key.
    assert.deepEqual(key({ key: "j", code: "KeyJ", metaKey: true }), { prevented: false, stopped: false })
    fromParent({ type: HOST_KEYS_SET, keys: ["meta+j", "alt+1", "r", "shift+r"] })
    assert.deepEqual(key({ key: "j", code: "KeyJ", metaKey: true }), { prevented: true, stopped: true })
    assert.deepEqual(key({ key: "¡", code: "Digit1", altKey: true }), { prevented: true, stopped: true })
    // Typing and the page's own keys stay the page's, even when the parent listed them without a modifier.
    assert.deepEqual(key({ key: "r", code: "KeyR" }), { prevented: false, stopped: false })
    assert.deepEqual(key({ key: "c", code: "KeyC", metaKey: true }), { prevented: false, stopped: false })
    assert.deepEqual(posted.slice(1), [
      { message: { type: HOST_KEYS_PRESS, keys: "meta+j" }, origin: "https://clegra.example" },
      { message: { type: HOST_KEYS_PRESS, keys: "alt+1" }, origin: "https://clegra.example" },
    ])
    // A new list replaces the old one; after stop nothing is forwarded.
    fromParent({ type: HOST_KEYS_SET, keys: ["meta+/"] })
    assert.equal(key({ key: "j", code: "KeyJ", metaKey: true }).prevented, false)
    stop()
    assert.equal(key({ key: "/", code: "Slash", metaKey: true }).prevented, false)
    assert.equal(posted.length, 3)
  })

  test("a list from anyone but the parent is ignored", () => {
    const { win, posted, fromParent, key } = framed()
    connectHost(win)
    fromParent({ type: HOST_KEYS_SET, keys: ["meta+j"] }, { source: {} })
    fromParent({ type: "other", keys: ["meta+j"] })
    fromParent({ type: HOST_KEYS_SET, keys: "meta+j" })
    assert.equal(key({ key: "j", code: "KeyJ", metaKey: true }).prevented, false)
    assert.equal(posted.length, 1)
  })

  test("a page opened on its own does nothing", () => {
    const target = new EventTarget()
    const win = Object.assign(target, { postMessage: () => assert.fail("posted") }) as unknown as HostWindow
    ;(win as { parent: unknown }).parent = win
    connectHost(win)()
    connectHost(undefined)()
  })
})
