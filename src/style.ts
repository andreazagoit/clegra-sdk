/**
 * THE PAGES' LOOK: the SDK's own pages (sign-in, consent, confirmation, the generated record and list pages) and the
 * transferred session's bar are plain HTML with one inline stylesheet, no script and no UI library. They wear Clegra's
 * design system, @clegra/ui: its colours for light and dark (the same roles and values as its `tokens`: background,
 * foreground, muted, border, primary, link, destructive), its type (Inter, then the system's), its radii (the cards'
 * 18, the controls' 10, the pills') and its buttons (primary filled, the rest outlined). @clegra/sdk does not depend
 * on @clegra/ui: these values are its theme's, written here.
 */

/** The theme as CSS custom properties, light and dark (prefers-color-scheme). */
export const THEME = `:root{color-scheme:light dark;--bg:#fff;--fg:#0a0a0a;--muted:#6b6b6b;--line:#e5e5e5;--soft:#f5f5f5;--primary:#2d4bee;--on-primary:#fff;--link:#2d4bee;--danger:#c62f3a;--danger-soft:rgba(198,47,58,.1);--ring:rgba(45,75,238,.5)}
@media (prefers-color-scheme:dark){:root{--bg:#171717;--fg:#fafafa;--muted:#a3a3a3;--line:rgba(255,255,255,.1);--soft:#262626;--link:#8fa2ff;--danger:#ff8a8f;--danger-soft:rgba(255,138,143,.2);--ring:rgba(143,162,255,.5)}}
*{box-sizing:border-box}
body{margin:0;font:14px/1.5 Inter,ui-sans-serif,system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif;color:var(--fg);background:var(--bg);-webkit-font-smoothing:antialiased;-webkit-text-size-adjust:100%}
h1{font-size:24px;line-height:32px;font-weight:600;letter-spacing:-.01em;margin:0 0 8px}
p{margin:8px 0}a{color:var(--link);text-decoration:none}a:hover{text-decoration:underline}
.m{color:var(--muted);font-size:13px}.e{color:var(--danger)}
button,.btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;height:36px;padding:0 14px;font:inherit;font-weight:500;border-radius:10px;border:1px solid var(--line);background:var(--bg);color:var(--fg);cursor:pointer;text-decoration:none}
button:hover,.btn:hover{background:var(--soft);text-decoration:none}
button:focus-visible,.btn:focus-visible,a:focus-visible,input:focus-visible{outline:3px solid var(--ring);outline-offset:1px}
button.p{background:var(--primary);border-color:var(--primary);color:var(--on-primary)}button.p:hover{opacity:.9}
input{font:inherit;height:36px;padding:0 12px;width:100%;border:1px solid var(--line);border-radius:10px;background:transparent;color:inherit}
label{display:block;margin:12px 0 4px;font-weight:500}
.c{padding:12px 14px;border:1px solid var(--line);border-radius:18px;overflow-wrap:anywhere;margin:12px 0}
.b{display:flex;gap:8px;margin-top:20px;flex-wrap:wrap}`

/** The sign-in, consent and confirmation pages: one narrow column. */
export const FORM_STYLE = `${THEME}
body{max-width:440px;margin:48px auto;padding:0 16px}ul{padding-left:20px;margin:8px 0 16px}
table{border-collapse:collapse;width:100%}th{text-align:left;padding:4px 12px 4px 0;vertical-align:top;font-weight:500;color:var(--muted)}td{padding:4px 0;overflow-wrap:anywhere}`

/** The generated record and list pages: a column of the shell's width, the fields and the rows on a card. */
export const RECORD_STYLE = `${THEME}
main{max-width:960px;margin:0 auto;padding:24px 16px 48px}
.k{color:var(--muted);font-size:13px;margin:0 0 4px}.sub{color:var(--muted);margin:0 0 8px}
.s{display:inline-flex;align-items:center;height:24px;padding:0 10px;border-radius:999px;background:var(--soft);font-size:12px;font-weight:500}
.card{border:1px solid var(--line);border-radius:18px;overflow:hidden;margin-top:20px}
dl{margin:0}dl>div{display:grid;grid-template-columns:minmax(120px,200px) 1fr;gap:4px 16px;padding:12px 16px;border-top:1px solid var(--line)}dl>div:first-child{border-top:0}
dt{color:var(--muted);font-size:13px;line-height:20px}dd{margin:0;white-space:pre-line;overflow-wrap:anywhere}
table{border-collapse:collapse;width:100%}th,td{text-align:left;padding:10px 16px;vertical-align:top;border-top:1px solid var(--line)}
thead th{border-top:0;font-size:12px;font-weight:500;color:var(--muted);background:var(--soft)}td.n,th.n{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}td.d,th.d{font-variant-numeric:tabular-nums;white-space:nowrap}
td:first-child a{font-weight:500;color:var(--fg)}.empty{padding:32px 16px;text-align:center;color:var(--muted)}.more{display:flex;justify-content:center;margin-top:16px}
@media (max-width:640px){main{padding:16px 12px 32px}h1{font-size:20px;line-height:28px}dl>div{grid-template-columns:1fr;gap:2px}
.list thead{display:none}.list tr{display:flex;flex-wrap:wrap;align-items:baseline;padding:10px 16px;border-top:1px solid var(--line)}.list tbody tr:first-child{border-top:0}
.list td{display:block;min-width:0;max-width:100%;padding:0;border:0;color:var(--muted);font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.list td:first-child{flex:1 0 100%;color:var(--fg);font-size:14px;margin-bottom:2px;white-space:normal;overflow-wrap:anywhere}.list td:empty{display:none}.list td:not(:first-child):not(:empty)~td:not(:empty)::before{content:" · ";white-space:pre}}`

/**
 * The transferred session's bar (SES-5), drawn at the top of the app's own pages too: its own small stylesheet with
 * the theme's values, every rule under `.clegra-bar` so it never touches the page around it.
 */
export const BAR_STYLE = `.clegra-bar{display:flex;align-items:center;gap:12px;padding:6px 16px;border-bottom:1px solid #e5e5e5;background:#fafafa;color:#6b6b6b;font:13px/1.4 Inter,ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
.clegra-bar span{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.clegra-bar form{margin:0}
.clegra-bar button{height:28px;padding:0 12px;font:inherit;font-weight:500;color:#0a0a0a;background:#fff;border:1px solid #e5e5e5;border-radius:999px;cursor:pointer}.clegra-bar button:hover{background:#f5f5f5}
@media (prefers-color-scheme:dark){.clegra-bar{background:#1c1c1c;border-color:rgba(255,255,255,.1);color:#a3a3a3}.clegra-bar button{background:#171717;color:#fafafa;border-color:rgba(255,255,255,.16)}.clegra-bar button:hover{background:#262626}}`
