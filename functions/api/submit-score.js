// functions/api/submit-score.js
// Cloudflare Pages Function — 伺服器端驗證排行榜分數與所有打字統計（主線 / 挑戰 / 對戰 / 關卡數 / 字數 / 注音鍵數）

import {
    authenticateRequest,
    atomicUpdate,
    jsonResponse,
    rtdbGet,
    rtdbPatch,
    rtdbPut,
    sanitizeKey
} from "../../server_lib/firebase_admin.js";

function sanitizeName(name) {
    const s = typeof name === "string" ? name.trim() : "";
    return (s || "訪客").slice(0, 20);
}

function sanitizeRawStats(raw) {
    if (!raw || typeof raw !== "object") return {};
    const out = {};
    if (typeof raw.session_id === "string") out.session_id = raw.session_id.slice(0, 60);
    const numFields = [
        ["keydown_count", 0, 100000],
        ["composition_update_count", 0, 100000],
        ["untrusted_key_events", 0, 100000],
        ["correct", 0, 100000],
        ["wrong", 0, 100000],
        ["duration_seconds", 0, 86400],
        ["correction_count", 0, 100000],
        ["skip_count", 0, 100000]
    ];
    for (const [k, min, max] of numFields) {
        if (typeof raw[k] === "number" && !Number.isNaN(raw[k])) {
            out[k] = Math.max(min, Math.min(max, raw[k]));
        }
    }
    if (typeof raw.is_mobile === "boolean") {
        out.is_mobile = raw.is_mobile;
    }
    return out;
}

function validateScoreNumbers(wpm, acc, raw) {
    if (typeof wpm !== "number" || Number.isNaN(wpm) || wpm < 0 || wpm >= 300) {
        return "INVALID_WPM";
    }
    if (typeof acc !== "number" || Number.isNaN(acc) || acc < 0 || acc > 100) {
        return "INVALID_ACC";
    }
    if (raw && typeof raw.untrusted_key_events === "number" && raw.untrusted_key_events > 0) {
        return "UNTRUSTED_EVENTS_DETECTED";
    }
    if (raw && typeof raw.keydown_count === "number" && typeof raw.correct === "number") {
        const compCount = typeof raw.composition_update_count === "number" ? raw.composition_update_count : 0;
        if (raw.is_mobile === true) {
            if (raw.correct >= 20 && Math.max(raw.keydown_count, compCount) < Math.ceil(raw.correct * 0.25)) {
                return "VOICE_OR_NON_KEYBOARD_INPUT";
            }
        } else if (raw.correct >= 10 && raw.keydown_count < Math.ceil(raw.correct * 0.7)) {
            return "VOICE_OR_NON_KEYBOARD_INPUT";
        }
    }
    if (raw && typeof raw.duration_seconds === "number" && raw.duration_seconds > 0 && typeof raw.correct === "number") {
        // 寬鬆上限防明顯偽造：單鍵節奏模式 3 鍵＝1 字，高手短衝可達 700+ 鍵/分，門檻設 900 防誤殺
        const cpm = (raw.correct / raw.duration_seconds) * 60;
        if (wpm > 40 && raw.correct > 0 && cpm > 900) {
            return "IMPLAUSIBLE_SPEED";
        }
    }
    return null;
}

async function upsertBestLeaderboard(dbUrl, accessToken, nodePath, bucketId, publicId, playerName, wpm, acc, rawStats, now) {
    const entryPath = `${nodePath}/${bucketId}/${publicId}`;
    return atomicUpdate(dbUrl, entryPath, accessToken, (current) => {
        if (!current) {
            return Object.assign({
                name: playerName,
                wpm,
                acc,
                timestamp: now
            }, rawStats);
        }
        const isNewBest = wpm > (Number(current.wpm) || 0);
        const entry = {
            name: playerName,
            wpm: isNewBest ? wpm : current.wpm,
            acc: isNewBest ? acc : current.acc,
            timestamp: isNewBest ? now : current.timestamp
        };
        if (isNewBest) {
            Object.assign(entry, rawStats);
        } else {
            for (const k of ["correct", "wrong", "duration_seconds", "correction_count", "skip_count"]) {
                if (current[k] !== undefined) entry[k] = current[k];
            }
        }
        return entry;
    });
}

export async function onRequestPost(context) {
    const auth = await authenticateRequest(context);
    if (auth.error) return auth.error;
    const { body, anonId, dbUrl, accessToken } = auth;

    const action = typeof body.action === "string" ? body.action : "";
    const now = Date.now();
    const meta = (await rtdbGet(dbUrl, `server_xp_meta/${anonId}`, accessToken)) || {};

    try {
        if (action === "main_leaderboard") {
            if (now - (Number(meta.last_lb_ts) || 0) < 2500) {
                return jsonResponse({ ok: false, error: "RATE_LIMITED" }, 429);
            }
            const bucketId = sanitizeKey(String(body.bucket_id || ""), 64);
            const publicId = sanitizeKey(String(body.public_id || ""), 32);
            const playerName = sanitizeName(body.name);
            const wpm = Number(body.wpm);
            const acc = Number(body.acc) || 0;
            const rawStats = sanitizeRawStats(body.raw_stats);
            if (!bucketId || publicId.length !== 32) {
                return jsonResponse({ ok: false, error: "INVALID_PARAMS" }, 400);
            }
            const errMsg = validateScoreNumbers(wpm, acc, rawStats);
            if (errMsg) return jsonResponse({ ok: false, error: errMsg }, 400);

            await upsertBestLeaderboard(dbUrl, accessToken, "leaderboard", bucketId, publicId, playerName, wpm, acc, rawStats, now);
            await rtdbPut(dbUrl, `server_xp_meta/${anonId}/last_lb_ts`, accessToken, now);
            return jsonResponse({ ok: true });
        }

        if (action === "challenge_leaderboard") {
            if (now - (Number(meta.last_cg_lb_ts) || 0) < 4000) {
                return jsonResponse({ ok: false, error: "RATE_LIMITED" }, 429);
            }
            const bucketId = sanitizeKey(String(body.bucket_id || ""), 64);
            const publicId = sanitizeKey(String(body.public_id || ""), 32);
            const playerName = sanitizeName(body.name);
            const wpm = Number(body.wpm);
            const acc = Number(body.acc) || 0;
            const rawStats = sanitizeRawStats(body.raw_stats);
            if (!bucketId || publicId.length !== 32) {
                return jsonResponse({ ok: false, error: "INVALID_PARAMS" }, 400);
            }
            const errMsg = validateScoreNumbers(wpm, acc, rawStats);
            if (errMsg) return jsonResponse({ ok: false, error: errMsg }, 400);

            // 1. 寫入排行榜
            await upsertBestLeaderboard(dbUrl, accessToken, "challenge_leaderboard", bucketId, publicId, playerName, wpm, acc, rawStats, now);

            // 2. 原子更新挑戰成就統計欄位
            const curStats = (await rtdbGet(dbUrl, `player_stats/${anonId}`, accessToken)) || {};
            const patch = {};
            patch.best_challenge_wpm = Math.max(Number(curStats.best_challenge_wpm) || 0, wpm);

            const winArr = Array.isArray(curStats.recent_challenge_wpm_window)
                ? curStats.recent_challenge_wpm_window.slice(-6)
                : [];
            winArr.push(wpm);
            patch.recent_challenge_wpm_window = winArr;
            if (winArr.length >= 7) {
                const winMin = Math.min(...winArr);
                patch.high_wpm_streak = Math.max(Number(curStats.high_wpm_streak) || 0, winMin);
            }

            patch.best_challenge_acc = Math.max(Number(curStats.best_challenge_acc) || 0, acc);
            if (acc >= 100) {
                patch.perfect_challenge_count = (Number(curStats.perfect_challenge_count) || 0) + 1;
            }
            const nextAccStreak = acc >= 90 ? (Number(curStats.challenge_acc_streak_current) || 0) + 1 : 0;
            patch.challenge_acc_streak_current = nextAccStreak;
            patch.high_acc_challenge_streak = Math.max(Number(curStats.high_acc_challenge_streak) || 0, nextAccStreak);

            await rtdbPatch(dbUrl, `player_stats/${anonId}`, accessToken, patch);
            await rtdbPut(dbUrl, `server_xp_meta/${anonId}/last_cg_lb_ts`, accessToken, now);
            return jsonResponse({ ok: true });
        }

        if (action === "main_stats") {
            const wpm = Number(body.wpm);
            const acc = Number(body.acc) || 0;
            if (Number.isNaN(wpm) || wpm < 0 || wpm >= 300 || acc < 0 || acc > 100) {
                return jsonResponse({ ok: false, error: "INVALID_STATS" }, 400);
            }
            const cur = (await rtdbGet(dbUrl, `player_stats/${anonId}`, accessToken)) || {};
            const wpmSum = (Number(cur.wpm_sum) || 0) + wpm;
            const wpmCount = (Number(cur.wpm_count) || 0) + 1;
            const accSum = (Number(cur.acc_sum) || 0) + acc;
            const accCount = (Number(cur.acc_count) || 0) + 1;
            const patch = {
                wpm_sum: wpmSum,
                wpm_count: wpmCount,
                avg_wpm: Math.round((wpmSum / wpmCount) * 10) / 10,
                acc_sum: accSum,
                acc_count: accCount,
                avg_acc: Math.round((accSum / accCount) * 10) / 10
            };
            if (typeof body.name === "string" && body.name.trim()) patch.name = sanitizeName(body.name);
            if (typeof body.public_id === "string" && body.public_id.length === 32) patch.public_id = body.public_id;
            await rtdbPatch(dbUrl, `player_stats/${anonId}`, accessToken, patch);
            return jsonResponse({ ok: true });
        }

        if (action === "challenge_stats") {
            const wpm = Number(body.wpm);
            const acc = Number(body.acc) || 0;
            if (Number.isNaN(wpm) || wpm < 0 || wpm >= 300 || acc < 0 || acc > 100) {
                return jsonResponse({ ok: false, error: "INVALID_STATS" }, 400);
            }
            const cur = (await rtdbGet(dbUrl, `player_stats/${anonId}`, accessToken)) || {};
            const wpmSum = (Number(cur.cg_wpm_sum) || 0) + wpm;
            const wpmCount = (Number(cur.cg_wpm_count) || 0) + 1;
            const accSum = (Number(cur.cg_acc_sum) || 0) + acc;
            const accCount = (Number(cur.cg_acc_count) || 0) + 1;
            await rtdbPatch(dbUrl, `player_stats/${anonId}`, accessToken, {
                cg_wpm_sum: wpmSum,
                cg_wpm_count: wpmCount,
                avg_challenge_wpm: Math.round((wpmSum / wpmCount) * 10) / 10,
                cg_acc_sum: accSum,
                cg_acc_count: accCount,
                avg_challenge_acc: Math.round((accSum / accCount) * 10) / 10
            });
            return jsonResponse({ ok: true });
        }

        if (action === "battle_stats") {
            const wpm = Number(body.wpm);
            if (Number.isNaN(wpm) || wpm < 0 || wpm >= 300) {
                return jsonResponse({ ok: false, error: "INVALID_WPM" }, 400);
            }
            const cur = (await rtdbGet(dbUrl, `player_stats/${anonId}`, accessToken)) || {};
            const sum = (Number(cur.battle_wpm_sum) || 0) + wpm;
            const count = (Number(cur.battle_wpm_count) || 0) + 1;
            const avg = Math.round((sum / count) * 10) / 10;
            await rtdbPatch(dbUrl, `player_stats/${anonId}`, accessToken, {
                battle_wpm_sum: sum,
                battle_wpm_count: count,
                avg_battle_wpm: avg
            });
            return jsonResponse({ ok: true, avg_battle_wpm: avg });
        }

        if (action === "stage_completion") {
            const difficulty = String(body.difficulty || "");
            const stageKey = sanitizeKey(String(body.stageId || ""), 32);
            if (!["easy", "medium", "hard"].includes(difficulty) || !stageKey) {
                return jsonResponse({ ok: false, error: "INVALID_STAGE" }, 400);
            }
            if (meta.stage_counts && meta.stage_counts[stageKey]) {
                return jsonResponse({ ok: true, duplicate: true });
            }
            const field = `stages_completed_${difficulty}`;
            await atomicUpdate(dbUrl, `player_stats/${anonId}/${field}`, accessToken, (cur) => (Number(cur) || 0) + 1);
            await rtdbPut(dbUrl, `server_xp_meta/${anonId}/stage_counts/${stageKey}`, accessToken, now);
            return jsonResponse({ ok: true });
        }

        if (action === "chars_typed") {
            if (now - (Number(meta.last_chars_stat_ts) || 0) < 2000) {
                return jsonResponse({ ok: false, error: "RATE_LIMITED" }, 429);
            }
            const count = Math.max(0, Math.min(2000, Math.round(Number(body.count) || 0)));
            if (count <= 0) return jsonResponse({ ok: true });
            await atomicUpdate(dbUrl, `player_stats/${anonId}/total_chars_typed`, accessToken, (cur) => (Number(cur) || 0) + count);
            await rtdbPut(dbUrl, `server_xp_meta/${anonId}/last_chars_stat_ts`, accessToken, now);
            return jsonResponse({ ok: true });
        }

        if (action === "zhuyin_keys") {
            if (now - (Number(meta.last_zhuyin_ts) || 0) < 2000) {
                return jsonResponse({ ok: false, error: "RATE_LIMITED" }, 429);
            }
            const count = Math.max(0, Math.min(6000, Math.round(Number(body.count) || 0)));
            if (count <= 0) return jsonResponse({ ok: true });
            await atomicUpdate(dbUrl, `player_stats/${anonId}/total_zhuyin_keys_typed`, accessToken, (cur) => (Number(cur) || 0) + count);
            await rtdbPut(dbUrl, `server_xp_meta/${anonId}/last_zhuyin_ts`, accessToken, now);
            return jsonResponse({ ok: true });
        }

        return jsonResponse({ ok: false, error: "UNKNOWN_ACTION" }, 400);
    } catch (err) {
        return jsonResponse({ ok: false, error: err.message || "SERVER_ERROR" }, 500);
    }
}
