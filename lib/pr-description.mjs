import { createHash } from "node:crypto";

const start = "<!-- groundwork-description:start -->";
const end = "<!-- groundwork-description:end -->";
const receiptPattern = /\n<!-- groundwork-description-receipt:v1 (.+) -->/g;
const requestDigest = request => createHash("sha256").update(JSON.stringify([request.title || "", request.body || ""])).digest("hex");

function section(body) {
  const first = body.indexOf(start);
  const last = body.indexOf(end);
  if (first < 0 && last < 0) return null;
  if (first < 0 || last < first || body.indexOf(start, first + start.length) >= 0 || body.indexOf(end, last + end.length) >= 0) {
    throw new Error("The PR contains an incomplete or repeated Groundwork description section.");
  }
  return { first, last: last + end.length };
}

/** Mark generated text on initial PR creation. This function performs no I/O. */
export function createDescription(body) {
  const newline = body.endsWith("\n") ? "" : "\n";
  return `${start}\n${body}${newline}${end}`;
}

/** Replace only our section; preserve every byte outside it and the existing title. */
export function updateDescription(request, generated, { expectedRequest, runId, headSha }) {
  const original = request.body || "";
  const owned = section(original);
  const block = createDescription(generated);
  let body;
  if (owned) body = original.slice(0, owned.first) + block + original.slice(owned.last);
  else body = original + (original ? "\n\n" : "") + block;
  const receipt = { runId, headSha, expected: requestDigest(expectedRequest), generated: requestDigest({ title: request.title, body }) };
  const metadata = `\n<!-- groundwork-description-receipt:v1 ${JSON.stringify(receipt).replaceAll("<", "\\u003c")} -->`;
  const position = body.indexOf(start) + start.length;
  return body.slice(0, position) + metadata + body.slice(position);
}

/** An event retry may accept only the exact full request previously generated for that run/head. */
export function matchesDescriptionRequest(request, expectedRequest, { runId, headSha }) {
  if ((request.title || "") === (expectedRequest.title || "") && (request.body || "") === (expectedRequest.body || "")) return true;
  if ((request.title || "") !== (expectedRequest.title || "")) return false;
  const body = request.body || "";
  try {
    const owned = section(body);
    if (!owned) return false;
    const matches = [...body.slice(owned.first, owned.last).matchAll(receiptPattern)];
    if (matches.length !== 1) return false;
    const [match] = matches;
    const receipt = JSON.parse(match[1]);
    const position = owned.first + match.index;
    const generated = body.slice(0, position) + body.slice(position + match[0].length);
    return receipt.runId === runId && receipt.headSha === headSha && receipt.expected === requestDigest(expectedRequest) &&
      receipt.generated === requestDigest({ title: request.title, body: generated });
  } catch { return false; }
}
