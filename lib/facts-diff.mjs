import { spawnSync } from "node:child_process";
import { safePath } from "./model.mjs";
import { changedFiles, git } from "./runner.mjs";

const maxChanges = 40;
const maxBytes = 8 * 1024;
const maxLines = 80;
const analysisBytes = 64 * 1024;
const analysisLines = 1500;

function integrityPath(path) {
  return /^\.groundwork\/scripts\//.test(path) ||
    /(^|[\/._-])(tests?|specs?|__tests__|checks?|snap|__snapshots__|verify|invariants?|plans?|config|workflows|e2e)([\/._-]|$)/i.test(path) ||
    /(^|\/)(package(-lock)?\.json|requirements[^/]*\.txt|pyproject\.toml|Cargo\.toml|go\.mod|composer\.json)$/i.test(path) ||
    /(^|[\/._-])(schemas?|migrations?|openapi|swagger|graphqls?|gql|proto|sql|prisma|permissions?|roles?|policies|rbac|acl|flags?)([\/._-]|$)/i.test(path);
}

function parseHunk(header, rows, position) {
  const match = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@(?: .*)?$/.exec(header);
  if (!match) return;
  const oldCount = Number(match[2] ?? 1);
  const newCount = Number(match[4] ?? 1);
  // A zero-length range names the line immediately before the insertion or deletion.
  let before = Number(match[1]) + (oldCount === 0 ? 1 : 0);
  let after = Number(match[3]) + (newCount === 0 ? 1 : 0);
  if (before < position.before || before - position.before !== after - position.after) return;
  const endBefore = before + oldCount;
  const endAfter = after + newCount;
  if (!Number.isSafeInteger(endBefore) || !Number.isSafeInteger(endAfter)) return;
  const lines = [];
  for (const row of rows) {
    if (row === "\\ No newline at end of file") {
      const previous = lines.at(-1);
      if (!previous || previous.kind === "note") return;
      if ((previous.before !== null && before !== endBefore) || (previous.after !== null && after !== endAfter)) return;
      lines.push({ kind: "note", before: null, after: null, text: row.slice(2) });
      continue;
    }
    const kind = { " ": "context", "+": "add", "-": "delete" }[row[0]];
    if (!kind) return;
    const line = { kind, before: null, after: null, text: row.slice(1) };
    if (kind !== "add") line.before = before++;
    if (kind !== "delete") line.after = after++;
    lines.push(line);
  }
  if (before !== endBefore || after !== endAfter || !lines.some(line => line.kind === "add" || line.kind === "delete")) return;
  position.before = before;
  position.after = after;
  return { header, lines };
}

function parseHunks(rows) {
  const hunks = [];
  const position = { before: 1, after: 1 };
  for (let start = 0; start < rows.length;) {
    let end = start + 1;
    while (end < rows.length && !rows[end].startsWith("@@ ")) end++;
    const hunk = parseHunk(rows[start], rows.slice(start + 1, end), position);
    if (!hunk) return;
    if (end < rows.length && hunk.lines.some(line => line.kind === "note")) return;
    hunks.push(hunk);
    start = end;
  }
  return hunks;
}

/** Validate complete patches once. Analysis has its own budget and never expands the inline diff. */
export function diffPreviews() {
  let bytesLeft = 64 * 1024;
  let linesLeft = 500;
  let analysisLeft = 512 * 1024;
  return ({ patch, additions, deletions }, path) => {
    if (typeof patch !== "string" || patch.length > analysisBytes || !patch.startsWith("@@ ")) return;
    const bytes = Buffer.byteLength(patch);
    const analyse = bytes <= analysisBytes && bytes <= analysisLeft && integrityPath(path);
    const preview = bytes <= maxBytes && bytes <= bytesLeft;
    if ((!preview && !analyse) || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\ufffd]/.test(patch)) return;
    const rows = patch.split(/\r?\n/);
    if (rows.at(-1) === "") rows.pop();
    if (rows.length > analysisLines) return;
    const added = rows.filter(row => row.startsWith("+")).length;
    const deleted = rows.filter(row => row.startsWith("-")).length;
    if ((additions !== undefined && additions !== added) || (deletions !== undefined && deletions !== deleted)) return;
    const inline = preview && rows.length <= maxLines && rows.length <= linesLeft && added + deleted <= maxChanges;
    if (!inline && !analyse) return;
    const hunks = parseHunks(rows);
    if (!hunks) return;
    if (!inline) {
      analysisLeft -= bytes;
      return { integrityPatch: patch };
    }
    bytesLeft -= bytes;
    linesLeft -= rows.length;
    return { hunks };
  };
}

const diffArgs = ["--literal-pathspecs", "-c", "core.quotePath=false", "diff", "--relative", "--no-renames", "--no-textconv", "--no-ext-diff", "--submodule=short"];

function localPatches(root, revisions, paths, tracked) {
  // Select only tracked text changes. Bound the output even for a single very long line.
  const analysis = [];
  const previews = [];
  for (const path of paths) {
    const file = tracked.get(path);
    const changes = file?.additions + file?.deletions;
    if (!(changes > 0 && changes <= analysisLines) || !safePath(path) || /[\x00-\x1f"\ufffd]/.test(path)) continue;
    if (integrityPath(path)) analysis.push(path);
    else if (changes <= maxChanges) previews.push(path);
  }
  const candidates = [...analysis, ...previews].slice(0, 32);
  for (let start = 0; start < candidates.length; start += 8) readBatch(candidates.slice(start, start + 8));

  function readBatch(batch) {
    const args = [...diffArgs, "--no-color", "--src-prefix=a/", "--dst-prefix=b/", "--unified=3", ...revisions, "--", ...batch];
    const result = spawnSync("git", args, { cwd: root, maxBuffer: 128 * 1024 });
    if (result.error?.code === "ENOBUFS" && batch.length > 1) {
      const middle = Math.floor(batch.length / 2);
      readBatch(batch.slice(0, middle));
      readBatch(batch.slice(middle));
      return;
    }
    if (result.error || result.status !== 0) return;
    const headers = new Map(batch.map(path => [`diff --git a/${path} b/${path}`, tracked.get(path)]));
    for (const section of result.stdout.toString().split(/\n(?=diff --git )/)) {
      const file = headers.get(section.slice(0, section.indexOf("\n")));
      const offset = section.indexOf("\n@@ ");
      if (file && offset >= 0) file.patch = section.slice(offset + 1);
    }
  }
}

export function localFiles(root, baseSha, projectPath, headSha) {
  const paths = changedFiles(root, baseSha);
  const revisions = headSha ? [baseSha, headSha] : [baseSha];
  const diff = git(root, [...diffArgs, "--raw", "--numstat", "-z", ...revisions, "--", "."]).toString().split("\0");
  const tracked = new Map();
  // Git emits raw header/path pairs, then one numstat entry per path. Binary counts are dashes.
  for (let index = 0; index < diff.length; index++) {
    const entry = diff[index];
    if (entry.startsWith(":")) {
      const status = { A: "added", D: "removed" }[entry.at(-1)] || "modified";
      tracked.set(diff[++index], { status });
      continue;
    }
    const counts = /^(\d+)\t(\d+)\t(.+)$/s.exec(entry);
    if (!counts) continue;
    const [, additions, deletions, path] = counts;
    const file = tracked.get(path);
    file.additions = Number(additions);
    file.deletions = Number(deletions);
  }
  localPatches(root, revisions, paths, tracked);
  return paths.map(path => ({ filename: [projectPath, path].filter(Boolean).join("/"), ...(tracked.get(path) || { status: "added" }) }));
}
