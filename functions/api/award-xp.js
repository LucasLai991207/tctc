// functions/api/award-xp.js
// Cloudflare Pages Function — 伺服器端驗算並發放 XP（使用共用 _firebase_admin.js）

import {
    authenticateRequest,
    atomicUpdate,
    jsonResponse,
    rtdbGet,
    rtdbPut,
    sanitizeKey
} from "../../server_lib/firebase_admin.js";

const SERVER_XP_TABLE = {
    stage_clear: 8,
    stage_first_clear: 35,
    chars_per_xp: 20,
    challenge_base_by_seconds: { 30: 6, 60: 12, 180: 32, 300: 50, 600: 95 },
    challenge_difficulty_multiplier: { easy: 1.0, medium: 1.25, hard: 1.5, extreme: 1.8 },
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
    "secret_flawless_marathon", "secret_hard_perfect", "secret_battle_flawless",
    "secret_night_owl", "secret_streak_freeze", "secret_stage_grinder"
]);

export async function onRequestPost(context) {
    const auth = await authenticateRequest(context);
    if (auth.error) return auth.error;
    const { body, anonId, dbUrl, accessToken } = auth;

    const action = typeof body.action === "string" ? body.action : "";
    const meta = (await rtdbGet(dbUrl, `server_xp_meta/${anonId}`, accessToken)) || {};
    const now = Date.now();
    let xpAmount = 0;
    const metaUpdates = {};

    if (action === "stage_clear") {
        const lastTs = Number(meta.last_stage_ts) || 0;
        if (now - lastTs < 3500) return jsonResponse({ ok: false, error: "RATE_LIMITED" }, 429);
        xpAmount = SERVER_XP_TABLE.stage_clear;
        metaUpdates.last_stage_ts = now;

    } else if (action === "stage_first_clear") {
        const stageKey = sanitizeKey(String(body.stageId || ""), 32);
        if (!/^[1-3]-\d{1,2}-\d{1,2}$/.test(stageKey)) {
            return jsonResponse({ ok: false, error: "INVALID_STAGE_ID" }, 400);
        }
        if (now - (Number(meta.last_first_clear_ts) || 0) < 2500) {
            return jsonResponse({ ok: false, error: "RATE_LIMITED" }, 429);
        }
        if (meta.first_clears && meta.first_clears[stageKey]) {
            return jsonResponse({ ok: true, xp_before: 0, xp_after: 0, gained: 0, duplicate: true });
        }
        xpAmount = SERVER_XP_TABLE.stage_first_clear;
        metaUpdates[`first_clears/${stageKey}`] = now;
        metaUpdates.last_first_clear_ts = now;

    } else if (action === "chars_bonus") {
        const lastTs = Number(meta.last_chars_ts) || 0;
        if (now - lastTs < 2500) return jsonResponse({ ok: false, error: "RATE_LIMITED" }, 429);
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
        if (now - (Number(meta.last_challenge_ts) || 0) < minCooldownMs) {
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
        if (now - (Number(meta.last_battle_ts) || 0) < 10000) {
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
        const lastDailyTs = Number(meta.last_daily_ts) || 0;
        const taipeiOffsetMs = 8 * 60 * 60 * 1000;
        const oneDayMs = 24 * 60 * 60 * 1000;
        const todayIdx = Math.floor((now + taipeiOffsetMs) / oneDayMs);
        const lastDailyIdx = lastDailyTs > 0 ? Math.floor((lastDailyTs + taipeiOffsetMs) / oneDayMs) : -1;
        if (todayIdx <= lastDailyIdx) {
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
        if (now - (Number(meta.last_achv_ts) || 0) < 1500) {
            return jsonResponse({ ok: false, error: "RATE_LIMITED" }, 429);
        }
        const claimKey = `${achvKey}_${tier}`;
        if (meta.achievements && meta.achievements[claimKey]) {
            return jsonResponse({ ok: true, xp_before: 0, xp_after: 0, gained: 0, duplicate: true });
        }
        xpAmount = SERVER_XP_TABLE.achievement_tier[tier];
        metaUpdates[`achievements/${claimKey}`] = now;
        metaUpdates.last_achv_ts = now;

    } else {
        return jsonResponse({ ok: false, error: "UNKNOWN_ACTION" }, 400);
    }

    if (xpAmount <= 0) {
        return jsonResponse({ ok: true, xp_before: 0, xp_after: 0, gained: 0 });
    }

    try {
        const res = await atomicUpdate(dbUrl, `player_stats/${anonId}/xp`, accessToken, (cur) => {
            const before = (typeof cur === "number" && !Number.isNaN(cur)) ? cur : 0;
            return before + Math.round(xpAmount);
        });
        await Promise.all(
            Object.keys(metaUpdates).map((subPath) =>
                rtdbPut(dbUrl, `server_xp_meta/${anonId}/${subPath}`, accessToken, metaUpdates[subPath])
            )
        );
        const xpBefore = (typeof res.before === "number") ? res.before : 0;
        const xpAfter = (typeof res.after === "number") ? res.after : xpBefore;
        return jsonResponse({ ok: true, xp_before: xpBefore, xp_after: xpAfter, gained: xpAfter - xpBefore });
    } catch (err) {
        return jsonResponse({ ok: false, error: err.message || "WRITE_FAILED" }, 500);
    }
}
