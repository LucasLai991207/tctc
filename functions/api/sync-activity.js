// functions/api/sync-activity.js
// Cloudflare Pages Function — 伺服器端處理連續登入（含每週自動保簽）、在線時長、瀏覽次數、成就總數、按讚

import {
    authenticateRequest,
    atomicUpdate,
    isValidAnonId,
    jsonResponse,
    rtdbGet,
    rtdbPatch,
    rtdbPut
} from "../../server_lib/firebase_admin.js";

const ONE_DAY_MS = 24 * 60 * 60 * 1000;
const TAIPEI_OFFSET_MS = 8 * 60 * 60 * 1000;          // 台灣時間 UTC+8 凌晨 00:00 換日
const STREAK_FREEZE_COOLDOWN_DAYS = 7;
const STREAK_FREEZE_MIN_DAYS = 3;

function getTaipeiDayIndex(tsMs) {
    return Math.floor((tsMs + TAIPEI_OFFSET_MS) / ONE_DAY_MS);
}

export async function onRequestPost(context) {
    const auth = await authenticateRequest(context);
    if (auth.error) return auth.error;
    const { body, anonId, dbUrl, accessToken } = auth;

    const action = typeof body.action === "string" ? body.action : "";
    const now = Date.now();
    const meta = (await rtdbGet(dbUrl, `server_xp_meta/${anonId}`, accessToken)) || {};

    try {
        if (action === "login_streak") {
            const cur = (await rtdbGet(dbUrl, `player_stats/${anonId}`, accessToken)) || {};
            const lastTs = Number(cur.streak_last_ts) || 0;
            const prevCurrent = Number(cur.streak_current) || 0;
            const prevLongest = Number(cur.streak_longest) || 0;
            const prevTotalDays = Number(cur.streak_total_days) || 0;
            const prevLongestGap = Number(cur.longest_gap_days) || 0;
            const prevFreezeTs = Number(cur.streak_freeze_last_ts) || 0;

            let nextCurrent = prevCurrent;
            let nextLongest = prevLongest;
            let nextTotalDays = prevTotalDays;
            let nextLongestGap = prevLongestGap;
            let nextFreezeTs = prevFreezeTs;
            let nextLastTs = lastTs;
            let didWrite = false;
            let usedFreeze = false;

            if (!lastTs) {
                nextCurrent = 1;
                nextLongest = Math.max(1, prevLongest);
                nextTotalDays = Math.max(1, prevTotalDays + 1);
                nextLastTs = now;
                didWrite = true;
            } else {
                const todayIdx = getTaipeiDayIndex(now);
                const lastDayIdx = getTaipeiDayIndex(lastTs);
                const dayDiff = todayIdx - lastDayIdx;
                if (dayDiff >= 1) {
                    const freezeCooldownOk = !prevFreezeTs || (todayIdx - getTaipeiDayIndex(prevFreezeTs)) >= STREAK_FREEZE_COOLDOWN_DAYS;
                    const canAutoFreeze =
                        dayDiff === 2 &&
                        prevCurrent >= STREAK_FREEZE_MIN_DAYS &&
                        freezeCooldownOk;

                    if (dayDiff === 1) {
                        nextCurrent = prevCurrent + 1;
                    } else if (canAutoFreeze) {
                        nextCurrent = prevCurrent + 1;
                        nextFreezeTs = now;
                        usedFreeze = true;
                    } else {
                        nextCurrent = 1;
                        const gapDays = Math.max(1, Math.min(3650, dayDiff - 1));
                        if (gapDays > prevLongestGap) nextLongestGap = gapDays;
                    }

                    nextLongest = Math.max(prevLongest, nextCurrent);
                    nextTotalDays = prevTotalDays + 1;
                    nextLastTs = now;
                    didWrite = true;
                }
            }

            if (didWrite) {
                const patch = {
                    streak_current: nextCurrent,
                    streak_longest: nextLongest,
                    streak_total_days: nextTotalDays,
                    streak_last_ts: nextLastTs
                };
                if (nextLongestGap > prevLongestGap) patch.longest_gap_days = nextLongestGap;
                if (usedFreeze) patch.streak_freeze_last_ts = nextFreezeTs;
                await rtdbPatch(dbUrl, `player_stats/${anonId}`, accessToken, patch);
            }

            return jsonResponse({
                ok: true,
                wrote: didWrite,
                used_freeze: usedFreeze,
                streak_current: nextCurrent,
                streak_longest: nextLongest,
                streak_total_days: nextTotalDays,
                longest_gap_days: nextLongestGap,
                streak_last_ts: nextLastTs,
                streak_freeze_last_ts: nextFreezeTs
            });
        }

        if (action === "online_time") {
            const rawSec = Math.floor(Number(body.seconds) || 0);
            if (rawSec <= 0) return jsonResponse({ ok: true, added: 0 });
            const lastSyncTs = Number(meta.last_online_sync_ts) || 0;
            const maxAllowedByWallClock = lastSyncTs
                ? Math.min(300, Math.max(20, Math.ceil((now - lastSyncTs) / 1000) + 15))
                : 120;
            const safeSec = Math.min(rawSec, maxAllowedByWallClock);
            if (safeSec <= 0) return jsonResponse({ ok: true, added: 0 });

            await atomicUpdate(dbUrl, `player_stats/${anonId}/online_seconds`, accessToken, (cur) => (Number(cur) || 0) + safeSec);
            await rtdbPut(dbUrl, `server_xp_meta/${anonId}/last_online_sync_ts`, accessToken, now);
            return jsonResponse({ ok: true, added: safeSec });
        }

        if (action === "page_views") {
            if (now - (Number(meta.last_pv_ts) || 0) < 2000) {
                return jsonResponse({ ok: false, error: "RATE_LIMITED" }, 429);
            }
            const count = Math.max(1, Math.min(5, Math.floor(Number(body.count) || 1)));
            await Promise.all([
                atomicUpdate(dbUrl, `player_stats/${anonId}/page_views`, accessToken, (cur) => (Number(cur) || 0) + count),
                atomicUpdate(dbUrl, `site_meta/total_page_views`, accessToken, (cur) => (Number(cur) || 0) + count),
                rtdbPut(dbUrl, `server_xp_meta/${anonId}/last_pv_ts`, accessToken, now)
            ]);
            return jsonResponse({ ok: true, added: count });
        }

        if (action === "achievements_count") {
            const count = Math.max(0, Math.min(200, Math.floor(Number(body.count) || 0)));
            await atomicUpdate(dbUrl, `player_stats/${anonId}/achievements_unlocked`, accessToken, (cur) => {
                return Math.max(Number(cur) || 0, count);
            });
            return jsonResponse({ ok: true });
        }

        if (action === "like_player") {
            const targetId = typeof body.target_anon_id === "string" ? body.target_anon_id.trim() : "";
            if (!isValidAnonId(targetId) || targetId === anonId) {
                return jsonResponse({ ok: false, error: "INVALID_TARGET" }, 400);
            }
            const already = await rtdbGet(dbUrl, `player_likes/${targetId}/${anonId}`, accessToken);
            if (already === true) {
                return jsonResponse({ ok: false, error: "ALREADY_LIKED" }, 409);
            }
            await rtdbPut(dbUrl, `player_likes/${targetId}/${anonId}`, accessToken, true);
            await atomicUpdate(dbUrl, `player_stats/${targetId}/like_count`, accessToken, (cur) => (Number(cur) || 0) + 1);
            return jsonResponse({ ok: true });
        }

        return jsonResponse({ ok: false, error: "UNKNOWN_ACTION" }, 400);
    } catch (err) {
        return jsonResponse({ ok: false, error: err.message || "SERVER_ERROR" }, 500);
    }
}
