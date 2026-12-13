import assert from "node:assert/strict"
import { describe, test } from "node:test"
import { z } from "zod"

import { defineEntity } from "./define"
import { cardLabelProblems, fieldsOf, formatValue } from "./fields"

const schema = z.object({
  id: z.string(),
  title: z.string().meta({ label: { en: "Title", it: "Titolo" } }),
  status: z.enum(["open", "in_progress"]).meta({ label: { en: "Status", it: "Stato" }, values: { open: { en: "Open", it: "Aperto" }, in_progress: { en: "In progress", it: "In lavorazione" } } }),
  statusCode: z.string(),
  due: z.iso.date().meta({ label: "Due" }).optional(),
  created: z.iso.datetime().optional().meta({ label: { en: "Created", it: "Creato" } }),
  done: z.boolean().meta({ label: { en: "Completed", it: "Completato" } }),
  hours: z.number().nullable().meta({ label: "Hours" }),
  tags: z.array(z.string()).meta({ label: "Tags" }),
})

describe("fields for people", () => {
  test("only labelled fields, in the schema's order, with their kind; the label may sit outside the wrappers or inside", () => {
    assert.deepEqual(
      fieldsOf(schema).map((f) => [f.key, f.kind]),
      [
        ["title", "text"],
        ["status", "enum"],
        ["due", "date"],
        ["created", "datetime"],
        ["done", "boolean"],
        ["hours", "number"],
        ["tags", "list"],
      ],
    )
  })

  test("values are written by type in the person's locale", () => {
    const f = Object.fromEntries(fieldsOf(schema).map((x) => [x.key, x]))
    assert.equal(formatValue(f.done!, true, "it", "en"), "Sì")
    assert.equal(formatValue(f.done!, false, "en", "en"), "No")
    assert.equal(formatValue(f.status!, "in_progress", "it", "en"), "In lavorazione")
    assert.equal(formatValue(f.status!, "in_progress", "en-GB", "en"), "In progress")
    assert.equal(formatValue(f.due!, "2026-12-10", "it", "en"), new Intl.DateTimeFormat("it", { dateStyle: "medium", timeZone: "UTC" }).format(Date.UTC(2026, 11, 10)))
    assert.equal(formatValue(f.due!, "2026-12-10", "it", "en", { compact: true }), "10/12/26")
    assert.doesNotMatch(formatValue(f.created!, "2026-12-10T21:19:31.876Z", "it", "en"), /T21|Z$/)
    assert.equal(formatValue(f.hours!, 1234.5, "it", "en"), "1234,5".replace("1234", new Intl.NumberFormat("it").format(1234)))
    assert.equal(formatValue(f.tags!, ["a", "b"], "en", "en"), "a, b")
    assert.equal(formatValue(f.hours!, null, "en", "en"), "")
    // A value that is not what the schema says is written as it is, never dropped.
    assert.equal(formatValue(f.due!, "soon", "en", "en"), "soon")
    assert.equal(formatValue(f.status!, "unknown", "en", "en"), "unknown")
  })

  test("the generated pages' columns need labels", () => {
    const e = defineEntity({ name: "job", title: "Job", path: "/jobs/{id}", schema, card: { title: "title", subtitle: "statusCode", status: "status", date: "due" }, get: () => null })
    assert.deepEqual(cardLabelProblems(e), [`entity "job": card.subtitle "statusCode" has no label: give the field one (.meta({ label: { en, it } }))`])
  })
})
