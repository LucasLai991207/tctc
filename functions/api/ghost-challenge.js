// functions/api/ghost-challenge.js
// Cloudflare Pages Function — 幽靈挑戰（非同步 1v1 競速連結）建立與留言回覆 API
// 支援 action: "create" | "reply"

import {
    authenticateRequest,
    jsonResponse,
    rtdbGet,
    rtdbPut,
    sanitizeKey
} from "../../server_lib/firebase_admin.js";

function randomGhostId() {
    const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    let out = "";
    const bytes = new Uint8Array(6);
    crypto.getRandomValues(bytes);
    for (let i = 0; i < 6; i++) {
        out += chars[bytes[i] % chars.length];
    }
    return out;
}

function sanitizeText(val, maxLen) {
    if (typeof val !== "string") return "";
    return val.trim().slice(0, maxLen);
}

function sanitizeSamples(samples, maxTargetLen) {
    if (!Array.isArray(samples)) return [];
    const out = [];
    const limit = Math.min(samples.length, 320); // 最多 160 秒 @ 500ms
    let prev = 0;
    for (let i = 0; i < limit; i++) {
        const n = Math.max(0, Math.min(maxTargetLen, Math.round(Number(samples[i]) || 0)));
        const mono = Math.max(prev, n);
        out.push(mono);
        prev = mono;
    }
    return out;
}

export async function onRequestPost(context) {
    const auth = await authenticateRequest(context);
    if (auth.error) return auth.error;
    const { body, anonId, dbUrl, accessToken } = auth;

    const action = typeof body.action === "string" ? body.action : "";
    const now = Date.now();
    const meta = (await rtdbGet(dbUrl, `server_xp_meta/${anonId}`, accessToken)) || {};

    try {
        if (action === "create") {
            if (now - (Number(meta.last_ghost_create_ts) || 0) < 15000) {
                return jsonResponse({ ok: false, error: "RATE_LIMITED" }, 429);
            }
            const diff = ["easy", "medium", "hard"].includes(body.difficulty) ? body.difficulty : "easy";
            const text = sanitizeText(body.text, 500);
            const name = sanitizeText(body.name, 20) || "訪客";
            const taunt = sanitizeText(body.taunt, 40) || "敢不敢來贏我？";
            const wpm = Math.max(0, Math.min(299, Math.round(Number(body.wpm) || 0)));
            const acc = Math.max(0, Math.min(100, Math.round(Number(body.acc) || 0)));
            const durationMs = Math.max(1000, Math.min(180000, Math.round(Number(body.durationMs) || 60000)));
            const finished = !!body.finished;

            if (text.length < 5) {
                return jsonResponse({ ok: false, error: "INVALID_TEXT" }, 400);
            }

            const samples = sanitizeSamples(body.samples, text.length);

            let ghostId = "";
            for (let attempt = 0; attempt < 5; attempt++) {
                const candidate = randomGhostId();
                const exists = await rtdbGet(dbUrl, `ghost_challenges/${candidate}`, accessToken);
                if (!exists) {
                    ghostId = candidate;
                    break;
                }
            }
            if (!ghostId) {
                return jsonResponse({ ok: false, error: "ID_COLLISION" }, 500);
            }

            const record = {
                id: ghostId,
                creatorId: anonId,
                name,
                difficulty: diff,
                text,
                wpm,
                acc,
                durationMs,
                finished,
                taunt,
                samples,
                createdAt: now,
                replies: []
            };

            const res = await rtdbPut(dbUrl, `ghost_challenges/${ghostId}`, accessToken, record);
            if (!res.ok) {
                return jsonResponse({ ok: false, error: `RTDB_PUT_FAILED:${res.status}` }, 500);
            }
            await rtdbPut(dbUrl, `server_xp_meta/${anonId}/last_ghost_create_ts`, accessToken, now);

            return jsonResponse({ ok: true, id: ghostId, record });
        }

        if (action === "reply") {
            if (now - (Number(meta.last_ghost_reply_ts) || 0) < 5000) {
                return jsonResponse({ ok: false, error: "RATE_LIMITED" }, 429);
            }
            const ghostId = sanitizeKey(String(body.ghostId || "").toUpperCase(), 12);
            if (!/^[A-Z0-9]{4,12}$/.test(ghostId)) {
                return jsonResponse({ ok: false, error: "INVALID_GHOST_ID" }, 400);
            }
            const existing = await rtdbGet(dbUrl, `ghost_challenges/${ghostId}`, accessToken);
            if (!existing) {
                return jsonResponse({ ok: false, error: "NOT_FOUND" }, 404);
            }

            const name = sanitizeText(body.name, 20) || "訪客";
            const message = sanitizeText(body.message, 40);
            const wpm = Math.max(0, Math.min(299, Math.round(Number(body.wpm) || 0)));
            const acc = Math.max(0, Math.min(100, Math.round(Number(body.acc) || 0)));
            const didWin = !!body.didWin;

            if (!message) {
                return jsonResponse({ ok: false, error: "EMPTY_MESSAGE" }, 400);
            }

            const prevReplies = Array.isArray(existing.replies) ? existing.replies : [];
            const nextReplies = prevReplies.concat([{
                name,
                wpm,
                acc,
                didWin,
                message,
                createdAt: now
            }]).slice(-12);

            const res = await rtdbPut(dbUrl, `ghost_challenges/${ghostId}/replies`, accessToken, nextReplies);
            if (!res.ok) {
                return jsonResponse({ ok: false, error: `RTDB_PUT_FAILED:${res.status}` }, 500);
            }
            await rtdbPut(dbUrl, `server_xp_meta/${anonId}/last_ghost_reply_ts`, accessToken, now);

            return jsonResponse({ ok: true, replies: nextReplies });
        }

        return jsonResponse({ ok: false, error: "UNKNOWN_ACTION" }, 400);
    } catch (err) {
        return jsonResponse({ ok: false, error: err.message || "SERVER_ERROR" }, 500);
    }
}
