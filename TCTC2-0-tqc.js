/* ============================================================
   TCTC 2.0 TQC 中文輸入模擬檢定 — 官方評分演算法與雙回考場引擎
   全程本機運算與儲存（localStorage），零新增 Firebase 讀寫
   ============================================================ */
(function (global) {
    const PREFS_KEY = "tctc_tqc_prefs"
    const CUSTOM_TEXT_KEY = "tctc_tqc_custom_text"
    const HISTORY_KEY = "tctc_tqc_history"
    const HISTORY_MAX = 30
    const ROW_SIZE = 25
    const ALIGN_LOOKAHEAD = 2
    const MIN_CUSTOM_LEN = 50

    const MODE_META = {
        quick5:   { label: "課堂速測（5 分鐘）", seconds: 300, rounds: 1 },
        std10:    { label: "標準單回（10 分鐘）", seconds: 600, rounds: 1 },
        official: { label: "正式雙回（10 分鐘 × 2）", seconds: 600, rounds: 2 }
    }

    // ===== 1. 官方 CSF TQC 對齊與計分純函式（對外匯出便於驗證） =====
    function matchesAt(str, idx, needle) {
        if (!needle || needle.length === 0) return false
        if (idx < 0 || idx + needle.length > str.length) return false
        for (let k = 0; k < needle.length; k++) {
            if (str[idx + k] !== needle[k]) return false
        }
        return true
    }

    function alignTypedToTarget(typed, target) {
        let t = 0
        let g = 0
        const tokens = []
        const status = new Array(target.length).fill("pending")
        let correctCount = 0
        let wrongCount = 0
        let missedCount = 0
        let extraCount = 0
        let transposedCount = 0

        while (t < typed.length && g < target.length) {
            if (typed[t] === target[g]) {
                status[g] = "correct"
                tokens.push({ type: "correct", targetIdx: g, expected: target[g], actual: typed[t] })
                correctCount++
                t++
                g++
                continue
            }

            // CSF 規則：相鄰兩字前後顛倒記為 1 次錯誤（非 2 次）
            if (t + 1 < typed.length && g + 1 < target.length
                && typed[t] === target[g + 1] && typed[t + 1] === target[g]) {
                status[g] = "transposed"
                status[g + 1] = "transposed"
                tokens.push({
                    type: "transposed",
                    targetIdx: g,
                    expected: target[g] + target[g + 1],
                    actual: typed[t] + typed[t + 1]
                })
                transposedCount++
                t += 2
                g += 2
                continue
            }

            // 漏打偵測（向後預覽 2 字）
            const missWin = Math.min(ALIGN_LOOKAHEAD, typed.length - t, target.length - g - 1)
            if (missWin > 0 && matchesAt(typed, t, target.slice(g + 1, g + 1 + missWin))) {
                status[g] = "missed"
                tokens.push({ type: "missed", targetIdx: g, expected: target[g], actual: "" })
                missedCount++
                g++
                continue
            }

            // 多打偵測（向後預覽 2 字）
            const extraWin = Math.min(ALIGN_LOOKAHEAD, typed.length - t - 1, target.length - g)
            if (extraWin > 0 && matchesAt(typed, t + 1, target.slice(g, g + extraWin))) {
                tokens.push({ type: "extra", targetIdx: g, expected: "", actual: typed[t] })
                extraCount++
                t++
                continue
            }

            status[g] = "wrong"
            tokens.push({ type: "wrong", targetIdx: g, expected: target[g], actual: typed[t] })
            wrongCount++
            t++
            g++
        }

        // 超過篇尾多打的字亦計為多打錯誤
        while (t < typed.length && g >= target.length) {
            tokens.push({ type: "extra", targetIdx: Math.max(0, target.length - 1), expected: "", actual: typed[t] })
            extraCount++
            t++
        }

        if (g < target.length) status[g] = "current"

        return {
            status: status,
            tokens: tokens,
            targetPointer: g,
            correctCount: correctCount,
            wrongCount: wrongCount,
            missedCount: missedCount,
            extraCount: extraCount,
            transposedCount: transposedCount
        }
    }

    function classifyTqcGrade(netCpm, errorRate, expectedChars) {
        if (!expectedChars || expectedChars <= 0) {
            return {
                code: "fail_empty",
                label: "未計分",
                shortLabel: "未作答",
                passed: false,
                reason: "本回尚未輸入有效字元"
            }
        }
        // CSF 官方死線：錯誤率必須嚴格小於 10%（>= 10% 直接不合格）
        if (errorRate >= 10) {
            return {
                code: "fail_error",
                label: "不合格",
                shortLabel: "不合格",
                passed: false,
                reason: `錯誤率達 ${errorRate.toFixed(1)}%（須小於 10.0%）`
            }
        }
        if (netCpm >= 80) {
            return {
                code: "C3",
                label: "專業級（C3）",
                shortLabel: "專業級",
                passed: true,
                reason: "達 80 字/分以上且錯誤率低於 10%"
            }
        }
        if (netCpm >= 30) {
            return {
                code: "C2",
                label: "進階級（C2）",
                shortLabel: "進階級",
                passed: true,
                reason: "達 30～79 字/分且錯誤率低於 10%"
            }
        }
        if (netCpm >= 15) {
            return {
                code: "C1",
                label: "實用級（C1）",
                shortLabel: "實用級",
                passed: true,
                reason: "達 15～29 字/分且錯誤率低於 10%"
            }
        }
        return {
            code: "fail_speed",
            label: "未達標準",
            shortLabel: "未達標準",
            passed: false,
            reason: "每分鐘淨字數低於實用級門檻（15 字/分）"
        }
    }

    // 逐列（每 25 字一列）結算淨字數：每列最低扣至 0 字，但錯誤次數仍全數累計進錯誤率
    function scoreExamSegments(segments, elapsedSec, plannedSec, isEarlySubmit) {
        const allTokens = []
        let expectedChars = 0
        let correctCount = 0
        let wrongCount = 0
        let missedCount = 0
        let extraCount = 0
        let transposedCount = 0
        let totalNetChars = 0

        const rowBuckets = new Map()
        let globalCharOffset = 0

        ;(segments || []).forEach(function (seg) {
            const target = String(seg.target || "")
            const typed = String(seg.typed || "")
            const aligned = alignTypedToTarget(typed, target)
            const segExpected = seg.completed ? target.length : aligned.targetPointer

            // 若整篇標記完成但尚有未對齊尾字，補成 missed 確保總字數一致
            if (seg.completed && aligned.targetPointer < target.length) {
                for (let i = aligned.targetPointer; i < target.length; i++) {
                    aligned.tokens.push({ type: "missed", targetIdx: i, expected: target[i], actual: "" })
                    aligned.missedCount++
                }
            }

            expectedChars += segExpected
            correctCount += aligned.correctCount
            wrongCount += aligned.wrongCount
            missedCount += aligned.missedCount
            extraCount += aligned.extraCount
            transposedCount += aligned.transposedCount

            aligned.tokens.forEach(function (tok) {
                const absIdx = globalCharOffset + tok.targetIdx
                const rowIdx = Math.floor(absIdx / ROW_SIZE)
                if (!rowBuckets.has(rowIdx)) {
                    rowBuckets.set(rowIdx, { correct: 0, errors: 0 })
                }
                const bucket = rowBuckets.get(rowIdx)
                if (tok.type === "correct") {
                    bucket.correct += 1
                } else {
                    bucket.errors += 1
                }
                allTokens.push(Object.assign({}, tok, { absIdx: absIdx, rowIdx: rowIdx }))
            })

            globalCharOffset += segExpected
        })

        rowBuckets.forEach(function (bucket) {
            totalNetChars += Math.max(0, bucket.correct - bucket.errors * 0.5)
        })

        const totalErrors = wrongCount + missedCount + extraCount + transposedCount
        const rawMinutes = isEarlySubmit
            ? Math.max(0.1, (Number(elapsedSec) || 1) / 60)
            : Math.max(0.1, (Number(plannedSec) || 600) / 60)

        const netCpm = Math.max(0, Math.round((totalNetChars / rawMinutes) * 10) / 10)
        const errorRate = expectedChars > 0
            ? Math.round((totalErrors / expectedChars) * 1000) / 10
            : 100
        const grade = classifyTqcGrade(netCpm, errorRate, expectedChars)

        return {
            expectedChars: expectedChars,
            correctCount: correctCount,
            wrongCount: wrongCount,
            missedCount: missedCount,
            extraCount: extraCount,
            transposedCount: transposedCount,
            totalErrors: totalErrors,
            netChars: Math.round(totalNetChars * 10) / 10,
            netCpm: netCpm,
            errorRate: errorRate,
            elapsedSec: Math.max(1, Math.round(Number(elapsedSec) || 0)),
            plannedSec: Number(plannedSec) || 600,
            isEarlySubmit: Boolean(isEarlySubmit),
            grade: grade,
            tokens: allTokens
        }
    }

    function pickBestRound(r1, r2) {
        if (!r2) return { adoptedRound: 1, best: r1 }
        if (r1.grade.passed !== r2.grade.passed) {
            return r2.grade.passed
                ? { adoptedRound: 2, best: r2 }
                : { adoptedRound: 1, best: r1 }
        }
        if (r2.netCpm !== r1.netCpm) {
            return r2.netCpm > r1.netCpm
                ? { adoptedRound: 2, best: r2 }
                : { adoptedRound: 1, best: r1 }
        }
        return r2.errorRate < r1.errorRate
            ? { adoptedRound: 2, best: r2 }
            : { adoptedRound: 1, best: r1 }
    }

    global.TCTC_TQC_Engine = {
        ROW_SIZE: ROW_SIZE,
        alignTypedToTarget: alignTypedToTarget,
        classifyTqcGrade: classifyTqcGrade,
        scoreExamSegments: scoreExamSegments,
        pickBestRound: pickBestRound
    }

    // ===== 2. 本機設定與紀錄讀寫（零 Firebase 讀寫） =====
    function readPrefs() {
        const defaults = { mode: "official", hintMode: "blind", source: "builtin", passageId: "random" }
        try {
            const raw = localStorage.getItem(PREFS_KEY)
            if (!raw) return defaults
            return Object.assign({}, defaults, JSON.parse(raw))
        } catch (e) {
            return defaults
        }
    }

    function savePrefs(prefs) {
        try {
            localStorage.setItem(PREFS_KEY, JSON.stringify(prefs))
        } catch (e) {}
    }

    function readHistory() {
        try {
            const raw = localStorage.getItem(HISTORY_KEY)
            const list = raw ? JSON.parse(raw) : []
            return Array.isArray(list) ? list : []
        } catch (e) {
            return []
        }
    }

    function appendHistory(entry) {
        const list = readHistory()
        list.unshift(entry)
        try {
            localStorage.setItem(HISTORY_KEY, JSON.stringify(list.slice(0, HISTORY_MAX)))
        } catch (e) {}
    }

    function normalizePassageText(raw) {
        return String(raw || "")
            .replace(/\r\n?/g, "\n")
            .split("\n")
            .map(function (line) { return line.trim() })
            .filter(function (line) { return line.length > 0 })
            .join("")
            .replace(/[ \t\u3000]+/g, "")
            .trim()
    }

    function formatClock(sec) {
        const s = Math.max(0, Math.ceil(sec))
        const mm = String(Math.floor(s / 60)).padStart(2, "0")
        const ss = String(s % 60).padStart(2, "0")
        return `${mm}:${ss}`
    }

    function formatDateTime(ts) {
        const d = new Date(ts || Date.now())
        const yyyy = d.getFullYear()
        const mm = String(d.getMonth() + 1).padStart(2, "0")
        const dd = String(d.getDate()).padStart(2, "0")
        const hh = String(d.getHours()).padStart(2, "0")
        const mi = String(d.getMinutes()).padStart(2, "0")
        return `${yyyy}/${mm}/${dd} ${hh}:${mi}`
    }

    function getDefaultExamineeName() {
        const saved = localStorage.getItem("username")
        if (saved && saved.trim()) return saved.trim()
        const guestNum = localStorage.getItem("tctc_guest_number")
        if (guestNum) return "訪客#" + String(guestNum).padStart(4, "0")
        return "考生"
    }

    // ===== 3. 畫面控制與考場流程 =====
    let prefs = readPrefs()
    let examState = null
    let timerHandle = null
    let imeComposing = false
    let prevTargetPointer = 0
    let activeDiffRound = 1
    let diffFilterErrorsOnly = false

    const setupView = document.getElementById("tqc_setup_view")
    const examView = document.getElementById("tqc_exam_view")
    const waitingView = document.getElementById("tqc_popup_waiting")
    const breakView = document.getElementById("tqc_round1_break")
    const resultView = document.getElementById("tqc_result_view")
    const iframeOverlay = document.getElementById("tqc_iframe_overlay")
    const iframeExam = document.getElementById("tqc_iframe_exam")

    const POPUP_SESSION_KEY = "tctc_tqc_popup_session"
    let activePopupWin = null
    let activePopupSessionId = null

    function closePopupOrIframe() {
        if (activePopupWin && !activePopupWin.closed) {
            try { activePopupWin.close() } catch (e) {}
        }
        activePopupWin = null
        activePopupSessionId = null
        if (iframeOverlay) iframeOverlay.classList.add("is_hidden")
        if (iframeExam) iframeExam.src = "about:blank"
        document.body.classList.remove("tqc_real_exam_active")
    }

    function showOnlyView(viewName) {
        if (setupView) setupView.classList.toggle("is_hidden", viewName !== "setup")
        if (examView) examView.classList.toggle("is_hidden", viewName !== "exam")
        if (waitingView) waitingView.classList.toggle("is_hidden", viewName !== "waiting")
        if (breakView) breakView.classList.toggle("is_hidden", viewName !== "break")
        if (resultView) resultView.classList.toggle("is_hidden", viewName !== "result")
        if (viewName !== "waiting") closePopupOrIframe()
        window.scrollTo({ top: 0, behavior: "instant" })
    }

    function stopTimer() {
        if (timerHandle) {
            clearInterval(timerHandle)
            timerHandle = null
        }
    }

    function pickPassage(excludeId) {
        const pool = typeof TQC_EXAM_PASSAGES !== "undefined" ? TQC_EXAM_PASSAGES : []
        if (prefs.source === "custom") {
            const customInput = document.getElementById("tqc_custom_textarea")
            const raw = customInput ? customInput.value : (localStorage.getItem(CUSTOM_TEXT_KEY) || "")
            const cleaned = normalizePassageText(raw)
            return {
                id: "custom",
                code: "自訂試題",
                title: "自訂貼上練習試題",
                category: "本機自訂",
                text: cleaned
            }
        }
        if (prefs.passageId !== "random" && !excludeId) {
            const exact = pool.find(function (p) { return p.id === prefs.passageId })
            if (exact) return exact
        }
        const candidates = excludeId ? pool.filter(function (p) { return p.id !== excludeId }) : pool
        const pickFrom = candidates.length > 0 ? candidates : pool
        return pickFrom[Math.floor(Math.random() * pickFrom.length)]
    }

    function renderPassageBox(text) {
        const box = document.getElementById("tqc_passage_box")
        if (!box) return
        box.innerHTML = ""
        const frag = document.createDocumentFragment()
        for (let i = 0; i < text.length; i++) {
            const span = document.createElement("span")
            span.className = "tqc_char"
            span.textContent = text[i]
            if (i === 0) span.classList.add("is_current")
            frag.appendChild(span)
        }
        box.appendChild(frag)
        box.scrollTop = 0
        prevTargetPointer = 0
    }

    function scrollPassageToIndex(idx) {
        const box = document.getElementById("tqc_passage_box")
        if (!box) return
        const spans = box.children
        if (!spans || spans.length === 0) return
        const safeIdx = Math.max(0, Math.min(spans.length - 1, idx))
        const targetSpan = spans[safeIdx]
        if (!targetSpan) return
        const lineHeight = targetSpan.offsetHeight || 45
        const padTop = 18
        const relTop = targetSpan.offsetTop - padTop
        if (relTop - box.scrollTop >= lineHeight * 2.4) {
            box.scrollTo({ top: Math.max(0, relTop - lineHeight), behavior: "smooth" })
        } else if (relTop < box.scrollTop) {
            box.scrollTo({ top: Math.max(0, relTop), behavior: "smooth" })
        }
    }

    function updateExamDisplay(alignment) {
        const box = document.getElementById("tqc_passage_box")
        if (!box || !examState) return
        const isBlind = prefs.hintMode === "blind"

        // 擬真考場模式不做任何逐字高亮或自動捲動，完全模擬陽春考場環境
        if (!isBlind) {
            const spans = box.children
            for (let i = 0; i < spans.length; i++) {
                const span = spans[i]
                const st = alignment.status[i]
                span.classList.remove("is_current", "is_correct", "is_wrong", "is_missed", "is_typed_blind")
                if (st === "current") {
                    span.classList.add("is_current")
                } else if (st === "correct") {
                    span.classList.add("is_correct")
                } else if (st === "wrong" || st === "transposed") {
                    span.classList.add("is_wrong")
                } else if (st === "missed") {
                    span.classList.add("is_missed")
                }
            }

            if (alignment.targetPointer !== prevTargetPointer) {
                prevTargetPointer = alignment.targetPointer
                scrollPassageToIndex(alignment.targetPointer)
            }
        }

        const typedStatEl = document.getElementById("tqc_live_typed")
        const liveAssistGroup = document.getElementById("tqc_live_assist_stats")
        const liveNetEl = document.getElementById("tqc_live_net")
        const liveErrEl = document.getElementById("tqc_live_err")

        const completedChars = examState.completedSegments.reduce(function (sum, seg) {
            return sum + seg.target.length
        }, 0)
        const totalTypedNow = completedChars + alignment.targetPointer

        if (typedStatEl) typedStatEl.textContent = String(totalTypedNow)

        if (liveAssistGroup) {
            liveAssistGroup.classList.toggle("is_hidden", isBlind)
            if (!isBlind && examState.roundStartTs) {
                const elapsedSec = Math.max(1, (Date.now() - examState.roundStartTs) / 1000)
                const previewSegs = examState.completedSegments.concat([{
                    target: examState.currentPassage.text,
                    typed: document.getElementById("tqc_input_textarea").value,
                    completed: false
                }])
                const snap = scoreExamSegments(previewSegs, elapsedSec, examState.plannedSec, true)
                if (liveNetEl) liveNetEl.textContent = snap.netCpm.toFixed(1)
                if (liveErrEl) {
                    liveErrEl.textContent = snap.errorRate.toFixed(1) + "%"
                    liveErrEl.classList.toggle("is_danger", snap.errorRate >= 10)
                }
            }
        }
    }

    function startCountdownTimer() {
        stopTimer()
        const timerEl = document.getElementById("tqc_exam_timer")
        timerHandle = setInterval(function () {
            if (!examState || !examState.roundStartTs) return
            const elapsedSec = (Date.now() - examState.roundStartTs) / 1000
            const remaining = Math.max(0, examState.plannedSec - elapsedSec)
            if (timerEl) {
                timerEl.textContent = formatClock(remaining)
                timerEl.classList.toggle("is_urgent", remaining <= 60)
            }
            if (remaining <= 0) {
                finishCurrentRound(false)
            }
        }, 200)
    }

    function beginRound(roundNumber) {
        const meta = MODE_META[prefs.mode] || MODE_META.official
        const prevPassageId = (roundNumber === 2 && examState && examState.rounds[0])
            ? examState.rounds[0].passage.id
            : null
        const passage = pickPassage(prevPassageId)

        examState.currentRound = roundNumber
        examState.totalRounds = meta.rounds
        examState.plannedSec = meta.seconds
        examState.currentPassage = passage
        examState.completedSegments = []
        examState.roundStartTs = null
        examState.roundFinished = false
        imeComposing = false

        const badgeEl = document.getElementById("tqc_exam_round_badge")
        const passageTitleEl = document.getElementById("tqc_exam_passage_title")
        const timerEl = document.getElementById("tqc_exam_timer")
        const inputEl = document.getElementById("tqc_input_textarea")
        const hintBadgeEl = document.getElementById("tqc_exam_hint_badge")
        const liveAssistGroup = document.getElementById("tqc_live_assist_stats")

        // 擬真考場（blind）：另開完全獨立的傳統陽春測驗視窗（遭攔截時自動降級滿版 iframe）
        if (prefs.hintMode === "blind") {
            const sessionId = "tqc_" + Date.now() + "_" + Math.random().toString(36).slice(2, 8)
            activePopupSessionId = sessionId
            const roundLabel = meta.rounds === 2
                ? `第 ${roundNumber} / 2 回（10 分鐘）`
                : meta.label
            const payload = {
                sessionId: sessionId,
                roundLabel: roundLabel,
                plannedSec: meta.seconds,
                source: prefs.source,
                passage: passage
            }
            try {
                const raw = JSON.stringify(payload)
                sessionStorage.setItem(POPUP_SESSION_KEY, raw)
                localStorage.setItem(POPUP_SESSION_KEY, raw)
            } catch (e) {}

            const w = Math.min(1160, Math.max(880, (window.screen && window.screen.availWidth ? window.screen.availWidth - 120 : 1080)))
            const h = Math.min(820, Math.max(640, (window.screen && window.screen.availHeight ? window.screen.availHeight - 100 : 740)))
            const left = Math.max(0, Math.round(((window.screen && window.screen.availWidth ? window.screen.availWidth : 1280) - w) / 2))
            const top = Math.max(0, Math.round(((window.screen && window.screen.availHeight ? window.screen.availHeight : 800) - h) / 2))
            const features = `width=${w},height=${h},left=${left},top=${top},menubar=no,toolbar=no,location=no,status=no,resizable=yes,scrollbars=no`

            let popup = null
            try {
                popup = window.open("tqc_exam_window.html", "tctc_tqc_exam_window", features)
            } catch (e) {}

            if (popup && !popup.closed) {
                activePopupWin = popup
                showOnlyView("waiting")
                try { popup.focus() } catch (e) {}
            } else if (iframeOverlay && iframeExam) {
                // 若瀏覽器攔截彈出視窗，無縫退回滿版獨立 iframe，同樣不吃主站紙墨樣式
                iframeExam.src = "tqc_exam_window.html"
                iframeOverlay.classList.remove("is_hidden")
                document.body.classList.add("tqc_real_exam_active")
            }
            return
        }

        if (badgeEl) {
            badgeEl.textContent = meta.rounds === 2
                ? `第 ${roundNumber} / 2 回・10 分鐘`
                : `${meta.label}`
        }
        if (hintBadgeEl) {
            hintBadgeEl.textContent = "練習輔助"
        }
        if (passageTitleEl) {
            passageTitleEl.textContent = `${passage.code}｜${passage.title}`
        }
        if (timerEl) {
            timerEl.textContent = formatClock(meta.seconds)
            timerEl.classList.remove("is_urgent")
        }
        if (liveAssistGroup) {
            liveAssistGroup.classList.toggle("is_hidden", prefs.hintMode === "blind")
        }
        const typedStatEl = document.getElementById("tqc_live_typed")
        if (typedStatEl) typedStatEl.textContent = "0"
        const liveNetEl = document.getElementById("tqc_live_net")
        if (liveNetEl) liveNetEl.textContent = "0.0"
        const liveErrEl = document.getElementById("tqc_live_err")
        if (liveErrEl) {
            liveErrEl.textContent = "0.0%"
            liveErrEl.classList.remove("is_danger")
        }

        renderPassageBox(passage.text)

        if (inputEl) {
            inputEl.disabled = false
            inputEl.value = ""
        }

        showOnlyView("exam")
        if (inputEl) inputEl.focus()
    }

    function handleExamInput(event) {
        if (!examState || examState.roundFinished) return
        const inputEl = document.getElementById("tqc_input_textarea")
        if (!inputEl) return

        if (!examState.roundStartTs && inputEl.value.length > 0) {
            examState.roundStartTs = Date.now()
            startCountdownTimer()
        }

        const targetText = examState.currentPassage.text
        const typedText = inputEl.value
        const alignment = alignTypedToTarget(typedText, targetText)
        updateExamDisplay(alignment)

        if (imeComposing || (event && event.isComposing)) return

        // 若高手在時限內整篇打完，自動封存此段並無縫接續下一篇繼續計時
        if (targetText.length > 0 && alignment.targetPointer >= targetText.length) {
            examState.completedSegments.push({
                target: targetText,
                typed: typedText,
                completed: true
            })
            const nextPassage = prefs.source === "custom"
                ? examState.currentPassage
                : pickPassage(examState.currentPassage.id)
            examState.currentPassage = nextPassage
            const passageTitleEl = document.getElementById("tqc_exam_passage_title")
            if (passageTitleEl) {
                passageTitleEl.textContent = `${nextPassage.code}｜${nextPassage.title}（續篇）`
            }
            inputEl.value = ""
            renderPassageBox(nextPassage.text)
        }
    }

    function completeRoundWithSegments(allSegments, elapsedSec, isEarlySubmit) {
        if (!examState || examState.roundFinished) return
        examState.roundFinished = true
        stopTimer()
        closePopupOrIframe()

        const score = scoreExamSegments(allSegments, Math.max(1, elapsedSec || 1), examState.plannedSec, isEarlySubmit)
        score.passage = examState.currentPassage
        score.roundNumber = examState.currentRound
        examState.rounds.push(score)

        if (typeof Play_Complete_Sound === "function" && score.grade.passed) {
            Play_Complete_Sound()
        }

        // 雙回正式考第 1 回結束 → 進入中場休息卡
        if (examState.totalRounds === 2 && examState.currentRound === 1) {
            renderRound1Break(score)
            showOnlyView("break")
            return
        }

        finalizeExamResult()
    }

    function finishCurrentRound(isEarlySubmit) {
        if (!examState || examState.roundFinished) return

        const inputEl = document.getElementById("tqc_input_textarea")
        const typedText = inputEl ? inputEl.value : ""
        if (inputEl) inputEl.disabled = true

        const elapsedSec = examState.roundStartTs
            ? Math.max(1, (Date.now() - examState.roundStartTs) / 1000)
            : 1

        const allSegments = examState.completedSegments.concat([{
            target: examState.currentPassage.text,
            typed: typedText,
            completed: false
        }])

        completeRoundWithSegments(allSegments, elapsedSec, isEarlySubmit)
    }

    function renderRound1Break(r1) {
        const netEl = document.getElementById("tqc_break_net")
        const errEl = document.getElementById("tqc_break_err")
        const gradeEl = document.getElementById("tqc_break_grade")
        const detailEl = document.getElementById("tqc_break_detail")

        if (netEl) netEl.textContent = `${r1.netCpm.toFixed(1)} 字/分`
        if (errEl) {
            errEl.textContent = `${r1.errorRate.toFixed(1)}%`
            errEl.classList.toggle("is_danger", r1.errorRate >= 10)
        }
        if (gradeEl) {
            gradeEl.textContent = r1.grade.label
            gradeEl.className = `tqc_grade_pill ${r1.grade.passed ? "is_pass" : "is_fail"}`
        }
        if (detailEl) {
            detailEl.textContent = `應輸入 ${r1.expectedChars} 字・正確 ${r1.correctCount} 字・錯打 ${r1.wrongCount}／漏打 ${r1.missedCount}／多打 ${r1.extraCount}／顛倒 ${r1.transposedCount}`
        }
    }

    function buildDiffHtml(score, errorsOnly) {
        if (!score || !Array.isArray(score.tokens) || score.tokens.length === 0) {
            return '<p class="tqc_diff_empty">本回尚無可批改的輸入內容。</p>'
        }

        const rows = []
        score.tokens.forEach(function (tok) {
            const r = tok.rowIdx || 0
            if (!rows[r]) rows[r] = { hasError: false, html: "" }
            if (tok.type === "correct") {
                rows[r].html += `<span class="tqc_diff_ok">${escapeHtml(tok.expected)}</span>`
            } else if (tok.type === "wrong") {
                rows[r].hasError = true
                rows[r].html += `<span class="tqc_diff_wrong" title="錯打：你打成「${escapeHtml(tok.actual)}」，應為「${escapeHtml(tok.expected)}」"><del>${escapeHtml(tok.actual)}</del><ins>${escapeHtml(tok.expected)}</ins></span>`
            } else if (tok.type === "missed") {
                rows[r].hasError = true
                rows[r].html += `<span class="tqc_diff_missed" title="漏打：「${escapeHtml(tok.expected)}」">${escapeHtml(tok.expected)}</span>`
            } else if (tok.type === "extra") {
                rows[r].hasError = true
                rows[r].html += `<span class="tqc_diff_extra" title="多打：「${escapeHtml(tok.actual)}」">+${escapeHtml(tok.actual)}</span>`
            } else if (tok.type === "transposed") {
                rows[r].hasError = true
                rows[r].html += `<span class="tqc_diff_transposed" title="前後顛倒：你打成「${escapeHtml(tok.actual)}」，應為「${escapeHtml(tok.expected)}」">${escapeHtml(tok.expected)}</span>`
            }
        })

        const filtered = rows
            .map(function (row, idx) { return row ? Object.assign({ rowNum: idx + 1 }, row) : null })
            .filter(function (row) { return row && (!errorsOnly || row.hasError) })

        if (filtered.length === 0) {
            return '<p class="tqc_diff_empty">本回全數正確，沒有任何錯字、漏字或多字！</p>'
        }

        return filtered.map(function (row) {
            return `<div class="tqc_diff_line ${row.hasError ? "has_err" : ""}"><span class="tqc_diff_lineno">第 ${row.rowNum} 列</span><span class="tqc_diff_text">${row.html}</span></div>`
        }).join("")
    }

    function escapeHtml(str) {
        return String(str || "")
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
    }

    function renderResultDiff() {
        if (!examState) return
        const roundIdx = Math.max(0, Math.min(examState.rounds.length - 1, activeDiffRound - 1))
        const score = examState.rounds[roundIdx]
        const box = document.getElementById("tqc_diff_box")
        if (box) box.innerHTML = buildDiffHtml(score, diffFilterErrorsOnly)

        document.querySelectorAll(".tqc_diff_round_btn").forEach(function (btn) {
            btn.classList.toggle("is_active", Number(btn.dataset.round) === activeDiffRound)
        })
        document.querySelectorAll(".tqc_diff_filter_btn").forEach(function (btn) {
            btn.classList.toggle("is_active", (btn.dataset.filter === "errors") === diffFilterErrorsOnly)
        })
    }

    function finalizeExamResult() {
        const r1 = examState.rounds[0]
        const r2 = examState.rounds[1] || null
        const picked = pickBestRound(r1, r2)
        const best = picked.best
        const meta = MODE_META[prefs.mode] || MODE_META.official
        const nowTs = Date.now()

        activeDiffRound = picked.adoptedRound
        diffFilterErrorsOnly = false

        // 寫入本機模擬紀錄
        if (best.expectedChars > 0) {
            appendHistory({
                ts: nowTs,
                mode: prefs.mode,
                modeLabel: meta.label,
                hintMode: prefs.hintMode,
                passageTitle: best.passage ? best.passage.title : "模擬試題",
                netCpm: best.netCpm,
                errorRate: best.errorRate,
                gradeCode: best.grade.code,
                gradeLabel: best.grade.shortLabel,
                passed: best.grade.passed
            })
        }

        const examineeInput = document.getElementById("tqc_examinee_input")
        if (examineeInput && !examineeInput.value.trim()) {
            examineeInput.value = getDefaultExamineeName()
        }

        const dateEl = document.getElementById("tqc_report_date")
        if (dateEl) dateEl.textContent = formatDateTime(nowTs)
        const modeMetaEl = document.getElementById("tqc_report_mode_meta")
        if (modeMetaEl) {
            const earlyTag = best.isEarlySubmit ? "（提早交卷）" : ""
            const blindTag = prefs.hintMode === "blind" ? "考場盲打" : "練習輔助"
            modeMetaEl.textContent = `${meta.label}・${blindTag}${earlyTag}`
        }

        const stampEl = document.getElementById("tqc_result_grade_stamp")
        const reasonEl = document.getElementById("tqc_result_grade_reason")
        if (stampEl) {
            stampEl.textContent = best.grade.label
            stampEl.className = `tqc_result_grade_stamp ${best.grade.passed ? "is_pass" : "is_fail"} is_${best.grade.code}`
        }
        if (reasonEl) reasonEl.textContent = best.grade.reason

        const roundsCompareEl = document.getElementById("tqc_rounds_compare")
        if (roundsCompareEl) {
            if (r2) {
                roundsCompareEl.classList.remove("is_hidden")
                roundsCompareEl.innerHTML = [r1, r2].map(function (r, i) {
                    const num = i + 1
                    const adopted = num === picked.adoptedRound
                    return `
                        <div class="tqc_round_card ${adopted ? "is_adopted" : ""}">
                            <div class="tqc_round_card_head">
                                <span>第 ${num} 回</span>
                                ${adopted ? '<span class="tqc_adopted_tag">採計此回</span>' : ""}
                            </div>
                            <div class="tqc_round_card_val">${r.netCpm.toFixed(1)} <em>字/分</em></div>
                            <div class="tqc_round_card_sub">錯誤率 ${r.errorRate.toFixed(1)}% · ${r.grade.shortLabel}</div>
                        </div>
                    `
                }).join("")
            } else {
                roundsCompareEl.classList.add("is_hidden")
                roundsCompareEl.innerHTML = ""
            }
        }

        const netCpmEl = document.getElementById("tqc_res_net_cpm")
        const errRateEl = document.getElementById("tqc_res_err_rate")
        const netCharsEl = document.getElementById("tqc_res_net_chars")
        const totalErrEl = document.getElementById("tqc_res_total_err")
        if (netCpmEl) netCpmEl.textContent = best.netCpm.toFixed(1)
        if (errRateEl) {
            errRateEl.textContent = best.errorRate.toFixed(1) + "%"
            errRateEl.classList.toggle("is_danger", best.errorRate >= 10)
            errRateEl.classList.toggle("is_ok", best.errorRate < 10 && best.expectedChars > 0)
        }
        if (netCharsEl) netCharsEl.textContent = String(best.netChars)
        if (totalErrEl) totalErrEl.textContent = String(best.totalErrors)

        const breakdownEl = document.getElementById("tqc_res_breakdown")
        if (breakdownEl) {
            breakdownEl.innerHTML = `
                <span class="tqc_bd_chip">應輸入 <strong>${best.expectedChars}</strong> 字</span>
                <span class="tqc_bd_chip">正確 <strong>${best.correctCount}</strong> 字</span>
                <span class="tqc_bd_chip">錯打 <strong>${best.wrongCount}</strong></span>
                <span class="tqc_bd_chip">漏打 <strong>${best.missedCount}</strong></span>
                <span class="tqc_bd_chip">多打 <strong>${best.extraCount}</strong></span>
                <span class="tqc_bd_chip">顛倒 <strong>${best.transposedCount}</strong></span>
            `
        }

        const diffRoundSwitch = document.getElementById("tqc_diff_round_switch")
        if (diffRoundSwitch) {
            diffRoundSwitch.classList.toggle("is_hidden", !r2)
        }

        renderResultDiff()
        renderHistoryTable()
        showOnlyView("result")
    }

    function renderHistoryTable() {
        const card = document.getElementById("tqc_history_card")
        const tbody = document.getElementById("tqc_history_tbody")
        if (!card || !tbody) return
        const list = readHistory()
        if (list.length === 0) {
            card.classList.add("is_hidden")
            tbody.innerHTML = ""
            return
        }
        card.classList.remove("is_hidden")
        tbody.innerHTML = list.slice(0, 10).map(function (item) {
            return `
                <tr>
                    <td>${formatDateTime(item.ts)}</td>
                    <td>${escapeHtml(item.modeLabel || "")}</td>
                    <td class="is_num"><strong>${Number(item.netCpm).toFixed(1)}</strong> 字/分</td>
                    <td class="is_num ${item.errorRate >= 10 ? "is_danger" : ""}">${Number(item.errorRate).toFixed(1)}%</td>
                    <td><span class="tqc_hist_badge ${item.passed ? "is_pass" : "is_fail"}">${escapeHtml(item.gradeLabel || "—")}</span></td>
                </tr>
            `
        }).join("")
    }

    function syncSetupUI() {
        document.querySelectorAll("#tqc_mode_group .tqc_seg_btn").forEach(function (btn) {
            btn.classList.toggle("is_active", btn.dataset.mode === prefs.mode)
        })
        document.querySelectorAll("#tqc_hint_group .tqc_seg_btn").forEach(function (btn) {
            btn.classList.toggle("is_active", btn.dataset.hint === prefs.hintMode)
        })
        document.querySelectorAll("#tqc_source_group .tqc_seg_btn").forEach(function (btn) {
            btn.classList.toggle("is_active", btn.dataset.source === prefs.source)
        })

        const builtinWrap = document.getElementById("tqc_builtin_select_wrap")
        const customWrap = document.getElementById("tqc_custom_input_wrap")
        if (builtinWrap) builtinWrap.classList.toggle("is_hidden", prefs.source !== "builtin")
        if (customWrap) customWrap.classList.toggle("is_hidden", prefs.source !== "custom")

        const selectEl = document.getElementById("tqc_passage_select")
        if (selectEl) selectEl.value = prefs.passageId || "random"

        updateCustomCharCounter()
    }

    function updateCustomCharCounter() {
        const ta = document.getElementById("tqc_custom_textarea")
        const counter = document.getElementById("tqc_custom_char_count")
        if (!ta || !counter) return
        const len = normalizePassageText(ta.value).length
        counter.textContent = `目前 ${len} 字（建議至少 ${MIN_CUSTOM_LEN} 字）`
        counter.classList.toggle("is_warn", len > 0 && len < MIN_CUSTOM_LEN)
    }

    function populatePassageSelect() {
        const selectEl = document.getElementById("tqc_passage_select")
        if (!selectEl || typeof TQC_EXAM_PASSAGES === "undefined") return
        selectEl.innerHTML = '<option value="random">隨機抽取原創模擬試題（推薦）</option>'
        TQC_EXAM_PASSAGES.forEach(function (p) {
            const opt = document.createElement("option")
            opt.value = p.id
            opt.textContent = `${p.code}：${p.title}（${p.text.length} 字）`
            selectEl.appendChild(opt)
        })
    }

    function initSoundButton() {
        if (typeof Init_Typing_Sound === "function") Init_Typing_Sound()
        const btn = document.getElementById("tqc_sound_btn")
        if (!btn || typeof Get_Typing_Sound_Enabled !== "function") return
        function syncIcon() {
            const on = Get_Typing_Sound_Enabled()
            btn.classList.toggle("is_muted", !on)
            btn.setAttribute("aria-pressed", String(on))
        }
        syncIcon()
        btn.addEventListener("click", function () {
            Set_Typing_Sound_Enabled(!Get_Typing_Sound_Enabled())
            syncIcon()
        })
    }

    function playKeyFeedback(event) {
        if (typeof Play_Correct_Sound !== "function") return
        if (event.code === "Space" && typeof Play_Space_Sound === "function") {
            Play_Space_Sound()
        } else if (event.code === "Enter" && typeof Play_Enter_Sound === "function") {
            Play_Enter_Sound()
        } else if (event.code === "Backspace" && typeof Play_Backspace_Sound === "function") {
            Play_Backspace_Sound()
        } else if (!["Shift", "Control", "Alt", "Meta", "CapsLock", "Tab"].includes(event.key)) {
            Play_Correct_Sound()
        }
    }

    function startNewExamSession() {
        if (prefs.source === "custom") {
            const ta = document.getElementById("tqc_custom_textarea")
            const cleaned = normalizePassageText(ta ? ta.value : "")
            if (cleaned.length < MIN_CUSTOM_LEN) {
                const errEl = document.getElementById("tqc_setup_error")
                if (errEl) {
                    errEl.textContent = `自訂試題請至少貼上 ${MIN_CUSTOM_LEN} 個中文字（目前 ${cleaned.length} 字）。`
                    errEl.classList.remove("is_hidden")
                }
                if (ta) ta.focus()
                return
            }
            try { localStorage.setItem(CUSTOM_TEXT_KEY, ta.value) } catch (e) {}
        }

        const errEl = document.getElementById("tqc_setup_error")
        if (errEl) errEl.classList.add("is_hidden")

        examState = {
            currentRound: 1,
            totalRounds: (MODE_META[prefs.mode] || MODE_META.official).rounds,
            plannedSec: (MODE_META[prefs.mode] || MODE_META.official).seconds,
            rounds: [],
            completedSegments: [],
            currentPassage: null,
            roundStartTs: null,
            roundFinished: false
        }
        beginRound(1)
    }

    document.addEventListener("DOMContentLoaded", function () {
        populatePassageSelect()
        initSoundButton()

        const customTa = document.getElementById("tqc_custom_textarea")
        if (customTa) {
            try {
                const savedCustom = localStorage.getItem(CUSTOM_TEXT_KEY)
                if (savedCustom) customTa.value = savedCustom
            } catch (e) {}
            customTa.addEventListener("input", function () {
                updateCustomCharCounter()
                try { localStorage.setItem(CUSTOM_TEXT_KEY, customTa.value) } catch (e) {}
            })
        }

        syncSetupUI()
        renderHistoryTable()

        document.getElementById("tqc_mode_group").addEventListener("click", function (e) {
            const btn = e.target.closest(".tqc_seg_btn")
            if (!btn) return
            prefs.mode = btn.dataset.mode
            savePrefs(prefs)
            syncSetupUI()
        })

        document.getElementById("tqc_hint_group").addEventListener("click", function (e) {
            const btn = e.target.closest(".tqc_seg_btn")
            if (!btn) return
            prefs.hintMode = btn.dataset.hint
            savePrefs(prefs)
            syncSetupUI()
        })

        document.getElementById("tqc_source_group").addEventListener("click", function (e) {
            const btn = e.target.closest(".tqc_seg_btn")
            if (!btn) return
            prefs.source = btn.dataset.source
            savePrefs(prefs)
            syncSetupUI()
        })

        const passageSelect = document.getElementById("tqc_passage_select")
        if (passageSelect) {
            passageSelect.addEventListener("change", function () {
                prefs.passageId = passageSelect.value
                savePrefs(prefs)
            })
        }

        document.getElementById("tqc_start_btn").addEventListener("click", startNewExamSession)

        // 考場輸入框事件（嚴格支援注音 IME 並禁止貼上／拖放）
        const inputEl = document.getElementById("tqc_input_textarea")
        if (inputEl) {
            inputEl.addEventListener("compositionstart", function () { imeComposing = true })
            inputEl.addEventListener("compositionend", function (e) {
                imeComposing = false
                handleExamInput(e)
            })
            inputEl.addEventListener("input", handleExamInput)
            inputEl.addEventListener("keydown", function (e) {
                if (e.key === "Enter") e.preventDefault()
                playKeyFeedback(e)
            })
            inputEl.addEventListener("paste", function (e) {
                e.preventDefault()
                const notice = document.getElementById("tqc_exam_notice")
                if (notice) {
                    notice.textContent = "模擬檢定作答期間禁止貼上文字"
                    notice.classList.add("is_show")
                    setTimeout(function () { notice.classList.remove("is_show") }, 2200)
                }
            })
            inputEl.addEventListener("drop", function (e) { e.preventDefault() })
        }

        document.getElementById("tqc_early_submit_btn").addEventListener("click", function () {
            if (!examState || examState.roundFinished) return
            finishCurrentRound(true)
        })

        document.getElementById("tqc_abort_btn").addEventListener("click", function () {
            stopTimer()
            examState = null
            showOnlyView("setup")
        })

        document.getElementById("tqc_start_round2_btn").addEventListener("click", function () {
            if (!examState) return
            beginRound(2)
        })

        document.getElementById("tqc_skip_round2_btn").addEventListener("click", function () {
            if (!examState) return
            finalizeExamResult()
        })

        document.getElementById("tqc_print_btn").addEventListener("click", function () {
            window.print()
        })

        document.getElementById("tqc_retake_btn").addEventListener("click", startNewExamSession)

        document.getElementById("tqc_back_setup_btn").addEventListener("click", function () {
            stopTimer()
            examState = null
            showOnlyView("setup")
        })

        document.querySelectorAll(".tqc_diff_round_btn").forEach(function (btn) {
            btn.addEventListener("click", function () {
                activeDiffRound = Number(btn.dataset.round) || 1
                renderResultDiff()
            })
        })

        document.querySelectorAll(".tqc_diff_filter_btn").forEach(function (btn) {
            btn.addEventListener("click", function () {
                diffFilterErrorsOnly = btn.dataset.filter === "errors"
                renderResultDiff()
            })
        })

        const focusPopupBtn = document.getElementById("tqc_focus_popup_btn")
        if (focusPopupBtn) {
            focusPopupBtn.addEventListener("click", function () {
                if (activePopupWin && !activePopupWin.closed) {
                    try { activePopupWin.focus() } catch (e) {}
                }
            })
        }

        const cancelPopupBtn = document.getElementById("tqc_cancel_popup_btn")
        if (cancelPopupBtn) {
            cancelPopupBtn.addEventListener("click", function () {
                closePopupOrIframe()
                examState = null
                showOnlyView("setup")
            })
        }

        window.addEventListener("message", function (ev) {
            if (ev.origin !== window.location.origin && ev.origin !== "null") return
            const data = ev.data
            if (!data || typeof data !== "object") return
            if (!activePopupSessionId || data.sessionId !== activePopupSessionId) return
            if (data.type === "tctc_tqc_round_done" && data.payload) {
                completeRoundWithSegments(
                    data.payload.segments || [],
                    data.payload.elapsedSec || 1,
                    !!data.payload.isEarlySubmit
                )
            } else if (data.type === "tctc_tqc_round_aborted") {
                closePopupOrIframe()
                examState = null
                showOnlyView("setup")
            }
        })

        const clearHistBtn = document.getElementById("tqc_clear_history_btn")
        if (clearHistBtn) {
            clearHistBtn.addEventListener("click", function () {
                try { localStorage.removeItem(HISTORY_KEY) } catch (e) {}
                renderHistoryTable()
            })
        }

        window.addEventListener("pagehide", stopTimer)
    })
})(window)
