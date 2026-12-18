import { expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const cli = fileURLToPath(new URL("../skills/verify-work/verify.mjs", import.meta.url));

test("Facts keeps the run catalogue and compares the selected commits without later edits", () => {
  const root = realpathSync(mkdtempSync(join(process.env.VERIFY_TEST_TMPDIR || tmpdir(), "facts-cli-")));
  const cwd = join(root, "project");
  const env = { ...process.env, HOME: root, GROUNDWORK_PORTAL: "0", GROUNDWORK_STATE_HOME: join(root, "state") };
  function run(command, args, code = 0) {
    const result = spawnSync(command, args, { cwd, env, encoding: "utf8" });
    if (result.status !== code) throw new Error(`${command} ${args.join(" ")}: ${result.stdout}${result.stderr}`);
    return result.stdout + result.stderr;
  }
  function verify() {
    const output = run(process.execPath, [cli, "verify"]);
    return JSON.parse(readFileSync(resolve(cwd, output.match(/^Report: (.+)$/m)[1]), "utf8"));
  }
  function commit(message) {
    run("git", ["add", "."]);
    run("git", ["-c", "user.name=Verification Test", "-c", "user.email=verify@example.test", "commit", "-qm", message]);
  }
  function preview(id, since, code) {
    const output = run(process.execPath, [cli, "facts", "--run", id, "--since", since], code);
    const paths = output.split("\n").filter(line => line.endsWith(".html"));
    expect(paths.length).toBeGreaterThan(0);
    // The canonical report also contains a hidden JSON record.
    return paths.map(path => readFileSync(path, "utf8").replace(/<!--[\s\S]*?-->|<[^>]*>/g, "")).join("\n");
  }
  try {
    mkdirSync(cwd);
    run("git", ["init", "--quiet"]);
    run(process.execPath, [cli, "init"]);
    writeFileSync(join(cwd, ".groundwork/verify.d/demo.json"), JSON.stringify({
      behaviours: { load: { description: "Load data", paths: ["*.txt"], entry: "internal command" },
        display: { description: "Show data", dependsOn: ["load"] } },
      checks: { read: { command: "test -s data.txt", expect: "Data exists", covers: ["load"] } },
      invariants: { available: { description: "Keep the data", checks: ["read"] } },
    }));
    writeFileSync(join(cwd, "data.txt"), "original\n");
    commit("Initial data");
    const first = verify();
    expect(first.factsCatalogue).toEqual({
      behaviours: [
        { id: "load", description: "Load data", paths: ["*.txt"], dependsOn: [], checks: ["read"] },
        { id: "display", description: "Show data", paths: [], dependsOn: ["load"], checks: [] },
      ],
      checks: [{ name: "read", expect: "Data exists", paths: [] }],
      invariants: [{ id: "available", description: "Keep the data", paths: [], checks: ["read"] }],
    });
    writeFileSync(join(cwd, "selected-update.txt"), "recorded\n");
    commit("Add the selected update");
    const second = verify();
    writeFileSync(join(cwd, "unrelated.txt"), "local edits\n");
    const dirty = verify();
    const comparison = preview(second.id, first.id, 2);
    expect(comparison).toContain("selected-update.txt");
    expect(comparison).not.toContain("unrelated.txt");
    expect(preview(dirty.id, first.id, 0)).not.toContain("selected-update.txt");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}, 15_000);
