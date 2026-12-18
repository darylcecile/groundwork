import { afterEach, expect, test } from "bun:test";
import { chmodSync, cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const repository = fileURLToPath(new URL("../", import.meta.url));
const directories = [];
afterEach(() => { for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true }); });

function write(path, value) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, value);
}

function fixture() {
  const root = realpathSync(mkdtempSync(join(process.env.VERIFY_TEST_TMPDIR || tmpdir(), "groundwork-distribution-")));
  directories.push(root);
  const home = join(root, "home");
  mkdirSync(home);
  const env = {
    ...process.env, GROUNDWORK_PORTAL: "0", HOME: home, XDG_CONFIG_HOME: join(home, ".config"), COPILOT_HOME: join(home, ".copilot"),
    BUN_INSTALL: join(root, "bun"), BUN_INSTALL_GLOBAL_DIR: join(root, "global"), BUN_INSTALL_BIN: join(root, "bin"),
    PATH: `${join(root, "bin")}:${dirname(process.execPath)}:${process.env.PATH}`,
    GIT_CONFIG_GLOBAL: join(root, "gitconfig"), GIT_CONFIG_NOSYSTEM: "1",
  };
  write(join(home, ".bunfig.toml"), `[install]\nglobalDir = ${JSON.stringify(env.BUN_INSTALL_GLOBAL_DIR)}\nglobalBinDir = ${JSON.stringify(env.BUN_INSTALL_BIN)}\n[install.cache]\ndir = ${JSON.stringify(join(root, "cache"))}\n`);
  write(join(env.BUN_INSTALL_GLOBAL_DIR, "package.json"), '{"dependencies":{}}\n');
  function command(program, args, cwd = home) {
    const result = spawnSync(program, args, { cwd, env, encoding: "utf8", timeout: 20000 });
    return { code: result.status, output: result.stdout + result.stderr, stdout: result.stdout };
  }
  function run(program, args, cwd = home) {
    const result = command(program, args, cwd);
    if (result.code !== 0) throw new Error(`${program} failed: ${result.output}`);
    return result.stdout.trim();
  }
  return { root, home, env, run, command };
}

function bundle(root, name = "bundle") {
  const directory = join(root, name);
  mkdirSync(directory, { recursive: true });
  for (const path of ["package.json", "lib", "skills", "portal/dist"]) cpSync(join(repository, path), join(directory, path), { recursive: true });
  return directory;
}

function skill(directory, id, description = "Use for a focused verification task.") {
  write(join(directory, "skills", id, "SKILL.md"), `---\nname: ${id}\ndescription: ${description}\n---\n\n# ${id}\n`);
}

const cli = directory => join(directory, "skills/verify-work/verify.mjs");
const installedSkill = (home, id) => join(home, ".agents", "skills", id);

test("install discovers every bundled skill and preserves unrelated personal skills", () => {
  const value = fixture();
  const source = bundle(value.root);
  skill(source, "review-work");
  write(join(source, "skills/shared/readme.md"), "Supporting files, not a skill.");
  write(join(installedSkill(value.home, "personal-work"), "SKILL.md"), "Personal content\n");
  value.run(process.execPath, [cli(source), "install"]);
  for (const id of ["implement", "verify-work", "groundwork-facts", "deliver-pr", "review-work"]) {
    expect(realpathSync(installedSkill(value.home, id))).toBe(realpathSync(join(source, "skills", id)));
  }
  expect(existsSync(installedSkill(value.home, "shared"))).toBe(false);
  const instructions = readFileSync(join(value.home, ".copilot/copilot-instructions.md"), "utf8");
  expect(instructions).toContain("`.groundwork/VERIFY.md` and `.groundwork/verify.d/`");
  value.run(process.execPath, [cli(source), "install"]);
  expect(readFileSync(join(value.home, ".copilot/copilot-instructions.md"), "utf8")).toBe(instructions);
  expect(readFileSync(join(installedSkill(value.home, "personal-work"), "SKILL.md"), "utf8")).toBe("Personal content\n");
});

test("install preserves customized verification instructions and deduplicates exact generated sections", () => {
  const value = fixture();
  const source = bundle(value.root);
  const custom = "# Personal rules\n\n## Verification workflow\n\nUse our custom verification process.\n";
  const copilot = join(value.home, ".copilot/copilot-instructions.md");
  write(copilot, custom);
  value.run(process.execPath, [cli(source), "install"]);
  expect(readFileSync(copilot, "utf8")).toBe(custom);
  const opencode = join(value.home, ".config/opencode/AGENTS.md");
  const current = readFileSync(opencode, "utf8");
  const legacy = "## Verification workflow\n\nUse the `verify-work` skill for implementation tasks. Follow its workflow in normal chat, using the project's `.groundwork/VERIFY.md` and `.groundwork/verify.json` when present. Set up project verification files when I ask to adopt the framework.\n";
  write(opencode, `${legacy}\nKeep this rule.\n\n${current}`);
  value.run(process.execPath, [cli(source), "install"]);
  const updated = readFileSync(opencode, "utf8");
  expect(updated.match(/## Verification workflow/g)).toHaveLength(1);
  expect(updated).toContain("Keep this rule.");
  expect(updated).toContain("`.groundwork/verify.d/`");
  value.run(process.execPath, [cli(source), "install"]);
  expect(readFileSync(opencode, "utf8")).toBe(updated);
});

test("install refuses a conflicting user skill before changing registrations", () => {
  const value = fixture();
  const source = bundle(value.root);
  skill(source, "another-skill");
  const personal = installedSkill(value.home, "verify-work");
  write(join(personal, "SKILL.md"), "Keep my custom skill\n");
  const result = value.command(process.execPath, [cli(source), "install"]);
  expect(result.code).toBe(2);
  expect(result.output).toContain("A different skill already exists");
  expect(existsSync(installedSkill(value.home, "another-skill"))).toBe(false);
  expect(lstatSync(personal).isDirectory()).toBe(true);
  expect(readFileSync(join(personal, "SKILL.md"), "utf8")).toBe("Keep my custom skill\n");
});

test("owned skill links move to the new package while an unrelated symlink is preserved", () => {
  const value = fixture();
  const original = bundle(value.root, "original");
  const updated = bundle(value.root, "updated");
  value.run(process.execPath, [cli(original), "install"]);
  value.run(process.execPath, [cli(updated), "install"]);
  expect(realpathSync(installedSkill(value.home, "verify-work"))).toBe(realpathSync(join(updated, "skills/verify-work")));
  expect(existsSync(join(original, "skills/verify-work/SKILL.md"))).toBe(true);
  const foreign = join(value.root, "foreign-skill");
  write(join(foreign, "SKILL.md"), "Different skill source\n");
  symlinkSync(foreign, installedSkill(value.home, "extra-work"));
  skill(updated, "extra-work");
  expect(value.command(process.execPath, [cli(updated), "install"]).code).toBe(2);
  expect(realpathSync(installedSkill(value.home, "extra-work"))).toBe(realpathSync(foreign));
});

test("invalid skill metadata fails before installing any of the bundle", () => {
  const value = fixture();
  const source = bundle(value.root);
  write(join(source, "skills/bad-skill/SKILL.md"), "---\nname: another-name\ndescription: A description\n---\n");
  const result = value.command(process.execPath, [cli(source), "install"]);
  expect(result.code).toBe(2);
  expect(result.output).toContain("matching name and a nonempty description");
  expect(existsSync(installedSkill(value.home, "verify-work"))).toBe(false);
});

test("update uses a linked checkout's current skills and preserves local work", () => {
  const value = fixture();
  const source = bundle(value.root);
  value.run("git", ["init", "--quiet"], source);
  skill(source, "new-work");
  write(join(source, "local-notes.txt"), "Uncommitted work\n");
  const before = value.run("git", ["status", "--porcelain"], source);
  const result = value.command(process.execPath, [cli(source), "update"]);
  expect(result.code).toBe(0);
  expect(result.output).toContain("current linked checkout");
  expect(realpathSync(installedSkill(value.home, "new-work"))).toBe(realpathSync(join(source, "skills/new-work")));
  expect(value.run("git", ["status", "--porcelain"], source)).toBe(before);
  expect(readFileSync(join(source, "local-notes.txt"), "utf8")).toBe("Uncommitted work\n");
});

async function gitServer(value) {
  const http = join(value.root, "http");
  const bare = join(http, "groundwork.git");
  mkdirSync(http);
  value.run("git", ["clone", "--bare", join(value.root, "source"), bare]);
  value.run("git", ["--git-dir", bare, "update-server-info"]);
  const script = join(value.root, "git-server.mjs");
  write(script, `import {resolve,sep} from "node:path";
const root=process.argv[2];
const server=Bun.serve({hostname:"127.0.0.1",port:0,async fetch(request){
  const path=resolve(root,"."+decodeURIComponent(new URL(request.url).pathname));
  if(!path.startsWith(root+sep)) return new Response("Not found",{status:404});
  const file=Bun.file(path);
  return await file.exists()?new Response(file,{headers:{"content-type":"application/octet-stream"}}):new Response("Not found",{status:404});
}});
console.log(server.port);
`);
  const daemon = spawn(process.execPath, [script, http], {
    cwd: value.root, env: value.env, stdio: ["ignore", "pipe", "pipe"],
  });
  const port = await new Promise((resolve, reject) => {
    let output = "";
    const timeout = setTimeout(() => { daemon.kill(); reject(new Error(`Git server did not start: ${output}`)); }, 5000);
    daemon.once("error", error => { clearTimeout(timeout); reject(error); });
    daemon.once("exit", code => { clearTimeout(timeout); reject(new Error(`Git server exited ${code}: ${output}`)); });
    daemon.stderr.on("data", chunk => { output += chunk; });
    daemon.stdout.on("data", chunk => {
      output += chunk;
      const value = Number(output.trim());
      if (Number.isInteger(value) && value > 0) { clearTimeout(timeout); resolve(value); }
    });
  });
  const url = `http://127.0.0.1:${port}/groundwork.git`;
  return { url, spec: `git+${url}#main`, refresh() {
    value.run("git", ["push", bare, "main"], join(value.root, "source"));
    value.run("git", ["--git-dir", bare, "update-server-info"]);
  }, unavailable() { renameSync(bare, `${bare}.unavailable`); }, async close() {
    if (daemon.exitCode !== null || daemon.signalCode !== null) return;
    const closed = once(daemon, "close");
    daemon.kill();
    await closed;
  } };
}

test("a Git package update fetches new skills and runs the updated installer, while failed updates do not register skills", async () => {
  const value = fixture();
  const source = bundle(value.root, "source");
  write(join(source, ".gitignore"), ".DS_Store\n");
  value.run("git", ["init", "--quiet", "--initial-branch=main"], source);
  function commit(message) {
    value.run("git", ["add", "."], source);
    value.run("git", ["-c", "user.name=Groundwork Test", "-c", "user.email=groundwork@example.test", "commit", "-qm", message], source);
  }
  commit("Initial package");
  const server = await gitServer(value);
  try {
    const metadata = JSON.parse(readFileSync(join(source, "package.json"), "utf8"));
    metadata.repository = { type: "git", url: `git+${server.url}` };
    write(join(source, "package.json"), JSON.stringify(metadata));
    commit("Configure the package update repository");
    server.refresh();
    expect(value.run(process.execPath, ["pm", "bin", "--global"])).toBe(value.env.BUN_INSTALL_BIN);
    value.run(process.execPath, ["add", "--global", server.spec]);
    const executable = join(value.env.BUN_INSTALL_BIN, "groundwork");
    value.run(executable, ["install"]);
    expect(existsSync(installedSkill(value.home, "new-work"))).toBe(false);
    skill(source, "new-work");
    const updatedEntry = join(source, "bin/groundwork.mjs");
    write(updatedEntry, `#!/usr/bin/env bun
import {writeFileSync} from "node:fs";
if(process.argv[2]==="install") writeFileSync(process.env.HOME+"/updated-installer.txt","updated installer ran");
await import("../skills/verify-work/verify.mjs");
`);
    chmodSync(updatedEntry, 0o755);
    metadata.bin.groundwork = "bin/groundwork.mjs";
    metadata.files.push("bin");
    write(join(source, "package.json"), JSON.stringify(metadata));
    commit("Add another skill without changing the package version");
    server.refresh();
    const consumer = join(value.root, "consumer");
    write(join(consumer, "package.json"), '{"name":"consumer","dependencies":{}}\n');
    const consumerBefore = readFileSync(join(consumer, "package.json"), "utf8");
    const updateOutput = value.run(executable, ["update"], consumer);
    if (!existsSync(join(value.home, "updated-installer.txt"))) throw new Error(`The updated installer did not run:\n${updateOutput}`);
    expect(readFileSync(join(value.home, "updated-installer.txt"), "utf8")).toBe("updated installer ran");
    expect(readFileSync(join(installedSkill(value.home, "new-work"), "SKILL.md"), "utf8")).toContain("name: new-work");
    expect(readFileSync(join(consumer, "package.json"), "utf8")).toBe(consumerBefore);
    const installed = join(value.env.BUN_INSTALL_GLOBAL_DIR, "node_modules/@darylcecile/groundwork");
    skill(installed, "not-registered");
    server.unavailable();
    const failed = value.command(executable, ["update"], consumer);
    expect(failed.code).toBe(2);
    expect(failed.output).toContain("Package update lookup failed");
    expect(existsSync(installedSkill(value.home, "not-registered"))).toBe(false);
    expect(value.run(executable, ["--help"])).toContain("groundwork update");
  } finally {
    await server.close();
  }
}, 30000);
