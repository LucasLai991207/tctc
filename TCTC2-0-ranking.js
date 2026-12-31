const ranking_return_to = new URLSearchParams(window.location.search).get("return_to")

const mode_tab_stage = document.getElementById("ranking_mode_tab_stage")
const mode_tab_challenge = document.getElementById("ranking_mode_tab_challenge")
const mode_tab_player = document.getElementById("ranking_mode_tab_player")
const mode_tab_ztype = document.getElementById("ranking_mode_tab_ztype")
const device_tabs_el = document.getElementById("ranking_device_tabs")
const device_tab_desktop = document.getElementById("ranking_device_desktop")
const device_tab_mobile = document.getElementById("ranking_device_mobile")
const stage_selector_row = document.getElementById("ranking_stage_selector_row")
const challenge_selector_row = document.getElementById("ranking_challenge_selector_row")
const player_selector_row = document.getElementById("ranking_player_selector_row")
const ztype_selector_row = document.getElementById("ranking_ztype_selector_row")

const stage_label_el = document.getElementById("ranking_stage_label")
const stage_label_el2 = document.getElementById("ranking_stage_label2")

const list_body_el = document.getElementById("ranking_list_body")
const empty_msg_el = document.getElementById("ranking_empty_msg")
const loading_msg_el = document.getElementById("ranking_loading_msg")

const self_rank_bar_el = document.getElementById("ranking_self_rank_bar")
const self_rank_text_el = document.getElementById("ranking_self_rank_text")

function Hide_Self_Rank_Bar() {
    if (self_rank_bar_el) self_rank_bar_el.classList.add("is_hidden")
}

function Show_Self_Rank_Bar(rank, name, value_text) {
    if (!self_rank_bar_el || !self_rank_text_el) return

    const rank_display = medal_by_rank[rank] || rank
    self_rank_text_el.innerHTML = `
        <span class="ranking_self_bar_rank">${rank_display}</span>
        <span class="ranking_self_bar_name">${Escape_Html(name || "訪客")}</span>
        <span class="ranking_self_bar_value">${value_text}</span>
    `
    self_rank_bar_el.classList.remove("is_hidden")
}

const col_header_metric1_el = document.getElementById("ranking_col_header_metric1")
const col_header_metric2_el = document.getElementById("ranking_col_header_metric2")

let ranking_mode = "stage"
let ranking_device = "desktop"

function Get_Device_Label(device) {
    return device === "mobile" ? "手機版" : "電腦版"
}

function Update_Device_Tab_UI() {
    if (device_tab_desktop) {
        device_tab_desktop.classList.toggle("ranking_device_tab_active", ranking_device === "desktop")
    }
    if (device_tab_mobile) {
        device_tab_mobile.classList.toggle("ranking_device_tab_active", ranking_device === "mobile")
    }
}

function Find_First_Ranked_Stage_In_Difficulty(target_diff) {
    const chapters = (Level_Data[target_diff] && Level_Data[target_diff].chapter) || []
    for (const chapter of chapters) {
        const stages = chapter.stage || []
        const first_ranked_stage = stages.find(Counts_For_Leaderboard)
        if (first_ranked_stage) return first_ranked_stage.id
    }
    return null
}

function Switch_Ranking_Device(device) {
    if (device !== "desktop" && device !== "mobile") return
    ranking_device = device
    Update_Device_Tab_UI()

    const url = new URL(window.location.href)
    url.searchParams.set("device", ranking_device)
    history.replaceState(null, "", url)

    if (ranking_mode === "stage") {
        // 手機版不開放初級模式，切換到手機榜時自動跳至中級第一關
        if (ranking_device === "mobile" && difficulty_select.value === "easy") {
            const med_stage = Find_First_Ranked_Stage_In_Difficulty("medium")
            if (med_stage) {
                Set_Selectors_To_Stage(med_stage)
            }
        }
        On_Stage_Select_Changed()
    } else if (ranking_mode === "challenge") {
        On_Cg_Select_Changed()
    }
}

const difficulty_select = document.getElementById("ranking_difficulty_select")
const chapter_select = document.getElementById("ranking_chapter_select")
const stage_select = document.getElementById("ranking_stage_select")

const difficulty_display_name = {
    easy: "初級（LEVEL I）",
    medium: "中級（LEVEL II）",
    hard: "高級（LEVEL III）"
}

const cg_difficulty_select = document.getElementById("ranking_cg_difficulty_select")
const cg_stage_select = document.getElementById("ranking_cg_stage_select")
const cg_seconds_select = document.getElementById("ranking_cg_seconds_select")

const CG_ALLOWED_DIFFICULTIES = ["easy", "medium", "hard", "extreme"]
const CG_DIFFICULTY_LABEL = { easy: "簡單", medium: "普通", hard: "困難", extreme: "極限" }

const CG_ALLOWED_STAGES = ["article", "word"]
const CG_STAGE_LABEL = { article: "文章模式", word: "單詞模式" }

const CG_ALLOWED_SECONDS = [30, 60, 180, 300, 600]
const CG_DURATION_LABEL = { 30: "30 秒", 60: "1 分鐘", 180: "3 分鐘", 300: "5 分鐘", 600: "10 分鐘" }

function Escape_Html(text) {
    const div = document.createElement("div")
    div.textContent = text
    return div.innerHTML
}

function Get_Player_Name_Link_HTML(entry, display_name_html){
    if(!entry || !entry._public_id){
        return display_name_html
    }

    const target_url = `TCTC2-0-view_profile.html?id=${encodeURIComponent(entry._public_id)}`

    return `<span class="rank_player_name_link" onclick="window.location.href='${target_url}'" title="查看個人資料">${display_name_html}</span>`
}

function Get_Level_Badge_HTML(entry, assume_zero_if_missing) {
    if (typeof XP_Get_Level !== "function") return ""

    let xp = entry && entry.xp
    if (typeof xp !== "number") {
        if (!assume_zero_if_missing) return ""
        xp = 0
    }

    const level = XP_Get_Level(xp)
    return `<span class="rank_level_badge">LV ${level}</span>`
}

const medal_by_rank = { 1: "🥇", 2: "🥈", 3: "🥉" }

function Compute_Competition_Ranks(list, get_value) {
    const ranks = new Array(list.length)

    list.forEach(function (entry, index) {
        if (index > 0 && get_value(entry) === get_value(list[index - 1])) {

            ranks[index] = ranks[index - 1]
        } else {

            ranks[index] = index + 1
        }
    })

    return ranks
}

function Render_Leaderboard(list) {
    list_body_el.innerHTML = ""

    if (!list || list.length === 0) {
        empty_msg_el.classList.remove("is_hidden")
        return false
    }
    empty_msg_el.classList.add("is_hidden")

    let self_found_in_list = false

    const ranks = Compute_Competition_Ranks(list, function (entry) { return entry.wpm + "_" + entry.acc })

    list.forEach(function (entry, index) {
        const rank = ranks[index]
        const row = document.createElement("div")
        row.className = "ranking_row"

        if (rank <= 3) row.classList.add("ranking_row_top3")

        const is_self = typeof Get_Public_Id === "function" && entry._public_id === Get_Public_Id()
        if (is_self) {
            row.classList.add("ranking_row_self")
            self_found_in_list = true
        }

        const name_html = Get_Player_Name_Link_HTML(entry, Escape_Html(entry.name || "訪客"))

        row.innerHTML = `
            <div class="rank_col_rank">${medal_by_rank[rank] || rank}</div>
            <div class="rank_col_name">${name_html}${Get_Level_Badge_HTML(entry)}${is_self ? ' <span class="ranking_self_tag">你</span>' : ""}</div>
            <div class="rank_col_wpm">${entry.wpm}</div>
            <div class="rank_col_acc">${typeof entry.acc === "number" ? entry.acc + "%" : "-"}</div>
        `
        list_body_el.appendChild(row)
    })

    return self_found_in_list
}

let _ranking_load_seq = 0

function Set_Loading_State() {
    _ranking_load_seq++
    list_body_el.innerHTML = ""
    empty_msg_el.classList.add("is_hidden")
    loading_msg_el.textContent = "載入中..."
    loading_msg_el.classList.remove("is_hidden")
    Hide_Self_Rank_Bar()
}

function Counts_For_Leaderboard(stage) {
    if (!stage) return false
    return stage.name === "章節驗收"
        || stage.name === "精熟度測試"
        || stage.type === "基礎輸入"
        || stage.type === "速度挑戰"
        || stage.type === "綜合練習"
        || stage.mode === "lane_drill"
        || stage.type === "鍵位節奏"
}

function Find_Stage_Location(stage_id) {
    for (const difficulty in Level_Data) {
        const chapters = Level_Data[difficulty].chapter || []
        for (const chapter of chapters) {
            const stages = chapter.stage || []
            for (const stage of stages) {
                if (stage.id === stage_id) {
                    return { difficulty, chapter, stage }
                }
            }
        }
    }
    return null
}

function Populate_Difficulty_Select() {
    difficulty_select.innerHTML = ""
    Object.keys(Level_Data).forEach(function (difficulty) {
        const option = document.createElement("option")
        option.value = difficulty
        option.textContent = difficulty_display_name[difficulty] || difficulty
        difficulty_select.appendChild(option)
    })
}

function Populate_Chapter_Select(difficulty) {
    chapter_select.innerHTML = ""
    const chapters = (Level_Data[difficulty] && Level_Data[difficulty].chapter) || []
    chapters.forEach(function (chapter) {
        const stages = chapter.stage || []
        const has_ranked_stage = stages.some(Counts_For_Leaderboard)
        if (!has_ranked_stage) return

        const option = document.createElement("option")
        option.value = chapter.id
        option.textContent = chapter.name
        chapter_select.appendChild(option)
    })
}

function Populate_Stage_Select(difficulty, chapter_id) {
    stage_select.innerHTML = ""
    const chapters = (Level_Data[difficulty] && Level_Data[difficulty].chapter) || []
    const chapter = chapters.find(function (c) { return c.id === chapter_id })
    const stages = (chapter && chapter.stage) || []
    stages.filter(Counts_For_Leaderboard).forEach(function (stage) {
        const option = document.createElement("option")
        option.value = stage.id
        option.textContent = `${stage.display_id || stage.id}　${stage.name}${stage.name2 || ""}`
        stage_select.appendChild(option)
    })
}

function Set_Selectors_To_Stage(stage_id) {
    const location = Find_Stage_Location(stage_id)
    if (!location) return false

    Populate_Chapter_Select(location.difficulty)
    difficulty_select.value = location.difficulty

    chapter_select.value = location.chapter.id
    Populate_Stage_Select(location.difficulty, location.chapter.id)
    stage_select.value = stage_id

    return true
}

difficulty_select.addEventListener("change", function () {
    Populate_Chapter_Select(this.value)
    Populate_Stage_Select(this.value, chapter_select.value)
    On_Stage_Select_Changed()
})

chapter_select.addEventListener("change", function () {
    Populate_Stage_Select(difficulty_select.value, this.value)
    On_Stage_Select_Changed()
})

stage_select.addEventListener("change", On_Stage_Select_Changed)

function On_Stage_Select_Changed() {
    const stage_id = stage_select.value
    if (!stage_id) return

    const url = new URL(window.location.href)
    url.searchParams.set("mode", "stage")
    url.searchParams.set("stage", stage_id)
    url.searchParams.set("device", ranking_device)
    url.searchParams.delete("combo")
    history.replaceState(null, "", url)

    Load_Stage_Leaderboard(stage_id)
}

function Load_Stage_Leaderboard(stage_id) {
    const location = Find_Stage_Location(stage_id)
    const device_label = Get_Device_Label(ranking_device)
    stage_label_el.textContent = location
        ? `${stage_id}　${location.stage.name}${location.stage.name2 || ""}（${device_label}）`
        : `${stage_id}（${device_label}）`

    if (ranking_device === "mobile") {
        stage_label_el2.style.display = "block"
        stage_label_el2.textContent = (location && location.difficulty === "easy")
            ? "初級模式僅限電腦版使用；手機版請切換至中級或高級關卡查看。"
            : "手機版專屬榜單（與電腦版分開計算，單場速度上限 150 WPM）"
    } else {
        stage_label_el2.style.display = "none"
    }

    Set_Loading_State()
    const req_seq = _ranking_load_seq

    if (typeof Get_Stage_Leaderboard !== "function") {
        loading_msg_el.textContent = "排行榜載入失敗，請確認 Firebase 設定是否正確。"
        return
    }

    Get_Stage_Leaderboard(stage_id, function (list) {
        if (req_seq !== _ranking_load_seq) return
        loading_msg_el.classList.add("is_hidden")
        Render_Leaderboard(list)

        Load_Own_Stage_Rank(stage_id, req_seq)
    }, 50, ranking_device)
}

function Load_Own_Stage_Rank(stage_id, req_seq) {
    if (typeof Get_Own_Stage_Rank !== "function") return
    Get_Own_Stage_Rank(stage_id, function (result) {
        if (req_seq !== undefined && req_seq !== _ranking_load_seq) return
        if (!result) return
        Show_Self_Rank_Bar(result.rank, result.name, `${result.wpm} WPM`)
    }, ranking_device)
}

function Find_First_Ranked_Stage_Id() {
    for (const difficulty in Level_Data) {
        const chapters = Level_Data[difficulty].chapter || []
        for (const chapter of chapters) {
            const stages = chapter.stage || []
            const first_ranked_stage = stages.find(Counts_For_Leaderboard)
            if (first_ranked_stage) return first_ranked_stage.id
        }
    }
    return null
}

function Populate_Cg_Difficulty_Select() {
    cg_difficulty_select.innerHTML = ""
    CG_ALLOWED_DIFFICULTIES.forEach(function (difficulty) {
        const option = document.createElement("option")
        option.value = difficulty
        option.textContent = CG_DIFFICULTY_LABEL[difficulty]
        cg_difficulty_select.appendChild(option)
    })
}

function Populate_Cg_Stage_Select() {
    cg_stage_select.innerHTML = ""
    CG_ALLOWED_STAGES.forEach(function (stage) {
        const option = document.createElement("option")
        option.value = stage
        option.textContent = CG_STAGE_LABEL[stage]
        cg_stage_select.appendChild(option)
    })
}

function Populate_Cg_Seconds_Select() {
    cg_seconds_select.innerHTML = ""
    CG_ALLOWED_SECONDS.forEach(function (seconds) {
        const option = document.createElement("option")
        option.value = seconds
        option.textContent = CG_DURATION_LABEL[seconds]
        cg_seconds_select.appendChild(option)
    })
}

function Is_Valid_Combo(difficulty, stage, seconds) {
    return CG_ALLOWED_DIFFICULTIES.includes(difficulty)
        && CG_ALLOWED_STAGES.includes(stage)
        && CG_ALLOWED_SECONDS.includes(seconds)
}

function Parse_Combo_Id(combo_id) {
    if (!combo_id) return null
    const parts = combo_id.split("-")
    if (parts.length !== 3) return null

    const difficulty = parts[0]
    const stage = parts[1]
    const seconds = Number(parts[2])

    if (!Is_Valid_Combo(difficulty, stage, seconds)) return null
    return { difficulty, stage, seconds }
}

function Set_Cg_Selectors_To_Combo(combo) {
    cg_difficulty_select.value = combo.difficulty
    cg_stage_select.value = combo.stage
    cg_seconds_select.value = combo.seconds
}

function Current_Combo_Id() {
    return `${cg_difficulty_select.value}-${cg_stage_select.value}-${cg_seconds_select.value}`
}

cg_difficulty_select.addEventListener("change", On_Cg_Select_Changed)
cg_stage_select.addEventListener("change", On_Cg_Select_Changed)
cg_seconds_select.addEventListener("change", On_Cg_Select_Changed)

function On_Cg_Select_Changed() {
    const combo_id = Current_Combo_Id()

    const url = new URL(window.location.href)
    url.searchParams.set("mode", "challenge")
    url.searchParams.set("combo", combo_id)
    url.searchParams.set("device", ranking_device)
    url.searchParams.delete("stage")
    history.replaceState(null, "", url)

    Load_Challenge_Leaderboard(combo_id)
}

function Load_Challenge_Leaderboard(combo_id) {
    const combo = Parse_Combo_Id(combo_id)
    const device_label = Get_Device_Label(ranking_device)
    stage_label_el.textContent = combo
        ? `挑戰模式｜${CG_DIFFICULTY_LABEL[combo.difficulty]}｜${CG_STAGE_LABEL[combo.stage]}｜${CG_DURATION_LABEL[combo.seconds]}（${device_label}）`
        : `${combo_id}（${device_label}）`

    if (ranking_device === "mobile") {
        stage_label_el2.style.display = "block"
        stage_label_el2.textContent = "手機版專屬榜單（與電腦版分開計算，單場速度上限 150 WPM）"
    } else {
        stage_label_el2.style.display = "none"
    }

    Set_Loading_State()
    const req_seq = _ranking_load_seq

    if (typeof Get_Challenge_Leaderboard !== "function") {
        loading_msg_el.textContent = "排行榜載入失敗，請確認 Firebase 設定是否正確。"
        return
    }

    Get_Challenge_Leaderboard(combo_id, function (list) {
        if (req_seq !== _ranking_load_seq) return
        loading_msg_el.classList.add("is_hidden")
        Render_Leaderboard(list)

        Load_Own_Challenge_Rank(combo_id, req_seq)
    }, 50, ranking_device)
}

function Load_Own_Challenge_Rank(combo_id, req_seq) {
    if (typeof Get_Own_Challenge_Rank !== "function") return
    Get_Own_Challenge_Rank(combo_id, function (result) {
        if (req_seq !== undefined && req_seq !== _ranking_load_seq) return
        if (!result) return
        Show_Self_Rank_Bar(result.rank, result.name, `${result.wpm} WPM`)
    }, ranking_device)
}

let player_metric = "avg_wpm"

const player_metric_buttons = {
    avg_wpm: document.getElementById("ranking_player_metric_wpm"),
    online_seconds: document.getElementById("ranking_player_metric_online"),
    total_points: document.getElementById("ranking_player_metric_points"),

    page_views: document.getElementById("ranking_player_metric_views"),

    streak_longest: document.getElementById("ranking_player_metric_streak"),
    streak_total_days: document.getElementById("ranking_player_metric_login_days"),

    achievements_unlocked: document.getElementById("ranking_player_metric_achv"),

    xp: document.getElementById("ranking_player_metric_level"),
    total_chars_typed: document.getElementById("ranking_player_metric_chars")
}

function Format_Online_Seconds(total_seconds) {
    const seconds_int = Math.floor(total_seconds || 0)
    if (seconds_int < 60) return `${seconds_int} 秒`

    const hours = Math.floor(seconds_int / 3600)
    const minutes = Math.floor((seconds_int % 3600) / 60)
    const seconds = seconds_int % 60

    if (hours > 0) return `${hours}時${minutes}分${seconds}秒`
    return `${minutes} 分 ${seconds} 秒`
}

const RANKING_STREAK_BREAK_MS = 48 * 60 * 60 * 1000

function Get_Effective_Current_Streak(entry) {
    if (!entry || !entry.streak_current) return 0
    if (typeof entry.streak_last_ts === "number" && (Date.now() - entry.streak_last_ts) >= RANKING_STREAK_BREAK_MS) {
        return 0
    }
    return entry.streak_current
}

function Get_Player_Metric_Value(entry) {
    if (player_metric === "avg_wpm") return entry.avg_wpm ?? 0
    if (player_metric === "avg_acc") return entry.avg_acc ?? 0
    if (player_metric === "total_points") return entry.total_points ?? 0
    if (player_metric === "page_views") return entry.page_views ?? 0

    if (player_metric === "streak_longest") return (entry.streak_longest ?? 0) + "_" + Get_Effective_Current_Streak(entry)
    if (player_metric === "streak_total_days") return entry.streak_total_days ?? 0

    if (player_metric === "achievements_unlocked") {
        if (typeof entry._achv_level === "number") return entry._achv_level
        return (typeof ACHV_Compute_Total_From_Raw_Player_Stats === "function")
            ? ACHV_Compute_Total_From_Raw_Player_Stats(entry)
            : (entry.achievements_unlocked ?? 0)
    }

    if (player_metric === "xp") return entry.xp ?? 0
    if (player_metric === "total_chars_typed") {
        if (typeof entry._combined_keys === "number") return entry._combined_keys
        return (Math.max(0, Math.floor(Number(entry.total_chars_typed) || 0)) * 3)
            + Math.max(0, Math.floor(Number(entry.total_zhuyin_keys_typed) || 0))
    }
    return entry.online_seconds ?? 0
}

function Render_Player_Leaderboard(list) {
    list_body_el.innerHTML = ""

    if (!list || list.length === 0) {
        empty_msg_el.classList.remove("is_hidden")
        return false
    }
    empty_msg_el.classList.add("is_hidden")

    let self_found_in_list = false

    const ranks = Compute_Competition_Ranks(list, Get_Player_Metric_Value)

    list.forEach(function (entry, index) {
        const rank = ranks[index]
        const row = document.createElement("div")
        row.className = "ranking_row"
        if (rank <= 3) row.classList.add("ranking_row_top3")

        const is_self = typeof Get_Public_Id === "function" && entry._public_id === Get_Public_Id()
        if (is_self) {
            row.classList.add("ranking_row_self")
            self_found_in_list = true
        }

        let metric1_text = "-"
        let metric2_text = "-"

        if (player_metric === "avg_wpm") {
            metric1_text = `${entry.avg_wpm ?? 0} WPM`
            metric2_text = `${entry.wpm_count ?? 0} 次測驗`
        } else if (player_metric === "avg_acc") {
            metric1_text = `${entry.avg_acc ?? 0}%`
            metric2_text = `${entry.acc_count ?? 0} 次測驗`
        } else if (player_metric === "online_seconds") {
            metric1_text = Format_Online_Seconds(entry.online_seconds)
            metric2_text = "—"
        } else if (player_metric === "total_points") {
            metric1_text = `${entry.total_points ?? 0} 積分`
            metric2_text = "—"
        } else if (player_metric === "page_views") {

            metric1_text = `${entry.page_views ?? 0} 次`
            metric2_text = "—"
        } else if (player_metric === "streak_longest") {

            metric1_text = `${entry.streak_longest ?? 0} 天`
            metric2_text = `${Get_Effective_Current_Streak(entry)} 天`
        } else if (player_metric === "streak_total_days") {

            metric1_text = `${entry.streak_total_days ?? 0} 天`
            metric2_text = "—"
        } else if (player_metric === "achievements_unlocked") {

            metric1_text = `${Get_Player_Metric_Value(entry)} 等`
            metric2_text = "—"
        } else if (player_metric === "xp") {

            const level_val = (typeof XP_Get_Level === "function") ? XP_Get_Level(entry.xp ?? 0) : "-"
            metric1_text = `LV ${level_val}`
            metric2_text = `${entry.xp ?? 0} XP`
        } else if (player_metric === "total_chars_typed") {
            const keysVal = Get_Player_Metric_Value(entry)
            metric1_text = `${keysVal.toLocaleString("zh-TW")} 鍵`
            metric2_text = "—"
        }

        const name_html = Get_Player_Name_Link_HTML(entry, Escape_Html(entry.name || "訪客"))

        row.innerHTML = `
            <div class="rank_col_rank">${medal_by_rank[rank] || rank}</div>
            <div class="rank_col_name">${name_html}${Get_Level_Badge_HTML(entry, true)}${is_self ? ' <span class="ranking_self_tag">你</span>' : ""}</div>
            <div class="rank_col_wpm">${metric1_text}</div>
            <div class="rank_col_acc">${metric2_text}</div>
        `
        list_body_el.appendChild(row)
    })

    return self_found_in_list
}

function Load_Player_Leaderboard() {
    Set_Loading_State()
    const req_seq = _ranking_load_seq

    const has_firebase_functions = typeof Get_Top_Players_By_Avg_Wpm === "function"
        && typeof Get_Top_Players_By_Avg_Acc === "function"
        && typeof Get_Top_Players_By_Online_Time === "function"
        && typeof Get_Top_Players_By_Points === "function"
        && typeof Get_Top_Players_By_Page_Views === "function"
        && typeof Get_Top_Players_By_Streak === "function"
        && typeof Get_Top_Players_By_Total_Login_Days === "function"
        && typeof Get_All_Player_Stats_For_Achievement_Level === "function"
        && typeof Get_Top_Players_By_XP === "function"
        && typeof Get_Top_Players_By_Total_Chars === "function"

    if (!has_firebase_functions) {
        loading_msg_el.textContent = "排行榜載入失敗，請確認 Firebase 設定是否正確。"
        return
    }

    const Filter_Out_Zero_Days = function (list) {
        if (player_metric === "streak_longest") {
            return list.filter(function (entry) { return (entry.streak_longest ?? 0) > 0 })
        }
        if (player_metric === "streak_total_days") {
            return list.filter(function (entry) { return (entry.streak_total_days ?? 0) > 0 })
        }
        return list
    }

    const on_result = function (list) {
        if (req_seq !== _ranking_load_seq) return
        loading_msg_el.classList.add("is_hidden")
        Render_Player_Leaderboard(Filter_Out_Zero_Days(list))

        Load_Own_Player_Rank(req_seq)
    }

    if (player_metric === "avg_wpm") {
        Get_Top_Players_By_Avg_Wpm(on_result)
    } else if (player_metric === "avg_acc") {
        Get_Top_Players_By_Avg_Acc(on_result)
    } else if (player_metric === "total_points") {
        Get_Top_Players_By_Points(on_result)
    } else if (player_metric === "page_views") {
        Get_Top_Players_By_Page_Views(on_result)
    } else if (player_metric === "streak_longest") {
        Get_Top_Players_By_Streak(on_result)
    } else if (player_metric === "streak_total_days") {
        Get_Top_Players_By_Total_Login_Days(on_result)
    } else if (player_metric === "achievements_unlocked") {

        Get_All_Player_Stats_For_Achievement_Level(function (list) {
            const with_level = list.map(function (entry) {
                entry._achv_level = (typeof ACHV_Compute_Total_From_Raw_Player_Stats === "function")
                    ? ACHV_Compute_Total_From_Raw_Player_Stats(entry)
                    : (entry.achievements_unlocked ?? 0)
                return entry
            }).filter(function (entry) { return entry._achv_level > 0 })

            with_level.sort(function (a, b) { return b._achv_level - a._achv_level })
            on_result(with_level.slice(0, 50))
        })
    } else if (player_metric === "xp") {
        Get_Top_Players_By_XP(on_result)
    } else if (player_metric === "total_chars_typed") {
        Get_Top_Players_By_Total_Chars(on_result)
    } else {
        Get_Top_Players_By_Online_Time(on_result)
    }
}

function Load_Own_Achievement_Level_Rank(req_seq) {
    if (typeof Get_All_Player_Stats_For_Achievement_Level !== "function") return
    if (typeof ACHV_Compute_Total_From_Raw_Player_Stats !== "function") return
    if (typeof Get_Public_Id !== "function") return

    const public_id = Get_Public_Id()

    Get_All_Player_Stats_For_Achievement_Level(function (list) {
        if (req_seq !== undefined && req_seq !== _ranking_load_seq) return
        const with_level = list.map(function (entry) {
            entry._achv_level = ACHV_Compute_Total_From_Raw_Player_Stats(entry)
            return entry
        }).filter(function (entry) { return entry._achv_level >= 1 })

        with_level.sort(function (a, b) { return b._achv_level - a._achv_level })
        const own_index = with_level.findIndex(function (e) { return e._public_id === public_id })
        if (own_index === -1) return

        let rank = own_index + 1
        while (rank > 1 && with_level[rank - 1]._achv_level === with_level[rank - 2]._achv_level) {
            rank--
        }

        const own_entry = with_level[own_index]
        Show_Self_Rank_Bar(rank, own_entry.name, `${own_entry._achv_level} 等`)
    })
}

function Load_Own_Player_Rank(req_seq) {

    if (player_metric === "achievements_unlocked") {
        Load_Own_Achievement_Level_Rank(req_seq)
        return
    }

    if (player_metric === "total_chars_typed") {
        if (typeof Get_All_Player_Stats_For_Achievement_Level !== "function" || typeof Get_Public_Id !== "function") return
        const public_id = Get_Public_Id()
        Get_All_Player_Stats_For_Achievement_Level(function (list) {
            if (req_seq !== undefined && req_seq !== _ranking_load_seq) return
            const mapped = list.map(function (entry) {
                entry._combined_keys = (Math.max(0, Math.floor(Number(entry.total_chars_typed) || 0)) * 3)
                    + Math.max(0, Math.floor(Number(entry.total_zhuyin_keys_typed) || 0))
                return entry
            }).filter(function (entry) { return entry._combined_keys > 0 })
            mapped.sort(function (a, b) { return b._combined_keys - a._combined_keys })
            const own_index = mapped.findIndex(function (e) { return e._public_id === public_id })
            if (own_index === -1) return
            let rank = own_index + 1
            while (rank > 1 && mapped[rank - 1]._combined_keys === mapped[rank - 2]._combined_keys) {
                rank--
            }
            const own_entry = mapped[own_index]
            Show_Self_Rank_Bar(rank, own_entry.name || "訪客", `${own_entry._combined_keys.toLocaleString("zh-TW")} 鍵`)
        })
        return
    }

    if (typeof Get_Own_Player_Rank !== "function") return

    let order_by_field, min_count_field, min_count
    if (player_metric === "avg_wpm") {
        order_by_field = "avg_wpm"; min_count_field = "wpm_count"; min_count = 50
    } else if (player_metric === "avg_acc") {
        order_by_field = "avg_acc"; min_count_field = "acc_count"; min_count = 50
    } else if (player_metric === "total_points") {
        order_by_field = "total_points"; min_count_field = "total_points"; min_count = 1
    } else if (player_metric === "page_views") {

        order_by_field = "page_views"; min_count_field = null; min_count = 0
    } else if (player_metric === "streak_longest") {

        order_by_field = "streak_longest"; min_count_field = "streak_longest"; min_count = 1
    } else if (player_metric === "streak_total_days") {

        order_by_field = "streak_total_days"; min_count_field = "streak_total_days"; min_count = 1
    } else if (player_metric === "xp") {

        order_by_field = "xp"; min_count_field = "xp"; min_count = 1
    } else if (player_metric === "total_chars_typed") {
        order_by_field = "total_chars_typed"; min_count_field = "total_chars_typed"; min_count = 1
    } else {
        order_by_field = "online_seconds"; min_count_field = null; min_count = 0
    }

    Get_Own_Player_Rank(order_by_field, min_count_field, min_count, function (result) {
        if (req_seq !== undefined && req_seq !== _ranking_load_seq) return
        if (!result) return

        let value_text = ""
        if (player_metric === "avg_wpm") value_text = `${result.value ?? 0} WPM`
        else if (player_metric === "avg_acc") value_text = `${result.value ?? 0}%`
        else if (player_metric === "total_points") value_text = `${result.value ?? 0} 積分`
        else if (player_metric === "page_views") value_text = `${result.value ?? 0} 次`
        else if (player_metric === "streak_longest") value_text = `連續 ${result.value ?? 0} 天`
        else if (player_metric === "streak_total_days") value_text = `${result.value ?? 0} 天`
        else if (player_metric === "xp") {
            const own_level = (typeof XP_Get_Level === "function") ? XP_Get_Level(result.value ?? 0) : "-"
            value_text = `LV ${own_level}（${result.value ?? 0} XP）`
        }
        else if (player_metric === "total_chars_typed") {
            value_text = `${Math.floor(Number(result.value) || 0).toLocaleString("zh-TW")} 字`
        }
        else value_text = Format_Online_Seconds(result.value)

        Show_Self_Rank_Bar(result.rank, result.name, value_text)
    })
}

function Switch_Player_Metric(metric) {
    player_metric = metric

    Object.keys(player_metric_buttons).forEach(function (key) {
        const btn = player_metric_buttons[key]
        if (btn) btn.classList.toggle("ranking_select_active", key === metric)
    })

    stage_label_el2.style.display = "none"

    if (metric === "avg_wpm") {
        stage_label_el2.style.display = "block"

        stage_label_el.textContent = "玩家總榜｜平均 WPM 最高"
        stage_label_el2.textContent = "採計標準：需累積 50 次以上「有效測驗」（達各模式加分門檻的測驗）才會上榜，取平均 WPM"
        col_header_metric1_el.textContent = "平均WPM"
        col_header_metric2_el.textContent = "測驗次數"
    } else if (metric === "avg_acc") {
        stage_label_el2.style.display = "block"

        stage_label_el.textContent = "玩家總榜｜平均正確率最高"
        stage_label_el2.textContent = "採計標準：需累積 50 次以上「有效測驗」（達各模式加分門檻的測驗）才會上榜，取平均正確率"
        col_header_metric1_el.textContent = "平均正確率"
        col_header_metric2_el.textContent = "測驗次數"
    } else if (metric === "total_points") {
        stage_label_el2.style.display = "block"

        stage_label_el.textContent = "玩家總榜｜挑戰模式累積積分最高"
        stage_label_el2.textContent = "採計標準：正確率須達75%以上、WPM達 3 以上才會計分，累積 1 分以上即可上榜"
        col_header_metric1_el.textContent = "積分"
        col_header_metric2_el.textContent = ""
    } else if (metric === "page_views") {

        stage_label_el2.style.display = "block"

        stage_label_el.textContent = "玩家總榜｜瀏覽次數最多"
        stage_label_el2.textContent = "採計標準：不限測驗次數，累積這個玩家造成的所有頁面載入次數（含重新整理與換頁）"
        col_header_metric1_el.textContent = "瀏覽次數"
        col_header_metric2_el.textContent = ""
    } else if (metric === "total_chars_typed") {
        stage_label_el2.style.display = "block"

        stage_label_el.textContent = "玩家總榜｜累積鍵數最多"
        stage_label_el2.textContent = "採計標準：統計玩家在全站各模式累積輸入的總鍵數（每個中文字以 3 鍵計算，並合併注音按鍵數）"
        col_header_metric1_el.textContent = "累積鍵數"
        col_header_metric2_el.textContent = ""
    } else if (metric === "streak_longest") {

        stage_label_el2.style.display = "block"

        stage_label_el.textContent = "玩家總榜｜連續登入最長"
        stage_label_el2.textContent = "採計標準：取歷史最長連續登入天數(不會因斷簽而歸零)，每日登入須間隔 20~48 小時才算連續"
        col_header_metric1_el.textContent = "最長連續"
        col_header_metric2_el.textContent = "目前連續"
    } else if (metric === "streak_total_days") {

        stage_label_el2.style.display = "block"

        stage_label_el.textContent = "玩家總榜｜累積登入天數"
        stage_label_el2.textContent = "採計標準：需至少累積 1 天登入才會上榜，不看有沒有斷過，單純累積這個玩家總共登入過幾天"
        col_header_metric1_el.textContent = "登入天數"
        col_header_metric2_el.textContent = ""
    } else if (metric === "achievements_unlocked") {

        stage_label_el2.style.display = "block"

        stage_label_el.textContent = "玩家總榜｜解鎖成就數量最多"
        stage_label_el2.textContent = "採計標準：統計我的成就目前累積解鎖的成就等級（銅/銀/金/白金各算一等）"
        col_header_metric1_el.textContent = "解鎖成就"
        col_header_metric2_el.textContent = ""
    } else if (metric === "xp") {

        stage_label_el2.style.display = "block"

        stage_label_el.textContent = "玩家總榜｜等級最高"
        stage_label_el2.textContent = "採計標準：依累積經驗值（XP）換算等級排序，需至少累積 1 點 XP 才會上榜"
        col_header_metric1_el.textContent = "等級"
        col_header_metric2_el.textContent = "經驗值"
    } else {
        stage_label_el2.style.display = "block"

        stage_label_el.textContent = "玩家總榜｜在線時長最長"
        stage_label_el2.textContent = "採計標準：不限測驗次數，累積所有頁面期間的在線時間"
        col_header_metric1_el.textContent = "在線時長"
        col_header_metric2_el.textContent = ""
    }

    const url = new URL(window.location.href)
    url.searchParams.set("mode", "player")
    url.searchParams.set("metric", metric)
    url.searchParams.delete("stage")
    url.searchParams.delete("combo")
    history.replaceState(null, "", url)

    Load_Player_Leaderboard()
}

const ZTYPE_BUCKET_LABELS = {
    zhuyin_normal: "星際打字防線｜注音・標準（1x）",
    zhuyin_hard: "星際打字防線｜注音・挑戰（1.5x）",
    zhuyin_veryhard: "星際打字防線｜注音・困難（2x）",
    zhuyin_extreme: "星際打字防線｜注音・極限（3x）",
    text_normal: "星際打字防線｜文字・標準（1x）",
    text_hard: "星際打字防線｜文字・挑戰（1.5x）",
    text_veryhard: "星際打字防線｜文字・困難（2x）",
    text_extreme: "星際打字防線｜文字・極限（3x）"
}
let ztype_bucket = "zhuyin_normal"

function On_ZType_Select_Changed() {
    const modeSel = document.getElementById("ranking_ztype_mode_select")
    const diffSel = document.getElementById("ranking_ztype_diff_select")
    const modeVal = modeSel ? modeSel.value : "zhuyin"
    const diffVal = diffSel ? diffSel.value : "normal"
    Switch_ZType_Bucket(`${modeVal}_${diffVal}`)
}

function Render_ZType_Leaderboard(list) {
    list_body_el.innerHTML = ""
    loading_msg_el.classList.add("is_hidden")
    Hide_Self_Rank_Bar()

    if (!list || list.length === 0) {
        empty_msg_el.textContent = "目前還沒有人上榜，去星際打字防線搶下第一名吧！"
        empty_msg_el.classList.remove("is_hidden")
        return
    }
    empty_msg_el.classList.add("is_hidden")

    const myUid = (typeof firebase !== "undefined" && typeof firebase.auth === "function" && firebase.auth().currentUser)
        ? firebase.auth().currentUser.uid
        : null

    const ranks = Compute_Competition_Ranks(list, function (e) { return e.score })

    list.forEach(function (entry, index) {
        const rank = ranks[index]
        const row = document.createElement("div")
        row.className = "ranking_row"
        if (rank <= 3) row.classList.add(`rank_top_${rank}`)
        if (myUid && entry._uid === myUid) {
            row.classList.add("rank_is_self")
            Show_Self_Rank_Bar(rank, entry.name, `${entry.score.toLocaleString("zh-TW")} 分（WAVE ${String(entry.wave).padStart(2, "0")}）`)
        }

        const rank_display = medal_by_rank[rank] || rank
        const name_html = Get_Player_Name_Link_HTML(entry, Escape_Html(entry.name || "訪客"))
        const score_text = `${entry.score.toLocaleString("zh-TW")} 分`
        const sub_text = `WAVE ${String(entry.wave).padStart(2, "0")}・${entry.acc}%`

        row.innerHTML = `
            <div class="rank_col_rank">${rank_display}</div>
            <div class="rank_col_name">${name_html}</div>
            <div class="rank_col_wpm">${score_text}</div>
            <div class="rank_col_acc">${sub_text}</div>
        `
        list_body_el.appendChild(row)
    })
}

function Load_ZType_Leaderboard() {
    const req_seq = ++_ranking_load_seq
    list_body_el.innerHTML = ""
    empty_msg_el.classList.add("is_hidden")
    loading_msg_el.classList.remove("is_hidden")
    Hide_Self_Rank_Bar()

    if (typeof Get_ZType_Leaderboard !== "function") {
        loading_msg_el.classList.add("is_hidden")
        empty_msg_el.textContent = "目前無法讀取排行榜（Firebase 尚未設定）。"
        empty_msg_el.classList.remove("is_hidden")
        return
    }

    Get_ZType_Leaderboard(ztype_bucket, function (list) {
        if (req_seq !== _ranking_load_seq) return
        Render_ZType_Leaderboard(list)
    }, 50)
}

function Switch_ZType_Bucket(bucket) {
    if (!ZTYPE_BUCKET_LABELS[bucket]) bucket = "zhuyin_normal"
    ztype_bucket = bucket

    const parts = bucket.split("_")
    const modeSel = document.getElementById("ranking_ztype_mode_select")
    const diffSel = document.getElementById("ranking_ztype_diff_select")
    if (modeSel && parts[0]) modeSel.value = parts[0]
    if (diffSel && parts[1]) diffSel.value = parts[1]

    stage_label_el.textContent = ZTYPE_BUCKET_LABELS[bucket]
    stage_label_el2.style.display = "none"
    col_header_metric1_el.textContent = "分數"
    col_header_metric2_el.textContent = "波次 / 命中率"

    const url = new URL(window.location.href)
    url.searchParams.set("mode", "ztype")
    url.searchParams.set("bucket", bucket)
    url.searchParams.delete("stage")
    url.searchParams.delete("combo")
    url.searchParams.delete("metric")
    history.replaceState(null, "", url)

    Load_ZType_Leaderboard()
}

function Switch_Ranking_Mode(mode) {
    ranking_mode = mode

    stage_label_el2.style.display = "none"

    mode_tab_stage.classList.toggle("ranking_mode_tab_active", mode === "stage")
    mode_tab_challenge.classList.toggle("ranking_mode_tab_active", mode === "challenge")
    mode_tab_player.classList.toggle("ranking_mode_tab_active", mode === "player")
    if (mode_tab_ztype) mode_tab_ztype.classList.toggle("ranking_mode_tab_active", mode === "ztype")

    stage_selector_row.classList.toggle("is_hidden", mode !== "stage")
    challenge_selector_row.classList.toggle("is_hidden", mode !== "challenge")
    player_selector_row.classList.toggle("is_hidden", mode !== "player")
    if (ztype_selector_row) ztype_selector_row.classList.toggle("is_hidden", mode !== "ztype")
    if (device_tabs_el) {
        device_tabs_el.classList.toggle("is_hidden", mode === "player" || mode === "ztype")
    }

    if (mode === "stage") {

        col_header_metric1_el.textContent = "WPM"
        col_header_metric2_el.textContent = "正確率"

        const stage_id = stage_select.value || Find_First_Ranked_Stage_Id()
        if (stage_id) {
            Set_Selectors_To_Stage(stage_id)
            On_Stage_Select_Changed()
        }
    } else if (mode === "challenge") {
        col_header_metric1_el.textContent = "WPM"
        col_header_metric2_el.textContent = "正確率"
        On_Cg_Select_Changed()
    } else if (mode === "ztype") {
        Switch_ZType_Bucket(ztype_bucket)
    } else {

        Switch_Player_Metric(player_metric)
    }
}

function Load_Total_Page_Views() {
    const el = document.getElementById("ranking_total_views")
    if (!el) return

    if (typeof Get_Total_Page_Views !== "function") {
        el.textContent = "網站總瀏覽次數：無法載入（Firebase 尚未設定）"
        return
    }

    Get_Total_Page_Views(function (total) {

        el.textContent = (total === null)
            ? "網站總瀏覽次數：讀取失敗"
            : `網站總瀏覽次數：${total.toLocaleString("zh-TW")} 次`
    })
}

function Load_Site_Total_Typing_Stats() {
    const el = document.getElementById("ranking_total_chars")
    if (!el) return
    if (typeof Get_Site_Total_Typing_Stats !== "function") {
        el.textContent = ""
        return
    }
    Get_Site_Total_Typing_Stats(function (res) {
        if (!res) {
            el.textContent = "全站累積打字：讀取失敗"
            return
        }
        el.textContent = `全站累積打字：${res.total_keys.toLocaleString("zh-TW")} 鍵`
    })
}

function Go_Back_From_Ranking() {
    if (ranking_return_to) {
        window.location.href = ranking_return_to
        return
    }

    window.location.href = "TCTC2-0-main.html"
}

document.addEventListener("DOMContentLoaded", function () {

    Load_Total_Page_Views()
    Load_Site_Total_Typing_Stats()

    Populate_Difficulty_Select()
    Populate_Cg_Difficulty_Select()
    Populate_Cg_Stage_Select()
    Populate_Cg_Seconds_Select()

    const search_params = new URLSearchParams(window.location.search)
    const url_mode = search_params.get("mode")
    const url_stage_id = search_params.get("stage")
    const url_combo_id = search_params.get("combo")
    const url_metric = search_params.get("metric")
    const url_device = search_params.get("device")

    if (url_device === "mobile" || url_device === "desktop") {
        ranking_device = url_device
    } else if (typeof Is_Mobile_Leaderboard_Device === "function" && Is_Mobile_Leaderboard_Device()) {
        ranking_device = "mobile"
    } else {
        ranking_device = "desktop"
    }
    Update_Device_Tab_UI()

    if (url_mode === "ztype") {
        const url_bucket = search_params.get("bucket")
        ztype_bucket = ZTYPE_BUCKET_LABELS[url_bucket] ? url_bucket : "zhuyin_normal"
        Switch_Ranking_Mode("ztype")
        return
    }

    if (url_mode === "player") {
        const valid_metrics = ["avg_wpm", "online_seconds", "total_points", "page_views", "streak_longest", "streak_total_days", "achievements_unlocked", "xp", "total_chars_typed"]
        player_metric = valid_metrics.includes(url_metric) ? url_metric : "avg_wpm"
        Switch_Ranking_Mode("player")
        return
    }

    if (url_mode === "challenge" || url_combo_id) {
        const combo = Parse_Combo_Id(url_combo_id) || { difficulty: "easy", stage: "article", seconds: 30 }
        Set_Cg_Selectors_To_Combo(combo)
        Switch_Ranking_Mode("challenge")
        return
    }

    let initial_stage_id = (url_stage_id && Find_Stage_Location(url_stage_id) && Counts_For_Leaderboard(Find_Stage_Location(url_stage_id).stage))
        ? url_stage_id
        : (ranking_device === "mobile"
            ? (Find_First_Ranked_Stage_In_Difficulty("medium") || Find_First_Ranked_Stage_Id())
            : Find_First_Ranked_Stage_Id())

    if (!initial_stage_id) {
        stage_label_el.textContent = "找不到任何關卡資料"
        loading_msg_el.classList.add("is_hidden")
        return
    }

    Set_Selectors_To_Stage(initial_stage_id)
    Switch_Ranking_Mode("stage")
})