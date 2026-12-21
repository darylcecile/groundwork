// Shared shell for Groundwork Facts views. Primer functional tokens, system fonts, inline icons, no external resources.

export const escape = value => String(value ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;")
  .replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#39;");

export const plural = (count, word) => `${count} ${count === 1 ? word : `${word}s`}`;

export const short = sha => String(sha ?? "").slice(0, 7);

export function https(url) {
  return typeof url === "string" && /^https:\/\//i.test(url) && URL.canParse(url) ? new URL(url).href : null;
}

/** Human duration: "420 ms", "3.2 s", "2 min 5 s". Returns "" for missing or invalid values. */
export function duration(ms) {
  if (!Number.isFinite(ms) || ms < 0) return "";
  if (ms < 1000) return `${Math.round(ms)} ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(ms < 10_000 ? 1 : 0)} s`;
  const total = Math.round(ms / 1000);
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return seconds ? `${minutes} min ${seconds} s` : `${minutes} min`;
}

/** Map any Groundwork status to a semantic tone: ok, bad or open. */
export function tone(status) {
  if (status === "passed" || status === "verified") return "ok";
  if (status === "failed") return "bad";
  return "open";
}

// 16 × 16 strokes drawn for this report. Status shapes differ as well as colours.
const glyphs = {
  ok: '<circle cx="8" cy="8" r="6.25"/><path d="m5.4 8.2 1.8 1.8 3.4-3.8"/>',
  bad: '<circle cx="8" cy="8" r="6.25"/><path d="m5.9 5.9 4.2 4.2m0-4.2-4.2 4.2"/>',
  open: '<circle cx="8" cy="8" r="6.25" stroke-dasharray="2.45 2.45"/><circle cx="8" cy="8" r="1.4" class="fill"/>',
  check: '<rect x="1.75" y="2.75" width="12.5" height="10.5" rx="2"/><path d="m4.75 6.25 1.9 1.75-1.9 1.75M8.5 9.75h2.75"/>',
  review: '<path d="M1.6 8s2.3-4.3 6.4-4.3 6.4 4.3 6.4 4.3-2.3 4.3-6.4 4.3S1.6 8 1.6 8z"/><circle cx="8" cy="8" r="1.8"/>',
  file: '<path d="M3.75 1.75h5.5l3 3v9.5h-8.5z"/><path d="M9.25 1.75v3h3"/>',
  commit: '<circle cx="8" cy="8" r="2.6"/><path d="M1.25 8h4.15m5.2 0h4.15"/>',
  link: '<path d="M6.75 9.25a2.6 2.6 0 0 0 3.7 0l2.3-2.3a2.6 2.6 0 0 0-3.7-3.7l-.9.9"/><path d="M9.25 6.75a2.6 2.6 0 0 0-3.7 0l-2.3 2.3a2.6 2.6 0 0 0 3.7 3.7l.9-.9"/>',
  chevron: '<path d="m6 4 4 4-4 4"/>',
  arrow: '<path d="M2.5 8h10.5M9.5 4.5 13 8l-3.5 3.5"/>',
  mark: '<path d="M2 12.5h12M3.75 9.5h8.5M5.5 6.5h5M7.25 3.5h1.5"/>',
  // Bare marks for the solid verdict badge.
  "badge-ok": '<path d="m4.25 8.4 2.5 2.5 5-5.6"/>',
  "badge-bad": '<path d="m4.75 4.75 6.5 6.5m0-6.5-6.5 6.5"/>',
  "badge-open": '<path d="M4.5 8h7"/>',
};

/** Inline icon. A label makes it an image with that name; otherwise it is decorative. */
export function icon(name, label = "") {
  const role = label ? `role="img" aria-label="${escape(label)}"` : 'aria-hidden="true"';
  return `<svg class="ic ic-${name}" viewBox="0 0 16 16" ${role}>${glyphs[name]}</svg>`;
}

export const statusIcon = status => icon(tone(status), status);

/**
 * A full HTTPS link the reviewer can copy. GitHub sandboxes hosted reports: a followed link replaces the
 * report and a pop-up cannot open. A focused field selects its text, so Command+C or Ctrl+C copies it.
 */
function copyField(url, label) {
  return `<label class="copy"><input readonly value="${escape(url)}" aria-label="${escape(label)}. Copy with Command+C or Ctrl+C."
    onfocus="this.select()" onclick="this.select()"><span>Select the link, then press Command+C or Ctrl+C.</span></label>`;
}

/** A disclosure that shows a copyable HTTPS link under its name. */
export function linkDisclosure(name, url, label) {
  return `<details class="linked"><summary>${name}${icon("link")}</summary>${copyField(url, label)}</details>`;
}

const count = value => Number.isSafeInteger(value) && value > 0;

/** "+12 −3" from whichever line counts the host recorded; empty when it recorded none. */
export function churn(additions, deletions) {
  const parts = [];
  if (count(additions)) parts.push(`<span class="add">+${additions}</span>`);
  if (count(deletions)) parts.push(`<span class="del">−${deletions}</span>`);
  return parts.length ? `<span class="churn">${parts.join("")}</span>` : "";
}

// The marker before each kind of patch line. An unknown kind shows as context.
const DIFF_MARKS = { context: "", add: "+", delete: "-", note: "" };

const lineNumber = value => Number.isSafeInteger(value) ? value : "";

function diffLine(line) {
  const kind = Object.hasOwn(DIFF_MARKS, line.kind) ? line.kind : "context";
  return `<tr data-kind="${kind}"><td class="ln">${lineNumber(line.before)}</td><td class="ln">${lineNumber(line.after)}</td>`
    + `<td class="mk">${DIFF_MARKS[kind]}</td><td class="tx">${escape(line.text)}</td></tr>`;
}

const diffHunk = hunk => `<tbody><tr data-kind="hunk"><td class="ln" colspan="2"></td><td colspan="2">${escape(hunk.header)}</td></tr>`
  + `${hunk.lines.map(diffLine).join("")}</tbody>`;

function fileMeta(file) {
  const status = file.status === "modified" ? '<span class="sr">modified</span>'
    : file.status ? `<span class="fstatus ${escape(file.status)}">${escape(file.status)}</span>` : "";
  return `<span class="fmeta">${status}${churn(file.additions, file.deletions)}</span>`;
}

/** The whole row opens the file's complete patch. Long lines scroll sideways inside the focusable preview only. */
function diffRow(file) {
  const label = escape(`Diff of ${file.path}`);
  const table = `<table>${file.hunks.map(diffHunk).join("")}</table>`;
  return `<li><details class="fdiff"><summary><span class="path">${icon("chevron")}<code>${escape(file.path)}</code></span>${fileMeta(file)}</summary>`
    + `<div class="diff" role="region" aria-label="${label}" tabindex="0">${table}</div></details></li>`;
}

function fileRow(file) {
  if (Array.isArray(file.hunks) && file.hunks.length) return diffRow(file);
  const name = `${icon("file")}<code>${escape(file.path)}</code>`;
  const url = https(file.url);
  const path = url ? linkDisclosure(name, url, `Diff link for ${file.path}`) : `<span class="path">${name}</span>`;
  return `<li>${path}${fileMeta(file)}</li>`;
}

/** Changed files with their line counts. A row with a recorded patch opens it in place. Otherwise a pinned diff link stays copyable inside the GitHub sandbox. */
export const fileList = files => files.length ? `<ul class="filelist">${files.map(fileRow).join("")}</ul>` : "";

const styles = `
:root { color-scheme:light dark; --fg:#1f2328; --muted:#59636e; --subtle:#818b98; --bg:#ffffff; --bg-muted:#f6f8fa; --border:#d1d9e0; --border-muted:#d1d9e0b3;
  --accent:#0969da; --accent-bg:#ddf4ff; --success:#1a7f37; --success-bg:#dafbe1; --success-solid:#1f883d; --danger:#d1242f; --danger-bg:#ffebe9; --danger-solid:#cf222e;
  --attention:#9a6700; --attention-bg:#fff8c5; --attention-solid:#9a6700; --on-solid:#ffffff; --diff-add-num:#aceebb; --diff-del-num:#ffcecb; --diff-hunk-num:#b6e3ff;
  --sans:-apple-system,BlinkMacSystemFont,"Segoe UI","Noto Sans",Helvetica,Arial,sans-serif; --mono:ui-monospace,SFMono-Regular,"SF Mono",Menlo,Consolas,monospace }
@media (prefers-color-scheme:dark) { :root { --fg:#f0f6fc; --muted:#9198a1; --subtle:#656c76; --bg:#0d1117; --bg-muted:#151b23; --border:#3d444d; --border-muted:#3d444db3;
  --accent:#4493f8; --accent-bg:#388bfd1a; --success:#3fb950; --success-bg:#2ea04326; --success-solid:#238636; --danger:#f85149; --danger-bg:#f851491a; --danger-solid:#da3633;
  --attention:#d29922; --attention-bg:#bb800926; --attention-solid:#9e6a03; --diff-add-num:#3fb9504d; --diff-del-num:#f851494d; --diff-hunk-num:#0c2d6b } }
* { box-sizing:border-box }
html { -webkit-text-size-adjust:100% }
body { margin:0; background:var(--bg); color:var(--fg); font:14px/1.5 var(--sans); -webkit-font-smoothing:antialiased; overflow-wrap:anywhere }
main { max-width:960px; margin:0 auto; padding:20px 24px 40px }
h1,h2,h3,p,ul,ol,dl,dd,figure,pre { margin:0 }
ul,ol { padding:0; list-style:none }
h1 { font-size:22px; line-height:30px; font-weight:600; letter-spacing:-.012em; text-wrap:balance }
h2 { font-size:15px; line-height:22px; font-weight:600 }
h3 { font-size:14px; line-height:20px; font-weight:600 }
a { color:var(--accent); text-decoration:none } a:hover { text-decoration:underline; text-underline-offset:.2em }
:focus-visible { outline:2px solid var(--accent); outline-offset:2px; border-radius:4px }
code,pre,.mono { font-family:var(--mono); font-size:12px; line-height:18px }
code { padding:1px 5px; border-radius:6px; background:var(--bg-muted) }
pre { padding:8px 12px; border-radius:6px; background:var(--bg-muted); white-space:pre-wrap; overflow-x:auto } pre code { padding:0; background:none }
.muted { color:var(--muted) } small,.small { font-size:12px; line-height:18px }
.num { font-variant-numeric:tabular-nums }
.sr { position:absolute; width:1px; height:1px; overflow:hidden; clip-path:inset(50%); white-space:nowrap }
[data-tone=ok] { --tone:var(--success); --tone-bg:var(--success-bg); --tone-solid:var(--success-solid) }
[data-tone=bad] { --tone:var(--danger); --tone-bg:var(--danger-bg); --tone-solid:var(--danger-solid) }
[data-tone=open] { --tone:var(--attention); --tone-bg:var(--attention-bg); --tone-solid:var(--attention-solid) }
.ic { width:16px; height:16px; flex:none; fill:none; stroke:currentColor; stroke-width:1.5; stroke-linecap:round; stroke-linejoin:round; vertical-align:-3px }
.ic .fill { fill:currentColor; stroke:none }
.ic-ok { color:var(--success) } .ic-bad { color:var(--danger) } .ic-open { color:var(--attention) }
details > summary { cursor:pointer; list-style:none } details > summary::-webkit-details-marker { display:none }
.ic-chevron { color:var(--muted); transition:transform .15s ease } details[open] > summary .ic-chevron { transform:rotate(90deg) }
.masthead { display:grid; gap:6px }
.crumbs { display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:4px 16px; color:var(--muted); font-size:12px; line-height:18px }
.crumb { display:flex; align-items:center; gap:6px } .crumb .ic-mark { color:var(--fg) } .crumb b { color:var(--fg); font-weight:600 }
.crumb .sep { color:var(--border) }
.provenance { display:flex; flex-wrap:wrap; align-items:center; gap:4px 12px }
.provenance > span { display:inline-flex; align-items:center; gap:5px } .provenance code { padding:0; background:none; color:var(--fg) }
.dirty { padding:0 7px; border:1px solid var(--attention); border-radius:2em; color:var(--attention); font-weight:500 }
.lead { max-width:68ch; color:var(--muted); font-size:15px; line-height:23px }
section { margin-top:28px }
.fields { display:grid; grid-template-columns:max-content minmax(0,1fr); gap:3px 14px; font-size:12px; line-height:18px }
.fields dt { color:var(--muted) } .fields dd { min-width:0 } .fields dd code { overflow-wrap:anywhere }
.linked > summary { display:inline-flex; align-items:center; gap:6px; border-radius:4px }
.linked > summary .ic-link { color:var(--muted) } .linked > summary:hover .ic-link,.linked[open] > summary .ic-link { color:var(--accent) }
.copy { display:grid; gap:4px; margin:6px 0 2px; color:var(--muted); font-size:12px; line-height:18px }
.copy input { width:100%; min-width:0; padding:5px 8px; border:1px solid var(--border); border-radius:6px; background:var(--bg-muted); color:var(--fg); font:12px/18px var(--mono) }
.copy input:focus { outline:2px solid var(--accent); outline-offset:-1px; border-color:transparent }
.filelist > li { display:grid; grid-template-columns:minmax(0,1fr) auto; align-items:start; gap:4px 16px; padding:7px 0; border-top:1px solid var(--border-muted) }
.filelist > li:first-child { border-top:0 }
.filelist .path,.filelist .linked > summary { display:inline-flex; align-items:center; gap:8px; min-width:0 } .filelist .ic-file { color:var(--muted) }
.filelist code { padding:0; background:none; color:var(--fg); overflow-wrap:anywhere }
.fmeta { display:flex; align-items:center; gap:10px; padding-top:1px; white-space:nowrap; font-size:12px; line-height:18px }
.fstatus { color:var(--muted) } .fstatus.added { color:var(--success) } .fstatus.removed { color:var(--danger) }
.churn { display:inline-flex; gap:6px; font:12px/18px var(--mono); font-variant-numeric:tabular-nums } .add { color:var(--success) } .del { color:var(--danger) }
.fdiff { grid-column:1 / -1; min-width:0 }
.fdiff > summary { display:grid; grid-template-columns:minmax(0,1fr) auto; align-items:start; gap:4px 16px }
.fdiff > summary:hover code,.fdiff > summary:hover .ic-chevron { color:var(--accent) }
.diff { contain:inline-size; margin:8px 0 2px; overflow-x:auto; border:1px solid var(--border); border-radius:6px }
.diff:focus-visible { border-radius:6px }
.diff table { width:100%; border-collapse:collapse; font:12px/20px var(--mono) }
.diff td { padding:0; vertical-align:top; white-space:pre }
.diff .ln { width:1%; padding:0 8px; color:var(--muted); text-align:right; -webkit-user-select:none; user-select:none }
.diff .mk { width:1%; padding:0 6px 0 8px; -webkit-user-select:none; user-select:none } .diff .tx { padding-right:16px }
.diff [data-kind=add] td { background:var(--success-bg) } .diff [data-kind=add] .ln { background:var(--diff-add-num); color:var(--fg) }
.diff [data-kind=delete] td { background:var(--danger-bg) } .diff [data-kind=delete] .ln { background:var(--diff-del-num); color:var(--fg) }
.diff [data-kind=note] .tx { color:var(--muted) }
.diff [data-kind=hunk] td { padding:4px 16px 4px 8px; background:var(--accent-bg); color:var(--muted) } .diff [data-kind=hunk] .ln { padding:0; background:var(--diff-hunk-num) }
@media (max-width:600px) { main { padding:16px 16px 32px } .fields { grid-template-columns:minmax(0,1fr); gap:0 } .fields dd + dt { margin-top:6px } h1 { font-size:20px; line-height:27px } .lead { font-size:14px; line-height:21px } }
@media (prefers-reduced-motion:reduce) { * { transition:none !important; scroll-behavior:auto !important } }
`;

function provenance({ record, publication, headSha, baseSha }) {
  const committed = headSha || publication?.headSha;
  const head = committed || record?.run?.source?.revision;
  const dirty = record?.run?.source?.dirty;
  const sha = value => `<code title="${escape(value)}">${escape(short(value))}</code>`;
  const base = baseSha ? `${sha(baseSha)} → ` : "";
  const parts = [];
  if (base && dirty && !committed) parts.push(`<span>${icon("commit")}${base}working tree</span>`);
  else if (head) parts.push(`<span>${icon("commit")}${base}${sha(head)}</span>`);
  if (dirty && (committed || !base)) parts.push('<span class="dirty">Uncommitted changes</span>');
  if (record?.run?.id) parts.push(`<span>Run <code>${escape(record.run.id)}</code></span>`);
  return parts.length ? `<p class="provenance">${parts.join("")}</p>` : "";
}

/** Standalone document shell. `options` is the renderFacts options object; `kind` names the view. */
export function page(options, kind, content, css = "") {
  const title = options.title || options.brief?.title || "Verification facts";
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light dark">
<title>${escape(kind)} · ${escape(title)}</title><style>${styles}${css}</style></head>
<body><main><header class="masthead"><div class="crumbs"><p class="crumb">${icon("mark")}Groundwork<span class="sep">/</span><b>${escape(kind)}</b></p>${provenance(options)}</div>
<h1>${escape(title)}</h1></header>
${content}</main></body></html>\n`;
}
