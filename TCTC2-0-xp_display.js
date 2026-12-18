// ============================================================
// TCTC2-0-xp_display.js
// 把玩家目前的 XP 換算成等級/進度條，顯示在主大廳的玩家資訊卡上。
// 只負責「讀取 + 顯示」，不負責發 XP——XP 是怎麼賺到的，全部定義在
// TCTC2-0-xp_data.js 的 XP_CONFIG，實際累加寫入則在 TCTC2-0-firebase.js
// 的 Sync_XP()。三支檔案分工：xp_data（設定+計算）／firebase（寫入）／
// 這支（顯示），改設定不會動到這支檔案，改顯示位置也不會動到寫入邏輯。
//
// 【稱號系統先不做】等級對應稱號（取代「初學者」那行文字）之後再另外做，
// 這支檔案目前完全不碰 .main_lobby_main_frame_player_profile_left_div_rank
// 的文字內容。
//
// 依賴：Get_Own_Player_Stats()（TCTC2-0-firebase.js）、
//      XP_Get_Level() / XP_Get_Level_Progress()（TCTC2-0-xp_data.js）
// 務必確認 main.html 裡這支檔案排在 firebase.js 跟 xp_data.js 之後載入。
// ============================================================

// 進度條的 DOM 結構固定只會被建立一次，重複呼叫這支函式（例如之後想加
// 「升級後重新整理數字」的需求）只會更新內容、不會一直疊加新的 DOM。
function XP_Ensure_Progress_Bar_DOM(){
    let wrap = document.getElementById("xp_progress_wrap")
    if(wrap) return wrap

    const rankEl = document.querySelector(".main_lobby_main_frame_player_profile_left_div_rank")
    if(!rankEl || !rankEl.parentElement) return null

    wrap = document.createElement("div")
    wrap.id = "xp_progress_wrap"
    wrap.className = "xp_progress_wrap"
    wrap.innerHTML = `
        <div class="xp_progress_track">
            <div class="xp_progress_fill" id="xp_progress_fill" style="width:0%;"></div>
        </div>
        <p class="xp_progress_text" id="xp_progress_text">— / —</p>
    `
    rankEl.insertAdjacentElement("afterend", wrap)
    return wrap
}

const XP_RING_CIRCUMFERENCE = 2 * Math.PI * 20

function XP_Ensure_Floating_Ring_DOM(){
    let badge = document.getElementById("tctc_xp_ring_badge")
    if(badge) return badge
    if(!document.body) return null

    badge = document.createElement("a")
    badge.id = "tctc_xp_ring_badge"
    badge.className = "tctc_xp_ring_badge"
    badge.href = "TCTC2-0-profile.html"
    badge.setAttribute("aria-label", "玩家等級與經驗值進度")
    badge.innerHTML = `
        <svg class="tctc_xp_ring_svg" viewBox="0 0 48 48" aria-hidden="true">
            <circle class="tctc_xp_ring_track" cx="24" cy="24" r="20" fill="none" stroke-width="3.2" />
            <circle class="tctc_xp_ring_fill" id="tctc_xp_ring_fill" cx="24" cy="24" r="20" fill="none" stroke-width="3.2"
                stroke-linecap="round"
                stroke-dasharray="${XP_RING_CIRCUMFERENCE.toFixed(2)}"
                stroke-dashoffset="${XP_RING_CIRCUMFERENCE.toFixed(2)}"
                transform="rotate(-90 24 24)" />
        </svg>
        <div class="tctc_xp_ring_center">
            <span class="tctc_xp_ring_prefix">LV</span>
            <span class="tctc_xp_ring_num" id="tctc_xp_ring_num">0</span>
        </div>
        <div class="tctc_xp_ring_tip" id="tctc_xp_ring_tip">Lv.0 · 0 / 100 XP</div>
    `
    document.body.appendChild(badge)
    return badge
}

function XP_Render_Floating_Ring(xp){
    if(typeof XP_Get_Level_Progress !== "function") return
    const badge = XP_Ensure_Floating_Ring_DOM()
    if(!badge) return

    const safeXp = Math.max(0, Number(xp) || 0)
    const progress = XP_Get_Level_Progress(safeXp)
    const numEl = document.getElementById("tctc_xp_ring_num")
    const fillEl = document.getElementById("tctc_xp_ring_fill")
    const tipEl = document.getElementById("tctc_xp_ring_tip")

    if(numEl){
        numEl.textContent = String(progress.level)
        numEl.style.fontSize = progress.level >= 100 ? "11.5px" : ""
    }
    if(fillEl){
        const ratio = Math.max(0, Math.min(1, progress.percent / 100))
        const offset = XP_RING_CIRCUMFERENCE * (1 - ratio)
        fillEl.style.strokeDashoffset = offset.toFixed(2)
    }
    if(tipEl){
        tipEl.textContent = (progress.level >= XP_CONFIG.max_level)
            ? `Lv.${progress.level} 滿級 · ${safeXp} XP`
            : `Lv.${progress.level} · ${progress.current} / ${progress.needed} XP (${progress.percent}%)`
    }
}

function XP_Render(stats){
    const xp = stats ? (stats.xp || 0) : 0
    _xp_ring_last_xp = xp
    try { localStorage.setItem("tctc_cached_xp", String(xp)) } catch(e){}

    const lvEl = document.querySelector(".main_lobby_main_frame_player_profile_left_div_LV")

    if(typeof XP_Get_Level !== "function" || typeof XP_Get_Level_Progress !== "function"){
        console.warn("[xp_display] 找不到 XP_Get_Level 等函式，請確認有先載入 TCTC2-0-xp_data.js")
        return
    }

    const progress = XP_Get_Level_Progress(xp)

    if(lvEl) lvEl.textContent = `LV ${progress.level}`

    const cgXpEl = document.getElementById("cg_profile_points")
    if(cgXpEl) cgXpEl.textContent = String(xp)

    const wrap = XP_Ensure_Progress_Bar_DOM()
    if(wrap){
        const fillEl = document.getElementById("xp_progress_fill")
        const textEl = document.getElementById("xp_progress_text")
        if(fillEl) fillEl.style.width = `${progress.percent}%`
        if(textEl){
            textEl.textContent = (progress.level >= XP_CONFIG.max_level)
                ? `已達最高等級・${xp} XP`
                : `${progress.current} / ${progress.needed} XP`
        }
    }

    XP_Render_Floating_Ring(xp)
}

let _xp_ring_last_xp = null
let _xp_burst_pending_gained = 0
let _xp_burst_target_xp = null
let _xp_burst_timer = null

function XP_Get_Burst_Origin(){
    const candidates = [
        document.querySelector("#game_result.show"),
        document.querySelector("#cg_result_window:not(.is_hidden)"),
        document.querySelector("#screen_result:not(.is_hidden) .result_banner")
    ]
    for(let i = 0; i < candidates.length; i++){
        const el = candidates[i]
        if(el){
            const r = el.getBoundingClientRect()
            if(r.width > 0 && r.height > 0){
                return { x: r.left + r.width / 2, y: r.top + Math.min(r.height * 0.42, 160) }
            }
        }
    }
    return { x: window.innerWidth * 0.5, y: window.innerHeight * 0.42 }
}

function XP_Play_Burst_To_Ring(gained, targetXp){
    const badge = XP_Ensure_Floating_Ring_DOM()
    if(!badge || gained <= 0){
        XP_Render({ xp: targetXp })
        return
    }

    const rect = badge.getBoundingClientRect()
    const targetX = rect.left + rect.width / 2
    const targetY = rect.top + rect.height / 2
    const origin = XP_Get_Burst_Origin()

    const prevXp = _xp_ring_last_xp !== null ? _xp_ring_last_xp : Math.max(0, targetXp - gained)
    const prevLevel = typeof XP_Get_Level === "function" ? XP_Get_Level(prevXp) : 0
    const nextLevel = typeof XP_Get_Level === "function" ? XP_Get_Level(targetXp) : prevLevel
    const didLevelUp = nextLevel > prevLevel

    const orbCount = Math.max(6, Math.min(14, Math.round(gained / 5) + 5))
    let absorbed = false

    const triggerAbsorb = function(){
        if(absorbed) return
        absorbed = true
        XP_Render({ xp: targetXp })

        badge.classList.remove("is_absorbing", "is_levelup")
        void badge.offsetWidth
        badge.classList.add("is_absorbing")
        if(didLevelUp) badge.classList.add("is_levelup")

        const floatEl = document.createElement("span")
        floatEl.className = "tctc_xp_ring_gain_float"
        floatEl.textContent = didLevelUp ? `LV.${nextLevel} (+${gained} XP)` : `+${gained} XP`
        badge.appendChild(floatEl)
        setTimeout(function(){
            floatEl.remove()
            badge.classList.remove("is_absorbing", "is_levelup")
        }, 1250)
    }

    const prefersReduced = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches
    if(prefersReduced || typeof Element.prototype.animate !== "function"){
        triggerAbsorb()
        return
    }

    for(let i = 0; i < orbCount; i++){
        const orb = document.createElement("span")
        orb.className = "tctc_xp_orb"
        const size = 6 + (i % 3) * 2
        orb.style.width = `${size}px`
        orb.style.height = `${size}px`
        orb.style.left = `${origin.x}px`
        orb.style.top = `${origin.y}px`
        document.body.appendChild(orb)

        const angle = (Math.PI * 2 * i) / orbCount + (Math.random() - 0.5) * 0.5
        const radius = 36 + Math.random() * 48
        const midX = Math.cos(angle) * radius
        const midY = Math.sin(angle) * radius - 14
        const endX = targetX - origin.x
        const endY = targetY - origin.y
        const delay = i * 28
        const duration = 620 + Math.random() * 140

        const anim = orb.animate([
            { transform: "translate(-50%, -50%) scale(0.4)", opacity: 0 },
            { transform: `translate(calc(-50% + ${midX.toFixed(1)}px), calc(-50% + ${midY.toFixed(1)}px)) scale(1.15)`, opacity: 1, offset: 0.28 },
            { transform: `translate(calc(-50% + ${endX.toFixed(1)}px), calc(-50% + ${endY.toFixed(1)}px)) scale(0.55)`, opacity: 0.9 }
        ], {
            duration: duration,
            delay: delay,
            easing: "cubic-bezier(0.32, 0.08, 0.24, 1)",
            fill: "forwards"
        })

        if(i === Math.floor(orbCount / 2)){
            setTimeout(triggerAbsorb, delay + Math.round(duration * 0.85))
        }
        anim.onfinish = function(){
            orb.remove()
        }
    }

    setTimeout(triggerAbsorb, 1100)
}

window.addEventListener("tctc:xp-updated", function(e){
    const detail = e && e.detail ? e.detail : null
    if(!detail) return
    const nextXp = Number(detail.xp)
    const gained = Number(detail.gained) || 0
    if(Number.isNaN(nextXp)) return

    if(gained > 0){
        _xp_burst_pending_gained += gained
        _xp_burst_target_xp = Math.max(_xp_burst_target_xp || 0, nextXp)
        clearTimeout(_xp_burst_timer)
        _xp_burst_timer = setTimeout(function(){
            const totalGained = _xp_burst_pending_gained
            const finalXp = _xp_burst_target_xp
            _xp_burst_pending_gained = 0
            _xp_burst_target_xp = null
            XP_Play_Burst_To_Ring(totalGained, finalXp)
        }, 220)
    } else {
        XP_Render({ xp: nextXp })
    }
})

document.addEventListener("DOMContentLoaded", function(){
    const cachedXp = Number(localStorage.getItem("tctc_cached_xp")) || 0
    _xp_ring_last_xp = cachedXp
    XP_Render_Floating_Ring(cachedXp)

    if(typeof Get_Own_Player_Stats !== "function"){
        return
    }
    Get_Own_Player_Stats(function(stats){
        const freshXp = stats ? (stats.xp || 0) : 0
        _xp_ring_last_xp = freshXp
        XP_Render(stats || {})
    })
})

// ===== 全域打字與介面偏好設定（套用至所有練習／挑戰／對戰／自訂頁面） =====
const TCTC_USER_PREFS = {
    KEYS: {
        fontSize: "tctc_typing_font_size",       // "normal" | "large" | "xlarge"
        fontFamily: "tctc_typing_font_family",   // "sans" | "serif"
        focusHideLive: "tctc_focus_hide_live",   // "true" | "false"
        mediumInput: "tctc_medium_input_mode",   // "direct" | "box"
        kbHidden: "tctc_kb_hidden",              // "1" | "0"
        tutOs: "tctc_tut_os"                     // "win" | "mac"
    },
    getFontSize: function(){
        const v = localStorage.getItem(this.KEYS.fontSize)
        return (v === "large" || v === "xlarge") ? v : "normal"
    },
    setFontSize: function(v){
        const safe = (v === "large" || v === "xlarge") ? v : "normal"
        localStorage.setItem(this.KEYS.fontSize, safe)
        this.apply()
        return safe
    },
    getFontFamily: function(){
        return localStorage.getItem(this.KEYS.fontFamily) === "serif" ? "serif" : "sans"
    },
    setFontFamily: function(v){
        const safe = v === "serif" ? "serif" : "sans"
        localStorage.setItem(this.KEYS.fontFamily, safe)
        this.apply()
        return safe
    },
    getFocusHideLive: function(){
        return localStorage.getItem(this.KEYS.focusHideLive) === "true"
    },
    setFocusHideLive: function(enabled){
        localStorage.setItem(this.KEYS.focusHideLive, enabled ? "true" : "false")
        this.apply()
        return !!enabled
    },
    getMediumInputMode: function(){
        return localStorage.getItem(this.KEYS.mediumInput) === "box" ? "box" : "direct"
    },
    setMediumInputMode: function(mode){
        const safe = mode === "box" ? "box" : "direct"
        localStorage.setItem(this.KEYS.mediumInput, safe)
        return safe
    },
    getShowKeyboard: function(){
        return localStorage.getItem(this.KEYS.kbHidden) !== "1"
    },
    setShowKeyboard: function(show){
        localStorage.setItem(this.KEYS.kbHidden, show ? "0" : "1")
        return !!show
    },
    getTutorialOs: function(){
        const saved = localStorage.getItem(this.KEYS.tutOs)
        if(saved === "mac" || saved === "win") return saved
        return /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent || "") ? "mac" : "win"
    },
    setTutorialOs: function(os){
        const safe = os === "mac" ? "mac" : "win"
        localStorage.setItem(this.KEYS.tutOs, safe)
        return safe
    },
    apply: function(){
        const root = document.documentElement
        if(!root) return
        root.dataset.typingFontSize = this.getFontSize()
        root.dataset.typingFontFamily = this.getFontFamily()
        root.dataset.focusHideLive = this.getFocusHideLive() ? "true" : "false"
    }
}
TCTC_USER_PREFS.apply()
