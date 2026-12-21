// functions/api/_firebase_admin.js
// Cloudflare Pages Functions 共用工具模組（檔名底線開頭，不會被註冊成公開路由）
// 負責：Firebase Service Account RS256 OAuth2 簽章、ID Token 驗證、RTDB REST 讀寫與 ETag 原子更新

export const DEFAULT_DB_URL = "https://tctc-official-default-rtdb.asia-southeast1.firebasedatabase.app";
export const DEFAULT_WEB_API_KEY = "AIzaSyCoizdcDbOjUjsx1UNjbEzm2Px2YP7-S1Q";

let _cachedToken = null;
let _cachedTokenExp = 0;

export function jsonResponse(body, status = 200) {
    return new Response(JSON.stringify(body), {
        status,
        headers: {
            "Content-Type": "application/json; charset=utf-8",
            "Cache-Control": "no-store"
        }
    });
}

export function sanitizeKey(str, maxLen = 64) {
    if (typeof str !== "string") return "";
    return str.trim().replace(/[.$#[\]/]/g, "_").slice(0, maxLen);
}

export function isValidAnonId(id) {
    return typeof id === "string" && /^[a-zA-Z0-9_-]{4,64}$/.test(id.trim());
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

export async function getGoogleAccessToken(env) {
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

export async function verifyFirebaseIdToken(idToken, webApiKey) {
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

export async function rtdbGet(dbUrl, path, accessToken, withEtag = false) {
    const headers = { Authorization: `Bearer ${accessToken}` };
    if (withEtag) headers["X-Firebase-ETag"] = "true";
    const res = await fetch(`${dbUrl}/${path}.json`, { headers });
    if (!res.ok) throw new Error(`RTDB_GET_FAILED:${res.status}`);
    const val = await res.json();
    if (!withEtag) return val;
    return { val, etag: res.headers.get("ETag") };
}

export async function rtdbPut(dbUrl, path, accessToken, value, ifMatchEtag = null) {
    const headers = {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json"
    };
    if (ifMatchEtag) headers["If-Match"] = ifMatchEtag;
    return fetch(`${dbUrl}/${path}.json`, {
        method: "PUT",
        headers,
        body: JSON.stringify(value)
    });
}

export async function rtdbPatch(dbUrl, path, accessToken, partialObj) {
    return fetch(`${dbUrl}/${path}.json`, {
        method: "PATCH",
        headers: {
            Authorization: `Bearer ${accessToken}`,
            "Content-Type": "application/json"
        },
        body: JSON.stringify(partialObj)
    });
}

// 使用 ETag 樂觀鎖實現 RTDB 原子更新（最多重試 5 次）
export async function atomicUpdate(dbUrl, path, accessToken, updaterFn) {
    for (let attempt = 0; attempt < 5; attempt++) {
        const { val, etag } = await rtdbGet(dbUrl, path, accessToken, true);
        const nextVal = updaterFn(val);
        if (nextVal === undefined) {
            return { committed: false, before: val, after: val };
        }
        const putRes = await rtdbPut(dbUrl, path, accessToken, nextVal, etag);
        if (putRes.ok) {
            return { committed: true, before: val, after: nextVal };
        }
        if (putRes.status !== 412) {
            throw new Error(`RTDB_PUT_FAILED:${putRes.status}`);
        }
    }
    throw new Error("RTDB_CONTENTION");
}

// 統一解析請求、驗證 Firebase ID Token、取得 Admin Token 與驗證 anon_id 歸屬
export async function authenticateRequest(context) {
    const { request, env } = context;
    if (!env.FIREBASE_CLIENT_EMAIL || !env.FIREBASE_PRIVATE_KEY) {
        return { error: jsonResponse({ ok: false, error: "SERVER_NOT_CONFIGURED" }, 503) };
    }

    const authHeader = request.headers.get("Authorization") || "";
    const idToken = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
    const webApiKey = env.FIREBASE_WEB_API_KEY || DEFAULT_WEB_API_KEY;
    const dbUrl = (env.FIREBASE_DATABASE_URL || DEFAULT_DB_URL).replace(/\/+$/, "");

    let body;
    try {
        body = await request.json();
    } catch {
        return { error: jsonResponse({ ok: false, error: "INVALID_JSON" }, 400) };
    }

    const uid = await verifyFirebaseIdToken(idToken, webApiKey);
    if (!uid) {
        return { error: jsonResponse({ ok: false, error: "UNAUTHORIZED" }, 401) };
    }

    const anonId = typeof body.anon_id === "string" ? body.anon_id.trim() : "";
    if (!isValidAnonId(anonId)) {
        return { error: jsonResponse({ ok: false, error: "INVALID_ANON_ID" }, 400) };
    }

    let accessToken;
    try {
        accessToken = await getGoogleAccessToken(env);
    } catch (err) {
        return { error: jsonResponse({ ok: false, error: err.message || "TOKEN_ERROR" }, 500) };
    }

    // 若此 uid 已綁定正式帳號，強制檢查 anon_id 必須吻合
    const accountRec = await rtdbGet(dbUrl, `accounts/${uid}`, accessToken);
    if (accountRec && accountRec.anon_id && accountRec.anon_id !== anonId) {
        return { error: jsonResponse({ ok: false, error: "ANON_ID_MISMATCH" }, 403) };
    }

    // 防止匿名帳號冒用其他玩家已綁定的 anon_id
    const ownerUid = await rtdbGet(dbUrl, `server_xp_meta/${anonId}/owner_uid`, accessToken);
    const isVerifiedAccountOwner = !!(accountRec && accountRec.anon_id === anonId);
    if (isVerifiedAccountOwner) {
        if (ownerUid !== uid) {
            await rtdbPut(dbUrl, `server_xp_meta/${anonId}/owner_uid`, accessToken, uid);
        }
    } else if (ownerUid && ownerUid !== uid) {
        return { error: jsonResponse({ ok: false, error: "ANON_ID_MISMATCH" }, 403) };
    } else if (!ownerUid) {
        await rtdbPut(dbUrl, `server_xp_meta/${anonId}/owner_uid`, accessToken, uid);
    }

    return { body, uid, anonId, dbUrl, accessToken };
}
