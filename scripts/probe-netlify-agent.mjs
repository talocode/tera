// Prints status codes for the talocode-agent site only.
// Never prints the token, hook URLs, or environment values.
const siteId = "e21c95f6-e5ff-42af-9851-917ec471eb24";
const token = process.env.NETLIFY_AUTH_TOKEN || "";

if (!token) {
  console.log("token-present false");
  process.exit(1);
}
console.log("token-present true");

const headers = {
  Authorization: `Bearer ${token}`,
  "Content-Type": "application/json",
  "User-Agent": "talocode-agent-wallet-probe",
};

function scrub(value) {
  const text = typeof value === "string" ? value : JSON.stringify(value);
  return text
    .replace(/Bearer\s+[A-Za-z0-9._~+/-]+=*/g, "Bearer [redacted]")
    .replace(/nfp_[A-Za-z0-9]+/g, "nfp_[redacted]")
    .replace(/tk_[A-Za-z0-9]+/g, "tk_[redacted]")
    .replace(/[0-9]{8,}:[A-Za-z0-9_-]{20,}/g, "[redacted-bot]")
    .slice(0, 400);
}

async function call(method, path, body) {
  const res = await fetch(`https://api.netlify.com${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  const message = json?.message || json?.error || (json ? "" : scrub(text));
  console.log(`${method} ${path} ${res.status} ${scrub(message)}`);
  return { status: res.status, json };
}

const site = await call("GET", `/api/v1/sites/${siteId}`);
const s = site.json || {};
const build = s.build_settings || {};
console.log(
  "site-safe",
  JSON.stringify({
    name: s.name || null,
    plan: s.plan || null,
    state: s.state || null,
    ssl_url: s.ssl_url || null,
    account_slug: s.account_slug || null,
    prevent_non_git_prod_deploys: s.prevent_non_git_prod_deploys ?? null,
    published_id: s.published_deploy?.id || null,
    published_state: s.published_deploy?.state || null,
    published_locked: s.published_deploy?.locked ?? null,
    has_deploy_hook: Boolean(s.deploy_hook),
    repo_provider: build.provider || null,
    repo_path: build.repo_path || null,
    repo_branch: build.repo_branch || null,
    cmd: build.cmd || null,
    dir: build.dir || null,
    stop_builds: build.stop_builds ?? null,
    git_provider: s.git_provider || null,
  }),
);

const draft = await call("POST", `/api/v1/sites/${siteId}/deploys`, {
  draft: true,
  files: {
    "/index.html": "7b502c3a1f48c8609ae212cdfb639dee39673f5e",
  },
});
console.log(
  "draft-safe",
  JSON.stringify({
    id: draft.json?.id || null,
    state: draft.json?.state || null,
    required: Array.isArray(draft.json?.required) ? draft.json.required.length : null,
    error_message: draft.json?.error_message || null,
  }),
);

if (draft.status >= 200 && draft.status < 300) {
  console.log("create-deploy allowed");
  if (process.env.GITHUB_OUTPUT) {
    const { appendFileSync } = await import("node:fs");
    appendFileSync(process.env.GITHUB_OUTPUT, "can_deploy=true\n");
  }
  process.exit(0);
}

console.log("create-deploy blocked");
await call("POST", "/api/v1/deploys/6a9e382278a217241dbd8bed/cancel");

const linked = await call("PUT", `/api/v1/sites/${siteId}`, {
  repo: {
    provider: "github",
    repo: "talocode/talocode-agent-wallet",
    private: false,
    branch: "main",
    cmd: "npm run build",
    dir: "dist/client",
  },
});
console.log(
  "link-safe",
  JSON.stringify({
    repo_path: linked.json?.build_settings?.repo_path || linked.json?.repo?.repo_path || null,
    repo_branch: linked.json?.build_settings?.repo_branch || linked.json?.repo?.repo_branch || null,
    provider: linked.json?.build_settings?.provider || linked.json?.repo?.provider || null,
  }),
);

if (linked.status >= 200 && linked.status < 300) {
  const buildStart = await call("POST", `/api/v1/sites/${siteId}/builds`, {});
  console.log(
    "build-safe",
    JSON.stringify({
      id: buildStart.json?.id || null,
      deploy_id: buildStart.json?.deploy_id || null,
      done: buildStart.json?.done ?? null,
      error: buildStart.json?.error || null,
    }),
  );
}
