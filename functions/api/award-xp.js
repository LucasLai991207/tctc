// functions/api/award-xp.js
// Cloudflare Pages Function — 伺服器端驗證並發放 XP（零外部依賴，使用 Web Crypto RS256 + Firebase RTDB REST API）
// 所需 Cloudflare Pages 環境變數：
//   FIREBASE_CLIENT_EMAIL  (Firebase Service Account JSON 的 client_email)
//   FIREBASE_PRIVATE_KEY   (Firebase Service Account JSON 的 private_key)
// 選填環境變數：
//   FIREBASE_DATABASE_URL  (預設 https://tctc-official-default-rtdb.asia-southeast1.firebasedatabase.app)
//   FIREBASE_WEB_API_KEY   (預設前端公開 Web API Key，用於驗證 Firebase Auth ID Token)

const DEFAULT_DB_URL = "https://tctc-official-default-rtdb.asia-southeast1.firebasedatabase.app";
const DEFAULT_WEB_API_KEY = "AIzaSyCoizdcDbOjUjsx1UNjbEzm2Px2YP7-S1Q";

const SERVER_XP_TABLE = {
    stage_clear: 8,
    stage_first_clear: 35,
    chars_per_xp: 20,
    challenge_base_by_seconds: {
        30: 6,
        60: 12,
        180: 32,
        300: 50,
        600: 95
    },
    challenge_difficulty_multiplier: {
        easy: 1.0,
        medium: 1.25,
        hard: 1.5,
        extreme: 1.8
    },
    challenge_min_acc: 75,
    challenge_min_wpm: 5,
    challenge_min_chars_per_minute: 8,
    challenge_acc_bonus_threshold: 95,
    challenge_acc_bonus: 0.2,
    challenge_wpm_bonus_threshold: 60,
    challenge_wpm_bonus: 0.15,
    battle_min_chars: 10,
    battle_complete: 12,
    battle_win_human_bonus: 12,
    battle_win_bot_bonus: 6,
    daily_login: 20,
    achievement_tier: {
        bronze: 60,
        silver: 180,
        gold: 450,
        platinum: 1200,
        secret: 350
    }
};

const VALID_ACHV_KEYS = new Set([
    "login_streak", "total_days", "comeback",
    "easy_completion", "medium_completion", "hard_completion", "total_completion",
    "main_stars", "level_milestone",
    "wpm", "wpm_streak", "acc", "perfect", "acc_streak",
    "total_chars", "online_time", "page_views", "popularity",
    "secret_night_owl", "secret_perfect_main", "secret_streak_freeze"
]);

let _cachedToken = null;
let _cachedTokenExp = 0;

function jsonResponse(body, status = 200) {
    return new Response(JSON.stringify(body), {
        status,
        headers: {
            "Content-Type": "application/json; charset=utf-8",
            "Cache-Control": "no-store"
        }
    });
}

function base64UrlEncode(input) {
    const bytes = typeof input === "string"
        ? new TextEncoder().encode(input)
        : new Uint8Array(input);
    let binary = "";
    for (let i = 0; i < bytes.length; i++) {
        binary += String.fromCharCode(bytes[i]);
    }
    return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function pemToArrayBuffer(pem) {
    const cleaned = pem
        .replace(/\\n/g, "\n")
        .replace(/-----BEGIN PRIVATE KEY-----/g, "")
        .replace(/-----END PRIVATE KEY-----/g, "")
        .replace(/\s+/g, "");
    const binary = atob(cleaned);
    const buf = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
        buf[i] = binary.charCodeAt(i);
    }
    return buf.buffer;
}

async function getGoogleAccessToken(env) {
    const nowSec = Math.floor(Date.now() / 1000);
    if (_cachedToken && nowSec < _cachedTokenExp - 120) {
        return _cachedToken;
    }

    const clientEmail = env.FIREBASE_CLIENT_EMAIL;
    const privateKeyPem = env.FIREBASE_PRIVATE_KEY;
    if (!clientEmail || !privateKeyPem) {
        throw new Error("SERVER_NOT_CONFIGURED");
    }

    const header = base64UrlEncode(JSON.stringify({ alg: "RS256", typ: "JWT" }));
    const claimSet = base64UrlEncode(JSON.stringify({
        iss: clientEmail,
        scope: "https://www.googleapis.com/auth/firebase.database https://www.googleapis.com/auth/userinfo.email",
        aud: "https://oauth2.googleapis.com/token",
        iat: nowSec,
        exp: nowSec + 3600
    }));

    const signingInput = `${header}.${claimSet}`;
    const cryptoKey = await crypto.subtle.importKey(
        "pkcs8",
        pemToArrayBuffer(privateKeyPem),
        { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
        false,
        ["sign"]
    );
    const sigBuf = await crypto.subtle.sign(
        "RSASSA-PKCS1-v1_5",
        cryptoKey,
        new TextEncoder().encode(signingInput)
    );
    const jwt = `${signingInput}.${base64UrlEncode(sigBuf)}`;

    const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: `grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer&assertion=${encodeURIComponent(jwt)}`
    });
    if (!tokenRes.ok) {
        const text = await tokenRes.text();
        throw new Error(`OAUTH_FAILED:${tokenRes.status}:${text.slice(0, 120)}`);
    }
    const data = await tokenRes.json();
    _cachedToken = data.access_token;
    _cachedTokenExp = nowSec + (Number(data.expires_in) || 3600);
    return _cachedToken;
}

async function verifyFirebaseIdToken(idToken, webApiKey) {
    if (!idToken || typeof idToken !== "string") return null;
    const res = await fetch(
        `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(webApiKey)}`,
        {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ idToken })
        }
    );
    if (!res.ok) return null;
    const data = await res.json();
    const user = data && Array.isArray(data.users) ? data.users[0] : null;
    return user && user.localId ? user.localId : null;
}

async function rtdbGet(dbUrl, path, accessToken, withEtag = false) {
    const headers = { Authorization: `Bearer ${accessToken}` };
    if (withEtag) headers["X-Firebase-ETag"] = "true";
    const res = await fetch(`${dbUrl}/${path}.json`, { headers });
    if (!res.ok) throw new Error(`RTDB_GET_FAILED:${res.status}`);
    const val = await res.json();
    if (!withEtag) return val;
    return { val, etag: res.headers.get("ETag") };
}

async function rtdbPut(dbUrl, path, accessToken, value, ifMatchEtag = null) {
    const headers = {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json"
    };
    if (ifMatchEtag) headers["If-Match"] = ifMatchEtag;
    const res = await fetch(`${dbUrl}/${path}.json`, {
        method: "PUT",
        headers,
        body: JSON.stringify(value)
    });
    return res;
}

async function atomicIncrementXp(dbUrl, anonId, accessToken, delta) {
    const path = `player_stats/${anonId}/xp`;
    for (let attempt = 0; attempt < 5; attempt++) {
        const { val, etag } = await rtdbGet(dbUrl, path, accessToken, true);
        const before = (typeof val === "number" && !Number.isNaN(val)) ? val : 0;
        const after = before + Math.round(delta);
        const putRes = await rtdbPut(dbUrl, path, accessToken, after, etag);
        if (putRes.ok) {
            return { xp_before: before, xp_after: after, gained: after - before };
        }
        if (putRes.status !== 412) {
            throw new Error(`RTDB_PUT_FAILED:${putRes.status}`);
        }
    }
    throw new Error("RTDB_CONTENTION");
}

function sanitizeKey(str, maxLen = 64) {
    if (typeof str !== "string") return "";
    return str.trim().replace(/[.$#[\]/]/g, "_").slice(0, maxLen);
}

export async function onRequestPost(context) {
    const { request, env } = context;

    if (!env.FIREBASE_CLIENT_EMAIL || !env.FIREBASE_PRIVATE_KEY) {
        return jsonResponse({ ok: false, error: "SERVER_NOT_CONFIGURED" }, 503);
    }

    const authHeader = request.headers.get("Authorization") || "";
    const idToken = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
    const webApiKey = env.FIREBASE_WEB_API_KEY || DEFAULT_WEB_API_KEY;
    const dbUrl = (env.FIREBASE_DATABASE_URL || DEFAULT_DB_URL).replace(/\/+$/, "");

    let body;
    try {
        body = await request.json();
    } catch {
        return jsonResponse({ ok: false, error: "INVALID_JSON" }, 400);
    }

    const uid = await verifyFirebaseIdToken(idToken, webApiKey);
    if (!uid) {
        return jsonResponse({ ok: false, error: "UNAUTHORIZED" }, 401);
    }

    const anonId = typeof body.anon_id === "string" ? body.anon_id.trim() : "";
    if (!/^[a-zA-Z0-9_-]{4,64}$/.test(anonId)) {
        return jsonResponse({ ok: false, error: "INVALID_ANON_ID" }, 400);
    }

    let accessToken;
    try {
        accessToken = await getGoogleAccessToken(env);
    } catch (err) {
        return jsonResponse({ ok: false, error: err.message || "TOKEN_ERROR" }, 500);
    }

    // 若此 uid 已綁定正式帳號，強制驗證 anon_id 必須吻合，防止替他人刷分
    const accountRec = await rtdbGet(dbUrl, `accounts/${uid}`, accessToken);
    if (accountRec && accountRec.anon_id && accountRec.anon_id !== anonId) {
        return jsonResponse({ ok: false, error: "ANON_ID_MISMATCH" }, 403);
    }

    const action = typeof body.action === "string" ? body.action : "";
    const meta = (await rtdbGet(dbUrl, `server_xp_meta/${anonId}`, accessToken)) || {};
    const now = Date.now();
    let xpAmount = 0;
    const metaUpdates = {};

    if (action === "stage_clear") {
        const lastTs = Number(meta.last_stage_ts) || 0;
        if (now - lastTs < 3500) {
            return jsonResponse({ ok: false, error: "RATE_LIMITED" }, 429);
        }
        xpAmount = SERVER_XP_TABLE.stage_clear;
        metaUpdates.last_stage_ts = now;

    } else if (action === "stage_first_clear") {
        const stageKey = sanitizeKey(String(body.stageId || ""), 32);
        if (!stageKey) return jsonResponse({ ok: false, error: "MISSING_STAGE_ID" }, 400);
        const claimedMap = meta.first_clears || {};
        if (claimedMap[stageKey]) {
            return jsonResponse({ ok: true, xp_before: 0, xp_after: 0, gained: 0, duplicate: true });
        }
        xpAmount = SERVER_XP_TABLE.stage_first_clear;
        metaUpdates[`first_clears/${stageKey}`] = now;

    } else if (action === "chars_bonus") {
        const lastTs = Number(meta.last_chars_ts) || 0;
        if (now - lastTs < 2500) {
            return jsonResponse({ ok: false, error: "RATE_LIMITED" }, 429);
        }
        const chars = Math.max(0, Math.min(1000, Math.floor(Number(body.chars) || 0)));
        xpAmount = Math.floor(chars / SERVER_XP_TABLE.chars_per_xp);
        metaUpdates.last_chars_ts = now;

    } else if (action === "challenge_complete") {
        const seconds = Number(body.seconds) || 0;
        const difficulty = String(body.difficulty || "");
        const wpm = Number(body.wpm) || 0;
        const acc = Number(body.acc) || 0;
        const correctChars = Math.max(0, Math.floor(Number(body.correctChars) || 0));

        const base = SERVER_XP_TABLE.challenge_base_by_seconds[seconds];
        const mult = SERVER_XP_TABLE.challenge_difficulty_multiplier[difficulty];
        if (!base || !mult || wpm < 0 || wpm >= 300 || acc < 0 || acc > 100) {
            return jsonResponse({ ok: false, error: "INVALID_CHALLENGE_PAYLOAD" }, 400);
        }
        const minCooldownMs = Math.min(20000, Math.floor(seconds * 400));
        const lastTs = Number(meta.last_challenge_ts) || 0;
        if (now - lastTs < minCooldownMs) {
            return jsonResponse({ ok: false, error: "RATE_LIMITED" }, 429);
        }

        const minChars = Math.max(4, Math.round((seconds / 60) * SERVER_XP_TABLE.challenge_min_chars_per_minute));
        if (acc >= SERVER_XP_TABLE.challenge_min_acc && wpm >= SERVER_XP_TABLE.challenge_min_wpm && correctChars >= minChars) {
            let quality = 1.0;
            if (acc >= SERVER_XP_TABLE.challenge_acc_bonus_threshold) quality += SERVER_XP_TABLE.challenge_acc_bonus;
            if (wpm >= SERVER_XP_TABLE.challenge_wpm_bonus_threshold) quality += SERVER_XP_TABLE.challenge_wpm_bonus;
            xpAmount = Math.round(base * mult * quality);
        }
        metaUpdates.last_challenge_ts = now;

    } else if (action === "battle_complete") {
        const lastTs = Number(meta.last_battle_ts) || 0;
        if (now - lastTs < 10000) {
            return jsonResponse({ ok: false, error: "RATE_LIMITED" }, 429);
        }
        const correctChars = Math.max(0, Math.floor(Number(body.correctChars) || 0));
        const didWin = !!body.didWin;
        const isBotMatch = !!body.isBotMatch;
        if (correctChars >= SERVER_XP_TABLE.battle_min_chars) {
            xpAmount = SERVER_XP_TABLE.battle_complete + (didWin ? (isBotMatch ? SERVER_XP_TABLE.battle_win_bot_bonus : SERVER_XP_TABLE.battle_win_human_bonus) : 0);
        }
        metaUpdates.last_battle_ts = now;

    } else if (action === "daily_login") {
        const lastDaily = Number(meta.last_daily_ts) || 0;
        if (now - lastDaily < 20 * 60 * 60 * 1000) {
            return jsonResponse({ ok: true, xp_before: 0, xp_after: 0, gained: 0, duplicate: true });
        }
        xpAmount = SERVER_XP_TABLE.daily_login;
        metaUpdates.last_daily_ts = now;

    } else if (action === "achievement_unlock") {
        const achvKey = sanitizeKey(String(body.achvKey || ""), 40);
        const tier = String(body.tier || "");
        if (!VALID_ACHV_KEYS.has(achvKey) || !SERVER_XP_TABLE.achievement_tier[tier]) {
            return jsonResponse({ ok: false, error: "INVALID_ACHIEVEMENT" }, 400);
        }
        const claimKey = `${achvKey}_${tier}`;
        const claimedAchvs = meta.achievements || {};
        if (claimedAchvs[claimKey]) {
            return jsonResponse({ ok: true, xp_before: 0, xp_after: 0, gained: 0, duplicate: true });
        }
        xpAmount = SERVER_XP_TABLE.achievement_tier[tier];
        metaUpdates[`achievements/${claimKey}`] = now;

    } else {
        return jsonResponse({ ok: false, error: "UNKNOWN_ACTION" }, 400);
    }

    if (xpAmount <= 0) {
        return jsonResponse({ ok: true, xp_before: 0, xp_after: 0, gained: 0 });
    }

    try {
        const result = await atomicIncrementXp(dbUrl, anonId, accessToken, xpAmount);
        await Promise.all(
            Object.keys(metaUpdates).map((subPath) =>
                rtdbPut(dbUrl, `server_xp_meta/${anonId}/${subPath}`, accessToken, metaUpdates[subPath])
            )
        );
        return jsonResponse({ ok: true, ...result });
    } catch (err) {
        return jsonResponse({ ok: false, error: err.message || "WRITE_FAILED" }, 500);
    }
}
