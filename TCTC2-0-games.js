// TCTC 星際打字防線（中文版 ZType）核心遊戲引擎
(function (global) {
    "use strict"

    const DATA = global.TCTC_ZTYPE_DATA
    if (!DATA) return

    const STORAGE_BEST_PREFIX = "tctc_ztype_best_"
    const STORAGE_MUTE_KEY = "tctc_ztype_muted"

    // -------------------------------------------------------------------------
    // 外部音檔載入器（audio/ztype/*.m4a）
    // -------------------------------------------------------------------------
    const SFX = (function () {
        const AUDIO_FILES = {
            laser: "audio/ztype/laser.m4a",
            explode_small: "audio/ztype/explode_small.m4a",
            explode_big: "audio/ztype/explode_big.m4a",
            miss: "audio/ztype/miss.m4a",
            emp: "audio/ztype/emp.m4a",
            wave_clear: "audio/ztype/wave_clear.m4a",
            game_over: "audio/ztype/game_over.m4a"
        }

        let ctx = null
        let muted = false
        let preloadStarted = false
        const buffers = {}

        try {
            muted = localStorage.getItem(STORAGE_MUTE_KEY) === "1"
        } catch (e) {}

        function ensureCtx() {
            if (!ctx) {
                const AC = global.AudioContext || global.webkitAudioContext
                if (!AC) return null
                ctx = new AC()
            }
            if (ctx.state === "suspended") {
                ctx.resume().catch(function () {})
            }
            return ctx
        }

        function preload() {
            if (preloadStarted) return
            preloadStarted = true
            const c = ensureCtx()
            if (!c || typeof fetch !== "function") return
            Object.keys(AUDIO_FILES).forEach(function (key) {
                fetch(AUDIO_FILES[key])
                    .then(function (res) { return res.ok ? res.arrayBuffer() : null })
                    .then(function (ab) { return ab ? c.decodeAudioData(ab) : null })
                    .then(function (buf) { if (buf) buffers[key] = buf })
                    .catch(function () {})
            })
        }

        function play(key, volume) {
            if (muted) return
            if (!preloadStarted) preload()
            const buf = buffers[key]
            if (!buf) return
            const c = ensureCtx()
            if (!c) return
            try {
                const src = c.createBufferSource()
                src.buffer = buf
                const gain = c.createGain()
                gain.gain.value = typeof volume === "number" ? volume : 0.7
                src.connect(gain)
                gain.connect(c.destination)
                src.start(0)
            } catch (e) {}
        }

        return {
            preload: preload,
            laser: function () { play("laser", 0.55) },
            explode: function (isBig) { play(isBig ? "explode_big" : "explode_small", isBig ? 0.75 : 0.6) },
            miss: function () { play("miss", 0.5) },
            emp: function () { play("emp", 0.8) },
            waveClear: function () { play("wave_clear", 0.65) },
            gameOver: function () { play("game_over", 0.75) },
            isMuted: function () { return muted },
            toggleMute: function () {
                muted = !muted
                try { localStorage.setItem(STORAGE_MUTE_KEY, muted ? "1" : "0") } catch (e) {}
                return muted
            }
        }
    })()

    // -------------------------------------------------------------------------
    // 敵機設定與波次參數（高對比深空協調色票：深色裝甲底＋高亮度光刃邊）
    // -------------------------------------------------------------------------
    const ENEMY_TYPES = {
        drone: {
            color: "#c4b5fd",
            hullDark: "#3b1d6e",
            hullMid: "#6d28d9",
            core: "#f5f3ff",
            radius: 13,
            score: 15
        },
        scout: {
            color: "#38bdf8",
            hullDark: "#0f3554",
            hullMid: "#0284c7",
            core: "#e0f2fe",
            radius: 18,
            score: 25
        },
        cruiser: {
            color: "#fbbf24",
            hullDark: "#451f06",
            hullMid: "#d97706",
            core: "#fef3c7",
            radius: 25,
            score: 55
        },
        carrier: {
            color: "#fb7185",
            hullDark: "#4c0a1c",
            hullMid: "#be123c",
            core: "#ffe4e6",
            radius: 34,
            score: 140
        }
    }

    const DIFF_META = {
        normal:   { label: "標準", note: "一般航速與波次密度。" },
        hard:     { label: "挑戰", note: "敵機 1.5 倍速、生成更密集。" },
        veryhard: { label: "困難", note: "敵機 2 倍速、高壓波次。" },
        extreme:  { label: "極限", note: "敵機 3 倍速、極速防線。" }
    }

    const MODE_CONFIG = {
        zhuyin: {
            label: "注音模式",
            normal: {
                baseSpeed: 30,
                waveSpeedAdd: 3.4,
                spawnInterval: 1.65,
                minInterval: 0.68,
                waveCountBase: 7,
                waveCountAdd: 2
            },
            hard: {
                baseSpeed: 45,
                waveSpeedAdd: 5.1,
                spawnInterval: 1.25,
                minInterval: 0.48,
                waveCountBase: 9,
                waveCountAdd: 3
            },
            veryhard: {
                baseSpeed: 60,
                waveSpeedAdd: 6.8,
                spawnInterval: 1.0,
                minInterval: 0.36,
                waveCountBase: 11,
                waveCountAdd: 3
            },
            extreme: {
                baseSpeed: 90,
                waveSpeedAdd: 10.2,
                spawnInterval: 0.78,
                minInterval: 0.25,
                waveCountBase: 14,
                waveCountAdd: 4
            }
        },
        text: {
            label: "文字模式",
            normal: {
                baseSpeed: 21,
                waveSpeedAdd: 2.3,
                spawnInterval: 2.45,
                minInterval: 1.15,
                waveCountBase: 6,
                waveCountAdd: 2
            },
            hard: {
                baseSpeed: 31.5,
                waveSpeedAdd: 3.45,
                spawnInterval: 1.85,
                minInterval: 0.85,
                waveCountBase: 8,
                waveCountAdd: 2
            },
            veryhard: {
                baseSpeed: 42,
                waveSpeedAdd: 4.6,
                spawnInterval: 1.5,
                minInterval: 0.65,
                waveCountBase: 10,
                waveCountAdd: 3
            },
            extreme: {
                baseSpeed: 63,
                waveSpeedAdd: 6.9,
                spawnInterval: 1.15,
                minInterval: 0.48,
                waveCountBase: 12,
                waveCountAdd: 3
            }
        }
    }

    // -------------------------------------------------------------------------
    // 主遊戲實例
    // -------------------------------------------------------------------------
    function initZTypeGame() {
        const stageEl = document.getElementById("zt_stage")
        const canvas = document.getElementById("zt_canvas")
        if (!stageEl || !canvas) return
        const ctx = canvas.getContext("2d")

        // UI 元素
        const menuOverlay = document.getElementById("zt_menu_overlay")
        const pauseOverlay = document.getElementById("zt_pause_overlay")
        const overOverlay = document.getElementById("zt_over_overlay")
        const waveBanner = document.getElementById("zt_wave_banner")
        const waveBannerTitle = document.getElementById("zt_wave_banner_title")

        const hudWave = document.getElementById("zt_hud_wave")
        const hudScore = document.getElementById("zt_hud_score")
        const hudBest = document.getElementById("zt_hud_best")
        const hudCombo = document.getElementById("zt_hud_combo")
        const hudModeTag = document.getElementById("zt_hud_mode_tag")
        const empBtn = document.getElementById("zt_emp_btn")
        const empDots = document.getElementById("zt_emp_dots")
        const muteBtn = document.getElementById("zt_mute_btn")
        const pauseBtn = document.getElementById("zt_pause_btn")

        const menuBestEl = document.getElementById("zt_menu_best")
        const menuModeNoteEl = document.getElementById("zt_menu_mode_note")
        const menuDiffNoteEl = document.getElementById("zt_menu_diff_note")
        const menuRankLink = document.getElementById("zt_menu_rank_link")
        const overRankLink = document.getElementById("zt_over_rank_link")
        const startBtn = document.getElementById("zt_start_btn")
        const resumeBtn = document.getElementById("zt_resume_btn")
        const pauseRestartBtn = document.getElementById("zt_pause_restart_btn")
        const pauseMenuBtn = document.getElementById("zt_pause_menu_btn")
        const retryBtn = document.getElementById("zt_retry_btn")
        const overMenuBtn = document.getElementById("zt_over_menu_btn")

        const textBar = document.getElementById("zt_text_bar")
        const textInput = document.getElementById("zt_text_input")
        const textHint = document.getElementById("zt_text_hint")

        const overScore = document.getElementById("zt_over_score")
        const overWave = document.getElementById("zt_over_wave")
        const overAcc = document.getElementById("zt_over_acc")
        const overKills = document.getElementById("zt_over_kills")
        const overBest = document.getElementById("zt_over_best")
        const overNewBest = document.getElementById("zt_over_new_best")

        // 狀態
        let width = 960
        let height = 640
        let dpr = Math.min(window.devicePixelRatio || 1, 2)

        let selectedMode = "zhuyin" // zhuyin | text
        let selectedDiff = "normal" // normal | hard
        let phase = "menu" // menu | playing | paused | gameover

        let wave = 1
        let score = 0
        let combo = 0
        let maxCombo = 0
        let kills = 0
        let hits = 0
        let misses = 0
        let empCount = 3

        let enemies = []
        let lockedEnemy = null
        let bolts = []
        let particles = []
        let shards = []
        let flashes = []
        let rings = []
        let floatTexts = []
        let stars = []

        let spawnQueue = []
        let spawnTimer = 0
        let waveClearDelay = 0
        let bannerTimer = 0
        let shakeTime = 0
        let shakeMag = 0
        let missFlash = 0
        let imeComposing = false
        let nextEnemyId = 1

        const player = {
            x: 480,
            y: 560,
            angle: -Math.PI / 2,
            targetAngle: -Math.PI / 2,
            recoil: 0,
            muzzleFlash: 0,
            alive: true
        }

        // ---------------------------------------------------------------------
        // 本地最高分
        // ---------------------------------------------------------------------
        function bestKey(mode, diff) {
            return STORAGE_BEST_PREFIX + mode + "_" + diff
        }

        function getBest(mode, diff) {
            try {
                return Number(localStorage.getItem(bestKey(mode, diff))) || 0
            } catch (e) {
                return 0
            }
        }

        function saveBest(mode, diff, val) {
            const prev = getBest(mode, diff)
            if (val > prev) {
                try { localStorage.setItem(bestKey(mode, diff), String(val)) } catch (e) {}
                return true
            }
            return false
        }

        // ---------------------------------------------------------------------
        // 畫布尺寸與星空初始化
        // ---------------------------------------------------------------------
        function initStars() {
            stars = []
            const count = 95
            for (let i = 0; i < count; i++) {
                const layer = i % 3
                stars.push({
                    x: Math.random() * width,
                    y: Math.random() * height,
                    r: layer === 0 ? 0.8 : (layer === 1 ? 1.25 : 1.8),
                    speed: layer === 0 ? 12 : (layer === 1 ? 26 : 48),
                    alpha: layer === 0 ? 0.25 : (layer === 1 ? 0.48 : 0.78)
                })
            }
        }

        function resizeCanvas() {
            const rect = stageEl.getBoundingClientRect()
            width = Math.max(320, Math.round(rect.width))
            height = Math.max(420, Math.round(rect.height))
            dpr = Math.min(window.devicePixelRatio || 1, 2)
            canvas.width = Math.round(width * dpr)
            canvas.height = Math.round(height * dpr)
            canvas.style.width = width + "px"
            canvas.style.height = height + "px"
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0)

            player.x = width / 2
            player.y = selectedMode === "text"
                ? (width <= 720 ? height - 144 : height - 110)
                : height - 58
            if (stars.length === 0) initStars()
        }

        // ---------------------------------------------------------------------
        // 產生題目文字（確保同畫面不重複首字／不重複詞，減少誤鎖）
        // ---------------------------------------------------------------------
        function getActiveFirstChars() {
            const set = new Set()
            for (let i = 0; i < enemies.length; i++) {
                const rem = enemies[i].remaining
                if (rem && rem.length > 0) set.add(rem[0])
            }
            return set
        }

        function getActiveWords() {
            const set = new Set()
            for (let i = 0; i < enemies.length; i++) {
                set.add(enemies[i].text)
            }
            return set
        }

        function pickSingleZhuyin() {
            const usedFirst = getActiveFirstChars()
            const pool = DATA.ZHUYIN_SINGLE
            for (let tries = 0; tries < 25; tries++) {
                const cand = pool[Math.floor(Math.random() * pool.length)]
                if (!usedFirst.has(cand)) return cand
            }
            return pool[Math.floor(Math.random() * pool.length)]
        }

        function pickZhuyinSyllable(pool) {
            const usedFirst = getActiveFirstChars()
            const activeWords = getActiveWords()
            for (let tries = 0; tries < 30; tries++) {
                const item = pool[Math.floor(Math.random() * pool.length)]
                if (!activeWords.has(item) && !usedFirst.has(item[0])) return item
            }
            for (let tries = 0; tries < 20; tries++) {
                const item = pool[Math.floor(Math.random() * pool.length)]
                if (!activeWords.has(item)) return item
            }
            return pool[Math.floor(Math.random() * pool.length)]
        }

        function pickWordFromPool(pool) {
            const activeWords = getActiveWords()
            for (let tries = 0; tries < 30; tries++) {
                const w = pool[Math.floor(Math.random() * pool.length)]
                if (!activeWords.has(w)) return w
            }
            return pool[Math.floor(Math.random() * pool.length)]
        }

        function makeEnemyText(type) {
            if (selectedMode === "zhuyin") {
                const sy = DATA.ZHUYIN_SYLLABLES
                if (type === "drone") return pickSingleZhuyin()
                if (type === "scout") return wave >= 3 ? pickZhuyinSyllable(sy.len2) : pickSingleZhuyin()
                if (type === "cruiser") return pickZhuyinSyllable(wave >= 4 ? sy.len3 : sy.len2)
                return pickZhuyinSyllable(wave >= 5 ? sy.len5 : sy.len4)
            }
            const wb = DATA.WORD_BANK
            if (type === "drone") return pickWordFromPool(wb.w1)
            if (type === "scout") return pickWordFromPool(wb.w2)
            if (type === "cruiser") return pickWordFromPool(wave >= 3 ? wb.w3 : wb.w2)
            return pickWordFromPool(wb.w4)
        }

        // ---------------------------------------------------------------------
        // 波次生成
        // ---------------------------------------------------------------------
        function buildWaveQueue(waveNum) {
            const cfg = MODE_CONFIG[selectedMode][selectedDiff]
            const total = cfg.waveCountBase + (waveNum - 1) * cfg.waveCountAdd
            const q = []
            for (let i = 0; i < total; i++) {
                const r = Math.random()
                if (waveNum >= 2 && i === total - 1) {
                    q.push("carrier")
                } else if (waveNum >= 4 && i === Math.floor(total / 2)) {
                    q.push("carrier")
                } else if (waveNum >= 2 && r < Math.min(0.45, 0.2 + waveNum * 0.05)) {
                    q.push("cruiser")
                } else {
                    q.push("scout")
                }
            }
            return q
        }

        function spawnEnemy(type, customX, customY) {
            const cfg = MODE_CONFIG[selectedMode][selectedDiff]
            const meta = ENEMY_TYPES[type]
            const text = makeEnemyText(type)
            const padX = Math.max(64, Math.min(110, width * 0.12))
            const x = typeof customX === "number" ? customX : (padX + Math.random() * (width - padX * 2))
            const y = typeof customY === "number" ? customY : (-meta.radius - 16)

            let speed = cfg.baseSpeed + (wave - 1) * cfg.waveSpeedAdd
            if (type === "drone") speed *= 1.32
            else if (type === "scout") speed *= 1.06
            else if (type === "cruiser") speed *= 0.84
            else if (type === "carrier") speed *= 0.56

            const enemy = {
                id: nextEnemyId++,
                type: type,
                color: meta.color,
                hullDark: meta.hullDark,
                hullMid: meta.hullMid,
                core: meta.core,
                radius: meta.radius,
                score: meta.score,
                text: text,
                remaining: text,
                x: x,
                y: y,
                vx: 0,
                vy: speed,
                knockVx: 0,
                knockVy: 0,
                baseSpeed: speed,
                angle: Math.PI / 2,
                hitFlash: 0,
                dying: false,
                droneCooldown: type === "carrier" ? (selectedMode === "text" ? 6.2 : 4.2) : 999
            }
            enemies.push(enemy)
            return enemy
        }

        function startWave(waveNum) {
            wave = waveNum
            spawnQueue = buildWaveQueue(waveNum)
            spawnTimer = 0.55
            waveClearDelay = 0
            hudWave.textContent = String(wave).padStart(2, "0")
            showWaveBanner("WAVE " + String(wave).padStart(2, "0"))
        }

        function showWaveBanner(title) {
            waveBannerTitle.textContent = title
            waveBanner.classList.add("is_show")
            bannerTimer = 1.4
        }

        // ---------------------------------------------------------------------
        // HUD 與覆蓋層控制
        // ---------------------------------------------------------------------
        function updateHUD() {
            hudScore.textContent = String(score)
            hudBest.textContent = String(Math.max(score, getBest(selectedMode, selectedDiff)))
            hudCombo.textContent = combo >= 2 ? (combo + "x") : ""
            hudCombo.classList.toggle("is_active", combo >= 2)
            hudModeTag.textContent = MODE_CONFIG[selectedMode].label + "・" + ((DIFF_META[selectedDiff] && DIFF_META[selectedDiff].label) || "標準")

            const dots = empDots.children
            for (let i = 0; i < dots.length; i++) {
                dots[i].classList.toggle("is_used", i >= empCount)
            }
            empBtn.disabled = empCount <= 0 || phase !== "playing"
        }

        function updateMenuInfo() {
            menuBestEl.textContent = String(getBest(selectedMode, selectedDiff))
            const rankHref = "TCTC2-0-ranking.html?mode=ztype&bucket=" + selectedMode + "_" + selectedDiff + "&return_to=games.html"
            if (menuRankLink) menuRankLink.href = rankHref
            if (overRankLink) overRankLink.href = rankHref
            if (menuModeNoteEl) {
                menuModeNoteEl.textContent = selectedMode === "zhuyin"
                    ? "免切輸入法，直接按對應注音鍵即時開火。"
                    : "開啟中文輸入法，打完詞語即自動連發擊爆。"
            }
            if (menuDiffNoteEl) {
                menuDiffNoteEl.textContent = (DIFF_META[selectedDiff] && DIFF_META[selectedDiff].note) || "一般航速與波次密度。"
            }
        }

        function updateMuteBtn() {
            muteBtn.textContent = SFX.isMuted() ? "靜音" : "音效開"
            muteBtn.classList.toggle("is_muted", SFX.isMuted())
        }

        function setOverlays() {
            menuOverlay.classList.toggle("is_hidden", phase !== "menu")
            pauseOverlay.classList.toggle("is_hidden", phase !== "paused")
            overOverlay.classList.toggle("is_hidden", phase !== "gameover")
            textBar.classList.toggle("is_hidden", !(selectedMode === "text" && phase === "playing"))
            pauseBtn.disabled = phase === "menu" || phase === "gameover"
        }

        // ---------------------------------------------------------------------
        // 遊戲流程控制
        // ---------------------------------------------------------------------
        function startGame() {
            SFX.preload()
            wave = 1
            score = 0
            combo = 0
            maxCombo = 0
            kills = 0
            hits = 0
            misses = 0
            empCount = 3
            enemies = []
            lockedEnemy = null
            bolts = []
            particles = []
            shards = []
            flashes = []
            rings = []
            floatTexts = []
            shakeTime = 0
            missFlash = 0

            player.alive = true
            player.angle = -Math.PI / 2
            player.targetAngle = -Math.PI / 2
            player.recoil = 0
            player.muzzleFlash = 0

            phase = "playing"
            resizeCanvas()
            setOverlays()
            updateHUD()
            startWave(1)

            if (selectedMode === "text") {
                textInput.value = ""
                textInput.classList.remove("is_error")
                setTimeout(function () { textInput.focus() }, 30)
            } else {
                if (document.activeElement && document.activeElement.blur) {
                    document.activeElement.blur()
                }
            }
        }

        function togglePause() {
            if (phase === "playing") {
                phase = "paused"
                setOverlays()
                updateHUD()
            } else if (phase === "paused") {
                phase = "playing"
                setOverlays()
                updateHUD()
                if (selectedMode === "text") {
                    setTimeout(function () { textInput.focus() }, 30)
                }
            }
        }

        function returnToMenu() {
            phase = "menu"
            enemies = []
            lockedEnemy = null
            bolts = []
            waveBanner.classList.remove("is_show")
            setOverlays()
            updateMenuInfo()
            updateHUD()
        }

        function triggerGameOver() {
            if (phase === "gameover") return
            phase = "gameover"
            player.alive = false
            SFX.gameOver()
            addShake(0.4, 10)
            spawnExplosion(player.x, player.y, "#38bdf8", "#0f3554", 1.7)
            spawnExplosion(player.x, player.y, "#fb7185", "#4c0a1c", 1.2)

            const isNew = saveBest(selectedMode, selectedDiff, score)
            const totalShots = hits + misses
            const acc = totalShots > 0 ? Math.round((hits / totalShots) * 100) : 100

            if (score > 0 && typeof global.Submit_ZType_Score === "function") {
                global.Submit_ZType_Score(selectedMode + "_" + selectedDiff, score, wave, acc, kills)
            }

            overScore.textContent = String(score)
            overWave.textContent = "WAVE " + String(wave).padStart(2, "0")
            overAcc.textContent = acc + "%"
            overKills.textContent = String(kills)
            overBest.textContent = String(getBest(selectedMode, selectedDiff))
            overNewBest.classList.toggle("is_hidden", !isNew || score === 0)

            setTimeout(function () {
                if (phase === "gameover") setOverlays()
            }, 420)
            updateHUD()
        }

        // ---------------------------------------------------------------------
        // 特效與戰鬥動作
        // ---------------------------------------------------------------------
        function addShake(duration, mag) {
            shakeTime = Math.max(shakeTime, duration)
            shakeMag = Math.max(shakeMag, mag)
        }

        function spawnExplosion(x, y, color, hullDark, scale) {
            const s = scale || 1
            // 核心爆閃
            flashes.push({
                x: x,
                y: y,
                r: 10 * s,
                maxR: 46 * s,
                color: color,
                life: 0.18,
                maxLife: 0.18
            })
            // 雙層衝擊環
            rings.push({
                x: x,
                y: y,
                r: 6 * s,
                maxR: 54 * s,
                color: "#ffffff",
                alpha: 0.9,
                lineWidth: 2.4 * Math.min(1.5, s)
            })
            rings.push({
                x: x,
                y: y,
                r: 4 * s,
                maxR: 78 * s,
                color: color,
                alpha: 0.72,
                lineWidth: 1.6
            })
            // 旋轉裝甲殘骸碎片
            const shardCount = Math.round(9 * s)
            for (let i = 0; i < shardCount; i++) {
                const ang = (Math.PI * 2 * i) / shardCount + (Math.random() - 0.5) * 0.5
                const spd = (65 + Math.random() * 195) * Math.sqrt(s)
                shards.push({
                    x: x + Math.cos(ang) * 4,
                    y: y + Math.sin(ang) * 4,
                    vx: Math.cos(ang) * spd,
                    vy: Math.sin(ang) * spd,
                    rot: Math.random() * Math.PI * 2,
                    vrot: (Math.random() - 0.5) * 14,
                    size: (4 + Math.random() * 5.5) * Math.min(1.4, s),
                    color: i % 3 === 0 ? color : (hullDark || "#334155"),
                    edge: color,
                    life: 0.42 + Math.random() * 0.36,
                    maxLife: 0.78
                })
            }
            // 高速拖尾火花
            const sparkCount = Math.round(24 * s)
            for (let i = 0; i < sparkCount; i++) {
                const ang = Math.random() * Math.PI * 2
                const spd = (95 + Math.random() * 290) * Math.sqrt(s)
                particles.push({
                    x: x,
                    y: y,
                    vx: Math.cos(ang) * spd,
                    vy: Math.sin(ang) * spd,
                    size: 1.6 + Math.random() * 2.2,
                    color: i % 4 === 0 ? "#ffffff" : (i % 4 === 1 ? "#fef08a" : color),
                    life: 0.25 + Math.random() * 0.38,
                    maxLife: 0.63,
                    streak: true
                })
            }
        }

        function spawnSparks(x, y, color, count) {
            flashes.push({
                x: x,
                y: y,
                r: 5,
                maxR: 18,
                color: "#fef08a",
                life: 0.09,
                maxLife: 0.09
            })
            for (let i = 0; i < count; i++) {
                const ang = Math.random() * Math.PI * 2
                const spd = 75 + Math.random() * 190
                particles.push({
                    x: x,
                    y: y,
                    vx: Math.cos(ang) * spd,
                    vy: Math.sin(ang) * spd,
                    size: 1.4 + Math.random() * 1.8,
                    color: i % 2 === 0 ? "#fef08a" : color,
                    life: 0.16 + Math.random() * 0.18,
                    maxLife: 0.34,
                    streak: true
                })
            }
        }

        function fireBoltAt(enemy, isKillingShot) {
            const ang = Math.atan2(enemy.y - player.y, enemy.x - player.x)
            player.targetAngle = ang
            player.recoil = 6
            player.muzzleFlash = 0.08
            const noseX = player.x + Math.cos(ang) * 20
            const noseY = player.y + Math.sin(ang) * 20
            bolts.push({
                x: noseX,
                y: noseY,
                tx: enemy.x,
                ty: enemy.y,
                target: enemy,
                isKillShot: !!isKillingShot,
                color: isKillingShot ? "#fef08a" : "#38bdf8",
                speed: 1750
            })
            SFX.laser(combo)
        }

        function destroyEnemy(enemy, fromEmp) {
            const idx = enemies.indexOf(enemy)
            if (idx !== -1) enemies.splice(idx, 1)
            if (lockedEnemy === enemy) lockedEnemy = null

            kills++
            const bonus = fromEmp ? Math.round(enemy.score * 0.5) : enemy.score + Math.min(40, combo * 2)
            score += bonus

            const isBig = enemy.type === "carrier" || enemy.type === "cruiser"
            const expScale = enemy.type === "carrier" ? 1.85 : (enemy.type === "cruiser" ? 1.35 : (enemy.type === "drone" ? 0.78 : 1.0))
            SFX.explode(isBig)
            spawnExplosion(enemy.x, enemy.y, enemy.color, enemy.hullDark, expScale)
            floatTexts.push({
                x: enemy.x,
                y: enemy.y - 8,
                text: "+" + bonus,
                color: enemy.color,
                life: 0.72,
                maxLife: 0.72
            })
            addShake(isBig ? 0.2 : 0.1, isBig ? 6 : 3)
            updateHUD()
        }

        function applyCharHit(enemy) {
            enemy.remaining = enemy.remaining.slice(1)
            hits++
            combo++
            if (combo > maxCombo) maxCombo = combo
            score += 5

            const willDie = enemy.remaining.length === 0
            if (willDie) {
                enemy.dying = true
                if (lockedEnemy === enemy) lockedEnemy = null
            }
            // 等子彈實際命中目標後才觸發平滑擊退、火花與爆裂
            fireBoltAt(enemy, willDie)
            updateHUD()
        }

        function triggerEMP() {
            if (phase !== "playing" || empCount <= 0) return
            empCount--
            SFX.emp()
            addShake(0.24, 6)
            // 近身解圍圈（畫面高度 45% 半徑），僅清除逼近戰機周圍的敵機
            const empRadius = height * 0.45
            rings.push({
                x: player.x,
                y: player.y,
                r: 18,
                maxR: empRadius,
                color: "#38bdf8",
                alpha: 0.92,
                lineWidth: 3.5
            })

            const survivors = []
            for (let i = 0; i < enemies.length; i++) {
                const e = enemies[i]
                const dist = Math.hypot(e.x - player.x, e.y - player.y)
                if (dist <= empRadius + e.radius) {
                    kills++
                    score += Math.round(e.score * 0.5)
                    spawnExplosion(e.x, e.y, e.color, e.hullDark, 1.0)
                } else {
                    survivors.push(e)
                }
            }
            enemies = survivors
            if (lockedEnemy && enemies.indexOf(lockedEnemy) === -1) {
                lockedEnemy = null
            }
            updateHUD()
        }

        // ---------------------------------------------------------------------
        // 輸入處理：注音模式（實體鍵位即時開火）
        // ---------------------------------------------------------------------
        function resolveZhuyinFromEvent(e) {
            if (e.code && DATA.ZHUYIN_CODE_MAP[e.code]) {
                return DATA.ZHUYIN_CODE_MAP[e.code]
            }
            if (e.key) {
                const lower = e.key.toLowerCase()
                if (DATA.ZHUYIN_KEY_MAP[lower]) return DATA.ZHUYIN_KEY_MAP[lower]
                if (DATA.ZHUYIN_ALL.indexOf(e.key) !== -1) return e.key
            }
            return null
        }

        function handleZhuyinSymbol(sym) {
            if (lockedEnemy && enemies.indexOf(lockedEnemy) === -1) {
                lockedEnemy = null
            }
            if (lockedEnemy) {
                if (lockedEnemy.remaining[0] === sym) {
                    applyCharHit(lockedEnemy)
                } else {
                    misses++
                    combo = 0
                    missFlash = 0.18
                    SFX.miss()
                    updateHUD()
                }
                return
            }

            // 未鎖定：找畫面上最靠近底部的相符敵機
            let best = null
            for (let i = 0; i < enemies.length; i++) {
                const e = enemies[i]
                if (!e.dying && e.remaining[0] === sym) {
                    if (!best || e.y > best.y) best = e
                }
            }
            if (best) {
                lockedEnemy = best
                applyCharHit(best)
            } else {
                misses++
                combo = 0
                missFlash = 0.18
                SFX.miss()
                updateHUD()
            }
        }

        // ---------------------------------------------------------------------
        // 輸入處理：文字模式（整詞輸入按 Enter 連發擊爆）
        // ---------------------------------------------------------------------
        function updateTextAimPreview() {
            if (selectedMode !== "text" || phase !== "playing") return
            const val = textInput.value.trim()
            if (!val) {
                lockedEnemy = null
                return
            }
            let best = null
            for (let i = 0; i < enemies.length; i++) {
                const e = enemies[i]
                if (!e.dying && e.remaining.indexOf(val) === 0) {
                    if (!best || e.y > best.y) best = e
                }
            }
            lockedEnemy = best
            if (best) {
                player.targetAngle = Math.atan2(best.y - player.y, best.x - player.x)
            }
        }

        function submitTextWord() {
            if (selectedMode !== "text" || phase !== "playing") return
            const val = textInput.value.trim()
            if (!val) return

            let target = null
            for (let i = 0; i < enemies.length; i++) {
                const e = enemies[i]
                if (!e.dying && e.remaining === val) {
                    if (!target || e.y > target.y) target = e
                }
            }

            if (!target) {
                misses++
                combo = 0
                missFlash = 0.2
                SFX.miss()
                textInput.classList.remove("is_error")
                void textInput.offsetWidth
                textInput.classList.add("is_error")
                textInput.select()
                updateHUD()
                return
            }

            // 標記瀕死並釋放鎖定，連發光束在命中敵機時逐發擊退並於最後一發引爆
            textInput.value = ""
            textInput.classList.remove("is_error")
            target.dying = true
            if (lockedEnemy === target) lockedEnemy = null
            const charCount = target.remaining.length

            for (let step = 0; step < charCount; step++) {
                (function (isLast, delay) {
                    setTimeout(function () {
                        if (phase !== "playing" && phase !== "paused") return
                        if (enemies.indexOf(target) === -1) return
                        hits++
                        combo++
                        if (combo > maxCombo) maxCombo = combo
                        score += 5
                        target.remaining = target.remaining.slice(1)
                        fireBoltAt(target, isLast)
                        updateHUD()
                    }, delay)
                })(step === charCount - 1, step * 52)
            }
        }

        function tryAutoSubmitText() {
            if (selectedMode !== "text" || phase !== "playing" || imeComposing) return
            const val = textInput.value.trim()
            if (!val) return
            for (let i = 0; i < enemies.length; i++) {
                if (!enemies[i].dying && enemies[i].remaining === val) {
                    submitTextWord()
                    return
                }
            }
        }

        // ---------------------------------------------------------------------
        // 鍵盤與按鈕事件綁定
        // ---------------------------------------------------------------------
        window.addEventListener("keydown", function (e) {
            if (e.key === "Escape") {
                if (phase === "playing" || phase === "paused") {
                    e.preventDefault()
                    togglePause()
                }
                return
            }

            if (phase === "playing" || phase === "paused") {
                if (e.key === "Tab" || e.code === "Tab") {
                    e.preventDefault()
                    return
                }
                if ((e.key === " " || e.code === "Space") && document.activeElement !== textInput) {
                    e.preventDefault()
                    return
                }
            }

            if (phase !== "playing") return

            // Shift 發動 EMP（不干擾中文選字與打字）
            if (e.key === "Shift" && !e.repeat) {
                if (selectedMode === "zhuyin" || !imeComposing) {
                    triggerEMP()
                }
                return
            }

            if (selectedMode === "zhuyin") {
                if (e.ctrlKey || e.metaKey || e.altKey) return
                const sym = resolveZhuyinFromEvent(e)
                if (sym) {
                    e.preventDefault()
                    handleZhuyinSymbol(sym)
                }
            } else if (selectedMode === "text") {
                if (document.activeElement !== textInput) {
                    textInput.focus()
                }
            }
        })

        textInput.addEventListener("compositionstart", function () {
            imeComposing = true
        })
        textInput.addEventListener("compositionend", function () {
            imeComposing = false
            updateTextAimPreview()
            tryAutoSubmitText()
        })
        textInput.addEventListener("input", function (e) {
            textInput.classList.remove("is_error")
            updateTextAimPreview()
            if (!imeComposing && !(e && e.isComposing)) {
                tryAutoSubmitText()
            }
        })
        textInput.addEventListener("keydown", function (e) {
            if (e.key === "Enter" && !imeComposing && !e.isComposing) {
                e.preventDefault()
                submitTextWord()
            }
        })

        document.querySelectorAll("[data-zt-mode]").forEach(function (btn) {
            btn.addEventListener("click", function () {
                selectedMode = btn.dataset.ztMode
                document.querySelectorAll("[data-zt-mode]").forEach(function (b) {
                    b.classList.toggle("is_active", b === btn)
                })
                updateMenuInfo()
            })
        })

        document.querySelectorAll("[data-zt-diff]").forEach(function (btn) {
            btn.addEventListener("click", function () {
                selectedDiff = btn.dataset.ztDiff
                document.querySelectorAll("[data-zt-diff]").forEach(function (b) {
                    b.classList.toggle("is_active", b === btn)
                })
                updateMenuInfo()
            })
        })

        startBtn.addEventListener("click", startGame)
        resumeBtn.addEventListener("click", togglePause)
        pauseRestartBtn.addEventListener("click", startGame)
        pauseMenuBtn.addEventListener("click", returnToMenu)
        retryBtn.addEventListener("click", startGame)
        overMenuBtn.addEventListener("click", returnToMenu)
        pauseBtn.addEventListener("click", togglePause)
        empBtn.addEventListener("click", function () {
            triggerEMP()
            if (selectedMode === "text" && phase === "playing") textInput.focus()
        })
        muteBtn.addEventListener("click", function () {
            SFX.toggleMute()
            updateMuteBtn()
            if (selectedMode === "text" && phase === "playing") textInput.focus()
        })
        stageEl.addEventListener("click", function () {
            if (selectedMode === "text" && phase === "playing") textInput.focus()
        })
        window.addEventListener("resize", resizeCanvas)

        // ---------------------------------------------------------------------
        // 主迴圈更新（Update）
        // ---------------------------------------------------------------------
        function lerpAngle(a, b, t) {
            let diff = b - a
            while (diff < -Math.PI) diff += Math.PI * 2
            while (diff > Math.PI) diff -= Math.PI * 2
            return a + diff * t
        }

        function update(dt) {
            // 星空背景在任何狀態皆平滑流動
            const starBoost = bannerTimer > 0 ? 2.4 : 1
            for (let i = 0; i < stars.length; i++) {
                const s = stars[i]
                s.y += s.speed * starBoost * dt
                if (s.y > height + 4) {
                    s.y = -4
                    s.x = Math.random() * width
                }
            }

            if (bannerTimer > 0) {
                bannerTimer -= dt
                if (bannerTimer <= 0) waveBanner.classList.remove("is_show")
            }
            if (shakeTime > 0) shakeTime = Math.max(0, shakeTime - dt)
            if (missFlash > 0) missFlash = Math.max(0, missFlash - dt)

            // 粒子、碎片、爆閃、光環、浮動分數在 Game Over 期間也要繼續播完
            for (let i = particles.length - 1; i >= 0; i--) {
                const p = particles[i]
                p.x += p.vx * dt
                p.y += p.vy * dt
                p.vx *= 0.94
                p.vy *= 0.94
                p.life -= dt
                if (p.life <= 0) particles.splice(i, 1)
            }
            for (let i = shards.length - 1; i >= 0; i--) {
                const sh = shards[i]
                sh.x += sh.vx * dt
                sh.y += sh.vy * dt
                sh.vx *= 0.95
                sh.vy *= 0.95
                sh.rot += sh.vrot * dt
                sh.life -= dt
                if (sh.life <= 0) shards.splice(i, 1)
            }
            for (let i = flashes.length - 1; i >= 0; i--) {
                const fl = flashes[i]
                fl.r += (fl.maxR - fl.r) * Math.min(1, dt * 16)
                fl.life -= dt
                if (fl.life <= 0) flashes.splice(i, 1)
            }
            for (let i = rings.length - 1; i >= 0; i--) {
                const r = rings[i]
                r.r += (r.maxR - r.r) * Math.min(1, dt * 8.5)
                r.alpha -= dt * 1.9
                if (r.alpha <= 0) rings.splice(i, 1)
            }
            for (let i = floatTexts.length - 1; i >= 0; i--) {
                const f = floatTexts[i]
                f.y -= 36 * dt
                f.life -= dt
                if (f.life <= 0) floatTexts.splice(i, 1)
            }
            for (let i = bolts.length - 1; i >= 0; i--) {
                const b = bolts[i]
                const aliveTarget = b.target && enemies.indexOf(b.target) !== -1 ? b.target : null
                if (aliveTarget) {
                    b.tx = aliveTarget.x
                    b.ty = aliveTarget.y
                }
                const dx = b.tx - b.x
                const dy = b.ty - b.y
                const dist = Math.hypot(dx, dy) || 1
                const step = b.speed * dt
                const hitRange = aliveTarget ? aliveTarget.radius * 0.55 : 8

                if (dist <= step + hitRange) {
                    bolts.splice(i, 1)
                    if (aliveTarget) {
                        aliveTarget.hitFlash = 0.14
                        const impulse = aliveTarget.type === "carrier" ? 130 : (aliveTarget.type === "cruiser" ? 190 : 250)
                        aliveTarget.knockVx += (dx / dist) * impulse
                        aliveTarget.knockVy += (dy / dist) * impulse
                        spawnSparks(aliveTarget.x, aliveTarget.y, aliveTarget.color, 7)
                        if (b.isKillShot) {
                            destroyEnemy(aliveTarget, false)
                        }
                    }
                } else {
                    b.x += (dx / dist) * step
                    b.y += (dy / dist) * step
                }
            }

            if (phase !== "playing") return

            // 玩家砲台平滑轉向與後座力回彈
            if (lockedEnemy && enemies.indexOf(lockedEnemy) !== -1) {
                player.targetAngle = Math.atan2(lockedEnemy.y - player.y, lockedEnemy.x - player.x)
            }
            player.angle = lerpAngle(player.angle, player.targetAngle, Math.min(1, dt * 18))
            player.recoil = Math.max(0, player.recoil - dt * 36)
            player.muzzleFlash = Math.max(0, player.muzzleFlash - dt)

            // 敵機生成
            if (spawnQueue.length > 0) {
                spawnTimer -= dt
                if (spawnTimer <= 0) {
                    const nextType = spawnQueue.shift()
                    spawnEnemy(nextType)
                    const cfg = MODE_CONFIG[selectedMode][selectedDiff]
                    spawnTimer = Math.max(cfg.minInterval, cfg.spawnInterval - (wave - 1) * 0.08)
                }
            } else if (enemies.length === 0) {
                waveClearDelay += dt
                if (waveClearDelay >= 1.1) {
                    SFX.waveClear()
                    startWave(wave + 1)
                }
            }

            // 敵機移動、平滑擊退衰減、母艦釋放無人機、碰撞判定
            const knockDecay = Math.pow(0.008, dt)
            for (let i = 0; i < enemies.length; i++) {
                const e = enemies[i]
                if (e.hitFlash > 0) e.hitFlash = Math.max(0, e.hitFlash - dt)

                if (Math.abs(e.knockVx) > 0.5 || Math.abs(e.knockVy) > 0.5) {
                    e.x = Math.max(24, Math.min(width - 24, e.x + e.knockVx * dt))
                    e.y = Math.max(-24, e.y + e.knockVy * dt)
                    e.knockVx *= knockDecay
                    e.knockVy *= knockDecay
                }
                if (e.dying) continue

                const dx = player.x - e.x
                const dy = player.y - e.y
                const dist = Math.hypot(dx, dy) || 1
                e.angle = Math.atan2(dy, dx)
                e.x += (dx / dist) * e.baseSpeed * dt
                e.y += (dy / dist) * e.baseSpeed * dt

                // 母艦定期放出小型攔截無人機
                if (e.type === "carrier" && e.y > 40 && e.y < player.y - 160) {
                    e.droneCooldown -= dt
                    if (e.droneCooldown <= 0) {
                        e.droneCooldown = selectedMode === "text" ? 6.5 : 4.4
                        const offsetX = (Math.random() < 0.5 ? -1 : 1) * 34
                        spawnEnemy("drone", Math.max(48, Math.min(width - 48, e.x + offsetX)), e.y + 18)
                    }
                }

                // 單擊致命判定（還原原版 ZType）
                if (dist <= e.radius + 18) {
                    triggerGameOver()
                    return
                }
            }
        }

        // ---------------------------------------------------------------------
        // 繪圖（Render）— 精緻多層裝甲戰機與深空爆裂特效
        // ---------------------------------------------------------------------
        function drawPlayerFighter(x, y, angle) {
            const flicker = 0.85 + Math.random() * 0.35
            ctx.save()
            ctx.translate(x, y)
            ctx.rotate(angle + Math.PI / 2)

            // 雙噴射尾焰
            ctx.fillStyle = "rgba(56, 189, 248, 0.78)"
            ctx.beginPath()
            ctx.moveTo(-7, 13)
            ctx.lineTo(-3, 13)
            ctx.lineTo(-5, 13 + 15 * flicker)
            ctx.closePath()
            ctx.fill()
            ctx.beginPath()
            ctx.moveTo(3, 13)
            ctx.lineTo(7, 13)
            ctx.lineTo(5, 13 + 15 * flicker)
            ctx.closePath()
            ctx.fill()

            ctx.fillStyle = "#e0f2fe"
            ctx.beginPath()
            ctx.moveTo(-6, 13)
            ctx.lineTo(-4, 13)
            ctx.lineTo(-5, 13 + 8 * flicker)
            ctx.closePath()
            ctx.fill()
            ctx.beginPath()
            ctx.moveTo(4, 13)
            ctx.lineTo(6, 13)
            ctx.lineTo(5, 13 + 8 * flicker)
            ctx.closePath()
            ctx.fill()

            // 主翼（冷灰鈦裝甲）
            ctx.fillStyle = "#cbd5e1"
            ctx.strokeStyle = "#38bdf8"
            ctx.lineWidth = 1.2
            ctx.beginPath()
            ctx.moveTo(0, -24)
            ctx.lineTo(7, -6)
            ctx.lineTo(22, 10)
            ctx.lineTo(19, 15)
            ctx.lineTo(8, 10)
            ctx.lineTo(7, 15)
            ctx.lineTo(0, 11)
            ctx.lineTo(-7, 15)
            ctx.lineTo(-8, 10)
            ctx.lineTo(-19, 15)
            ctx.lineTo(-22, 10)
            ctx.lineTo(-7, -6)
            ctx.closePath()
            ctx.fill()
            ctx.stroke()

            // 中央機身裝甲脊
            ctx.fillStyle = "#1e293b"
            ctx.beginPath()
            ctx.moveTo(0, -21)
            ctx.lineTo(5, 2)
            ctx.lineTo(4, 12)
            ctx.lineTo(-4, 12)
            ctx.lineTo(-5, 2)
            ctx.closePath()
            ctx.fill()

            // 駕駛艙光罩
            ctx.fillStyle = "#38bdf8"
            ctx.beginPath()
            ctx.moveTo(0, -13)
            ctx.lineTo(3, -3)
            ctx.lineTo(0, 1)
            ctx.lineTo(-3, -3)
            ctx.closePath()
            ctx.fill()

            ctx.fillStyle = "#ffffff"
            ctx.fillRect(-1, -10, 2, 4)

            ctx.restore()
        }

        function drawEnemyHull(e) {
            const isHit = e.hitFlash > 0
            const now = performance.now()
            ctx.save()
            ctx.translate(e.x, e.y)

            // 鎖定準星（旋轉四段金弧）
            if (e === lockedEnemy) {
                const spin = now * 0.0028
                ctx.save()
                ctx.rotate(spin)
                ctx.strokeStyle = "#facc15"
                ctx.lineWidth = 1.8
                const rr = e.radius + 9
                for (let k = 0; k < 4; k++) {
                    const a0 = k * (Math.PI / 2) + 0.28
                    ctx.beginPath()
                    ctx.arc(0, 0, rr, a0, a0 + 0.9)
                    ctx.stroke()
                }
                ctx.restore()
            }

            ctx.rotate(e.angle + Math.PI / 2)
            const hull = isHit ? "#ffffff" : e.hullDark
            const mid = isHit ? "#ffffff" : e.hullMid
            const trim = isHit ? "#ffffff" : e.color

            if (e.type === "drone") {
                // 紫色菱形攔截無人機
                ctx.fillStyle = hull
                ctx.strokeStyle = trim
                ctx.lineWidth = 1.5
                ctx.beginPath()
                ctx.moveTo(0, -13)
                ctx.lineTo(10, 2)
                ctx.lineTo(6, 11)
                ctx.lineTo(0, 5)
                ctx.lineTo(-6, 11)
                ctx.lineTo(-10, 2)
                ctx.closePath()
                ctx.fill()
                ctx.stroke()

                ctx.fillStyle = trim
                ctx.beginPath()
                ctx.arc(0, -1, 3, 0, Math.PI * 2)
                ctx.fill()
            } else if (e.type === "scout") {
                // 青藍前掠翼偵察機
                ctx.fillStyle = "rgba(56, 189, 248, 0.55)"
                ctx.beginPath()
                ctx.moveTo(-4, 11)
                ctx.lineTo(4, 11)
                ctx.lineTo(0, 19 + Math.random() * 4)
                ctx.closePath()
                ctx.fill()

                ctx.fillStyle = hull
                ctx.strokeStyle = trim
                ctx.lineWidth = 1.5
                ctx.beginPath()
                ctx.moveTo(0, -19)
                ctx.lineTo(6, -6)
                ctx.lineTo(17, 5)
                ctx.lineTo(14, 12)
                ctx.lineTo(6, 8)
                ctx.lineTo(3, 13)
                ctx.lineTo(-3, 13)
                ctx.lineTo(-6, 8)
                ctx.lineTo(-14, 12)
                ctx.lineTo(-17, 5)
                ctx.lineTo(-6, -6)
                ctx.closePath()
                ctx.fill()
                ctx.stroke()

                ctx.fillStyle = mid
                ctx.beginPath()
                ctx.moveTo(0, -14)
                ctx.lineTo(4, 2)
                ctx.lineTo(-4, 2)
                ctx.closePath()
                ctx.fill()

                ctx.fillStyle = e.core
                ctx.fillRect(-1.5, -9, 3, 6)
            } else if (e.type === "cruiser") {
                // 琥珀雙體重裝巡洋艦
                ctx.fillStyle = "rgba(251, 191, 36, 0.55)"
                ctx.fillRect(-12, 16, 4, 6 + Math.random() * 4)
                ctx.fillRect(8, 16, 4, 6 + Math.random() * 4)

                ctx.fillStyle = hull
                ctx.strokeStyle = trim
                ctx.lineWidth = 1.6
                ctx.beginPath()
                ctx.moveTo(0, -25)
                ctx.lineTo(9, -11)
                ctx.lineTo(15, -14)
                ctx.lineTo(24, 3)
                ctx.lineTo(20, 17)
                ctx.lineTo(9, 14)
                ctx.lineTo(5, 19)
                ctx.lineTo(-5, 19)
                ctx.lineTo(-9, 14)
                ctx.lineTo(-20, 17)
                ctx.lineTo(-24, 3)
                ctx.lineTo(-15, -14)
                ctx.lineTo(-9, -11)
                ctx.closePath()
                ctx.fill()
                ctx.stroke()

                ctx.fillStyle = mid
                ctx.beginPath()
                ctx.moveTo(0, -18)
                ctx.lineTo(8, 0)
                ctx.lineTo(4, 12)
                ctx.lineTo(-4, 12)
                ctx.lineTo(-8, 0)
                ctx.closePath()
                ctx.fill()

                ctx.fillStyle = trim
                ctx.fillRect(-15, 2, 4, 8)
                ctx.fillRect(11, 2, 4, 8)
                ctx.fillStyle = e.core
                ctx.beginPath()
                ctx.arc(0, -4, 3.5, 0, Math.PI * 2)
                ctx.fill()
            } else {
                // 緋紅重裝母艦（核心脈動）
                const pulse = 0.75 + 0.25 * Math.sin(now * 0.008)
                ctx.fillStyle = "rgba(251, 113, 133, 0.55)"
                ctx.fillRect(-15, 23, 6, 8 + Math.random() * 5)
                ctx.fillRect(9, 23, 6, 8 + Math.random() * 5)

                ctx.fillStyle = hull
                ctx.strokeStyle = trim
                ctx.lineWidth = 1.8
                ctx.beginPath()
                ctx.moveTo(0, -33)
                ctx.lineTo(15, -23)
                ctx.lineTo(29, -10)
                ctx.lineTo(32, 10)
                ctx.lineTo(20, 24)
                ctx.lineTo(8, 21)
                ctx.lineTo(0, 27)
                ctx.lineTo(-8, 21)
                ctx.lineTo(-20, 24)
                ctx.lineTo(-32, 10)
                ctx.lineTo(-29, -10)
                ctx.lineTo(-15, -23)
                ctx.closePath()
                ctx.fill()
                ctx.stroke()

                // 內層裝甲翼板
                ctx.fillStyle = mid
                ctx.beginPath()
                ctx.moveTo(0, -23)
                ctx.lineTo(18, -7)
                ctx.lineTo(14, 14)
                ctx.lineTo(-14, 14)
                ctx.lineTo(-18, -7)
                ctx.closePath()
                ctx.fill()

                // 脈動反應爐核心
                ctx.fillStyle = "#090d1a"
                ctx.beginPath()
                ctx.arc(0, -1, 9.5, 0, Math.PI * 2)
                ctx.fill()
                ctx.strokeStyle = trim
                ctx.lineWidth = 1.4
                ctx.stroke()

                ctx.fillStyle = isHit ? "#ffffff" : trim
                ctx.beginPath()
                ctx.arc(0, -1, 5.5 * pulse, 0, Math.PI * 2)
                ctx.fill()
                ctx.fillStyle = e.core
                ctx.beginPath()
                ctx.arc(0, -1, 2.5, 0, Math.PI * 2)
                ctx.fill()
            }
            ctx.restore()
        }

        function drawEnemyLabel(e, isLocked) {
            if (!e.remaining) return
            const fontSize = e.type === "carrier" ? 20 : (e.type === "drone" ? 16 : 18)
            ctx.font = "700 " + fontSize + 'px "Noto Sans TC", "PingFang TC", sans-serif'
            const textWidth = ctx.measureText(e.remaining).width
            const padX = 9
            const boxW = textWidth + padX * 2
            const boxH = fontSize + 10
            const bx = Math.max(8, Math.min(width - boxW - 8, e.x - boxW / 2))
            const by = e.y + e.radius + 7

            ctx.fillStyle = isLocked ? "rgba(25, 19, 5, 0.94)" : "rgba(7, 11, 20, 0.86)"
            ctx.strokeStyle = isLocked ? "#facc15" : "rgba(148, 163, 184, 0.35)"
            ctx.lineWidth = isLocked ? 1.8 : 1

            ctx.beginPath()
            ctx.roundRect(bx, by, boxW, boxH, 4)
            ctx.fill()
            ctx.stroke()

            ctx.textAlign = "center"
            ctx.textBaseline = "middle"
            ctx.fillStyle = isLocked ? "#fef08a" : "#f8fafc"
            ctx.fillText(e.remaining, bx + boxW / 2, by + boxH / 2 + 1)
        }

        function render() {
            ctx.save()
            if (shakeTime > 0) {
                const mag = shakeMag * (shakeTime / 0.25)
                ctx.translate((Math.random() * 2 - 1) * mag, (Math.random() * 2 - 1) * mag)
            }

            // 背景（深靛宇宙底＋微弱星雲光暈）
            const bg = ctx.createRadialGradient(width / 2, height * 0.78, 30, width / 2, height * 0.45, Math.max(width, height) * 0.9)
            bg.addColorStop(0, "#131e38")
            bg.addColorStop(0.55, "#0b1122")
            bg.addColorStop(1, "#060812")
            ctx.fillStyle = bg
            ctx.fillRect(0, 0, width, height)

            // 星空
            for (let i = 0; i < stars.length; i++) {
                const s = stars[i]
                ctx.fillStyle = "rgba(226, 232, 240," + s.alpha + ")"
                ctx.fillRect(s.x, s.y, s.r, s.r)
            }

            // 失誤微紅閃爍
            if (missFlash > 0) {
                ctx.fillStyle = "rgba(244, 63, 94," + (missFlash * 0.45) + ")"
                ctx.fillRect(0, 0, width, height)
            }

            // 鎖定目標微弱瞄準虛線
            if (player.alive && lockedEnemy && enemies.indexOf(lockedEnemy) !== -1) {
                ctx.save()
                ctx.strokeStyle = "rgba(250, 204, 21, 0.22)"
                ctx.lineWidth = 1
                ctx.setLineDash([5, 6])
                ctx.beginPath()
                ctx.moveTo(player.x, player.y)
                ctx.lineTo(lockedEnemy.x, lockedEnemy.y)
                ctx.stroke()
                ctx.restore()
            }

            // 衝擊波光環
            for (let i = 0; i < rings.length; i++) {
                const r = rings[i]
                ctx.save()
                ctx.globalAlpha = Math.max(0, r.alpha)
                ctx.strokeStyle = r.color
                ctx.lineWidth = r.lineWidth
                ctx.beginPath()
                ctx.arc(r.x, r.y, r.r, 0, Math.PI * 2)
                ctx.stroke()
                ctx.restore()
            }

            // 雷射光束（外層色光＋白熱核心）
            for (let i = 0; i < bolts.length; i++) {
                const b = bolts[i]
                const ang = Math.atan2(b.ty - b.y, b.tx - b.x)
                const tailX = b.x - Math.cos(ang) * 32
                const tailY = b.y - Math.sin(ang) * 32
                ctx.save()
                ctx.lineCap = "round"
                ctx.strokeStyle = b.color
                ctx.lineWidth = 5
                ctx.globalAlpha = 0.45
                ctx.beginPath()
                ctx.moveTo(b.x, b.y)
                ctx.lineTo(tailX, tailY)
                ctx.stroke()

                ctx.globalAlpha = 1
                ctx.strokeStyle = "#ffffff"
                ctx.lineWidth = 2.2
                ctx.beginPath()
                ctx.moveTo(b.x, b.y)
                ctx.lineTo(b.x - Math.cos(ang) * 20, b.y - Math.sin(ang) * 20)
                ctx.stroke()
                ctx.restore()
            }

            // 敵機船體
            for (let i = 0; i < enemies.length; i++) {
                drawEnemyHull(enemies[i])
            }

            // 玩家戰機
            if (player.alive && phase !== "menu") {
                const rx = player.x - Math.cos(player.angle) * player.recoil
                const ry = player.y - Math.sin(player.angle) * player.recoil
                drawPlayerFighter(rx, ry, player.angle)

                if (player.muzzleFlash > 0) {
                    const mx = rx + Math.cos(player.angle) * 24
                    const my = ry + Math.sin(player.angle) * 24
                    ctx.save()
                    ctx.globalCompositeOperation = "lighter"
                    ctx.fillStyle = "rgba(254, 240, 138, 0.9)"
                    ctx.beginPath()
                    ctx.arc(mx, my, 8, 0, Math.PI * 2)
                    ctx.fill()
                    ctx.fillStyle = "#ffffff"
                    ctx.beginPath()
                    ctx.arc(mx, my, 3.5, 0, Math.PI * 2)
                    ctx.fill()
                    ctx.restore()
                }
            }

            // 旋轉裝甲殘骸碎片
            for (let i = 0; i < shards.length; i++) {
                const sh = shards[i]
                ctx.save()
                ctx.globalAlpha = Math.max(0, sh.life / sh.maxLife)
                ctx.translate(sh.x, sh.y)
                ctx.rotate(sh.rot)
                ctx.fillStyle = sh.color
                ctx.strokeStyle = sh.edge
                ctx.lineWidth = 1
                ctx.beginPath()
                ctx.moveTo(0, -sh.size)
                ctx.lineTo(sh.size * 0.85, sh.size * 0.7)
                ctx.lineTo(-sh.size * 0.75, sh.size * 0.5)
                ctx.closePath()
                ctx.fill()
                ctx.stroke()
                ctx.restore()
            }

            // 爆炸核心白熱閃光（疊加發光）
            for (let i = 0; i < flashes.length; i++) {
                const fl = flashes[i]
                const a = Math.max(0, fl.life / fl.maxLife)
                ctx.save()
                ctx.globalCompositeOperation = "lighter"
                const g = ctx.createRadialGradient(fl.x, fl.y, 0, fl.x, fl.y, fl.r)
                g.addColorStop(0, "rgba(255,255,255," + a + ")")
                g.addColorStop(0.45, fl.color)
                g.addColorStop(1, "rgba(0,0,0,0)")
                ctx.globalAlpha = a
                ctx.fillStyle = g
                ctx.beginPath()
                ctx.arc(fl.x, fl.y, fl.r, 0, Math.PI * 2)
                ctx.fill()
                ctx.restore()
            }

            // 高速拖尾火花粒子
            for (let i = 0; i < particles.length; i++) {
                const p = particles[i]
                const a = Math.max(0, p.life / p.maxLife)
                ctx.save()
                ctx.globalAlpha = a
                ctx.strokeStyle = p.color
                ctx.lineWidth = p.size
                ctx.lineCap = "round"
                ctx.beginPath()
                ctx.moveTo(p.x, p.y)
                ctx.lineTo(p.x - p.vx * 0.035, p.y - p.vy * 0.035)
                ctx.stroke()
                ctx.restore()
            }

            // 敵機字詞標籤（最後繪製，且鎖定目標在最頂層不被遮擋）
            for (let i = 0; i < enemies.length; i++) {
                if (enemies[i] !== lockedEnemy) drawEnemyLabel(enemies[i], false)
            }
            if (lockedEnemy && enemies.indexOf(lockedEnemy) !== -1) {
                drawEnemyLabel(lockedEnemy, true)
            }

            // 浮動加分文字
            for (let i = 0; i < floatTexts.length; i++) {
                const f = floatTexts[i]
                ctx.save()
                ctx.globalAlpha = Math.max(0, f.life / f.maxLife)
                ctx.font = '700 14px "Noto Sans TC", sans-serif'
                ctx.textAlign = "center"
                ctx.fillStyle = f.color
                ctx.fillText(f.text, f.x, f.y)
                ctx.restore()
            }

            ctx.restore()
        }

        // 啟動動畫迴圈
        let lastTs = performance.now()
        function loop(ts) {
            const dt = Math.min(0.05, Math.max(0, (ts - lastTs) / 1000))
            lastTs = ts
            update(dt)
            render()
            requestAnimationFrame(loop)
        }

        resizeCanvas()
        updateMuteBtn()
        updateMenuInfo()
        setOverlays()
        updateHUD()
        requestAnimationFrame(loop)
    }

    document.addEventListener("DOMContentLoaded", initZTypeGame)
})(window)
