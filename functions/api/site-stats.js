// functions/api/site-stats.js
// Cloudflare Pages Function — 全站統計快取 API（省下 Firebase 免費版下載流量）
// 透過 Cloudflare Edge Cache (5 分鐘) + Isolate 記憶體快取，避免每位首頁訪客都整表下載 player_stats

import { DEFAULT_DB_URL } from "../../server_lib/firebase_admin.js";

const CACHE_TTL_SEC = 300; // 5 分鐘
let _memCache = null;
let _memCacheExp = 0;

export async function onRequestGet(context) {
    const dbUrl = (context.env && context.env.FIREBASE_DB_URL) || DEFAULT_DB_URL;
    const now = Date.now();

    // 1. 先查 Cloudflare Edge Cache
    const cache = typeof caches !== "undefined" ? caches.default : null;
    const cacheKey = new Request("https://tctc-internal.cache/api/site-stats/v1", { method: "GET" });
    if (cache) {
        try {
            const cachedResp = await cache.match(cacheKey);
            if (cachedResp) return cachedResp;
        } catch (e) {}
    }

    // 2. 次查 Isolate 記憶體快取
    if (_memCache && now < _memCacheExp) {
        return new Response(JSON.stringify(_memCache), {
            status: 200,
            headers: {
                "Content-Type": "application/json; charset=utf-8",
                "Cache-Control": `public, max-age=${CACHE_TTL_SEC}, s-maxage=${CACHE_TTL_SEC}`
            }
        });
    }

    try {
        const [viewsRes, statsRes] = await Promise.all([
            fetch(`${dbUrl}/site_meta/total_page_views.json`),
            fetch(`${dbUrl}/player_stats.json`)
        ]);

        const rawViews = viewsRes.ok ? await viewsRes.json() : 0;
        const map = (statsRes.ok ? await statsRes.json() : {}) || {};

        let keys = 0;
        let totalSeconds = 0;
        for (const id of Object.keys(map)) {
            const rec = map[id];
            if (!rec || typeof rec !== "object") continue;
            const chars = Math.max(0, Math.floor(Number(rec.total_chars_typed) || 0));
            const zhuyin = Math.max(0, Math.floor(Number(rec.total_zhuyin_keys_typed) || 0));
            keys += (chars * 3) + zhuyin;
            totalSeconds += Math.max(0, Math.floor(Number(rec.online_seconds) || 0));
        }

        const payload = {
            ok: true,
            keys,
            views: Math.max(0, Math.floor(Number(rawViews) || 0)),
            minutes: Math.floor(totalSeconds / 60),
            updatedAt: now
        };

        _memCache = payload;
        _memCacheExp = now + CACHE_TTL_SEC * 1000;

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
        return new Response(JSON.stringify({ ok: false, error: "SITE_STATS_FAILED" }), {
            status: 500,
            headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }
        });
    }
}
