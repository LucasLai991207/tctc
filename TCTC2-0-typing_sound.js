/* ============================================================
   TCTC 打字音效 - 共用模組
   ============================================================
   使用方式：
   1. 在需要打字音效的頁面（目前是 game.html / TCTC2-0-challenge.js
      所在的 TCTC2-0-challenge.html），載入這個檔案：

        <script src="TCTC2-0-typing_sound.js"></script>

   2. 頁面初始化時呼叫一次 Init_Typing_Sound()（負責建立 AudioContext、
      預先讀取並解碼所有音效檔）。

   3. 在判斷「打對」的地方呼叫對應的 Play_*_Sound()：
        - Play_Correct_Sound()  一般打對字：兩種音效隨機混音
        - Play_Space_Sound()    打對「空白鍵」那一下
        - Play_Enter_Sound()    打對「Enter」那一下
        - Play_Complete_Sound() 過關（acc >= 90）時播放一次
        - Play_Wrong_Sound()    打錯時呼叫（音檔 make_mistake.mp3，內建節流，
                                 見下方 Play_Wrong_Sound 的說明）
        - Play_Tick_Sound()     倒數最後幾秒的「嗶」聲，最後 3 秒每秒呼叫一次
                                 【新增】這個不是讀音檔，是用 Web Audio 的
                                 OscillatorNode 現場合成一個短促的嗶聲，
                                 不需要另外準備音檔

   4. Set_Typing_Sound_Enabled(true/false)：切換是否要播放音效，
      這個開關會自己存進 localStorage（純本機設定，不同步雲端），
      下次進頁面會自動讀回上次的設定。

   音效檔要跟這個頁面放在同一個資料夾（相對路徑），檔名如下：
        TCTC3-0-keyboard-short-click.mp3
        TCTC3-0-keyboard-short-click2.mp3
        TCTC3-0-keyboard-space.mp3
        TCTC3-0-keyboard-enter.mp3
        TCTC3-0-complete.mp3
        make_mistake.mp3   【新增】打錯字音效，Play_Wrong_Sound() 用
*/

const TYPING_SOUND_ENABLED_KEY = "tctc2.0-typing_sound_enabled"
const TYPING_SOUND_STYLE_KEY = "tctc2.0-typing_sound_style"
const TYPING_SOUND_VOLUME_KEY = "tctc2.0-typing_sound_volume"

// 音效檔清單：key 是內部代號，value 是檔案路徑（相對於 HTML 所在資料夾）
const SOUND_FILES = {
    click1:   "TCTC3-0-keyboard-short-click.mp3",
    click2:   "TCTC3-0-keyboard-short-click2.mp3",
    space:    "TCTC3-0-keyboard-space.mp3",
    enter:    "TCTC3-0-keyboard-enter.mp3",
    complete: "TCTC3-0-complete.mp3",
    wrong:    "make_mistake.mp3"   // 【新增】打錯字音效
}

let typing_sound_ctx = null          // AudioContext 只需要建立一次，整頁共用
let typing_sound_master_gain = null  // 主音量控制節點（0.0 ~ 1.0）
let typing_sound_buffers = {}        // 解碼完成的 AudioBuffer，key 對應 SOUND_FILES 的 key
let typing_sound_enabled = true      // 是否播放音效（從 localStorage 讀回上次設定）
let typing_sound_init_started = false // 避免同一頁不小心呼叫兩次 Init_Typing_Sound() 重複載入

function Get_Typing_Sound_Volume(){
    const raw = localStorage.getItem(TYPING_SOUND_VOLUME_KEY)
    if(raw === null) return 80
    const parsed = Number(raw)
    if(Number.isNaN(parsed)) return 80
    return Math.max(0, Math.min(100, Math.round(parsed)))
}

function Set_Typing_Sound_Volume(vol){
    const safe = Math.max(0, Math.min(100, Math.round(Number(vol))))
    const finalVol = Number.isNaN(safe) ? 80 : safe
    localStorage.setItem(TYPING_SOUND_VOLUME_KEY, String(finalVol))
    if(typing_sound_master_gain && typing_sound_ctx){
        typing_sound_master_gain.gain.setValueAtTime(finalVol / 100, typing_sound_ctx.currentTime)
    }
    return finalVol
}

function _Get_Sound_Output_Node(){
    if(!typing_sound_ctx) return null
    if(!typing_sound_master_gain){
        typing_sound_master_gain = typing_sound_ctx.createGain()
        typing_sound_master_gain.gain.value = Get_Typing_Sound_Volume() / 100
        typing_sound_master_gain.connect(typing_sound_ctx.destination)
    }
    return typing_sound_master_gain
}

// ===== 初始化：建立 AudioContext + 讀取上次的開關設定 + 非同步載入所有音效檔 =====
// 【重要】瀏覽器的自動播放政策：AudioContext 建立時常常是「suspended」狀態，
// 一定要等到玩家真的有一次操作（例如打字的第一個 keydown）之後才能真正發出聲音，
// 所以 Play_*_Sound() 裡面都會順手呼叫 typing_sound_ctx.resume()，
// 不需要另外在頁面上放一個「請按任意鍵開啟音效」的提示。
// 動態掃描解碼後的 PCM 波形，自動裁掉開頭空白與尾端環境風聲／底噪，並加上 20ms 平滑淡出，
// 確保絕不會把真正的敲擊聲裁掉，同時消除延遲與尾端雜音。
function _Trim_Key_Buffer(audioBuffer, maxTailSec){
    if(!typing_sound_ctx || !audioBuffer) return audioBuffer
    const sr = audioBuffer.sampleRate
    const numCh = audioBuffer.numberOfChannels
    const ch0 = audioBuffer.getChannelData(0)
    const len = ch0.length

    let peak = 0
    for(let i = 0; i < len; i++){
        const v = Math.abs(ch0[i])
        if(v > peak) peak = v
    }
    if(peak < 0.005) return audioBuffer

    const startThresh = peak * 0.06
    const endThresh = peak * 0.04
    let startIdx = 0
    for(let i = 0; i < len; i++){
        if(Math.abs(ch0[i]) >= startThresh){
            startIdx = Math.max(0, i - Math.floor(sr * 0.003))
            break
        }
    }

    let lastActive = len - 1
    for(let i = len - 1; i >= startIdx; i--){
        if(Math.abs(ch0[i]) >= endThresh){
            lastActive = i
            break
        }
    }

    const padTail = Math.floor(sr * 0.035)
    const maxLen = Math.floor(sr * (maxTailSec || 0.30))
    const endIdx = Math.min(len, Math.min(startIdx + maxLen, lastActive + padTail))
    const outLen = Math.max(Math.floor(sr * 0.04), endIdx - startIdx)
    if(outLen >= len) return audioBuffer

    const trimmed = typing_sound_ctx.createBuffer(numCh, outLen, sr)
    const fadeSamples = Math.min(Math.floor(sr * 0.022), Math.floor(outLen * 0.3))
    for(let c = 0; c < numCh; c++){
        const src = audioBuffer.getChannelData(c)
        const dst = trimmed.getChannelData(c)
        for(let i = 0; i < outLen; i++){
            let sample = src[startIdx + i] || 0
            if(i >= outLen - fadeSamples){
                const t = (outLen - i) / fadeSamples
                sample *= t * t
            }
            dst[i] = sample
        }
    }
    return trimmed
}

function Init_Typing_Sound(){
    if(typing_sound_init_started) return
    typing_sound_init_started = true

    const saved = localStorage.getItem(TYPING_SOUND_ENABLED_KEY)
    typing_sound_enabled = (saved === null) ? true : (saved === "true")

    const AudioContextClass = window.AudioContext || window.webkitAudioContext
    if(!AudioContextClass){
        console.log("[typing_sound] 這個瀏覽器不支援 Web Audio API，打字音效功能停用")
        return
    }
    typing_sound_ctx = new AudioContextClass()
    _Get_Sound_Output_Node()

    const trimLimits = { click1: 0.24, click2: 0.24, space: 0.34, enter: 0.36 }
    Object.keys(SOUND_FILES).forEach(function(key){
        fetch(SOUND_FILES[key])
            .then(function(res){ return res.arrayBuffer() })
            .then(function(arrayBuffer){ return typing_sound_ctx.decodeAudioData(arrayBuffer) })
            .then(function(audioBuffer){
                typing_sound_buffers[key] = trimLimits[key]
                    ? _Trim_Key_Buffer(audioBuffer, trimLimits[key])
                    : audioBuffer
            })
            .catch(function(error){
                console.log(`[typing_sound] 音效載入失敗：${SOUND_FILES[key]}`, error)
            })
    })
}

// ===== 開關音效：切換就立刻存進 localStorage，純本機設定，不用等任何雲端資料回來 =====
function Set_Typing_Sound_Enabled(enabled){
    typing_sound_enabled = !!enabled
    localStorage.setItem(TYPING_SOUND_ENABLED_KEY, typing_sound_enabled ? "true" : "false")
}

// 給 profile 頁面讀取目前的開關狀態，用來初始化 checkbox 的勾選狀態
function Get_Typing_Sound_Enabled(){
    const saved = localStorage.getItem(TYPING_SOUND_ENABLED_KEY)
    return (saved === null) ? true : (saved === "true")
}

// ===== 實際播放：所有 Play_*_Sound() 共用這個底層函式 =====
// 每次都用 createBufferSource() 建立一個新的播放節點——AudioBufferSourceNode
// 是「用過即丟」的一次性節點，沒辦法重複播放，玩家連續打字（同一個音效很短時間內被
// 呼叫很多次）才能疊在一起播放，不會互相打斷、也不會有「上一個還沒播完就被切掉」的問題。
// 4 款差異鮮明的鍵盤音效風格：各自搭配專屬頻段濾波與物理共鳴層，一聽就能分辨
const TYPING_SOUND_STYLE_PROFILES = {
    classic: {
        label: "標準機械鍵",
        spaceRate: 1.00,
        enterRate: 1.00,
        backspaceRate: 1.18,
        gainScale: 1.0,
        accent: null,
        clicks: [
            { bufferKey: "click1", rate: 0.94, shelfDb: -1.5, gain: 0.82, synthFreq: 390 },
            { bufferKey: "click1", rate: 1.00, shelfDb:  0.0, gain: 0.80, synthFreq: 450 },
            { bufferKey: "click1", rate: 1.08, shelfDb:  1.8, gain: 0.76, synthFreq: 515 },
            { bufferKey: "click2", rate: 0.95, shelfDb: -1.2, gain: 0.82, synthFreq: 410 },
            { bufferKey: "click2", rate: 1.03, shelfDb:  0.5, gain: 0.78, synthFreq: 480 },
            { bufferKey: "click2", rate: 1.12, shelfDb:  2.0, gain: 0.74, synthFreq: 550 }
        ]
    },
    thock: {
        label: "麻將厚實音",
        spaceRate: 0.74,
        enterRate: 0.78,
        backspaceRate: 0.86,
        lowpassFreq: 1650,
        peakFreq: 210,
        peakDb: 5.5,
        gainScale: 1.05,
        accent: "thock",
        clicks: [
            { bufferKey: "click2", rate: 0.74, shelfDb: -4.0, gain: 0.84, synthFreq: 210 },
            { bufferKey: "click2", rate: 0.77, shelfDb: -3.5, gain: 0.82, synthFreq: 230 },
            { bufferKey: "click2", rate: 0.81, shelfDb: -3.0, gain: 0.80, synthFreq: 250 },
            { bufferKey: "click1", rate: 0.75, shelfDb: -4.0, gain: 0.84, synthFreq: 220 },
            { bufferKey: "click1", rate: 0.79, shelfDb: -3.2, gain: 0.82, synthFreq: 240 },
            { bufferKey: "click1", rate: 0.83, shelfDb: -2.8, gain: 0.80, synthFreq: 260 }
        ]
    },
    clicky: {
        label: "清脆青軸",
        spaceRate: 1.16,
        enterRate: 1.20,
        backspaceRate: 1.32,
        peakFreq: 4600,
        peakDb: 5.0,
        gainScale: 0.92,
        accent: "clicky",
        clicks: [
            { bufferKey: "click1", rate: 1.16, shelfDb: 3.5, gain: 0.76, synthFreq: 620 },
            { bufferKey: "click1", rate: 1.22, shelfDb: 4.0, gain: 0.74, synthFreq: 680 },
            { bufferKey: "click1", rate: 1.28, shelfDb: 4.5, gain: 0.72, synthFreq: 740 },
            { bufferKey: "click2", rate: 1.18, shelfDb: 3.5, gain: 0.76, synthFreq: 650 },
            { bufferKey: "click2", rate: 1.24, shelfDb: 4.0, gain: 0.74, synthFreq: 710 },
            { bufferKey: "click2", rate: 1.30, shelfDb: 4.5, gain: 0.72, synthFreq: 770 }
        ]
    },
    soft: {
        label: "靜音薄膜",
        spaceRate: 0.88,
        enterRate: 0.90,
        backspaceRate: 1.02,
        lowpassFreq: 1150,
        gainScale: 0.42,
        accent: null,
        clicks: [
            { bufferKey: "click2", rate: 0.88, shelfDb: -6.0, gain: 0.74, synthFreq: 280 },
            { bufferKey: "click2", rate: 0.93, shelfDb: -6.0, gain: 0.72, synthFreq: 310 },
            { bufferKey: "click2", rate: 0.98, shelfDb: -5.5, gain: 0.70, synthFreq: 340 },
            { bufferKey: "click1", rate: 0.89, shelfDb: -6.0, gain: 0.74, synthFreq: 295 },
            { bufferKey: "click1", rate: 0.94, shelfDb: -5.5, gain: 0.72, synthFreq: 325 },
            { bufferKey: "click1", rate: 1.00, shelfDb: -5.5, gain: 0.70, synthFreq: 355 }
        ]
    }
}

// 疊加極短促乾淨的軸體共鳴層（麻將木質低頻咚聲 / 青軸金屬彈片清脆咔噠聲）
function _Play_Style_Accent(accentType, keyKind){
    if(!typing_sound_ctx || !typing_sound_enabled || !accentType) return
    const now = typing_sound_ctx.currentTime
    const osc = typing_sound_ctx.createOscillator()
    const gain = typing_sound_ctx.createGain()
    const jitter = 0.95 + Math.random() * 0.1

    if(accentType === "thock"){
        const base = keyKind === "space" ? 130 : (keyKind === "enter" ? 150 : 180)
        osc.type = "sine"
        osc.frequency.setValueAtTime(base * jitter, now)
        osc.frequency.exponentialRampToValueAtTime(Math.max(65, base * 0.48), now + 0.042)
        gain.gain.setValueAtTime(0.001, now)
        gain.gain.exponentialRampToValueAtTime(0.22, now + 0.004)
        gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.048)
        osc.connect(gain)
        gain.connect(_Get_Sound_Output_Node())
        osc.start(now)
        osc.stop(now + 0.052)
    } else if(accentType === "clicky"){
        const base = keyKind === "space" ? 2900 : (keyKind === "enter" ? 3300 : 4100)
        osc.type = "triangle"
        osc.frequency.setValueAtTime(base * jitter, now)
        osc.frequency.exponentialRampToValueAtTime(base * 0.55, now + 0.011)
        gain.gain.setValueAtTime(0.001, now)
        gain.gain.exponentialRampToValueAtTime(0.11, now + 0.002)
        gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.014)
        osc.connect(gain)
        gain.connect(_Get_Sound_Output_Node())
        osc.start(now)
        osc.stop(now + 0.016)
    }
}

let _last_click_profile_idx = -1
let _preview_timers = []

function Get_Typing_Sound_Style(){
    const saved = localStorage.getItem(TYPING_SOUND_STYLE_KEY)
    return (saved && TYPING_SOUND_STYLE_PROFILES[saved]) ? saved : "classic"
}

function Set_Typing_Sound_Style(style){
    const safe = TYPING_SOUND_STYLE_PROFILES[style] ? style : "classic"
    localStorage.setItem(TYPING_SOUND_STYLE_KEY, safe)
    _last_click_profile_idx = -1
    return safe
}

// 試聽完整四種按鍵（一般鍵 × 3 → 空白鍵 → Backspace → Enter）
function Preview_Typing_Sound_Style(style){
    if(style) Set_Typing_Sound_Style(style)
    if(!typing_sound_init_started) Init_Typing_Sound()

    _preview_timers.forEach(function(t){ clearTimeout(t) })
    _preview_timers = []

    const prevEnabled = typing_sound_enabled
    typing_sound_enabled = true

    const seq = [
        { delay: 0,   fn: Play_Correct_Sound },
        { delay: 110, fn: Play_Correct_Sound },
        { delay: 220, fn: Play_Correct_Sound },
        { delay: 360, fn: Play_Space_Sound },
        { delay: 520, fn: Play_Backspace_Sound },
        { delay: 680, fn: Play_Enter_Sound }
    ]
    seq.forEach(function(step, idx){
        _preview_timers.push(setTimeout(function(){
            step.fn()
            if(idx === seq.length - 1){
                typing_sound_enabled = prevEnabled
            }
        }, step.delay))
    })
}

function _Pick_Click_Profile(){
    const styleKey = Get_Typing_Sound_Style()
    const styleCfg = TYPING_SOUND_STYLE_PROFILES[styleKey] || TYPING_SOUND_STYLE_PROFILES.classic
    const list = styleCfg.clicks
    let idx = Math.floor(Math.random() * list.length)
    if(idx === _last_click_profile_idx){
        idx = (idx + 1 + Math.floor(Math.random() * (list.length - 1))) % list.length
    }
    _last_click_profile_idx = idx
    return { item: list[idx], styleCfg: styleCfg }
}

// ===== 內建合成鍵軸點擊備援 =====
function _Play_Synth_Click(key, profile){
    if(!typing_sound_ctx || !typing_sound_enabled) return
    const now = typing_sound_ctx.currentTime
    const osc = typing_sound_ctx.createOscillator()
    const gain = typing_sound_ctx.createGain()

    if(key === "wrong"){
        osc.type = "triangle"
        osc.frequency.setValueAtTime(190, now)
        osc.frequency.exponentialRampToValueAtTime(110, now + 0.08)
        gain.gain.setValueAtTime(0.001, now)
        gain.gain.exponentialRampToValueAtTime(0.15, now + 0.008)
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09)
        osc.connect(gain)
        gain.connect(_Get_Sound_Output_Node())
        osc.start(now)
        osc.stop(now + 0.095)
        return
    }

    const baseFreq = profile
        ? profile.synthFreq
        : ((key === "space") ? 185 : (key === "enter") ? 240 : (key === "backspace" ? 290 : (key === "click2" ? 420 : 480)))
    const freq = baseFreq * (0.97 + Math.random() * 0.06)

    osc.type = "triangle"
    osc.frequency.setValueAtTime(freq, now)
    osc.frequency.exponentialRampToValueAtTime(Math.max(95, freq * 0.42), now + 0.024)

    gain.gain.setValueAtTime(0.001, now)
    gain.gain.exponentialRampToValueAtTime(0.13, now + 0.003)
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.028)

    osc.connect(gain)
    gain.connect(_Get_Sound_Output_Node())
    osc.start(now)
    osc.stop(now + 0.032)
}

function _Play_Buffer(key, opts){
    if(!typing_sound_enabled) return
    if(!typing_sound_ctx) return

    const buffer = typing_sound_buffers[key]
    const playNow = function(){
        if(buffer){
            const now = typing_sound_ctx.currentTime
            const source = typing_sound_ctx.createBufferSource()
            source.buffer = buffer

            const rate = opts && typeof opts.rate === "number" ? opts.rate : 1.0
            const jitter = opts && opts.jitter ? (1 + (Math.random() - 0.5) * opts.jitter) : 1.0
            source.playbackRate.value = Math.max(0.75, Math.min(1.4, rate * jitter))

            let tailNode = source

            if(opts && opts.highpass){
                const hp = typing_sound_ctx.createBiquadFilter()
                hp.type = "highpass"
                hp.frequency.value = 110
                tailNode.connect(hp)
                tailNode = hp
            }

            if(opts && typeof opts.lowpassFreq === "number"){
                const lp = typing_sound_ctx.createBiquadFilter()
                lp.type = "lowpass"
                lp.frequency.value = opts.lowpassFreq
                tailNode.connect(lp)
                tailNode = lp
            }

            if(opts && typeof opts.peakFreq === "number" && typeof opts.peakDb === "number"){
                const peak = typing_sound_ctx.createBiquadFilter()
                peak.type = "peaking"
                peak.frequency.value = opts.peakFreq
                peak.Q.value = 1.2
                peak.gain.value = opts.peakDb
                tailNode.connect(peak)
                tailNode = peak
            }

            if(opts && typeof opts.shelfDb === "number" && opts.shelfDb !== 0){
                const shelf = typing_sound_ctx.createBiquadFilter()
                shelf.type = "highshelf"
                shelf.frequency.value = 3400
                shelf.gain.value = opts.shelfDb
                tailNode.connect(shelf)
                tailNode = shelf
            }

            const gainNode = typing_sound_ctx.createGain()
            const baseGain = Math.min(0.86, opts && typeof opts.gain === "number" ? opts.gain : 0.80)
            gainNode.gain.value = baseGain

            tailNode.connect(gainNode)
            gainNode.connect(_Get_Sound_Output_Node())
            source.start(now)
            if(opts && opts.accent) _Play_Style_Accent(opts.accent, opts.keyKind || "normal")
        } else if(key !== "complete"){
            _Play_Synth_Click(opts && opts.synthKey ? opts.synthKey : key, opts && opts.profile ? opts.profile : null)
            if(opts && opts.accent) _Play_Style_Accent(opts.accent, opts.keyKind || "normal")
        }
    }

    if(typing_sound_ctx.state === "suspended"){
        typing_sound_ctx.resume().then(playNow).catch(function(){})
        return
    }

    playNow()
}

// ===== 1. 一般按鍵（6 組隨機變體） =====
function Play_Correct_Sound(){
    const picked = _Pick_Click_Profile()
    const p = picked.item
    const cfg = picked.styleCfg
    _Play_Buffer(p.bufferKey, {
        rate: p.rate,
        jitter: 0.03,
        shelfDb: p.shelfDb,
        lowpassFreq: cfg.lowpassFreq,
        peakFreq: cfg.peakFreq,
        peakDb: cfg.peakDb,
        gain: p.gain * (cfg.gainScale || 1),
        highpass: true,
        accent: cfg.accent,
        keyKind: "normal",
        profile: p
    })
}

// ===== 2. 空白鍵（寬厚低沉） =====
function Play_Space_Sound(){
    const cfg = TYPING_SOUND_STYLE_PROFILES[Get_Typing_Sound_Style()] || TYPING_SOUND_STYLE_PROFILES.classic
    _Play_Buffer("space", {
        rate: cfg.spaceRate || 1.0,
        jitter: 0.03,
        lowpassFreq: cfg.lowpassFreq,
        peakFreq: cfg.peakFreq,
        peakDb: cfg.peakDb,
        gain: 0.82 * (cfg.gainScale || 1),
        highpass: true,
        accent: cfg.accent,
        keyKind: "space",
        synthKey: "space"
    })
}

// ===== 3. Enter 鍵（清脆回車） =====
function Play_Enter_Sound(){
    const cfg = TYPING_SOUND_STYLE_PROFILES[Get_Typing_Sound_Style()] || TYPING_SOUND_STYLE_PROFILES.classic
    _Play_Buffer("enter", {
        rate: cfg.enterRate || 1.0,
        jitter: 0.03,
        lowpassFreq: cfg.lowpassFreq,
        peakFreq: cfg.peakFreq,
        peakDb: cfg.peakDb,
        gain: 0.82 * (cfg.gainScale || 1),
        highpass: true,
        accent: cfg.accent,
        keyKind: "enter",
        synthKey: "enter"
    })
}

// ===== 4. Backspace 鍵（獨立俐落退格聲，與 Enter / 空白鍵區分） =====
function Play_Backspace_Sound(){
    const cfg = TYPING_SOUND_STYLE_PROFILES[Get_Typing_Sound_Style()] || TYPING_SOUND_STYLE_PROFILES.classic
    _Play_Buffer("space", {
        rate: cfg.backspaceRate || 1.18,
        jitter: 0.03,
        lowpassFreq: cfg.lowpassFreq,
        shelfDb: 1.5,
        gain: 0.74 * (cfg.gainScale || 1),
        highpass: true,
        accent: cfg.accent,
        keyKind: "backspace",
        synthKey: "backspace"
    })
}

// 過關時播放（acc >= 90 才呼叫，門檻判斷交給呼叫端）
function Play_Complete_Sound(){
    _Play_Buffer("complete")
}

// 打錯時呼叫，播放 make_mistake.mp3
//
// ===== 【新增】節流（throttle）=====
// 玩家「卡住」狂按同一個錯誤格子時，Play_Wrong_Sound() 可能在極短時間內被連續
// 呼叫非常多次（例如中級的 stuck_mistake_counted 邏輯：卡住格只計一次錯誤次數，
// 但玩家每按一下都還是會呼叫 Play_Wrong_Sound()），這麼短的間隔內同一個音效疊
// 好幾層播放，聽起來會變成一片刺耳的雜音。
// 這裡用一個「最小播放間隔」把它擋掉：距離上次真的播放不到 WRONG_SOUND_MIN_INTERVAL_MS
// 的呼叫直接略過，玩家狂按時聽起來像穩定的「答、答、答」，而不是疊在一起的噪音。
let last_wrong_sound_time = 0
const WRONG_SOUND_MIN_INTERVAL_MS = 150
function Play_Wrong_Sound(){
    const now = Date.now()
    if(now - last_wrong_sound_time < WRONG_SOUND_MIN_INTERVAL_MS) return
    last_wrong_sound_time = now
    _Play_Buffer("wrong")
}

// ===== 【新增】倒數計時最後幾秒的提示音 =====
// 不讀音檔，直接用 Web Audio 的 OscillatorNode 現場合成一個短促的「嗶」聲：
// 好處是不用額外準備/載入音檔、檔案大小是 0、也不會有 fetch 失敗的問題。
// 呼叫端（game.html 的 Update_Timer_Display / challenge.js 的 cg_start_timer）
// 負責判斷「現在是不是該嗶的那一秒」，這裡只單純負責「發出一聲嗶」，
// 不管節流或是不是最後 3 秒——呼叫端每個倒數秒數只會呼叫一次，不需要再額外節流。
function Play_Tick_Sound(){
    if(!typing_sound_enabled) return
    if(!typing_sound_ctx) return   // 還沒 Init_Typing_Sound()，或瀏覽器不支援

    if(typing_sound_ctx.state === "suspended"){
        typing_sound_ctx.resume().catch(function(){})
    }

    const now = typing_sound_ctx.currentTime
    const osc = typing_sound_ctx.createOscillator()
    const gain = typing_sound_ctx.createGain()

    osc.type = "sine"
    osc.frequency.value = 880   // A5，清脆但不刺耳

    // 用 exponentialRamp 做一個很短的「淡入淡出」（不能從 0 開始，exponentialRamp
    // 不接受 0，所以起始值給一個極小的正數 0.0001），避免音量瞬間跳變產生「喀」的爆音。
    gain.gain.setValueAtTime(0.0001, now)
    gain.gain.exponentialRampToValueAtTime(0.25, now + 0.01)
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.12)

    osc.connect(gain)
    gain.connect(_Get_Sound_Output_Node())

    osc.start(now)
    osc.stop(now + 0.13)
}