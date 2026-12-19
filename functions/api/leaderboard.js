// functions/api/leaderboard.js
// Cloudflare Pages Function — 排行榜快取 API（節省 Firebase 免費版整表下載流量）
// 支援 GET /api/leaderboard?type=keys|all&limit=50（Cloudflare Edge 快取 120 秒）

import { DEFAULT_DB_URL } from "../../server_lib/firebase_admin.js";

const CACHE_TTL_SEC = 120; // 2 分鐘

function hashAnonIdToPublicId(anonId) {
    function hash32(str, seed) {
        let h1 = 0xdeadbeef ^ seed;
        let h2 = 0x41c6ce57 ^ seed;
        for (let i = 0; i < str.length; i++) {
            const ch = str.charCodeAt(i);
            h1 = Math.imul(h1 ^ ch, 2654435761);
            h2 = Math.imul(h2 ^ ch, 1597334677);
        }
        h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
        h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
        return (h1 >>> 0).toString(16).padStart(8, "0") + (h2 >>> 0).toString(16).padStart(8, "0");
    }
    return hash32(String(anonId || ""), 0x9e3779b9) + hash32(String(anonId || ""), 0x85ebca6b);
}

function computeCombinedKeys(entry) {
    if (!entry) return 0;
    const chars = Math.max(0, Math.floor(Number(entry.total_chars_typed) || 0));
    const zhuyin = Math.max(0, Math.floor(Number(entry.total_zhuyin_keys_typed) || 0));
    return (chars * 3) + zhuyin;
}

export async function onRequestGet(context) {
    const url = new URL(context.request.url);
    const type = url.searchParams.get("type") === "all" ? "all" : "keys";
    const limit = Math.max(10, Math.min(100, Number(url.searchParams.get("limit")) || 50));
    const dbUrl = (context.env && context.env.FIREBASE_DB_URL) || DEFAULT_DB_URL;

    const cache = typeof caches !== "undefined" ? caches.default : null;
    const cacheKey = new Request(`https://tctc-internal.cache/api/leaderboard/v1?type=${type}&limit=${limit}`, { method: "GET" });
    if (cache) {
        try {
            const cachedResp = await cache.match(cacheKey);
            if (cachedResp) return cachedResp;
        } catch (e) {}
    }

    try {
        const res = await fetch(`${dbUrl}/player_stats.json`);
        const map = (res.ok ? await res.json() : {}) || {};

        let totalKeys = 0;
        const rows = [];

        for (const anonId of Object.keys(map)) {
            const rec = map[anonId];
            if (!rec || typeof rec !== "object") continue;
            const combinedKeys = computeCombinedKeys(rec);
            totalKeys += combinedKeys;
            if (rec.hide_from_leaderboard === true) continue;

            rows.push({
                _public_id: rec.public_id || hashAnonIdToPublicId(anonId),
                name: rec.name || "訪客",
                xp: Number(rec.xp) || 0,
                achievements_unlocked: Number(rec.achievements_unlocked) || 0,
                total_chars_typed: Number(rec.total_chars_typed) || 0,
                total_zhuyin_keys_typed: Number(rec.total_zhuyin_keys_typed) || 0,
                _combined_keys: combinedKeys,
                avg_wpm: Number(rec.avg_wpm) || 0,
                avg_acc: Number(rec.avg_acc) || 0,
                online_seconds: Number(rec.online_seconds) || 0,
                streak_longest: Number(rec.streak_longest) || 0,
                streak_total_days: Number(rec.streak_total_days) || 0,
                page_views: Number(rec.page_views) || 0,
                stages_completed_easy: Number(rec.stages_completed_easy) || 0,
                stages_completed_medium: Number(rec.stages_completed_medium) || 0,
                stages_completed_hard: Number(rec.stages_completed_hard) || 0
            });
        }

        let list;
        if (type === "keys") {
            list = rows
                .filter((r) => r._combined_keys > 0)
                .sort((a, b) => b._combined_keys - a._combined_keys)
                .slice(0, limit);
        } else {
            list = rows
                .sort((a, b) => (b.achievements_unlocked - a.achievements_unlocked) || (b.xp - a.xp))
                .slice(0, limit);
        }

        const payload = { ok: true, list, total_keys: totalKeys, updatedAt: Date.now() };
        const resp = new Response(JSON.stringify(payload), {
            status: 200,
            headers: {
                "Content-Type": "application/json; charset=utf-8",
                "Cache-Control": `public, max-age=${CACHE_TTL_SEC}, s-maxage=${CACHE_TTL_SEC}`
            }
        });

        if (cache && typeof context.waitUntil === "function") {
            context.waitUntil(cache.put(cacheKey, resp.clone()));
        }
        return resp;
    } catch (err) {
        return new Response(JSON.stringify({ ok: false, error: "LEADERBOARD_FAILED" }), {
            status: 500,
            headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }
        });
    }
}
