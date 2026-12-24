// TCTC2-0-tutorial_engine.js — 教學關卡「拆頁」引擎
// 只負責「畫面切換、上一頁/下一頁、互動練習卡關」，內容資料全部來自 TCTC2-0-tutorial_data.js。
// 依賴 game.html 內嵌 script 裡定義的東西（呼叫時機都在頁面完全載入之後，所以沒問題）：
//   - Start_Inline_Key_Practice() / Start_IME_Selection_Sim() / Start_Finger_Quiz()（互動練習本體）
//   - key_intro_active / ime_sim_active / finger_quiz_active（各互動練習的「目前是否在跑」旗標）
//   - kb_current_el / kb_current_modifier_els（即時鍵盤目前亮著的鍵，切畫面時要清掉）
//   - increase_stage_count() / Sync_Stage_Completion() / get_difficulty_by_stageid()（關卡完成度統計）
// 必須在 TCTC2-0-tutorial_data.js 之後、game.html 主要的 inline script 之前載入。

let TUT_screens = []              // 目前這一關的畫面陣列
let TUT_idx = 0                   // 目前畫面索引
let TUT_completed = []            // 每個畫面的互動練習是否已完成（沒有互動練習的畫面一律視為 true）
let TUT_container = null          // 畫面要畫在哪個容器（game_char_container）
let TUT_current_stage = null
let TUT_current_stageId = null
let TUT_count_completion = false
const TUT_LOBBY_URL = "TCTC2-0-main.html"

// 進入一個教學關卡：清空狀態、強制展開鍵盤、畫出第一個畫面
function Render_Tutorial_Stage(stage, stageId, container){
    const data = TUTORIAL_DATA[stageId]
    if(!data || !data.screens || data.screens.length === 0){
        container.innerHTML = '<p style="color:var(--ink-secondary, #57534E);text-align:center;padding:2rem 0;">這一關的教學內容還沒有設定，請回報這個問題。</p>'
        return
    }

    TUT_current_stage = stage
    TUT_current_stageId = stageId
    TUT_count_completion = !!data.count_stage_completion

    const kb_wrap_el = document.getElementById("live_keyboard")
    if(kb_wrap_el){
        kb_wrap_el.style.display = ""
        kb_wrap_el.classList.remove("kb_hidden")
    }

    TUT_screens = data.screens
    TUT_idx = 0
    TUT_completed = TUT_screens.map(function(screen){ return !screen.interactive })
    TUT_container = container

    Render_Tutorial_Screen()
}

// 離開目前畫面前，先把可能還醒著的互動練習關掉——
// 不然它們掛在 document 上的 keydown 監聽器（key_intro_active 等旗標）還在運作，
// 玩家在別的畫面按鍵時會被誤判成上一個畫面的練習輸入。
function Stop_Any_Tutorial_Interactive(){
    if(typeof key_intro_active !== "undefined") key_intro_active = false
    if(typeof ime_sim_active !== "undefined") ime_sim_active = false
    if(typeof finger_quiz_active !== "undefined") finger_quiz_active = false
    if(typeof Clear_Temporary_Highlights === "function") Clear_Temporary_Highlights()

    if(typeof kb_current_el !== "undefined" && kb_current_el){
        kb_current_el.classList.remove("kb_current")
        kb_current_el = null
    }
    if(typeof kb_current_modifier_els !== "undefined" && kb_current_modifier_els){
        kb_current_modifier_els.forEach(function(el){ el.classList.remove("kb_current_modifier") })
        kb_current_modifier_els = []
    }
}

// 畫出目前索引指到的那個畫面：內容 + 頂部精簡返回（僅需對照頁顯示）+ 互動練習
function Render_Tutorial_Screen(){
    Stop_Any_Tutorial_Interactive()

    const screen = TUT_screens[TUT_idx]
    const is_last = TUT_idx === TUT_screens.length - 1
    const can_prev = TUT_idx > 0 && !!screen.prev_label
    const unlocked = TUT_completed[TUT_idx]
    const is_auto_finish = !!(screen.interactive && screen.interactive.auto_finish && is_last)

    const kb_wrap_el = document.getElementById("live_keyboard")
    if(kb_wrap_el){
        const hide_kb_for_stage = TUT_current_stageId === "1-8-1"
        if(hide_kb_for_stage){
            kb_wrap_el.classList.add("kb_hidden")
            kb_wrap_el.style.display = "none"
        } else {
            kb_wrap_el.style.display = ""
            kb_wrap_el.classList.remove("kb_hidden")
        }
    }

    const show_nav_row = !is_auto_finish
    const nav_row_html = show_nav_row ? `
            <div class="tut_nav_row" id="tut_nav_row" style="${unlocked ? '' : 'display:none;'}">
                ${is_last
                    ? `<button type="button" id="tut_next_btn" class="tut_nav_btn tut_nav_primary" onclick="Tutorial_Finish_Stage()">完成教學 ✓</button>`
                    : `<button type="button" id="tut_next_btn" class="tut_nav_btn tut_nav_primary" onclick="Tutorial_Next_Screen()">下一頁 →</button>`
                }
            </div>
    ` : ``

    TUT_container.innerHTML = `
        <div class="tut_shell">
            <div class="tut_top_meta_row">
                ${can_prev ? `<button type="button" class="tut_prev_link" onclick="Tutorial_Prev_Screen()">${screen.prev_label}</button>` : `<span class="tut_prev_spacer"></span>`}
                <div class="tut_page_indicator">${TUT_idx + 1} / ${TUT_screens.length}</div>
                <span class="tut_prev_spacer"></span>
            </div>
            ${screen.html}
            ${(screen.interactive && !unlocked && !is_auto_finish) ? `<p id="tut_gate_hint" class="tut_gate_hint">完成練習即可繼續</p>` : ``}
            ${nav_row_html}
        </div>
    `

    if(screen.interactive && !unlocked){
        Mount_Tutorial_Interactive(screen)
    }

    if(screen.auto_highlight && Array.isArray(screen.auto_highlight.keys) && typeof Highlight_Keys_Temporarily === "function"){
        Highlight_Keys_Temporarily(screen.auto_highlight.keys, !!screen.auto_highlight.sequential)
    }

    TUT_Init_OS_Tabs(TUT_container)
    TUT_Init_Finger_Explorer(TUT_container)

    window.scrollTo(0, 0)   // 每次切畫面都捲回頂端，避免停在上一個畫面捲動的位置，看起來像沒換頁
}

function TUT_Detect_Default_OS(){
    const ua = (navigator.platform || "") + " " + (navigator.userAgent || "")
    return /Mac|iPhone|iPad/i.test(ua) ? "mac" : "win"
}

function TUT_Init_OS_Tabs(root){
    if(!root) return
    const tabWrap = root.querySelector(".tut_os_tabs")
    if(!tabWrap) return

    const savedOs = localStorage.getItem("tctc_tut_os")
    let currentOs = (savedOs === "mac" || savedOs === "win") ? savedOs : TUT_Detect_Default_OS()

    function applyOs(os){
        currentOs = os
        try { localStorage.setItem("tctc_tut_os", os) } catch(e){}
        tabWrap.querySelectorAll(".tut_os_tab_btn").forEach(function(btn){
            btn.classList.toggle("is_active", btn.dataset.os === os)
        })
        root.querySelectorAll(".tut_os_pane").forEach(function(pane){
            pane.classList.toggle("is_hidden", pane.dataset.os !== os)
        })
    }

    tabWrap.querySelectorAll(".tut_os_tab_btn").forEach(function(btn){
        btn.addEventListener("click", function(){
            applyOs(btn.dataset.os)
        })
    })

    applyOs(currentOs)
}

function TUT_Init_Finger_Explorer(root){
    if(!root) return
    const explorer = root.querySelector(".tut_finger_explorer")
    if(!explorer) return

    const detailEl = explorer.querySelector(".tut_finger_detail")
    const btns = explorer.querySelectorAll(".tut_finger_btn")

    function selectFinger(btn){
        const alreadyActive = btn.classList.contains("is_active")
        btns.forEach(function(b){ b.classList.remove("is_active") })
        if(alreadyActive){
            if(typeof Clear_Temporary_Highlights === "function") Clear_Temporary_Highlights()
            if(detailEl) detailEl.textContent = "點擊上方任一手指查看對應鍵位"
            return
        }
        btn.classList.add("is_active")
        const keys = (btn.dataset.keys || "").split(",").filter(Boolean)
        const label = btn.dataset.label || ""
        const desc = btn.dataset.desc || ""
        if(detailEl){
            detailEl.innerHTML = `<strong>${label}</strong>：${desc}`
        }
        if(keys.length > 0 && typeof Highlight_Keys_Temporarily === "function"){
            Highlight_Keys_Temporarily(keys, false, true)
        }
    }

    btns.forEach(function(btn){
        btn.addEventListener("click", function(){ selectFinger(btn) })
    })
}

function Tutorial_Finish_Stage(){
    Stop_Any_Tutorial_Interactive()
    if(typeof ShowTutorialResult === "function"){
        ShowTutorialResult(TUT_current_stage, TUT_current_stageId, TUT_count_completion)
    } else {
        window.location.href = TUT_LOBBY_URL
    }
}

// 依 screen.interactive.type 分派到對應的既有互動練習函式，完成後解鎖「下一頁」按鈕
function Mount_Tutorial_Interactive(screen){
    const config = screen.interactive
    const mount_el = document.getElementById(config.container_id)
    if(!mount_el) return

    function On_Interactive_Done(){
        TUT_completed[TUT_idx] = true
        const is_last = TUT_idx === TUT_screens.length - 1
        if(config.auto_finish && is_last){
            Tutorial_Finish_Stage()
            return
        }
        const navRow = document.getElementById("tut_nav_row")
        const btn = document.getElementById("tut_next_btn")
        const hint = document.getElementById("tut_gate_hint")
        if(hint) hint.textContent = config.done_text || "完成了，可以繼續囉！"
        if(navRow) navRow.style.display = "flex"
        if(btn) btn.style.display = "flex"
    }

    if(config.type === "inline_key_practice" && typeof Start_Inline_Key_Practice === "function"){
        Start_Inline_Key_Practice(mount_el, config.keys, On_Interactive_Done, config.title)
    }
    else if(config.type === "ime_sim" && typeof Start_IME_Selection_Sim === "function"){
        Start_IME_Selection_Sim(mount_el, On_Interactive_Done)
    }
    else if(config.type === "finger_quiz" && typeof Start_Finger_Quiz === "function"){
        Start_Finger_Quiz(mount_el, config.num_rounds || 5, On_Interactive_Done)
    }
}

function Tutorial_Next_Screen(){
    if(TUT_idx < TUT_screens.length - 1){
        TUT_idx++
        Render_Tutorial_Screen()
    }
}

function Tutorial_Prev_Screen(){
    if(TUT_idx > 0){
        TUT_idx--
        Render_Tutorial_Screen()
    }
}