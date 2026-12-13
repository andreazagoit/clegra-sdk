import type { App } from "./app"
import type { SessionReader } from "./confirm"
import type { Context, EntityHandle, Grant, PageHandle } from "./define"
import { HOST_KEYS_SCRIPT, HOST_KEYS_SCRIPT_HASH } from "./host-keys-script"
import { fieldOf, fieldsOf, formatValue, type FieldSpec } from "./fields"
import { localize } from "./labels"
import { sessionLocale, type PageSession } from "./session"
import { escapeHtml } from "./signin/pages"
import { RECORD_STYLE } from "./style"

/**
 * GENERATED PAGES, for an app without a site of its own (`serve(app, { pages: "generated" })`): a record at its web
 * URL and the list pages of entities that have `list`, read-only, drawn from the definitions. They work opened
 * directly in any browser with the app's own sign-in (PAGE-1), or in a transferred session (session transfer).
 */

type Input = {
  app: App
  request: Request
  origin: string
  session: PageSession | null
  banner(session: PageSession): string
  sessions: SessionReader | undefined
  clientOrigins: string[]
  context(grant: Grant): Context
}

const TEXT = {
  en: { signIn: (app: string) => `Sign in to ${app} to see this page.`, signInTitle: "Sign in", notFound: "This record does not exist, or you may not see it.", forbidden: "You may not open this page.", empty: "Nothing here yet.", more: "More" },
  it: { signIn: (app: string) => `Accedi a ${app} per vedere questa pagina.`, signInTitle: "Accedi", notFound: "Questo elemento non esiste, o non puoi vederlo.", forbidden: "Non puoi aprire questa pagina.", empty: "Ancora niente qui.", more: "Altri" },
} as const

const textOf = (locale: string) => (locale.toLowerCase().startsWith("it") ? TEXT.it : TEXT.en)

/** The grant a page session stands for: the app's own session reads and writes as the person; a transferred one has its grant's scopes. */
function grantOf(session: PageSession): Grant {
  if (session.transferred) return { id: session.transferred.grant, clientId: session.transferred.clientId, ...(session.transferred.clientName ? { clientName: session.transferred.clientName } : {}), person: session.person, scopes: session.transferred.scopes }
  return { id: `session:${session.person.id}`, clientId: "web", person: session.person, scopes: ["web.read", "web.write"] }
}

const frame = (allowed: boolean, origins: string[]) => (allowed && origins.length ? origins.join(" ") : "'none'")

function html(input: Input, title: string, body: string, framable: boolean, status = 200): Response {
  const lang = sessionLocale(input.session, input.request, input.app.locale)
  const banner = input.session ? input.banner(input.session) : ""
  // A page a client may frame passes the client's keys back to it (web-map PAGE-8).
  const framed = framable && input.clientOrigins.length > 0
  const script = framed ? `<script>${HOST_KEYS_SCRIPT}</script>` : ""
  return new Response(`<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(title)}</title><style>${RECORD_STYLE}</style></head><body>${banner}<main>${body}</main>${script}</body></html>`, {
    status,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "private, no-store",
      vary: "Cookie, Authorization",
      "x-content-type-options": "nosniff",
      "referrer-policy": "same-origin",
      "content-security-policy": `default-src 'none'; style-src 'unsafe-inline'; img-src data:;${framed ? ` script-src ${HOST_KEYS_SCRIPT_HASH};` : ""} form-action 'self'; base-uri 'none'; frame-ancestors ${frame(framable, input.clientOrigins)}`,
    },
  })
}

function signIn(input: Input): Response {
  const url = new URL(input.request.url)
  const to = input.sessions?.signInUrl?.(url.pathname + url.search, input.request)
  if (to) return new Response(null, { status: 303, headers: { location: to, "cache-control": "no-store" } })
  const lang = sessionLocale(null, input.request, input.app.locale)
  const t = textOf(lang)
  return html(input, t.signInTitle, `<h1>${escapeHtml(t.signInTitle)}</h1><p class="m">${escapeHtml(t.signIn(localize(input.app.config.title, lang, input.app.locale)))}</p>`, false, 401)
}

/** A value with no label to write it by (the card's title, when its field has none). */
const show = (v: unknown) => (v === null || v === undefined ? "" : typeof v === "object" ? JSON.stringify(v) : String(v))

/** The fields of an entity a person sees on its record page: the labelled ones, but those the page's head already shows. */
function detailFields(entity: EntityHandle): FieldSpec[] {
  const card = entity.config.card
  const head = new Set([card.title, card.subtitle, card.status].filter(Boolean))
  return fieldsOf(entity.config.schema).filter((f) => !head.has(f.key))
}

export async function renderRecord(input: Input & { entity: EntityHandle; vars: Record<string, string> }): Promise<Response> {
  if (!input.session) return signIn(input)
  const ctx = input.context(grantOf(input.session))
  const c = input.entity.config
  const t = textOf(ctx.locale)
  const row = (await c.get(input.vars, ctx)) as Record<string, unknown> | null
  const framable = [...input.app.pages.values()].some((p) => p.config.role === "record" && p.config.entity === input.entity && p.config.frame)
  if (!row) return html(input, ctx.t(c.title), `<p class="k">${escapeHtml(ctx.t(c.title))}</p><h1>${escapeHtml(t.notFound)}</h1>`, framable, 404)
  const value = (key: string | undefined) => {
    if (!key) return ""
    const field = fieldOf(input.entity, key)
    return field ? formatValue(field, row[key], ctx.locale, input.app.locale) : show(row[key])
  }
  const title = value(c.card.title)
  const subtitle = value(c.card.subtitle)
  const status = value(c.card.status)
  const rows = detailFields(input.entity)
    .map((f) => [f, formatValue(f, row[f.key], ctx.locale, input.app.locale)] as const)
    .filter(([, v]) => v !== "")
    .map(([f, v]) => `<div><dt>${escapeHtml(ctx.t(f.label))}</dt><dd>${escapeHtml(v)}</dd></div>`)
    .join("")
  return html(
    input,
    title,
    `<p class="k">${escapeHtml(ctx.t(c.title))}</p><h1>${escapeHtml(title)}</h1>${subtitle ? `<p class="sub">${escapeHtml(subtitle)}</p>` : ""}${status ? `<span class="s">${escapeHtml(status)}</span>` : ""}${rows ? `<div class="card"><dl>${rows}</dl></div>` : ""}`,
    framable,
  )
}

export async function renderList(input: Input & { page: PageHandle; urlOf(entity: EntityHandle, record: Record<string, unknown>): string }): Promise<Response> {
  if (!input.session) return signIn(input)
  const ctx = input.context(grantOf(input.session))
  const t = textOf(ctx.locale)
  const p = input.page.config
  if (p.allow && !(await p.allow(ctx))) return html(input, ctx.t(p.title), `<h1>${escapeHtml(ctx.t(p.title))}</h1><p class="m">${escapeHtml(t.forbidden)}</p>`, Boolean(p.frame), 403)
  const entity = p.entity!
  const c = entity.config
  const url = new URL(input.request.url)
  const out = await c.list!({ text: url.searchParams.get("q") ?? undefined, cursor: url.searchParams.get("cursor") ?? undefined, limit: 50 }, ctx)
  const titleField = fieldOf(entity, c.card.title)
  const columns = (["subtitle", "status", "date", "amount"] as const)
    .filter((r) => c.card[r])
    .map((role) => ({ role, field: fieldOf(entity, c.card[role]!)! }))
  // Amounts and dates stay on one line: the amount right-aligned in tabular figures, the date in its short form.
  const cellClass = (role: string) => (role === "amount" ? ' class="n"' : role === "date" ? ' class="d"' : "")
  const head = `<thead><tr><th>${escapeHtml(titleField ? ctx.t(titleField.label) : ctx.t(c.title))}</th>${columns.map(({ role, field }) => `<th${cellClass(role)}>${escapeHtml(ctx.t(field.label))}</th>`).join("")}</tr></thead>`
  const body = out.rows
    .map((r) => {
      const row = r as Record<string, unknown>
      const title = titleField ? formatValue(titleField, row[c.card.title], ctx.locale, input.app.locale) : show(row[c.card.title])
      return `<tr><td><a href="${escapeHtml(input.urlOf(entity, row))}">${escapeHtml(title)}</a></td>${columns.map(({ role, field }) => `<td${cellClass(role)}>${escapeHtml(formatValue(field, row[field.key], ctx.locale, input.app.locale, { compact: role === "date" }))}</td>`).join("")}</tr>`
    })
    .join("")
  const table = out.rows.length ? `<table class="list">${head}<tbody>${body}</tbody></table>` : `<p class="empty">${escapeHtml(t.empty)}</p>`
  const next = out.next ? `<p class="more"><a class="btn" href="?cursor=${encodeURIComponent(out.next)}">${escapeHtml(t.more)} →</a></p>` : ""
  return html(input, ctx.t(p.title), `<h1>${escapeHtml(ctx.t(p.title))}</h1><div class="card">${table}</div>${next}`, Boolean(p.frame))
}
