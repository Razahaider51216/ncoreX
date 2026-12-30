// Cloudflare Pages Functions | functions/api/admin.js | Admin key management API

import { CORS_HEADERS, jsonResponse, readKeysDb, mutateKeysDb } from "./_github.js";

const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function generateKeyString(prefix = "NCORE") {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  let chars = "";
  for (let i = 0; i < 16; i++) {
    chars += ALPHABET[bytes[i] % ALPHABET.length];
  }
  const cleanPrefix = prefix.replace(/[^A-Z0-9]/gi, "").toUpperCase().slice(0, 8) || "NCORE";
  return `${cleanPrefix}-${chars.slice(0, 4)}-${chars.slice(4, 8)}-${chars.slice(8, 12)}-${chars.slice(12, 16)}`;
}

function checkAdmin(request, env) {
  const expected = env.ADMIN_PASSWORD;
  if (!expected) {
    return { ok: false, status: 500, error: "ADMIN_PASSWORD secret is not configured in Cloudflare Pages." };
  }
  const provided = request.headers.get("X-Admin-Password") || "";
  if (provided.length !== expected.length) {
    return { ok: false, status: 401, error: "Unauthorized" };
  }
  let diff = 0;
  for (let i = 0; i < expected.length; i++) {
    diff |= provided.charCodeAt(i) ^ expected.charCodeAt(i);
  }
  if (diff !== 0) {
    return { ok: false, status: 401, error: "Unauthorized" };
  }
  return { ok: true };
}

export async function onRequestOptions() {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}

export async function onRequestGet(context) {
  const auth = checkAdmin(context.request, context.env);
  if (!auth.ok) return jsonResponse({ ok: false, error: auth.error }, auth.status);

  try {
    const { db } = await readKeysDb(context.env);
    return jsonResponse({ ok: true, keys: db.keys || {} });
  } catch (err) {
    return jsonResponse({ ok: false, error: err.message }, 500);
  }
}

export async function onRequestPost(context) {
  const auth = checkAdmin(context.request, context.env);
  if (!auth.ok) return jsonResponse({ ok: false, error: auth.error }, auth.status);

  let body;
  try {
    body = await context.request.json();
  } catch {
    return jsonResponse({ ok: false, error: "Invalid JSON" }, 400);
  }

  const count = Math.min(50, Math.max(1, parseInt(body.count, 10) || 1));
  const durationHours = body.durationHours === null || body.durationHours === undefined || body.durationHours === 0
    ? null
    : Math.max(1, Number(body.durationHours));
  const note = typeof body.note === "string" ? body.note.trim().slice(0, 120) : "";
  const prefix = typeof body.prefix === "string" ? body.prefix : "NCORE";
  const now = Date.now();

  try {
    const created = await mutateKeysDb(
      context.env,
      (db) => {
        const list = [];
        for (let i = 0; i < count; i++) {
          let k = generateKeyString(prefix);
          while (db.keys[k]) k = generateKeyString(prefix);
          const durationMs = durationHours ? Math.round(durationHours * 3600 * 1000) : null;
          db.keys[k] = {
            hwid: null,
            lifetime: durationMs === null,
            durationMs,
            expiresAt: null, // starts on first activation (or stays null for lifetime)
            revoked: false,
            note,
            createdAt: now,
            activatedAt: null,
            lastUsedAt: null,
          };
          list.push(k);
        }
        return { skipWrite: false, list, keys: db.keys };
      },
      `Generate ${count} key(s)`
    );
    return jsonResponse({ ok: true, created: created.list, keys: created.keys }, 201);
  } catch (err) {
    return jsonResponse({ ok: false, error: err.message }, 500);
  }
}

export async function onRequestPatch(context) {
  const auth = checkAdmin(context.request, context.env);
  if (!auth.ok) return jsonResponse({ ok: false, error: auth.error }, auth.status);

  let body;
  try {
    body = await context.request.json();
  } catch {
    return jsonResponse({ ok: false, error: "Invalid JSON" }, 400);
  }

  const key = typeof body.key === "string" ? body.key.trim().toUpperCase() : "";
  const action = body.action;
  if (!key) return jsonResponse({ ok: false, error: "Missing key" }, 400);

  try {
    const res = await mutateKeysDb(
      context.env,
      (db) => {
        const entry = db.keys[key];
        if (!entry) return { skipWrite: true, notFound: true };
        if (action === "reset_hwid") {
          entry.hwid = null;
        } else if (action === "revoke") {
          entry.revoked = true;
        } else if (action === "unrevoke") {
          entry.revoked = false;
        } else if (action === "set_lifetime") {
          entry.lifetime = true;
          entry.durationMs = null;
          entry.expiresAt = null;
        } else {
          return { skipWrite: true, invalidAction: true };
        }
        return { skipWrite: false, keys: db.keys };
      },
      `Admin ${action} on ${key.slice(0, 12)}...`
    );

    if (res.notFound) return jsonResponse({ ok: false, error: "Key not found" }, 404);
    if (res.invalidAction) return jsonResponse({ ok: false, error: "Unknown action" }, 400);
    return jsonResponse({ ok: true, keys: res.keys });
  } catch (err) {
    return jsonResponse({ ok: false, error: err.message }, 500);
  }
}

export async function onRequestDelete(context) {
  const auth = checkAdmin(context.request, context.env);
  if (!auth.ok) return jsonResponse({ ok: false, error: auth.error }, auth.status);

  let body;
  try {
    body = await context.request.json();
  } catch {
    return jsonResponse({ ok: false, error: "Invalid JSON" }, 400);
  }

  const key = typeof body.key === "string" ? body.key.trim().toUpperCase() : "";
  if (!key) return jsonResponse({ ok: false, error: "Missing key" }, 400);

  try {
    const res = await mutateKeysDb(
      context.env,
      (db) => {
        if (!db.keys[key]) return { skipWrite: true, notFound: true };
        delete db.keys[key];
        return { skipWrite: false, keys: db.keys };
      },
      `Delete key ${key.slice(0, 12)}...`
    );
    if (res.notFound) return jsonResponse({ ok: false, error: "Key not found" }, 404);
    return jsonResponse({ ok: true, keys: res.keys });
  } catch (err) {
    return jsonResponse({ ok: false, error: err.message }, 500);
  }
}
