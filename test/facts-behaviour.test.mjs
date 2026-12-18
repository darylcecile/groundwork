import { expect, test } from "bun:test";
import { renderBehaviour, renderWalkthrough } from "../lib/facts-behaviour.mjs";

const text = html => html.replace(/<[^>]+>/g, "").replaceAll("&quot;", '"');
const rowsOf = html => html.split('<details class="case"').slice(1);
const chip = (html, value) => html.match(new RegExp(`value="${value}"([^>]*)><span>[^<]+</span><b class="num">(\\d+)</b>`)).slice(1);

const row = (id, extra) => ({ check: "discount", trial: 1, id, label: id, input: { subtotal: 55, code: "SAVE5" }, ...extra });

test("behaviour keeps observed JSON values and puts each missing result's reason in its own column", () => {
  const cases = [
    row("threshold", { expected: 50, before: 45, after: 50, changed: true, status: "passed", kind: "fixed" }),
    row("empty", { expected: 0, before: null, after: null, changed: false, status: "failed", kind: "unexpected" }),
    row("flag", { expected: false, before: false, after: false, changed: false, status: "passed", kind: "preserved" }),
    row("new", { expected: "", after: "", changed: null, status: "passed", kind: "untested", reason: "No baseline result was recorded." }),
    row("removed", { expected: 3, before: 3, changed: null, status: "inconclusive", kind: "untested", reason: "No candidate result was recorded." }),
  ];
  const html = renderBehaviour({ title: "Apply the discount once", evidence: { cases } });
  const [fixed, wrong, preserved, added, removed] = rowsOf(html).map(text);

  expect(rowsOf(html)).toHaveLength(5);
  expect(fixed).toContain("Expected: 50Before: 45After: 50Fixed");
  expect(rowsOf(html)[0]).toContain('data-tone="bad">45</code>');
  expect(rowsOf(html)[0]).toContain('data-tone="ok">50</code>');
  expect(wrong).toContain("Before: nullAfter: nullStill wrong");
  expect(preserved).toContain("Expected: falseBefore: falseAfter: falsePreserved");
  expect(added).toContain('Before: No baseline result was recorded.After: ""Not compared');
  expect(removed).toContain("Before: 3After: No candidate result was recorded.Not compared");
  expect(removed).not.toContain("After: 3");
  expect(chip(html, "all")).toEqual([" checked", "5"]);
  expect(chip(html, "changed")).toEqual(["", "1"]);
  expect(chip(html, "untested")).toEqual(["", "2"]);
  expect(html).toContain('<details class="case" data-group="changed" data-kind="fixed">');
  expect(html).not.toMatch(/<script|\son\w+=|(?:src|href)="https?:/);
});

test("a run without baseline results says so once and drops the before column", () => {
  const cases = [row("a", { expected: 1, after: 1, changed: null, status: "passed", kind: "untested", reason: "No baseline result was recorded." }),
    row("b", { expected: 1, after: 2, changed: null, status: "failed", kind: "unexpected", reason: "No baseline result was recorded." })];
  const html = renderBehaviour({ title: "Count", evidence: { cases } });

  expect(html.match(/no baseline results/g)).toHaveLength(1);
  expect(html).not.toContain('data-col="before"');
  expect(html).not.toContain("No baseline result was recorded.");
  expect(chip(html, "changed")).toEqual([" disabled", "0"]);
  expect(text(rowsOf(html)[1])).toContain("Actual: 2Wrong");
});

test("object results list changed fields first and long arrays show a count", () => {
  const quote = (delivery, total) => ({ goods: 5000, delivery, total, currency: "GBP" });
  const cases = [
    row("quote", { expected: quote(0, 5000), before: quote(495, 5495), after: quote(0, 5000), status: "passed", kind: "fixed" }),
    row("list", { expected: ["d01", "d02", "d03", "d04", "d05"], before: ["d01", "d02", "d03", "d04", "d05"], after: ["d01", "d02", "d03", "d04", "d05"], status: "passed", kind: "preserved" }),
  ];
  const [quoteRow, listRow] = rowsOf(renderBehaviour({ title: "Quote", evidence: { cases } }));

  expect(text(quoteRow)).toContain("Before: delivery495total5495goods5000+1 more field");
  expect(quoteRow).toContain('<span class="k">goods</span><code class="val">5000</code>');
  expect(text(quoteRow)).toContain('"currency": "GBP"');
  expect(text(listRow)).toContain('Expected: 5 items"d01", "d02", "d03", "d04", "d05"');
});

test("untimed steps show a status word instead of a bar and labels drop the shared lead", () => {
  const step = (action, status) => ({ action, status });
  const steps = ["Get a quote: £50.", "Get a quote: £60."].map(action => ({ before: step(action, "failed"), after: step(action, "passed") }));
  const html = renderWalkthrough({ title: "Quote", evidence: { journeys: [{ check: "checkout", steps }] } });
  const strip = html.split('<ol class="strip">')[1].split("</ol>")[0];

  expect(strip).not.toContain('class="track"');
  expect(text(strip)).toContain("Step 1 of 2: Get a quote: £50.failedpassed");
  expect(strip).toContain('</span>£60.</span>');
});

test("the walkthrough keeps step order, opens the first changed step and shows only verified screenshots", () => {
  const step = (id, action, status, durationMs, extra = {}) => ({ id, action, expected: `${action} works`, actual: `${action} ran`, status, durationMs, ...extra });
  const steps = [
    { id: "open", before: step("open", "Open the cart", "passed", 120), after: step("open", "Open the cart", "passed", 110) },
    { id: "apply", before: step("apply", "Apply SAVE5", "failed", 900, { actual: "Total shows £45.00", errors: ["Total mismatch"], screenshot: "checkout/baseline/apply.png" }),
      after: step("apply", "Apply SAVE5", "passed", 640, { actual: "Total shows £50.00", screenshot: "checkout/apply.png", request: "POST /cart/discount", response: '200 {"total":50}', accessibility: ["Total has a label"] }) },
    { id: "receipt", after: step("receipt", "Show the receipt", "passed", 80), reason: "No matching step was recorded." },
  ];
  const images = new Map([["checkout/apply.png", "data:image/png;base64,iVBORw0KGgo="]]);
  const html = renderWalkthrough({ title: "Apply the discount once", evidence: { journeys: [{ check: "checkout", trial: 1, steps }] }, images });
  const strip = html.split('<ol class="strip">')[1].split("</ol>")[0].split("<li>").slice(1);
  const panels = html.split('<li class="panel">').slice(1).map(text);

  expect(strip.map(item => text(item).match(/of 3: (.+?)Before/)[1])).toEqual(["Open the cart", "Apply SAVE5", "Show the receipt"]);
  expect(strip.findIndex(item => item.includes('name="journey-1" checked'))).toBe(1);
  expect(text(strip[1])).toContain("Before: failed, 900 ms. After: passed, 640 ms.");
  expect(panels[1]).toContain("BothApply SAVE5 works");
  expect(panels[1]).toContain("Total shows £45.00");
  expect(panels[1]).toContain("Total shows £50.00");
  expect(panels[1]).toContain("Not in this report: checkout/baseline/apply.png");
  expect(panels[1]).toContain("Total mismatch");
  expect(panels[1]).toContain('200 {"total":50}');
  expect(panels[2]).toContain("Before: No matching step was recorded.");
  expect(html.match(/<img /g)).toHaveLength(1);
  expect(html).toContain('src="data:image/png;base64,iVBORw0KGgo="');
  expect(html).toContain(".journey:has(.strip > li:nth-child(3) :checked) .panels > li:nth-child(3)");
  expect(text(html)).toContain("1 failed before");
  expect(html).not.toMatch(/<script|\son\w+=|(?:src|href)="https?:/);
});
