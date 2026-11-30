import assert from "node:assert/strict"
import { describe, test } from "node:test"

import { z } from "zod"

import { A2UI_MIME_TYPE, checkA2ui, defineA2uiTemplate, type A2uiMessage } from "./a2ui"
import { defineApp } from "./app"
import { defineEntity, defineTool } from "./define"
import { serve } from "./server"
import { devSignIn } from "./signin/dev"
import { MemoryStore } from "./store"
import { testClient } from "./testing"

const ORIGIN = "http://localhost:3000"
const BASIC = "https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json"
type Task = { id: string; title: string; status: "open" | "done" }

function fixture() {
  const tasks = new Map<string, Task>([["1", { id: "1", title: "Replace boiler", status: "open" }]])
  const card = defineA2uiTemplate({
    name: "task-card",
    title: { en: "Task", it: "Attività" },
    messages: (ctx) => [
      { version: "1.0", createSurface: { surfaceId: "task", catalogId: BASIC } },
      {
        version: "1.0",
        updateComponents: {
          surfaceId: "task",
          components: [
            { id: "root", component: "Card", child: "col" },
            { id: "col", component: "Column", children: ["title", "done"] },
            { id: "title", component: "Text", text: { "@path": "/title" } },
            { id: "done", component: "Button", child: "done-label", action: { event: { name: "task.complete", context: { id: { "@path": "/id" } } } } },
            { id: "done-label", component: "Text", text: ctx.locale.startsWith("it") ? "Completa" : "Complete" },
          ],
        },
      },
    ],
  })
  const data = (t: Task): A2uiMessage[] => [{ version: "1.0", updateDataModel: { surfaceId: "task", path: "/", value: t } }]
  const task = defineEntity({
    name: "task",
    title: "Task",
    path: "/tasks/{id}",
    schema: z.object({ id: z.string(), title: z.string(), status: z.enum(["open", "done"]) }),
    card: { title: "title", status: "status" },
    get: ({ id }) => tasks.get(id!) ?? null,
    a2ui: (t) => (t.status === "done" ? null : [{ version: "1.0", createSurface: { surfaceId: "task", catalogId: BASIC, dataModel: t, components: [{ id: "root", component: "Text", text: { "@path": "/title" } }] } }]),
  })
  const get = defineTool({ name: "task.get", title: "Get task", description: "One task", input: z.object({ id: z.string() }), annotations: { readOnly: true }, entity: task, on: "record", a2ui: card, run: (_i, _c, t) => ({ data: t, records: [{ entity: task, record: t }], a2ui: data(t) }) })
  const complete = defineTool({
    name: "task.complete",
    title: "Complete task",
    description: "Closes a task",
    input: z.object({ id: z.string() }),
    annotations: { readOnly: false, destructive: false },
    entity: task,
    on: "record",
    a2ui: card,
    run: (_i, _c, t) => {
      t.status = "done"
      return { data: t, a2ui: data(t) }
    },
  })
  const plain = defineTool({ name: "task.count", title: "Count", description: "Counts", input: z.object({}), annotations: { readOnly: true }, run: () => ({ data: { count: tasks.size } }) })
  const app = defineApp({ name: "tasks", title: "Tasks", description: "Tasks", version: "1.0.0", entities: [task], tools: [get, complete, plain] })
  const signIn = devSignIn(app, { issuer: ORIGIN, people: [{ id: "ada", name: "Ada" }], code: "CODE1234" })
  const served = serve(app, { origin: ORIGIN, auth: { signIn }, store: new MemoryStore() })
  return { served, signIn, tasks }
}

describe("A2UI over MCP", () => {
  test("a tool names its template in _meta.ui; the template is an a2ui:// resource in the caller's language", async () => {
    const { served, signIn } = fixture()
    const c = testClient(served, { token: await signIn.dev.token({ person: "ada" }), language: "it" })
    const tools = await c.listTools()
    assert.deepEqual(tools.find((t) => t.name === "task.get")?._meta?.ui, { resourceUri: "a2ui://task-card", mimeType: A2UI_MIME_TYPE })
    assert.equal(tools.find((t) => t.name === "task.count")?._meta?.ui, undefined)
    const read = await c.read("a2ui://task-card")
    assert.equal(read.contents[0]?.mimeType, A2UI_MIME_TYPE)
    const messages = JSON.parse(read.contents[0]!.text!) as A2uiMessage[]
    assert.equal(messages[0]?.version, "1.0")
    assert.match(JSON.stringify(messages), /"Completa"/)
  })

  test("a result's A2UI is one embedded resource for the person; a result without it has none", async () => {
    const { served, signIn } = fixture()
    const c = testClient(served, { token: await signIn.dev.token({ person: "ada" }) })
    const got = await c.call("task.get", { id: "1" })
    const items = (got.content ?? []) as unknown as { type: string; resource?: { uri: string; mimeType: string; text: string }; annotations?: { audience?: string[] } }[]
    const a2ui = items.filter((i) => i.type === "resource" && i.resource?.mimeType === A2UI_MIME_TYPE)
    assert.equal(a2ui.length, 1)
    assert.deepEqual(a2ui[0]!.annotations, { audience: ["user"] })
    assert.deepEqual(JSON.parse(a2ui[0]!.resource!.text), [{ version: "1.0", updateDataModel: { surfaceId: "task", path: "/", value: { id: "1", title: "Replace boiler", status: "open" } } }])
    // The text and the record's link stay as they were.
    assert.equal(items[0]?.type, "text")
    assert.ok(items.some((i) => i.type === "resource_link"))
    const count = await c.call("task.count")
    assert.ok(!(count.content ?? []).some((i) => i.type === "resource"))
  })

  test("a record's resource carries its own surface beside its JSON, when it has one", async () => {
    const { served, signIn, tasks } = fixture()
    const c = testClient(served, { token: await signIn.dev.token({ person: "ada" }) })
    const read = await c.read(`${ORIGIN}/tasks/1`)
    assert.deepEqual(read.contents.map((x) => x.mimeType), ["application/json", A2UI_MIME_TYPE])
    assert.equal(JSON.parse(read.contents[1]!.text!)[0].createSurface.surfaceId, "task")
    tasks.get("1")!.status = "done"
    assert.deepEqual((await c.read(`${ORIGIN}/tasks/1`)).contents.map((x) => x.mimeType), ["application/json"])
  })

  test("messages are checked: A2UI 1.0, one kind each, one surface; template names are unique", () => {
    assert.throws(() => checkA2ui([], "x"), /non-empty/)
    assert.throws(() => checkA2ui([{ version: "0.9", createSurface: { surfaceId: "a" } } as never], "x"), /not A2UI 1.0/)
    assert.throws(() => checkA2ui([{ version: "1.0", createSurface: { surfaceId: "a" }, deleteSurface: { surfaceId: "a" } }], "x"), /exactly one/)
    assert.throws(() => checkA2ui([{ version: "1.0", createSurface: {} }], "x"), /surfaceId/)
    assert.throws(() => checkA2ui([{ version: "1.0", createSurface: { surfaceId: "a" } }, { version: "1.0", updateDataModel: { surfaceId: "b", path: "/", value: 1 } }], "x"), /one surface/)
    assert.throws(() => defineA2uiTemplate({ name: "no spaces", messages: () => [] }), /must match/)
    const one = defineA2uiTemplate({ name: "card", messages: () => [] })
    const two = defineA2uiTemplate({ name: "card", messages: () => [] })
    const t = (name: string, a2ui: typeof one) => defineTool({ name, title: "X", description: "X", input: z.object({}), annotations: { readOnly: true }, a2ui, run: () => ({}) })
    assert.throws(() => defineApp({ name: "xx", title: "X", description: "X", version: "1", tools: [t("a", one), t("b", two)] }), /two A2UI templates/)
    assert.doesNotThrow(() => defineApp({ name: "xx", title: "X", description: "X", version: "1", tools: [t("a", one), t("b", one)] }))
  })
})
