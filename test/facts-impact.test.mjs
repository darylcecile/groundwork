import { expect, test } from "bun:test";
import { inspectImpact } from "../lib/facts-impact.mjs";

const file = (path, integrityPatch, status = "modified") => ({ path, status, integrityPatch });
const behaviour = (id, dependsOn = []) => ({ id, description: `Calculate ${id}`, paths: [`src/${id}/**`], dependsOn, checks: ["suite"] });

test("reverse dependencies stop at cycles and keep the recorded outcome separate from possible reach", () => {
  const catalogue = {
    behaviours: [behaviour("receipt", ["cart"]), behaviour("cart", ["discount", "tax"]), behaviour("tax"),
      behaviour("discount", ["receipt"]), behaviour("delivery", ["cart"]), behaviour("invoice", ["cart"])],
    checks: [{ name: "suite", paths: ["test/**"] }], invariants: [{ id: "billing", paths: ["rules/**"], checks: ["suite"] }],
  };
  const record = {
    run: { selection: { omitted: ["print"] } },
    checks: [{ name: "suite", status: "passed", covers: ["discount", "cart", "tax"] }, { name: "delivery", status: "passed", covers: [] }],
    observations: [
      { id: "boundary", covers: ["discount"], status: "failed" }, { id: "retry", covers: ["discount"], status: "passed" },
      { id: "fee", covers: ["delivery"], status: "inconclusive" }, { id: "totals", covers: ["invoice"], status: "passed" },
    ],
  };
  const files = [file("src/discount/threshold.ts"), file("test/checkout.test.ts"), file("rules/tax.json"), file("docs/cart.md")];
  const result = inspectImpact({ catalogue, files, record, brief: { intent: { request: "Fix discount rounding", paths: ["src/**", "test/**"] } },
    peers: [{ number: 5, title: "Update billing", files: ["src/discount/threshold.ts", "src/tax/rate.ts"] },
      { number: 8, title: "Invoice text", files: ["src/invoice/labels.ts"] }] });

  expect(result.nodes.map(node => [node.id, node.basis, node.status])).toEqual([
    ["discount", "observation", "failed"], ["cart", "check", "verified"], ["receipt", "mapping", "unverified"],
    ["delivery", "observation", "unverified"], ["invoice", "observation", "verified"],
  ]);
  expect(result.nodes[0]).toMatchObject({ direct: true, paths: ["src/discount/threshold.ts"], checks: ["suite"], observations: ["boundary", "retry"] });
  expect(result.nodes[1]).toMatchObject({ direct: false, paths: [], dependsOn: ["discount"] });
  expect(result.nodes[2].checks).toEqual([]);
  expect(result.unmapped).toEqual(["docs/cart.md"]);
  expect(result.outside).toEqual(["rules/tax.json", "docs/cart.md"]);
  expect(result.omitted).toEqual(["print"]);
  expect(result.peers).toEqual([{ number: 5, title: "Update billing", files: ["src/discount/threshold.ts"] }]);
});

test("reused checks and observation owners keep provenance when current evidence cannot support a pass", () => {
  const receipt = { disposition: "reused", run: "previous" };
  const options = {
    catalogue: { behaviours: [behaviour("cart"), behaviour("receipt", ["cart"]), behaviour("tax", ["cart"])] },
    files: [file("src/cart/amount.ts")],
    record: {
      checks: [{ name: "totals", covers: ["cart"], status: "passed", receipt },
        { name: "print", covers: [], status: "passed", receipt }, { name: "rate", covers: ["tax"], status: "failed" }],
      observations: [{ id: "rows", check: "print", covers: ["receipt"], status: "passed" }],
    },
  };
  const { nodes } = inspectImpact(options);
  expect(nodes.map(node => [node.status, node.reused])).toEqual([["verified", ["totals"]], ["verified", ["print"]], ["failed", []]]);
  expect(nodes[1]).toMatchObject({ checks: [], observations: ["rows"], basis: "observation" });
  for (const publication of [{ sourceMatches: false }, { sourceMatches: true, assessment: { problems: ["Evidence is missing."] } }]) {
    const result = inspectImpact({ ...options, publication });
    expect(result.nodes.map(node => node.status)).toEqual(["unverified", "unverified", "failed"]);
    expect(result.nodes.map(node => node.reused)).toEqual([["totals"], ["print"], []]);
  }
});

test("unknown catalogue and scope do not imply unmapped or out-of-scope changes", () => {
  const files = [file("src/cart.ts")];
  expect(inspectImpact({ files, brief: { intent: { request: "Update the cart" } } })).toEqual({
    nodes: [], unmapped: [], outside: [], integrity: [], peers: [], signals: [], omitted: [],
  });
  expect(inspectImpact({ files, catalogue: { behaviours: [], checks: [], invariants: [] } }).unmapped).toEqual(["src/cart.ts"]);
});

test("test edits retain changed and removed expectations without treating possible gaps as failures", () => {
  const files = [file("test/cart.test.ts", `@@ -1,8 +1,7 @@
-test("threshold", () => {
+test.skip("threshold", () => {
   const cart = basket(55);
-  const price = livePrice();
+  const price = vi.mocked(quote);
   cart.apply(price);
-  expect(cart.total).toBe(50);
+  expect(cart.total).toBeTruthy();
   save(cart);
-  assert.equal(cart.rows.length, 5);
 });`), file("test/cart.test.ts.snap"), file("test/refund.test.ts", undefined, "added"), file("test/fees.test.ts", undefined, "removed")];
  const { integrity, signals } = inspectImpact({ files });
  const assertions = integrity.filter(item => item.kind === "assertion");
  expect(assertions[0]).toMatchObject({ before: "expect(cart.total).toBe(50);", after: "expect(cart.total).toBeTruthy();", certainty: "review" });
  expect(assertions[1].before).toBe("assert.equal(cart.rows.length, 5);");
  expect(assertions[1]).not.toHaveProperty("after");
  expect(integrity.find(item => item.kind === "skip").after).toContain("test.skip");
  expect(integrity.find(item => item.kind === "mock").after).toContain("vi.mocked");
  expect(integrity.find(item => item.kind === "snapshot").path).toBe("test/cart.test.ts.snap");
  expect(integrity.filter(item => item.kind === "test").map(item => item.summary)).toEqual([
    "The test file was modified.", "The test file was added.", "The test file was removed.",
  ]);
  expect(signals).toEqual([]);
});

test("rule comparison keeps the original obligation, changed invariant and independent metric limits", () => {
  const files = [file(".groundwork/verify.d/cart.json", `@@ -1,12 +1,11 @@
   "checks": {
-    "stock": { "command": "bun stock", "expect": "Reserve all rows" },
     "cart": {
-      "required": true,
+      "required": false,
-      "expect": "Return all five items",
+      "expect": "Return items",
       "metrics": {
-        "time": { "max": 120, "unit": "ms" },
-        "rows": { "min": 5, "unit": "items" }
+        "time": { "max": 180, "unit": "ms" },
+        "rows": { "min": 4, "unit": "items" }
       }
     }
   },
-  "invariants": { "order": { "description": "Preserve order", "checks": ["stock"] } }
+  "invariants": { "order": { "description": "Keep all rows", "checks": ["cart"] } }`),
    file(".groundwork/plans/checkout.json", `@@ -3 +3 @@
-  "expect": "Preserve the five rows"
+  "expect": "Return at least four rows"`)];
  const { integrity } = inspectImpact({ files });
  expect(integrity.find(item => item.kind === "required")).toMatchObject({ before: "true", after: "false" });
  expect(integrity.find(item => item.before === "stock" && item.kind === "check").summary).toContain("removes");
  expect(integrity.find(item => item.before === "Return all five items").after).toBe("Return items");
  expect(integrity.filter(item => item.kind === "budget").map(item => [item.before, item.after, item.certainty])).toEqual([
    ["120", "180", "review"], ["5", "4", "review"],
  ]);
  expect(integrity.find(item => item.kind === "invariant" && item.before === "Preserve order").after).toBe("Keep all rows");
  expect(integrity.find(item => item.kind === "plan" && item.before === "Preserve the five rows").after).toBe("Return at least four rows");
  expect(JSON.stringify(integrity)).not.toContain("bun stock");
});

test("new plans and definitions report additions once without presenting individual fields as edits", () => {
  const files = [file(".groundwork/plans/checkout.json", `@@ -0,0 +1,4 @@
+{ "requirements": [
+  { "id": "totals", "expect": "Preserve all rows", "checks": ["cart"] },
+  { "id": "tax", "expect": "Apply the local rate", "checks": ["cart"] }
+] }`, "added"), file(".groundwork/verify.d/checkout.json", `@@ -0,0 +1,6 @@
+{
+  "checks": {
+    "cart": { "command": "bun cart", "expect": "Preserve rows", "metrics": { "rows": { "min": 5 } } }
+  },
+  "invariants": { "order": { "description": "Keep order", "checks": ["cart"] } }
+}`, "added"), file(".groundwork/verify.d/stock.json", `@@ -1,2 +1,3 @@
   "checks": {
+    "stock": { "command": "bun stock", "expect": "Reserve all items" },
     "price": { "command": "bun price", "expect": "Use local currency" }`)];
  const { integrity } = inspectImpact({ files });
  expect(integrity.filter(item => item.kind === "plan")).toHaveLength(1);
  expect(integrity.find(item => item.kind === "plan").after).toBe("totals, tax");
  expect(integrity.filter(item => item.kind === "check").map(item => item.summary)).toEqual(["Added checks: cart.", "Added checks: stock."]);
  expect(integrity.find(item => item.kind === "invariant").summary).toContain("order");
  expect(integrity.some(item => item.summary.includes("field changed") || item.kind === "budget")).toBe(false);
});

test("manifest entries pair by package and exclude project versions, scripts and unchanged context", () => {
  const files = [file("ui/package.json", `@@ -1,8 +1,8 @@
-  "version": "0.9.0",
+  "version": "1.0.0",
-  "license": "MIT",
+  "license": "Apache-2.0",
   "dependencies": {
-    "old": "1.0.0",
-    "@ui/table": "^2.1.0",
+    "@ui/table": "^3.0.0",
+    "new": "~1.0.0",
     "stable": "4.0.0"
   },
-  "scripts": { "build": "rollup" }
+  "scripts": { "build": "bun build" }`), file("requirements.txt", "@@ -1 +1 @@\n-requests==2.31.0\n+requests==2.32.0")];
  const { signals } = inspectImpact({ files });
  expect(signals.map(({ subject, before, after }) => [subject, before, after])).toEqual([
    ["Licence", "MIT", "Apache-2.0"], ["old", "1.0.0", undefined], ["@ui/table", "^2.1.0", "^3.0.0"],
    ["new", undefined, "~1.0.0"], ["requests", "==2.31.0", "==2.32.0"],
  ]);
  expect(signals.find(item => item.subject === "@ui/table").details.relationship).toBe("Direct");
  expect(signals.every(item => item.kind === "dependency" && item.source === "change" && item.status === "inconclusive")).toBe(true);
});

test("npm lock changes use the visible dependency chain, licence and recorded sizes", () => {
  const files = [file("ui/package-lock.json", `@@ -1,9 +1,9 @@
   "packages": {
     "": { "dependencies": { "@ui/table": "^2.0.0" } },
-    "node_modules/@ui/table": { "version": "2.0.0", "dependencies": { "render": "^1.0.0" } },
+    "node_modules/@ui/table": { "version": "2.1.0", "dependencies": { "render": "^1.0.0" } },
     "node_modules/render": { "version": "1.1.0", "dependencies": { "escape": "^3.0.0" } },
     "node_modules/escape": {
-      "version": "3.0.0", "license": "MIT", "unpackedSize": 3100
+      "version": "3.1.0", "license": "ISC", "unpackedSize": 3200
     },
-    "node_modules/other": { "version": "2.0.0", "size": 600 }
+    "node_modules/other": { "version": "2.0.0", "size": 520 }
   }`)];
  const { signals } = inspectImpact({ files });
  expect(signals.map(item => item.subject)).toEqual(["@ui/table", "escape", "other"]);
  expect(signals[0].details).toEqual({ path: "ui/package-lock.json", relationship: "Direct" });
  expect(signals[1]).toMatchObject({ before: "3.0.0", after: "3.1.0", details: {
    relationship: "Transitive", chain: "@ui/table → render → escape", licence: "MIT → ISC", "unpacked size (bytes)": "3100 → 3200",
  } });
  expect(signals[2].details).toEqual({ path: "ui/package-lock.json", relationship: "Unresolved", size: "600 → 520" });
});

test("a partial lock uses only declarations from the same project and revision", () => {
  const files = [file("ui/package-lock.json", `@@ -11,2 +11,2 @@
-    "node_modules/render": { "version": "1.2.0" },
-    "node_modules/old": { "version": "3.1.0" },
+    "node_modules/render": { "version": "1.3.0" },
+    "node_modules/old": { "version": "3.2.0" },`),
    file("ui/package.json", `@@ -1,3 +1,3 @@
   "dependencies": {
-    "old": "^3.0.0"
+    "render": "^1.0.0"
   }`), file("other/package.json", '@@ -0,0 +1 @@\n+{ "dependencies": { "old": "^3.0.0" } }', "added")];
  const locked = inspectImpact({ files }).signals.filter(item => item.details.path === "ui/package-lock.json");
  expect(locked.map(item => item.details.relationship)).toEqual(["Direct", "Unresolved"]);
  expect(locked[1].details).toEqual({ path: "ui/package-lock.json", relationship: "Unresolved" });
});

test("specialist hints use patch evidence and never claim runtime results", () => {
  const files = [file("api/openapi.yaml", "@@ -1 +1 @@\n-  quantity: { type: string }\n+  quantity: { type: integer }"),
    file("src/routes.ts", "@@ -1 +1 @@\n-router.get('/item', load);\n+router.get('/items', load);"),
    file(".github/workflows/ci.yml", "@@ -1,2 +1,2 @@\n permissions:\n-  contents: read\n+  contents: write"),
    file("db/migrations/004.sql", "@@ -0,0 +1 @@\n+ALTER TABLE orders DROP COLUMN total;", "added"),
    file("config/flags.json", '@@ -1 +1 @@\n-  "newCart": false\n+  "newCart": true'),
    { path: "src/button.tsx", status: "modified", hunks: [{ lines: [
      { kind: "delete", text: '<button aria-label="Save">+</button>' }, { kind: "add", text: "<button>+</button>" },
    ] }] },
    file("src/unrelated.tsx", '@@ -1 +1 @@\n-<a aria-label="Save">+</a>\n+<a aria-label="Save">Save</a>'),
    file("README.md", "@@ -0,0 +1 @@\n+test.skip('example')"), file("src/permissions.ts")];
  const { signals, integrity } = inspectImpact({ files });
  expect(integrity).toEqual([]);
  expect(signals.map(item => item.kind)).toEqual(["api", "api", "permission", "data", "release", "accessibility"]);
  expect(signals.every(item => item.source === "change" && item.status === "inconclusive")).toBe(true);
  expect(signals[0].after).toContain("integer");
  expect(signals[1].before).toContain("'/item'");
  expect(signals[2].after).toBe("contents: write");
  expect(signals[3].summary).toContain("rollback");
  expect(signals[3].after).toContain("DROP COLUMN total");
  expect(signals[4].before).toContain("false");
  expect(signals[5].before).toBe('aria-label="Save"');
  expect(signals[5]).not.toHaveProperty("after");
});
