import { spawnSync } from "node:child_process";
import { ensure, text } from "./model.mjs";

const headers = { Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2026-03-10" };

export async function requestGitHub(api, method, path, body) {
  const response = await api.request(method, path, body);
  if (response.status >= 400) throw Object.assign(new Error(`${method} ${path}: ${response.data?.message || `HTTP ${response.status}`}`), response);
  return response;
}

function response(output) {
  const match = output.match(/^HTTP\/\S+ (\d+)[^\r\n]*\r?\n([\s\S]*?)\r?\n\r?\n/);
  const headers = {};
  if (match) {
    for (const line of match[2].split(/\r?\n/)) {
      const colon = line.indexOf(":");
      if (colon > 0) headers[line.slice(0, colon).toLowerCase()] = line.slice(colon + 1).trim();
    }
  }
  const body = match ? output.slice(match[0].length) : output;
  let data = null;
  if (body.trim()) {
    try { data = JSON.parse(body); } catch { data = body; }
  }
  return { data, status: match ? Number(match[1]) : null, headers };
}

function gh(args, { cwd = process.cwd(), env = process.env, input } = {}) {
  const result = spawnSync("gh", args, { cwd, env: { ...env, GH_DEBUG: "0" }, input, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  if (result.status === 0) return result.stdout;
  const parsed = response(result.stdout || "");
  const status = parsed.status || Number(result.stderr?.match(/\bHTTP (\d+)\b/)?.[1]) || null;
  const detail = result.error?.code === "ENOENT" ? "GitHub CLI (gh) is required for PR commands."
    : result.error?.message || result.stderr?.trim() || parsed.data?.message || `gh exited ${result.status ?? result.signal}`;
  const error = new Error(detail);
  error.status = status;
  error.response = { ...parsed, status };
  throw error;
}

function pullURL(value) {
  let url;
  try { url = new URL(value); } catch { throw new Error("Use a PR number or an HTTPS pull request URL."); }
  const match = url.pathname.match(/^\/([^/]+)\/([^/]+)\/pull\/([1-9]\d*)\/?$/);
  ensure(url.protocol === "https:" && !url.username && !url.password && match,
    "Use a PR number or an HTTPS pull request URL.");
  return { host: url.host, owner: match[1], repo: match[2], number: Number(match[3]), url: url.href };
}

export function resolvePullRequest(reference, options = {}) {
  if (reference !== undefined) {
    ensure(text(reference), "Use a PR number or an HTTPS pull request URL.");
    if (!/^[1-9]\d*$/.test(reference)) pullURL(reference);
  }
  const raw = gh(["pr", "view", ...(reference === undefined ? [] : [reference]), "--json", "number,headRefOid,url"], options);
  const pull = JSON.parse(raw);
  const target = pullURL(pull.url);
  ensure(Number.isSafeInteger(pull.number) && pull.number === target.number && text(pull.headRefOid),
    "GitHub did not return a valid pull request target.");
  return { ...target, headSha: pull.headRefOid };
}

export function resolveRepository(options = {}) {
  const repository = JSON.parse(gh(["repo", "view", "--json", "nameWithOwner,url,defaultBranchRef"], options));
  const url = new URL(repository.url);
  const [owner, repo] = repository.nameWithOwner.split("/");
  ensure(url.protocol === "https:" && text(owner) && text(repo) && text(repository.defaultBranchRef?.name),
    "GitHub did not return a repository and default branch.");
  return { owner, repo, host: url.host, defaultBranch: repository.defaultBranchRef.name };
}

function maskActionsSecret(value) {
  const escaped = value.replaceAll("%", "%25").replaceAll("\r", "%0D").replaceAll("\n", "%0A");
  process.stdout.write(`::add-mask::${escaped}\n`);
}

/** Use the existing authenticated client for both the reservation and raw upload. */
async function uploadAttachment(api, { target, repositoryId, name, contentType, bytes }, actions, maskSecret) {
  const host = target.host || "github.com";
  ensure(host === "github.com" || host.endsWith(".ghe.com"), "Screenshot uploads require GitHub.com or a GitHub data residency host.");
  ensure(Number.isSafeInteger(repositoryId) && repositoryId > 0, "Screenshot uploads need the repository ID.");
  const query = new URLSearchParams({ name, content_type: contentType, repository_id: String(repositoryId) });
  try {
    if (actions) {
      const grant = await requestGitHub(api, "POST", `/repositories/${repositoryId}/pulls/${target.number}/artifacts/attachment-uploads`,
        { name, size: bytes.length, content_type: contentType });
      const token = grant.data.upload_token;
      ensure(text(token), "GitHub did not return an attachment upload token.");
      query.set("upload_token", token);
      await maskSecret(token);
      // URLSearchParams uses form encoding, which differs from encodeURIComponent.
      await maskSecret(new URLSearchParams({ upload_token: token }).toString().slice("upload_token=".length));
    }
    const response = await api.request("POST", `https://uploads.${host}/user-attachments/assets?${query}`, bytes);
    if (response.status >= 400) throw Object.assign(new Error("Screenshot upload failed."), { status: response.status });
    ensure(text(response.data?.url), "GitHub did not return an uploaded screenshot URL.");
    const url = new URL(response.data.url);
    ensure(url.protocol === "https:" && !url.username && !url.password, "GitHub returned an unsafe screenshot URL.");
    return url.href;
  } catch (error) {
    const status = error.status || error.response?.status;
    const detail = Number.isInteger(status) ? ` (HTTP ${status})` : "";
    throw new Error(`Could not upload ${name}${detail}. Screenshot publication did not complete.`);
  }
}

export function octokitAPI(github, { maskSecret = maskActionsSecret } = {}) {
  const api = {
    request(method, path, body) {
      if (Buffer.isBuffer(body)) return github.request(`${method} ${path}`, { data: body,
        headers: { ...headers, "content-type": "application/octet-stream", "content-length": String(body.length) } });
      return github.request(`${method} ${path}`, { ...body, headers });
    },
    paginate: path => github.paginate(`GET ${path}`, { headers }),
    uploadAsset: asset => uploadAttachment(api, asset, true, maskSecret),
  };
  return api;
}

export function githubAPI(target, options = {}) {
  const args = ["api", "--hostname", target.host, ...Object.entries(headers).flatMap(([name, value]) => ["-H", `${name}: ${value}`])];
  const api = {
    async request(method, path, body) {
      const binary = Buffer.isBuffer(body);
      let input;
      if (body !== undefined) input = binary ? body : JSON.stringify(body);
      const output = gh([...args, "--method", method, "--include", path,
        ...(binary ? ["-H", "Content-Type: application/octet-stream", "-H", `Content-Length: ${body.length}`] : []),
        ...(body === undefined ? [] : ["--input", "-"])],
      { ...options, input });
      const result = response(output);
      ensure(result.status !== null, "GitHub did not return an HTTP status.");
      return result;
    },
    async paginate(path) {
      const output = gh([...args, "--method", "GET", "--paginate", "--slurp", path], options);
      const pages = JSON.parse(output);
      ensure(Array.isArray(pages) && pages.every(Array.isArray), "GitHub did not return paginated records.");
      return pages.flat();
    },
    uploadAsset: asset => uploadAttachment(api, asset, (options.env || process.env).GITHUB_ACTIONS === "true", options.maskSecret || maskActionsSecret),
  };
  return api;
}
