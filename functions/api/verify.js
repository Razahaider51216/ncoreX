// Cloudflare Pages Functions | functions/api/verify.js | Client key + HWID verification endpoint

import { CORS_HEADERS, jsonResponse, mutateKeysDb } from "./_github.js";

export async function onRequestOptions() {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}

export async function onRequestPost(context) {
  const { request, env } = context;

  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ ok: false, error: "INVALID_JSON", message: "Invalid JSON payload." }, 400);
  }

  const rawKey = typeof body.key === "string" ? body.key.trim().toUpperCase() : "";
  const rawHwid = typeof body.hwid === "string" ? body.hwid.trim() : "";

  if (!rawKey || rawKey.length < 8 || rawKey.length > 64) {
    return jsonResponse({ ok: false, error: "INVALID_KEY", message: "Please enter a valid license key." }, 400);
  }
  if (!rawHwid || rawHwid.length < 8 || rawHwid.length > 128) {
    return jsonResponse({ ok: false, error: "INVALID_HWID", message: "Hardware ID is missing or invalid." }, 400);
  }

  try {
    const now = Date.now();
    const outcome = await mutateKeysDb(
      env,
      (db) => {
        const entry = db.keys[rawKey];
        if (!entry) {
          return { skipWrite: true, status: 404, payload: { ok: false, error: "KEY_NOT_FOUND", message: "License key not found." } };
        }
        if (entry.revoked) {
          return { skipWrite: true, status: 403, payload: { ok: false, error: "KEY_REVOKED", message: "This license key has been revoked." } };
        }
        if (entry.expiresAt !== null && typeof entry.expiresAt === "number" && now > entry.expiresAt) {
          return { skipWrite: true, status: 403, payload: { ok: false, error: "KEY_EXPIRED", message: "This license key has expired." } };
        }

        if (!entry.hwid) {
          entry.hwid = rawHwid;
          entry.activatedAt = now;
          entry.lastUsedAt = now;
          if (entry.durationMs && entry.expiresAt === null && !entry.lifetime) {
            entry.expiresAt = now + entry.durationMs;
          }
          return {
            skipWrite: false,
            status: 200,
            payload: {
              ok: true,
              status: "BOUND",
              key: rawKey,
              hwid: rawHwid,
              lifetime: entry.expiresAt === null,
              expiresAt: entry.expiresAt,
              note: entry.note || "",
            },
          };
        }

        if (entry.hwid !== rawHwid) {
          return {
            skipWrite: true,
            status: 403,
            payload: {
              ok: false,
              error: "HWID_MISMATCH",
              message: "This key is locked to another device (HWID mismatch).",
            },
          };
        }

        // Valid returning device; throttle GitHub commits to at most once every 30 minutes per key
        const shouldTouch = !entry.lastUsedAt || now - entry.lastUsedAt > 30 * 60 * 1000;
        if (shouldTouch) {
          entry.lastUsedAt = now;
        }
        return {
          skipWrite: !shouldTouch,
          status: 200,
          payload: {
            ok: true,
            status: "VALID",
            key: rawKey,
            hwid: rawHwid,
            lifetime: entry.expiresAt === null,
            expiresAt: entry.expiresAt,
            note: entry.note || "",
          },
        };
      },
      `Verify/bind key ${rawKey.slice(0, 12)}...`
    );

    return jsonResponse(outcome.payload, outcome.status);
  } catch (err) {
    return jsonResponse({ ok: false, error: "SERVER_ERROR", message: err.message || "Verification service error." }, 500);
  }
}
