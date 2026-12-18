const challenge_stage_container = document.getElementById("challenge_stage_container")
const minute_list = document.getElementById("minute_list")
const difficulty_selector = document.getElementById("cg_difficulty_selector")

const CGL_DIFFICULTY_LABEL = {
    easy:    "簡單",
    medium:  "普通",
    hard:    "困難",
    extreme: "極限"
}
const CGL_STAGE_LABEL = {
    article: "文章模式",
    word:    "單詞模式"
}
const CGL_DURATION_LABEL = {
    30:  "30 秒",
    60:  "1 分鐘",
    180: "3 分鐘",
    300: "5 分鐘",
    600: "10 分鐘"
}

// ===== 積分對照表（要跟 TCTC2-0-challenge.js 裡的定義保持一致）=====
const CGL_POINTS_BASE = { 30: 1, 60: 2, 180: 6, 300: 10, 600: 20 }
const CGL_POINTS_MULTIPLIER = { easy: 1, medium: 1.5, hard: 2, extreme: 3 }

// ===== 【新增】進步曲線相關 =====
// key 名稱要跟 TCTC2-0-challenge.js 裡儲存歷史紀錄的地方完全一致，不然讀不到資料
const CGL_HISTORY_KEY = "tctc2.0-challenge_history"
const CGL_CHART_POINTS = 50   // 曲線只畫最近幾筆，太多筆線會擠在一起看不清楚

// 讀取歷史紀錄，格式壞掉或還沒有任何紀錄時，安全地回傳空陣列
function CGL_Get_History(){
    try {
        return JSON.parse(localStorage.getItem(CGL_HISTORY_KEY)) || []
    } catch(e){
        return []
    }
}

let selected_difficulty = "easy"
let selected_seconds = 30
let selected_stage = "article"
let cgl_chart_metric = "wpm"

// 依目前選的難度，更新每個時間按鈕旁的基礎 XP 顯示（文章模式／單詞模式各 5 顆，共 10 顆都要更新）
function Update_Chapter_Points(){
    const durations = [30, 60, 180, 300, 600]
    Object.keys(CGL_STAGE_LABEL).forEach(function(stage){
        durations.forEach(function(seconds){
            const el = document.getElementById(`cg_points_${stage}_${seconds}`)
            if(!el) return
            const baseXp = (typeof XP_Get_Challenge_Base_XP === "function")
                ? XP_Get_Challenge_Base_XP(seconds, selected_difficulty)
                : Math.round((CGL_POINTS_BASE[seconds] || 0) * (CGL_POINTS_MULTIPLIER[selected_difficulty] || 1))
            el.textContent = `+${baseXp} XP`
        })
    })
}

// 讀取玩家「挑戰模式累計平均」的 WPM / 正確率，以及累積 XP，顯示在 profile 框
function Load_Challenge_Profile_Stats(){
    const wpmEl = document.getElementById("cg_profile_wpm")
    const accEl = document.getElementById("cg_profile_acc")
    const pointsEl = document.getElementById("cg_profile_points")

    if(wpmEl) wpmEl.textContent = localStorage.getItem("average_challenge_wpm") || "0"
    if(accEl) accEl.textContent = (localStorage.getItem("average_challenge_acc") || "0") + "%"
    if(pointsEl) pointsEl.textContent = localStorage.getItem("tctc_cached_xp") || "0"
}

// ===== 【新增】依目前選擇的「難度＋模式＋時間長度」，從歷史紀錄裡篩出對應的資料，畫一條 WPM 趨勢曲線 =====
// 只需要畫「目前這個組合」的曲線就好，不用一次畫 40 組——因為 challenge_start_stage 本來就只會顯示一張卡，
// 玩家換難度/模式/時間，這張卡整個重繪，曲線也跟著换成對應組合的資料即可。
//
// 只使用真實紀錄，不再用「舊版累計平均」補一個虛擬起點——那個平均值是所有難度/模式/時間長度
// 混在一起算出來的，不是這個組合專屬的真實資料，容易誤導，乾脆不要顯示。
// 資料不足兩筆（=玩不到兩次）就完全不畫圖表，交給 CGL_Has_Enough_History() 判斷要不要顯示整個區塊。
function CGL_Format_Date_Label(ts){
    if(!ts) return "—"
    const d = new Date(ts)
    if(Number.isNaN(d.getTime())) return "—"
    return `${d.getMonth() + 1}/${d.getDate()}`
}

function CGL_Format_Full_DateTime(ts){
    if(!ts) return "未知日期"
    const d = new Date(ts)
    if(Number.isNaN(d.getTime())) return "未知日期"
    const yyyy = d.getFullYear()
    const mm = String(d.getMonth() + 1).padStart(2, "0")
    const dd = String(d.getDate()).padStart(2, "0")
    const hh = String(d.getHours()).padStart(2, "0")
    const mi = String(d.getMinutes()).padStart(2, "0")
    return `${yyyy}/${mm}/${dd} ${hh}:${mi}`
}

function CGL_Build_Date_Axis_SVG(coords, svgW, padX, plotBottom, labelY){
    const n = coords.length
    if(n === 0) return ""

    const minGap = 62
    const maxLabels = Math.max(2, Math.floor((svgW - padX * 2) / minGap) + 1)
    const uniqueDates = new Set(coords.map(function(c){ return c.dateLabel }))

    const pickedIndices = []
    if(uniqueDates.size <= 1){
        pickedIndices.push(0)
        if(n > 1 && coords[n - 1].x - coords[0].x >= minGap){
            const t0 = coords[0].rawDate ? new Date(coords[0].rawDate) : null
            const t1 = coords[n - 1].rawDate ? new Date(coords[n - 1].rawDate) : null
            if(t0 && t1 && !Number.isNaN(t0.getTime()) && !Number.isNaN(t1.getTime())
                && (t0.getHours() !== t1.getHours() || t0.getMinutes() !== t1.getMinutes())){
                coords[0].axisText = `${coords[0].dateLabel} ${String(t0.getHours()).padStart(2, "0")}:${String(t0.getMinutes()).padStart(2, "0")}`
                coords[n - 1].axisText = `${coords[n - 1].dateLabel} ${String(t1.getHours()).padStart(2, "0")}:${String(t1.getMinutes()).padStart(2, "0")}`
                pickedIndices.push(n - 1)
            }
        }
    } else {
        pickedIndices.push(0)
        if(n > 2 && maxLabels > 2){
            const step = Math.ceil((n - 1) / (maxLabels - 1))
            let lastX = coords[0].x
            let lastLabel = coords[0].dateLabel
            for(let i = step; i < n - 1; i += step){
                const c = coords[i]
                if(c.x - lastX < minGap) continue
                if(coords[n - 1].x - c.x < minGap) continue
                if(c.dateLabel === lastLabel) continue
                pickedIndices.push(i)
                lastX = c.x
                lastLabel = c.dateLabel
            }
        }
        if(n > 1 && coords[n - 1].x - coords[pickedIndices[pickedIndices.length - 1]].x >= 36){
            pickedIndices.push(n - 1)
        }
    }

    return pickedIndices.map(function(idx){
        const c = coords[idx]
        const text = c.axisText || c.dateLabel
        let anchor = "middle"
        if(idx === 0 && c.x <= padX + 16) anchor = "start"
        else if(idx === n - 1 && c.x >= svgW - padX - 16) anchor = "end"

        return `
            <line x1="${c.x.toFixed(1)}" y1="${plotBottom}" x2="${c.x.toFixed(1)}" y2="${plotBottom + 4}" stroke="var(--border-hairline, rgba(128,128,128,0.3))" stroke-width="1" />
            <text x="${c.x.toFixed(1)}" y="${labelY}" text-anchor="${anchor}" fill="var(--ink-muted, rgba(128,128,128,0.85))" font-size="10.5" font-family="Noto Sans TC, sans-serif">${text}</text>
        `
    }).join("")
}

function CGL_Build_Progress_Chart_HTML(matched){
    const isAcc = cgl_chart_metric === "acc"
    const source = isAcc
        ? matched.filter(function(r){ return r.acc !== undefined && r.acc !== null && !Number.isNaN(Number(r.acc)) })
        : matched
    const recent = source.slice(-CGL_CHART_POINTS)

    if(isAcc && recent.length < 2){
        return `
            <div class="cg_progress_svg" style="
                display: flex;
                align-items: center;
                justify-content: center;
                color: var(--ink-muted);
                font-size: 0.9rem;
                letter-spacing: 1px;
                ">此組合尚無足夠的正確率紀錄</div>
            <p class="cg_progress_label">&nbsp;</p>
            <p style="margin: 0.5rem 0 0 0; font-size: 0.8rem;">&nbsp;</p>
        `
    }

    // ===== SVG 座標計算 =====
    // 依容器實際寬度計算 viewBox 寬高並維持等比例（不使用 preserveAspectRatio="none"），
    // 避免圓點節點在寬螢幕或窄螢幕上被拉伸成橢圓形。
    const containerW = challenge_stage_container ? challenge_stage_container.clientWidth : 0
    const svgW = Math.max(260, Math.round((containerW || 640) - 48))
    const svgH = 126
    const padLeft = isAcc ? 42 : 36
    const padRight = 14
    const padTop = 12
    const padBottom = 28
    const plotBottom = svgH - padBottom
    const plotH = plotBottom - padTop

    const values = recent.map(function(r){ return isAcc ? Number(r.acc) : Number(r.wpm) })
    const rawMax = Math.max.apply(null, values)
    const rawMin = Math.min.apply(null, values)
    let axisMin = rawMax === rawMin ? Math.max(0, rawMin - 5) : rawMin
    let axisMax = rawMax === rawMin ? rawMax + 5 : rawMax
    if(isAcc){
        axisMin = Math.max(0, axisMin)
        axisMax = Math.min(100, axisMax)
        if(axisMax === axisMin) axisMin = Math.max(0, axisMax - 5)
    }
    const axisMid = Math.round((axisMin + axisMax) / 2)
    const valRange = Math.max(axisMax - axisMin, 1)

    const coords = recent.map(function(r, i){
        const val = isAcc ? Number(r.acc) : Number(r.wpm)
        const x = padLeft + (i / (recent.length - 1)) * (svgW - padLeft - padRight)
        const y = plotBottom - ((val - axisMin) / valRange) * plotH
        return {
            x,
            y,
            r,
            rawDate: r.date,
            dateLabel: CGL_Format_Date_Label(r.date),
            fullDate: CGL_Format_Full_DateTime(r.date)
        }
    })

    const points = coords.map(function(c){
        return `${c.x.toFixed(1)},${c.y.toFixed(1)}`
    }).join(" ")

    const midY = (padTop + plotBottom) / 2
    const unitSuffix = isAcc ? "%" : ""
    const yTicks = [
        { y: padTop, label: `${axisMax}${unitSuffix}`, solid: false },
        { y: midY, label: `${axisMid}${unitSuffix}`, solid: false },
        { y: plotBottom, label: `${axisMin}${unitSuffix}`, solid: true }
    ]
    const gridLines = yTicks.map(function(t){
        const dash = t.solid ? "" : `stroke-dasharray="3 3"`
        const stroke = t.solid ? "var(--border-hairline, rgba(128,128,128,0.3))" : "var(--border-hairline, rgba(128,128,128,0.18))"
        return `
            <line x1="${padLeft}" y1="${t.y.toFixed(1)}" x2="${svgW - padRight}" y2="${t.y.toFixed(1)}" stroke="${stroke}" stroke-width="1" ${dash} />
            <text x="${padLeft - 7}" y="${t.y.toFixed(1)}" text-anchor="end" dominant-baseline="middle" fill="var(--ink-muted, rgba(128,128,128,0.85))" font-size="10" font-family="Noto Sans TC, sans-serif">${t.label}</text>
        `
    }).join("")
    const dateAxis = CGL_Build_Date_Axis_SVG(coords, svgW - padRight + 14, padLeft, plotBottom, svgH - 6)

    // ===== 幫每一筆資料點畫一個小圓點，搭配即時自訂懸浮提示卡 =====
    const dots = coords.map(function(c, idx){
        const accText = c.r.acc !== undefined && c.r.acc !== null ? `正確率 ${c.r.acc}%` : ""
        return `
            <circle class="tctc_chart_dot" data-idx="${idx}" cx="${c.x.toFixed(1)}" cy="${c.y.toFixed(1)}" r="4" fill="var(--bg-surface, #ffffff)" stroke="var(--champagne-gold)" stroke-width="2" pointer-events="none" />
            <circle class="tctc_chart_hit" data-idx="${idx}" data-x="${c.x.toFixed(1)}" data-y="${c.y.toFixed(1)}" data-date="${c.fullDate}" data-wpm="${c.r.wpm}" data-acc="${accText}" cx="${c.x.toFixed(1)}" cy="${c.y.toFixed(1)}" r="10" fill="transparent" style="cursor:pointer;" />
        `
    }).join("")

    const summaryText = isAcc
        ? `測試 ${recent.length} 次｜最高 ${rawMax}%｜最低 ${rawMin}%`
        : `測試 ${recent.length} 次｜最高 ${rawMax} WPM｜最低 ${rawMin} WPM`

    return `
        <div class="tctc_chart_stage" data-svg-w="${svgW}" data-svg-h="${svgH}">
            <svg class="cg_progress_svg" viewBox="0 0 ${svgW} ${svgH}">
                ${gridLines}
                <polyline
                    points="${points}"
                    fill="none"
                    stroke="var(--champagne-gold)"
                    stroke-width="2.2"
                    stroke-linejoin="round"
                    stroke-linecap="round"
                />
                ${dots}
                ${dateAxis}
            </svg>
            <div class="tctc_chart_tooltip" aria-hidden="true"></div>
        </div>
        <p class="cg_progress_label">${summaryText}</p>
        <p style="margin: 0.5rem 0 0 0;
            color: rgba(255,255,255,0.55);
            font-size: 0.8rem;
            letter-spacing: 1px;
            ">（滑鼠移到節點上可即時查看詳細時間與成績）</p>
    `
}

// ===== 【新增】資料不足兩筆時的佔位內容 =====
// 刻意沿用跟 CGL_Build_Progress_Chart_HTML 完全相同的結構（一個跟 svg 同高的框 + 兩行文字），
// 只是把曲線換成提示文字、統計數字行跟提示行都留白，
// 這樣切換難度/模式/時間時，不管有沒有資料，整個 .cg_progress_chart 區塊的高度都不會變，畫面不會跳動。
function CGL_Build_Empty_Chart_HTML(){
    return `
        <div class="cg_progress_svg" style="
            display: flex;
            align-items: center;
            justify-content: center;
            color: rgba(255,255,255,0.4);
            font-size: 0.9rem;
            letter-spacing: 1px;
            ">數據不足，沒辦法產生圖表</div>
        <p class="cg_progress_label">&nbsp;</p>
        <p style="margin: 0.5rem 0 0 0;
            color: rgba(255,255,255,0.55);
            font-size: 0.8rem;
            letter-spacing: 1px;
            ">&nbsp;</p>
    `
}

function Render_Challenge_Stage(){
    if(!challenge_stage_container) return

    // 篩出目前這個「難度＋模式＋時間長度」組合的真實歷史紀錄
    const matched = CGL_Get_History().filter(function(record){
        return record.difficulty === selected_difficulty
            && record.stage === selected_stage
            && record.seconds === selected_seconds
    })

    // 圖表區塊固定顯示；資料不足兩筆時，改用「跟有資料時完全相同的結構」
    // （同樣大小的 svg 佔位框 + 同樣兩行文字），只是內容換成提示文字，
    // 這樣不管有沒有資料，整塊的大小與排版都維持一致，不會有畫面跳動。
    const chartHTML = `
        <!-- ===== 【新增】進步曲線：放在關卡卡片「上方」，寬度跟關卡卡片同寬 ===== -->
        <div class="cg_progress_chart" id="cg_progress_chart">
            <div class="tctc_chart_head_row">
                <p class="cg_progress_title">${CGL_DIFFICULTY_LABEL[selected_difficulty]}${CGL_STAGE_LABEL[selected_stage]} ${CGL_DURATION_LABEL[selected_seconds]}</p>
                ${matched.length >= 2 ? `
                    <div class="tctc_chart_metric_tabs" role="tablist" aria-label="圖表指標切換">
                        <button type="button" class="tctc_chart_metric_btn ${cgl_chart_metric === "wpm" ? "is_active" : ""}" data-metric="wpm">WPM</button>
                        <button type="button" class="tctc_chart_metric_btn ${cgl_chart_metric === "acc" ? "is_active" : ""}" data-metric="acc">正確率 (%)</button>
                    </div>
                ` : ""}
            </div>
            ${matched.length >= 2
                ? CGL_Build_Progress_Chart_HTML(matched)
                : CGL_Build_Empty_Chart_HTML()
            }
        </div>
    `

    challenge_stage_container.innerHTML = `
        ${chartHTML}
        <div class="main_lobby_map_stage" id="challenge_start_stage">
            <div class="main_lobby_map_stage_row">
                <div class="main_lobby_map_stage_text1">挑戰模式 ｜ ${CGL_DIFFICULTY_LABEL[selected_difficulty]} ｜ ${CGL_STAGE_LABEL[selected_stage]}</div>
                <div class="main_lobby_map_stage_text2">
                    <p class="main_lobby_map_stage_text2-1">
                        ${selected_stage === "word" ? "隨機單詞" : "隨機文章"} -<span class="main_lobby_map_stage_text2-2"> ${CGL_DURATION_LABEL[selected_seconds]}</span>
                    </p>
                    <div class="main_lobby_map_stage_text3">打字速度測試</div>
                </div>
            </div>
        </div>
    `

    document.getElementById("challenge_start_stage").addEventListener("click", function(){
        window.location.href = `TCTC2-0-challenge.html?difficulty=${selected_difficulty}&seconds=${selected_seconds}&stage=${selected_stage}`
    })


    const rank_btn = document.getElementById("challenge_rank_btn")
    if(rank_btn){
        rank_btn.addEventListener("click", function(event){
            event.stopPropagation()
            const comboId = `${selected_difficulty}-${selected_stage}-${selected_seconds}`
            // 【新增】帶上 return_to = 目前這頁（大廳）的網址，
            // 這樣排行榜頁面按返回時，才會回到「大廳」而不是直接跳進遊戲畫面
            window.location.href = `TCTC2-0-ranking.html?mode=challenge&combo=${encodeURIComponent(comboId)}&return_to=${encodeURIComponent(window.location.href)}`
        })
    }

    CGL_Bind_Chart_Tooltip()

    document.querySelectorAll("#cg_progress_chart .tctc_chart_metric_btn").forEach(function(btn){
        btn.addEventListener("click", function(){
            const next = btn.dataset.metric
            if(next && next !== cgl_chart_metric){
                cgl_chart_metric = next
                Render_Challenge_Stage()
            }
        })
    })
}

function CGL_Bind_Chart_Tooltip(){
    const stage = document.querySelector("#cg_progress_chart .tctc_chart_stage")
    if(!stage) return
    const tooltip = stage.querySelector(".tctc_chart_tooltip")
    const svg = stage.querySelector("svg")
    if(!tooltip || !svg) return

    const svgW = Number(stage.dataset.svgW) || 640
    const svgH = Number(stage.dataset.svgH) || 126
    let activeDot = null

    function showTip(hit){
        const x = Number(hit.dataset.x)
        const y = Number(hit.dataset.y)
        const idx = hit.dataset.idx
        const dateStr = hit.dataset.date || ""
        const wpmStr = hit.dataset.wpm || "0"
        const accStr = hit.dataset.acc || ""

        if(activeDot) activeDot.setAttribute("r", "4")
        activeDot = svg.querySelector(`.tctc_chart_dot[data-idx="${idx}"]`)
        if(activeDot) activeDot.setAttribute("r", "5.5")

        tooltip.innerHTML = `
            <div class="tctc_chart_tooltip_date">${dateStr}</div>
            <div class="tctc_chart_tooltip_val">${wpmStr} WPM${accStr ? ` · ${accStr}` : ""}</div>
        `
        tooltip.classList.add("is_visible")

        const stageW = stage.clientWidth || svgW
        const stageH = stage.clientHeight || svgH
        const rawX = (x / svgW) * stageW
        const rawY = (y / svgH) * stageH
        const halfW = (tooltip.offsetWidth || 120) / 2
        const clampedX = Math.max(halfW + 4, Math.min(stageW - halfW - 4, rawX))

        tooltip.style.left = `${clampedX.toFixed(1)}px`
        if(rawY < 50){
            tooltip.style.top = `${(rawY + 12).toFixed(1)}px`
            tooltip.style.transform = "translate(-50%, 0)"
        } else {
            tooltip.style.top = `${(rawY - 12).toFixed(1)}px`
            tooltip.style.transform = "translate(-50%, -100%)"
        }
    }

    function hideTip(){
        tooltip.classList.remove("is_visible")
        if(activeDot){
            activeDot.setAttribute("r", "4")
            activeDot = null
        }
    }

    svg.querySelectorAll(".tctc_chart_hit").forEach(function(hit){
        hit.addEventListener("pointerenter", function(){ showTip(hit) })
        hit.addEventListener("click", function(e){
            e.stopPropagation()
            showTip(hit)
        })
    })
    svg.addEventListener("pointerleave", hideTip)
}

let cgl_resize_timer = null
window.addEventListener("resize", function(){
    clearTimeout(cgl_resize_timer)
    cgl_resize_timer = setTimeout(Render_Challenge_Stage, 150)
})

function Select_Difficulty(difficulty, clickedEl){
    selected_difficulty = difficulty
    localStorage.setItem("tctc2.0-saved_challenge_difficulty", difficulty)

    if(difficulty_selector){
        difficulty_selector.querySelectorAll(".cg_difficulty_card").forEach(function(el){
            el.classList.remove("cg_difficulty_selected")
        })
    }
    if(clickedEl) clickedEl.classList.add("cg_difficulty_selected")

    Render_Challenge_Stage()
    Update_Chapter_Points()
}

// 時間長度按鈕，每一顆同時帶 data-seconds 跟 data-stage，點一下就同時決定「幾秒 + 文章/單詞模式」
// 一整排總共 10 顆：文章模式 5 個時間長度 + 單詞模式 5 個時間長度
function Select_Seconds(seconds, stage, clickedEl){
    selected_seconds = seconds
    selected_stage = stage
    localStorage.setItem("tctc2.0-saved_challenge_seconds", seconds)
    localStorage.setItem("tctc2.0-saved_challenge_stage", stage)

    if(minute_list){
        minute_list.querySelectorAll(".chapter_frame").forEach(function(el){
            el.classList.remove("chapter_selected")
        })
    }
    if(clickedEl) clickedEl.classList.add("chapter_selected")

    Render_Challenge_Stage()
}

document.addEventListener("DOMContentLoaded", function(){
    const usernameEl = document.querySelector(".main_lobby_main_frame_player_profile_left_div_username")
    const saved_username = localStorage.getItem("username")
    const cached_guest_number = localStorage.getItem("tctc_guest_number")

    if(usernameEl && saved_username){
        usernameEl.textContent = saved_username
    } else if(usernameEl && cached_guest_number){
        usernameEl.textContent = "訪客#" + String(cached_guest_number).padStart(4, "0")
    }

    // ===== 難度卡片：綁定點擊事件 =====
    let defaultDifficultyEl = null
    if(difficulty_selector){
        const savedDifficulty = localStorage.getItem("tctc2.0-saved_challenge_difficulty")

        difficulty_selector.querySelectorAll(".cg_difficulty_card").forEach(function(el){
            el.addEventListener("click", function(){
                Select_Difficulty(el.dataset.difficulty, el)
            })

            if(savedDifficulty && el.dataset.difficulty === savedDifficulty){
                defaultDifficultyEl = el
            }
        })

        // 如果沒有上次記錄的難度，預設選第一張（簡單）
        if(!defaultDifficultyEl){
            defaultDifficultyEl = difficulty_selector.querySelector(".cg_difficulty_card")
        }
    }

    // ===== 時間長度按鈕（10 顆，文章/單詞各 5 個）：綁定點擊事件 =====
    // 找出「上次選的秒數 + 上次選的模式」都吻合的按鈕，沒有就退回第一個
    let defaultSecondsEl = null
    if(minute_list){
        const savedSeconds = Number(localStorage.getItem("tctc2.0-saved_challenge_seconds"))
        const savedStage = localStorage.getItem("tctc2.0-saved_challenge_stage")

        minute_list.querySelectorAll(".chapter_frame").forEach(function(el){
            el.addEventListener("click", function(){
                Select_Seconds(Number(el.dataset.seconds), el.dataset.stage, el)
            })

            if(savedSeconds && Number(el.dataset.seconds) === savedSeconds && el.dataset.stage === savedStage){
                defaultSecondsEl = el
            }
        })

        if(!defaultSecondsEl){
            defaultSecondsEl = minute_list.querySelector(".chapter_frame")
        }
    }

    // 先套用預設難度（不觸發 Render，最後統一由秒數選擇觸發一次就好）
    if(defaultDifficultyEl){
        selected_difficulty = defaultDifficultyEl.dataset.difficulty
        difficulty_selector.querySelectorAll(".cg_difficulty_card").forEach(function(el){
            el.classList.remove("cg_difficulty_selected")
        })
        defaultDifficultyEl.classList.add("cg_difficulty_selected")
    }

    // 秒數 + 模式一起由這顆按鈕決定（data-seconds / data-stage 都在同一顆按鈕上）
    if(defaultSecondsEl){
        Select_Seconds(Number(defaultSecondsEl.dataset.seconds), defaultSecondsEl.dataset.stage, defaultSecondsEl)
    } else {
        Render_Challenge_Stage()
    }

    Update_Chapter_Points()
    Load_Challenge_Profile_Stats()
})