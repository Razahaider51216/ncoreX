// Cloudflare Pages Functions | functions/api/_github.js | GitHub Contents API store for keys.json

export const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PATCH, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, X-Admin-Password",
  "Cache-Control": "no-store",
};

export function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", ...CORS_HEADERS },
  });
}

function getRepoConfig(env) {
  const token = env.GITHUB_TOKEN;
  const owner = env.GITHUB_OWNER || "Razahaider51216";
  const repo = env.GITHUB_REPO || "ncoreX";
  const branch = env.GITHUB_BRANCH || "main";
  const path = env.GITHUB_KEYS_PATH || "keys.json";
  if (!token) {
    throw new Error("GITHUB_TOKEN secret is not configured in Cloudflare Pages environment.");
  }
  return { token, owner, repo, branch, path };
}

function b64ToUtf8(b64) {
  const bin = atob(b64.replace(/\s+/g, ""));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

function utf8ToB64(str) {
  const bytes = new TextEncoder().encode(str);
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

export async function readKeysDb(env) {
  const cfg = getRepoConfig(env);
  const url = `https://api.github.com/repos/${cfg.owner}/${cfg.repo}/contents/${cfg.path}?ref=${encodeURIComponent(cfg.branch)}`;
  const res = await fetch(url, {
    headers: {
      Authorization: `Bearer ${cfg.token}`,
      Accept: "application/vnd.github+json",
      "User-Agent": "ncore-key-system",
      "X-GitHub-Api-Version": "2022-11-28",
    },
  });

  if (res.status === 404) {
    return { db: { keys: {} }, sha: null };
  }
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`GitHub read failed (${res.status}): ${text.slice(0, 200)}`);
  }

  const payload = await res.json();
  const raw = b64ToUtf8(payload.content || "");
  let db = { keys: {} };
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object" && parsed.keys && typeof parsed.keys === "object") {
      db = parsed;
    }
  } catch {
    db = { keys: {} };
  }
  return { db, sha: payload.sha || null };
}

export async function writeKeysDb(env, db, sha, message) {
  const cfg = getRepoConfig(env);
  const url = `https://api.github.com/repos/${cfg.owner}/${cfg.repo}/contents/${cfg.path}`;
  const body = {
    message: message || "Update keys.json",
    content: utf8ToB64(JSON.stringify(db, null, 2) + "\n"),
    branch: cfg.branch,
  };
  if (sha) body.sha = sha;

  const res = await fetch(url, {
    method: "PUT",
    headers: {
      Authorization: `Bearer ${cfg.token}`,
      Accept: "application/vnd.github+json",
      "Content-Type": "application/json",
      "User-Agent": "ncore-key-system",
      "X-GitHub-Api-Version": "2022-11-28",
    },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const text = await res.text();
    const err = new Error(`GitHub write failed (${res.status}): ${text.slice(0, 200)}`);
    err.status = res.status;
    throw err;
  }
  return res.json();
}

export async function mutateKeysDb(env, mutator, message, maxAttempts = 3) {
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const { db, sha } = await readKeysDb(env);
    const result = await mutator(db);
    if (result && result.skipWrite) {
      return result;
    }
    try {
      await writeKeysDb(env, db, sha, message);
      return result;
    } catch (err) {
      if (err.status === 409 && attempt < maxAttempts) {
        continue;
      }
      throw err;
    }
  }
}
