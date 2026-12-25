/* ============================================================
   TCTC 2.0 個人幽靈重播模組（精簡取樣 + 本地快取 + 雲端單筆同步）
   ============================================================ */
(function (global) {
    const STEP = 5
    const MODE_STORAGE_KEY = "tctc_ghost_mode"
    const SPEED_STORAGE_KEY = "tctc_ghost_speed"
    const LOCAL_KEY_PREFIX = "tctc_ghost_"
    const CLOUD_ROOT = "ghost_replays"
    const VALID_MODES = ["off", "timer", "last", "best"]
    const VALID_SPEEDS = [1, 1.05, 1.1]

    function getLoggedInUid() {
        let user = null
        try {
            if (typeof firebase !== "undefined" && typeof firebase.auth === "function") {
                user = firebase.auth().currentUser || null
            }
        } catch (e) {}
        if (!user && typeof _tctc_current_auth_user !== "undefined") {
            user = _tctc_current_auth_user || null
        }
        // 匿名訪客（signInAnonymously）嚴格視為未登入，禁止讀寫雲端節點以節省額度
        if (!user || user.isAnonymous || !user.uid) return null
        return user.uid
    }

    function getMode(defaultFallback) {
        try {
            const raw = localStorage.getItem(MODE_STORAGE_KEY)
            if (VALID_MODES.indexOf(raw) !== -1) return raw
        } catch (e) {}
        if (VALID_MODES.indexOf(defaultFallback) !== -1) return defaultFallback
        return "last"
    }

    function setMode(mode) {
        const safe = VALID_MODES.indexOf(mode) !== -1 ? mode : "last"
        try {
            localStorage.setItem(MODE_STORAGE_KEY, safe)
        } catch (e) {}
        return safe
    }

    function getSpeedMultiplier() {
        try {
            const raw = Number(localStorage.getItem(SPEED_STORAGE_KEY))
            if (VALID_SPEEDS.indexOf(raw) !== -1) return raw
        } catch (e) {}
        return 1
    }

    function setSpeedMultiplier(val) {
        const num = Number(val)
        const safe = VALID_SPEEDS.indexOf(num) !== -1 ? num : 1
        try {
            localStorage.setItem(SPEED_STORAGE_KEY, String(safe))
        } catch (e) {}
        return safe
    }

    function expectedPointCount(len, step) {
        const safeStep = step || STEP
        if (!len || len <= 0) return 0
        return Math.ceil(len / safeStep) + 1
    }

    function isValidRecord(rec, expectedLen) {
        if (!rec || typeof rec !== "object") return false
        if (typeof rec.wpm !== "number" || !Number.isFinite(rec.wpm) || rec.wpm < 0 || rec.wpm > 300) return false
        if (typeof rec.acc !== "number" || !Number.isFinite(rec.acc) || rec.acc < 0 || rec.acc > 100) return false
        if (typeof rec.len !== "number" || !Number.isInteger(rec.len) || rec.len <= 0 || rec.len > 1000) return false
        if (rec.step !== STEP) return false
        if (typeof rec.updatedAt !== "number" || !Number.isFinite(rec.updatedAt) || rec.updatedAt <= 0) return false
        if (!Array.isArray(rec.points)) return false
        if (typeof expectedLen === "number" && expectedLen > 0 && rec.len !== expectedLen) return false
        if (rec.points.length !== expectedPointCount(rec.len, rec.step)) return false
        for (let i = 0; i < rec.points.length; i++) {
            const pt = rec.points[i]
            if (typeof pt !== "number" || !Number.isFinite(pt) || pt < 0) return false
            if (i > 0 && pt < rec.points[i - 1]) return false
        }
        return rec.points[rec.points.length - 1] > 0
    }

    function sanitizeRecord(rec) {
        return {
            wpm: Math.max(0, Math.min(300, Math.round(rec.wpm))),
            acc: Math.max(0, Math.min(100, Math.round(rec.acc))),
            len: Math.round(rec.len),
            step: STEP,
            points: rec.points.map(function (ms) { return Math.max(0, Math.round(ms)) }),
            updatedAt: Math.round(rec.updatedAt)
        }
    }

    function readLocalBundle(stageId) {
        if (!stageId) return { last: null, best: null }
        try {
            const raw = localStorage.getItem(LOCAL_KEY_PREFIX + stageId)
            if (!raw) return { last: null, best: null }
            const parsed = JSON.parse(raw)
            return {
                last: parsed && isValidRecord(parsed.last) ? parsed.last : null,
                best: parsed && isValidRecord(parsed.best) ? parsed.best : null
            }
        } catch (e) {
            return { last: null, best: null }
        }
    }

    function writeLocalBundle(stageId, bundle) {
        if (!stageId || !bundle) return
        const payload = {}
        if (bundle.last && isValidRecord(bundle.last)) payload.last = sanitizeRecord(bundle.last)
        if (bundle.best && isValidRecord(bundle.best)) payload.best = sanitizeRecord(bundle.best)
        try {
            localStorage.setItem(LOCAL_KEY_PREFIX + stageId, JSON.stringify(payload))
        } catch (e) {}
    }

    function filterByLength(bundle, expectedLen) {
        return {
            last: bundle && isValidRecord(bundle.last, expectedLen) ? bundle.last : null,
            best: bundle && isValidRecord(bundle.best, expectedLen) ? bundle.best : null
        }
    }

    function pickNewerRecord(a, b, expectedLen) {
        const va = isValidRecord(a, expectedLen) ? a : null
        const vb = isValidRecord(b, expectedLen) ? b : null
        if (va && vb) return va.updatedAt >= vb.updatedAt ? va : vb
        return va || vb || null
    }

    function pickBestRecord(a, b, expectedLen) {
        const va = isValidRecord(a, expectedLen) ? a : null
        const vb = isValidRecord(b, expectedLen) ? b : null
        if (!va) return vb
        if (!vb) return va
        if (va.wpm !== vb.wpm) return va.wpm > vb.wpm ? va : vb
        const ta = va.points[va.points.length - 1]
        const tb = vb.points[vb.points.length - 1]
        if (ta !== tb) return ta < tb ? va : vb
        return va.updatedAt >= vb.updatedAt ? va : vb
    }

    // 進入關卡時立即回傳本地快取，若為已登入非匿名帳號再單筆同步雲端節點
    function loadStageReplays(stageId, expectedLen, onCloudMerged) {
        const localRaw = readLocalBundle(stageId)
        const localMatched = filterByLength(localRaw, expectedLen)

        function fetchCloudForUid(uid) {
            if (!uid || typeof tctc_db === "undefined" || !tctc_db) return
            tctc_db.ref(CLOUD_ROOT + "/" + uid + "/" + stageId).once("value")
                .then(function (snap) {
                    if (!snap.exists()) return
                    const cloudRaw = snap.val() || {}
                    const merged = {
                        last: pickNewerRecord(localRaw.last, cloudRaw.last, expectedLen),
                        best: pickBestRecord(localRaw.best, cloudRaw.best, expectedLen)
                    }
                    const changed =
                        (merged.last && (!localMatched.last || merged.last.updatedAt !== localMatched.last.updatedAt)) ||
                        (merged.best && (!localMatched.best || merged.best.updatedAt !== localMatched.best.updatedAt))
                    if (merged.last || merged.best) {
                        writeLocalBundle(stageId, merged)
                    }
                    if (changed && typeof onCloudMerged === "function") {
                        onCloudMerged(merged)
                    }
                })
                .catch(function (err) {
                    console.error("[TCTC_GhostReplay] 讀取雲端幽靈失敗，降級使用本地快取：", err)
                })
        }

        const immediateUid = getLoggedInUid()
        if (immediateUid) {
            fetchCloudForUid(immediateUid)
        } else if (typeof Wait_For_Auth_Ready === "function") {
            // 等待初次載入的 Firebase Auth 還原完成，若仍為匿名訪客則完全不發雲端請求
            Wait_For_Auth_Ready(function (user) {
                if (user && !user.isAnonymous && user.uid) {
                    fetchCloudForUid(user.uid)
                }
            }, 4000)
        }

        return localMatched
    }

    function saveStageRun(stageId, newRecord, options) {
        if (!stageId || !isValidRecord(newRecord)) {
            return { saved: false, brokeBest: false, bundle: readLocalBundle(stageId) }
        }
        const allowBest = Boolean(options && options.allowBest)
        const cleanRec = sanitizeRecord(newRecord)
        const prev = filterByLength(readLocalBundle(stageId), cleanRec.len)
        let nextBest = prev.best
        let brokeBest = false

        if (allowBest) {
            if (!prev.best) {
                nextBest = cleanRec
                brokeBest = false
            } else {
                const prevDur = prev.best.points[prev.best.points.length - 1]
                const newDur = cleanRec.points[cleanRec.points.length - 1]
                if (cleanRec.wpm > prev.best.wpm || (cleanRec.wpm === prev.best.wpm && newDur < prevDur)) {
                    nextBest = cleanRec
                    brokeBest = true
                }
            }
        }

        const nextBundle = {
            last: cleanRec,
            best: nextBest || null
        }

        writeLocalBundle(stageId, nextBundle)

        const uid = getLoggedInUid()
        if (uid && typeof tctc_db !== "undefined" && tctc_db) {
            const cloudPayload = { last: nextBundle.last }
            if (nextBundle.best) cloudPayload.best = nextBundle.best
            tctc_db.ref(CLOUD_ROOT + "/" + uid + "/" + stageId).set(cloudPayload)
                .catch(function (err) {
                    console.error("[TCTC_GhostReplay] 寫入雲端幽靈失敗，已保留本地快取：", err)
                })
        }

        return {
            saved: true,
            brokeBest: brokeBest,
            hadPrevLast: Boolean(prev.last),
            prevBest: prev.best,
            bundle: nextBundle
        }
    }

    function createRecorder(targetLen) {
        const totalLen = Math.max(0, Math.floor(Number(targetLen) || 0))
        let startTs = null
        let points = []
        let lastPos = 0
        let lastElapsed = 0

        function start(ts) {
            startTs = typeof ts === "number" ? ts : Date.now()
            points = [0]
            lastPos = 0
            lastElapsed = 0
        }

        function recordProgress(charIdx, nowMs) {
            if (startTs === null || totalLen <= 0) return
            const pos = Math.min(totalLen, Math.max(0, Math.floor(Number(charIdx) || 0)))
            if (pos <= lastPos) return
            const now = typeof nowMs === "number" ? nowMs : Date.now()
            const elapsed = Math.max(lastElapsed, Math.round(now - startTs))

            // 一次送出多字詞組跨過多個 5 字取樣點時線性補齊，確保 points 長度嚴格對齊
            while (points.length < expectedPointCount(totalLen, STEP)) {
                const milestone = Math.min(totalLen, points.length * STEP)
                if (pos < milestone) break
                const span = pos - lastPos
                const ratio = span > 0 ? (milestone - lastPos) / span : 1
                const prevPt = points[points.length - 1]
                const ptMs = Math.max(prevPt, Math.round(lastElapsed + (elapsed - lastElapsed) * ratio))
                points.push(ptMs)
            }

            lastPos = pos
            lastElapsed = elapsed
        }

        function finish(nowMs, wpm, acc) {
            if (startTs === null || totalLen <= 0) return null
            const endNow = typeof nowMs === "number" ? nowMs : Date.now()
            const safeNow = Math.max(startTs + 100, endNow)
            recordProgress(totalLen, safeNow)
            const expectedCount = expectedPointCount(totalLen, STEP)
            const finalElapsed = Math.max(100, Math.round(safeNow - startTs))
            while (points.length < expectedCount) {
                points.push(Math.max(points[points.length - 1] || 0, finalElapsed))
            }
            if (points.length > expectedCount) {
                points = points.slice(0, expectedCount)
            }
            const rec = {
                wpm: Math.max(0, Math.min(300, Math.round(Number(wpm) || 0))),
                acc: Math.max(0, Math.min(100, Math.round(Number(acc) || 0))),
                len: totalLen,
                step: STEP,
                points: points,
                updatedAt: Date.now()
            }
            return isValidRecord(rec, totalLen) ? rec : null
        }

        function reset() {
            startTs = null
            points = []
            lastPos = 0
            lastElapsed = 0
        }

        return {
            start: start,
            recordProgress: recordProgress,
            finish: finish,
            reset: reset
        }
    }

    // 依歷史真實取樣點線性插值出精確浮點字元位置，並支援速度倍率等比例微調
    function interpolateCharPos(record, elapsedMs, speedMultiplier) {
        if (!record || !Array.isArray(record.points) || record.points.length < 2) {
            return { pos: 0, finished: false }
        }
        const mult = (typeof speedMultiplier === "number" && speedMultiplier > 0) ? speedMultiplier : 1
        const scaledMs = elapsedMs * mult
        const pts = record.points
        const totalMs = pts[pts.length - 1]
        if (scaledMs <= 0) return { pos: 0, finished: false }
        if (scaledMs >= totalMs) return { pos: record.len, finished: true }

        let lo = 0
        let hi = pts.length - 2
        while (lo <= hi) {
            const mid = (lo + hi) >> 1
            if (scaledMs < pts[mid]) {
                hi = mid - 1
            } else if (scaledMs > pts[mid + 1]) {
                lo = mid + 1
            } else {
                lo = mid
                break
            }
        }
        const k = Math.max(0, Math.min(pts.length - 2, lo))
        const tA = pts[k]
        const tB = pts[k + 1]
        const charA = k * record.step
        const charB = Math.min(record.len, (k + 1) * record.step)
        if (tB <= tA) return { pos: charB, finished: false }
        const ratio = Math.max(0, Math.min(1, (scaledMs - tA) / (tB - tA)))
        return { pos: charA + (charB - charA) * ratio, finished: false }
    }

    function getDurationMs(record) {
        if (!record || !Array.isArray(record.points) || record.points.length === 0) return 0
        return record.points[record.points.length - 1] || 0
    }

    global.TCTC_GhostReplay = {
        STEP: STEP,
        MODE_STORAGE_KEY: MODE_STORAGE_KEY,
        SPEED_STORAGE_KEY: SPEED_STORAGE_KEY,
        LOCAL_KEY_PREFIX: LOCAL_KEY_PREFIX,
        CLOUD_ROOT: CLOUD_ROOT,
        getLoggedInUid: getLoggedInUid,
        getMode: getMode,
        setMode: setMode,
        getSpeedMultiplier: getSpeedMultiplier,
        setSpeedMultiplier: setSpeedMultiplier,
        isValidRecord: isValidRecord,
        loadStageReplays: loadStageReplays,
        saveStageRun: saveStageRun,
        createRecorder: createRecorder,
        interpolateCharPos: interpolateCharPos,
        getDurationMs: getDurationMs
    }
})(window)
