import { isDeepStrictEqual } from "node:util";

function ensure(condition, message) {
  if (!condition) throw new Error(message);
}

const record = value => value !== null && typeof value === "object" && Object.getPrototypeOf(value) === Object.prototype;
const string = value => typeof value === "string" && value.length <= 4096 && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value);
const text = value => string(value) && value.trim().length > 0;
const id = value => text(value) && value.length <= 128 && !/[\r\n\t]/.test(value);
const list = value => Array.isArray(value) && value.length <= 200;
const texts = value => list(value) && value.every(text);
const oneOf = (...choices) => value => choices.includes(value);
const status = oneOf("passed", "failed", "inconclusive");
const path = value => text(value) && !/[\\:#?\r\n\t]/.test(value) && value.split("/").every(part => part && part !== "." && part !== "..");

function json(value, depth = 0) {
  if (depth > 10) return false;
  if (list(value)) return value.every(item => json(item, depth + 1));
  if (record(value)) {
    const keys = Object.keys(value);
    return list(keys) && keys.every(key => string(key) && json(value[key], depth + 1));
  }
  return value === null || typeof value === "boolean" || Number.isFinite(value) || string(value);
}

function timestamp(value) {
  if (!text(value) || !/^\d{4}-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(value)) return false;
  const date = value.slice(0, 10);
  return Number.isFinite(Date.parse(value)) && new Date(date).toISOString().startsWith(date);
}

// Only these fields can enter the public record. Drivers must supply public values.
function fields(item, name, required, optional = {}) {
  ensure(record(item) && Object.keys(item).every(key => Object.hasOwn(required, key) || Object.hasOwn(optional, key)),
    `Invalid Facts ${name} or unknown field.`);
  for (const [key, valid] of Object.entries(required)) ensure(valid(item[key]), `Invalid Facts ${name}.${key}.`);
  for (const [key, valid] of Object.entries(optional)) {
    if (Object.hasOwn(item, key)) ensure(valid(item[key]), `Invalid Facts ${name}.${key}.`);
  }
}

function entries(items, name, required, optional, unique) {
  ensure(list(items), `Facts ${name} must be an array of at most 200 items.`);
  const seen = new Set();
  for (const item of items) {
    fields(item, name, required, optional);
    if (!unique) continue;
    ensure(!seen.has(item[unique]), `Duplicate Facts ${name}.${unique}.`);
    seen.add(item[unique]);
  }
}

function bounded(value) {
  const data = JSON.stringify(value);
  ensure(Buffer.byteLength(data) <= 256 * 1024, "Facts must fit in 256 KiB of JSON.");
  return data;
}

function validateEvents(events) {
  entries(events, "events", { at: timestamp, kind: oneOf("decision", "correction", "review", "revert", "retry", "approval", "exception", "blocker"),
    summary: text }, { by: oneOf("human", "agent", "driver"), requirement: id });
}

export function validateMilestones(events) {
  validateEvents(events);
  return JSON.parse(bounded(events));
}

const details = value => record(value) && list(Object.keys(value)) && Object.entries(value).every(([key, item]) => text(key) && string(item));

export function validateFacts(value, evidence) {
  fields(value, "input", {}, { cases: list, steps: list, mutations: list, events: list, signals: list, conditions: list });
  if (value.cases) entries(value.cases, "cases", { id, label: text, input: json, expected: json }, { actual: json, covers: texts }, "id");
  if (value.steps) entries(value.steps, "steps", { id, action: text, expected: text, actual: text, status },
    { durationMs: n => Number.isFinite(n) && n >= 0, screenshot: path, request: text, response: text, errors: texts, accessibility: texts }, "id");
  if (value.mutations) {
    entries(value.mutations, "mutations", { id, title: text, path, results: list }, { missingCase: text, equivalent: v => typeof v === "boolean" }, "id");
    for (const mutation of value.mutations) {
      entries(mutation.results, "results", { test: text, status: oneOf("detected", "missed", "uncovered", "error", "not-run") },
        { evidence: path, diagnostic: value => text(value) && value.length <= 512 }, "test");
      for (const result of mutation.results) {
        ensure(result.diagnostic === undefined || result.status === "detected", "Only a detected mutation can have a Facts diagnostic.");
      }
    }
  }
  if (value.events) validateEvents(value.events);
  if (value.signals) entries(value.signals, "signals", {
    kind: oneOf("api", "dependency", "permission", "data", "accessibility", "reliability", "cross-pr", "release", "integrity"),
    subject: text, summary: text, status }, { before: text, after: text, details });
  if (value.conditions) entries(value.conditions, "conditions", { metric: text }, { checks: texts, requirements: texts, cases: texts });

  const result = JSON.parse(bounded(value));
  if (!evidence) return result;
  for (const step of result.steps || []) if (step.screenshot) step.screenshot = evidence(step.screenshot, "screenshot");
  for (const mutation of result.mutations || []) {
    for (const test of mutation.results) if (test.evidence) test.evidence = evidence(test.evidence, "mutation");
  }
  bounded(result);
  return result;
}

export function caseStatus(item) {
  if (!Object.hasOwn(item, "actual")) return "inconclusive";
  return isDeepStrictEqual(item.actual, item.expected) ? "passed" : "failed";
}

export function factAssertions(facts) {
  return [
    ...(facts?.cases || []).map(item => ({ type: "case", item, status: caseStatus(item) })),
    ...(facts?.steps || []).map(item => ({ type: "step", item, status: item.status })),
  ];
}

export function matchesAssertion(before, after) {
  if (before.type !== after.type || before.item.id !== after.item.id || after.status !== "passed") return false;
  if (!isDeepStrictEqual(before.item.expected, after.item.expected)) return false;
  if (before.type === "case") return isDeepStrictEqual(before.item.input, after.item.input) &&
    isDeepStrictEqual(before.item.covers ?? [], after.item.covers ?? []);
  return before.item.action === after.item.action && before.item.request === after.item.request;
}
