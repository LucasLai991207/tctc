// TCTC2-0-xp_data.js — XP / 等級系統設定檔
// 給 firebase.js（寫入 XP）跟 xp_display.js（顯示等級）共用，需先載入

const XP_CONFIG = {
    actions: {
        stage_clear: 8,
        stage_first_clear: 35,
        chars_per_xp: 20,
        challenge_base_by_seconds: {
            30: 6,
            60: 12,
            180: 32,
            300: 50,
            600: 95
        },
        challenge_difficulty_multiplier: {
            easy: 1.0,
            medium: 1.25,
            hard: 1.5,
            extreme: 1.8
        },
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
        achievement_tier: {
            bronze: 60,
            silver: 180,
            gold: 450,
            platinum: 1200,
            secret: 350
        },
        daily_login: 20,
        daily_login_cycle: [20, 25, 30, 35, 40, 45, 80],
        daily_login_milestone_30: 200
    },

    // 分級固定門檻（Lv.1 ~ Lv.100，總需求 299,200 XP）：前期順暢入門，後期拉開等級榜鑑別度
    level_tiers: [
        { from: 1,  to: 10,  xp_per_level: 120 },
        { from: 11, to: 20,  xp_per_level: 300 },
        { from: 21, to: 30,  xp_per_level: 600 },
        { from: 31, to: 40,  xp_per_level: 1000 },
        { from: 41, to: 50,  xp_per_level: 1500 },
        { from: 51, to: 60,  xp_per_level: 2200 },
        { from: 61, to: 70,  xp_per_level: 3200 },
        { from: 71, to: 80,  xp_per_level: 4500 },
        { from: 81, to: 90,  xp_per_level: 6500 },
        { from: 91, to: 100, xp_per_level: 10000 }
    ],

    max_level: 100
}

let _XP_LEVEL_COST_TABLE = null
let _XP_CUMULATIVE_TABLE = null

function XP_Build_Level_Tables(){
    if(_XP_LEVEL_COST_TABLE && _XP_CUMULATIVE_TABLE) return

    const costTable = []
    for(let level = 1; level <= XP_CONFIG.max_level; level++){
        const tier = XP_CONFIG.level_tiers.find(function(t){
            return level >= t.from && level <= t.to
        })
        costTable[level] = tier
            ? tier.xp_per_level
            : XP_CONFIG.level_tiers[XP_CONFIG.level_tiers.length - 1].xp_per_level
    }

    const cumulativeTable = [0]
    for(let level = 1; level <= XP_CONFIG.max_level; level++){
        cumulativeTable[level] = cumulativeTable[level - 1] + costTable[level]
    }

    _XP_LEVEL_COST_TABLE = costTable
    _XP_CUMULATIVE_TABLE = cumulativeTable
}

function XP_Get_Level(xp){
    XP_Build_Level_Tables()
    const value = (typeof xp === "number" && !isNaN(xp)) ? xp : 0

    let level = 0
    for(let i = 1; i <= XP_CONFIG.max_level; i++){
        if(value >= _XP_CUMULATIVE_TABLE[i]) level = i
        else break
    }
    return level
}

function XP_Get_Level_Progress(xp){
    XP_Build_Level_Tables()
    const value = (typeof xp === "number" && !isNaN(xp)) ? xp : 0
    const level = XP_Get_Level(value)

    if(level >= XP_CONFIG.max_level){
        const needed = _XP_LEVEL_COST_TABLE[XP_CONFIG.max_level]
        return { level: level, current: needed, needed: needed, percent: 100 }
    }

    const needed = _XP_LEVEL_COST_TABLE[level + 1]
    const current = value - _XP_CUMULATIVE_TABLE[level]
    const percent = needed > 0 ? Math.round((current / needed) * 100) : 0
    return { level: level, current: current, needed: needed, percent: percent }
}

// 計算挑戰模式單場基礎 XP（供挑戰大廳預覽使用，品質係數以 1.0 計）
function XP_Get_Challenge_Base_XP(seconds, difficulty){
    const a = XP_CONFIG.actions
    const base = (a.challenge_base_by_seconds && a.challenge_base_by_seconds[seconds]) || 0
    const mult = (a.challenge_difficulty_multiplier && a.challenge_difficulty_multiplier[difficulty]) || 1
    return Math.round(base * mult)
}

// 計算挑戰模式實際結算 XP（含防掛機門檻與正確率／速度品質加成）
function XP_Calculate_Challenge_XP(seconds, difficulty, wpm, acc, correctChars){
    const a = XP_CONFIG.actions
    const minChars = Math.max(4, Math.round((seconds / 60) * a.challenge_min_chars_per_minute))
    if(acc < a.challenge_min_acc || wpm < a.challenge_min_wpm || correctChars < minChars){
        return { xp: 0, qualified: false, minChars: minChars }
    }
    const base = (a.challenge_base_by_seconds && a.challenge_base_by_seconds[seconds]) || 0
    const mult = (a.challenge_difficulty_multiplier && a.challenge_difficulty_multiplier[difficulty]) || 1
    let quality = 1.0
    if(acc >= a.challenge_acc_bonus_threshold) quality += a.challenge_acc_bonus
    if(wpm >= a.challenge_wpm_bonus_threshold) quality += a.challenge_wpm_bonus
    return {
        xp: Math.round(base * mult * quality),
        qualified: true,
        minChars: minChars
    }
}

// 計算連續登入階梯式每日 XP（1~6 天遞增 20~45，每滿 7 天 +80，每滿 30 天 +200）
function XP_Get_Daily_Login_Reward(streakDays){
    const d = Math.max(1, Math.floor(Number(streakDays) || 1))
    const a = XP_CONFIG.actions
    if(d % 30 === 0){
        return { xp: a.daily_login_milestone_30 || 200, isMilestone: true, label: `連續 ${d} 天里程碑` }
    }
    const cycle = Array.isArray(a.daily_login_cycle) && a.daily_login_cycle.length === 7
        ? a.daily_login_cycle
        : [20, 25, 30, 35, 40, 45, 80]
    const dayInCycle = ((d - 1) % 7)
    const isWeekMilestone = dayInCycle === 6
    return {
        xp: cycle[dayInCycle],
        isMilestone: isWeekMilestone,
        label: isWeekMilestone ? `連續 ${d} 天週里程碑` : `連續第 ${d} 天`
    }
}

// 計算多人對戰結算 XP（完賽基礎 + 勝場加成，區分真人與 Bot）
function XP_Calculate_Battle_XP(correctChars, didWin, isBotMatch){
    const a = XP_CONFIG.actions
    if((Number(correctChars) || 0) < a.battle_min_chars) return 0
    let xp = a.battle_complete
    if(didWin){
        xp += isBotMatch ? a.battle_win_bot_bonus : a.battle_win_human_bonus
    }
    return xp
}

// ===== 等級稱號系統（Lv.0 ~ Lv.100，對應 10 階難度分層） =====
const XP_LEVEL_TITLES = [
    { min: 0,   max: 0,   title: "新手學徒" },
    { min: 1,   max: 10,  title: "注音見習生" },
    { min: 11,  max: 20,  title: "鍵盤探索者" },
    { min: 21,  max: 30,  title: "流暢打字員" },
    { min: 31,  max: 40,  title: "疾風輸入手" },
    { min: 41,  max: 50,  title: "行雲流水手" },
    { min: 51,  max: 60,  title: "精準速記師" },
    { min: 61,  max: 70,  title: "鍵盤藝術家" },
    { min: 71,  max: 80,  title: "無影神射手" },
    { min: 81,  max: 90,  title: "字海宗師" },
    { min: 91,  max: 99,  title: "中文打字傳奇" },
    { min: 100, max: 100, title: "文字之神" }
]

function XP_Get_Level_Title(level){
    const lv = Math.max(0, Math.min(XP_CONFIG.max_level, Math.floor(Number(level) || 0)))
    const found = XP_LEVEL_TITLES.find(function(item){
        return lv >= item.min && lv <= item.max
    })
    return found ? found.title : XP_LEVEL_TITLES[0].title
}

function XP_Get_Next_Title_Info(level){
    const lv = Math.max(0, Math.min(XP_CONFIG.max_level, Math.floor(Number(level) || 0)))
    const next = XP_LEVEL_TITLES.find(function(item){
        return item.min > lv
    })
    if(!next) return null
    return {
        title: next.title,
        unlockLevel: next.min,
        levelsRemaining: next.min - lv
    }
}