/* ============================================================
   TCTC 成績分享卡片 - 現代極簡紙墨 4:5 社群版 (TCTC2-0-share_card.js)
   支援：
   - 米白紙墨 / 暖曜黑炭 雙主題即時切換
   - 960x1200 (4:5) 適合 IG 限動 / Threads / LINE 分享
   - 單人模式（主線／挑戰）＆ 多人對戰模式（1v1 VS 條 / 多人領獎台）
   - 手機原生 Web Share API 圖片分享 ＋ 一鍵複製戰績挑戰連結
   ============================================================ */

const SHARE_CARD_WIDTH = 960
const SHARE_CARD_HEIGHT = 1200
const SHARE_CARD_AVATAR_KEY = "tctc2.0-profile_avatar"

const SHARE_CARD_THEMES = {
    light: {
        canvasBg: "#F4F2EE",
        glow: "rgba(169, 131, 46, 0.14)",
        cardBg: "#FFFFFF",
        cardBorder: "rgba(20, 20, 20, 0.10)",
        tileBg: "#F7F5F0",
        tileBorder: "rgba(20, 20, 20, 0.08)",
        inkPrimary: "#141414",
        inkSecondary: "#57534E",
        inkMuted: "#858078",
        gold: "#A9832E",
        goldSoftBg: "rgba(169, 131, 46, 0.13)",
        goldPillBg: "#A9832E",
        goldPillInk: "#FFFFFF",
        trackBg: "#E9E6DF",
        oppBar: "#B8B2A6",
        divider: "rgba(20, 20, 20, 0.09)"
    },
    dark: {
        canvasBg: "#121210",
        glow: "rgba(212, 178, 89, 0.14)",
        cardBg: "#1B1A18",
        cardBorder: "rgba(243, 241, 236, 0.12)",
        tileBg: "#24221F",
        tileBorder: "rgba(243, 241, 236, 0.09)",
        inkPrimary: "#F3F1EC",
        inkSecondary: "#B8B2A6",
        inkMuted: "#888278",
        gold: "#D4B259",
        goldSoftBg: "rgba(212, 178, 89, 0.16)",
        goldPillBg: "#D4B259",
        goldPillInk: "#141414",
        trackBg: "#2E2B27",
        oppBar: "#5E5A53",
        divider: "rgba(243, 241, 236, 0.10)"
    }
}

function _Get_Default_Card_Theme(){
    try {
        return document.documentElement.getAttribute("data-theme") === "dark" ? "dark" : "light"
    } catch (e) {
        return "light"
    }
}

function _Get_Speed_Vibe_Tag(wpm){
    const n = Number(wpm) || 0
    if(n >= 100) return "傳說手速"
    if(n >= 80) return "神速指法"
    if(n >= 60) return "疾風節奏"
    if(n >= 40) return "穩定輸出"
    if(n >= 20) return "手感升溫"
    return "新手啟程"
}

function _Load_Share_Card_Avatar(){
    return new Promise(function(resolve){
        let data_url = null
        try { data_url = localStorage.getItem(SHARE_CARD_AVATAR_KEY) } catch (e) {}
        if(!data_url){
            resolve(null)
            return
        }
        const img = new Image()
        img.onload = function(){ resolve(img) }
        img.onerror = function(){ resolve(null) }
        img.src = data_url
    })
}

function _Round_Rect(ctx, x, y, w, h, r){
    const radius = Math.min(r, w / 2, h / 2)
    ctx.beginPath()
    ctx.moveTo(x + radius, y)
    ctx.arcTo(x + w, y, x + w, y + h, radius)
    ctx.arcTo(x + w, y + h, x, y + h, radius)
    ctx.arcTo(x, y + h, x, y, radius)
    ctx.arcTo(x, y, x + w, y, radius)
    ctx.closePath()
}

function _Truncate_Text(ctx, text, maxWidth){
    let str = String(text ?? "")
    if(ctx.measureText(str).width <= maxWidth) return str
    while(str.length > 1 && ctx.measureText(str + "…").width > maxWidth){
        str = str.slice(0, -1)
    }
    return str + "…"
}

async function Generate_Result_Share_Card(options, themeOverride){
    const wpm = options.wpm ?? 0
    const acc = options.acc ?? 0
    const label = options.label ?? ""
    const sub_label = options.sub_label ?? "TCTC 打字紀錄"
    const battle = options.battle || null
    const themeKey = (themeOverride === "dark" || themeOverride === "light")
        ? themeOverride
        : _Get_Default_Card_Theme()
    const T = SHARE_CARD_THEMES[themeKey] || SHARE_CARD_THEMES.light

    let playerName = options.player_name || ""
    if(!playerName){
        try {
            playerName = localStorage.getItem("username") || ""
            if(!playerName){
                const gNum = localStorage.getItem("tctc_guest_number")
                playerName = gNum ? ("訪客#" + String(gNum).padStart(4, "0")) : "TCTC 玩家"
            }
        } catch (e) {
            playerName = "TCTC 玩家"
        }
    }

    const now = new Date()
    const pad2 = function(n){ return String(n).padStart(2, "0") }
    const played_date = `${now.getFullYear()}/${pad2(now.getMonth() + 1)}/${pad2(now.getDate())} ${pad2(now.getHours())}:${pad2(now.getMinutes())}`

    const canvas = document.createElement("canvas")
    canvas.width = SHARE_CARD_WIDTH
    canvas.height = SHARE_CARD_HEIGHT
    const ctx = canvas.getContext("2d")

    if(document.fonts && document.fonts.ready){
        await document.fonts.ready
    }
    const avatar_img = await _Load_Share_Card_Avatar()

    const FONT = "'Noto Sans TC', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif"

    // 1. 外層畫布底色 ＋ 柔和暖金光暈
    ctx.fillStyle = T.canvasBg
    ctx.fillRect(0, 0, SHARE_CARD_WIDTH, SHARE_CARD_HEIGHT)

    const glow1 = ctx.createRadialGradient(160, 140, 20, 160, 140, 520)
    glow1.addColorStop(0, T.glow)
    glow1.addColorStop(1, "transparent")
    ctx.fillStyle = glow1
    ctx.fillRect(0, 0, SHARE_CARD_WIDTH, SHARE_CARD_HEIGHT)

    const glow2 = ctx.createRadialGradient(820, 1060, 20, 820, 1060, 480)
    glow2.addColorStop(0, T.glow)
    glow2.addColorStop(1, "transparent")
    ctx.fillStyle = glow2
    ctx.fillRect(0, 0, SHARE_CARD_WIDTH, SHARE_CARD_HEIGHT)

    // 2. 主白/炭黑圓角卡片
    const pad = 48
    const cardX = pad
    const cardY = pad
    const cardW = SHARE_CARD_WIDTH - pad * 2
    const cardH = SHARE_CARD_HEIGHT - pad * 2

    ctx.save()
    ctx.shadowColor = themeKey === "dark" ? "rgba(0,0,0,0.45)" : "rgba(20,20,20,0.08)"
    ctx.shadowBlur = 42
    ctx.shadowOffsetY = 18
    _Round_Rect(ctx, cardX, cardY, cardW, cardH, 34)
    ctx.fillStyle = T.cardBg
    ctx.fill()
    ctx.restore()

    _Round_Rect(ctx, cardX, cardY, cardW, cardH, 34)
    ctx.strokeStyle = T.cardBorder
    ctx.lineWidth = 2
    ctx.stroke()

    const innerL = cardX + 56
    const innerR = cardX + cardW - 56
    const innerW = innerR - innerL

    // 3. 頂部品牌列：左側 TCTC. ＋ 右側模式膠囊
    ctx.textBaseline = "middle"
    ctx.fillStyle = T.inkPrimary
    ctx.font = `700 34px ${FONT}`
    ctx.fillText("TCTC.", innerL, cardY + 72)

    const brandW = ctx.measureText("TCTC.").width
    ctx.fillStyle = T.inkMuted
    ctx.font = `500 18px ${FONT}`
    ctx.fillText("繁中打字中心", innerL + brandW + 14, cardY + 74)

    // 模式膠囊
    ctx.font = `600 18px ${FONT}`
    const modeTagText = _Truncate_Text(ctx, sub_label, 340)
    const modeTagW = ctx.measureText(modeTagText).width + 36
    const modeTagX = innerR - modeTagW
    const modeTagY = cardY + 52
    _Round_Rect(ctx, modeTagX, modeTagY, modeTagW, 40, 20)
    ctx.fillStyle = T.goldSoftBg
    ctx.fill()
    ctx.fillStyle = T.gold
    ctx.fillText(modeTagText, modeTagX + 18, modeTagY + 21)

    // 分隔細線
    ctx.strokeStyle = T.divider
    ctx.lineWidth = 1.5
    ctx.beginPath()
    ctx.moveTo(innerL, cardY + 124)
    ctx.lineTo(innerR, cardY + 124)
    ctx.stroke()

    // 4. 玩家身分列（頭像＋名字＋勝出/關卡徽章）
    const profileY = cardY + 188
    let nameStartX = innerL

    if(avatar_img){
        const r = 30
        ctx.save()
        ctx.beginPath()
        ctx.arc(innerL + r, profileY, r, 0, Math.PI * 2)
        ctx.closePath()
        ctx.clip()
        ctx.drawImage(avatar_img, innerL, profileY - r, r * 2, r * 2)
        ctx.restore()
        ctx.beginPath()
        ctx.arc(innerL + r, profileY, r, 0, Math.PI * 2)
        ctx.strokeStyle = T.cardBorder
        ctx.lineWidth = 2
        ctx.stroke()
        nameStartX = innerL + r * 2 + 18
    } else {
        const r = 28
        ctx.beginPath()
        ctx.arc(innerL + r, profileY, r, 0, Math.PI * 2)
        ctx.fillStyle = T.tileBg
        ctx.fill()
        ctx.strokeStyle = T.tileBorder
        ctx.lineWidth = 1.5
        ctx.stroke()
        ctx.fillStyle = T.inkPrimary
        ctx.font = `700 22px ${FONT}`
        ctx.textAlign = "center"
        ctx.fillText(String(playerName).slice(0, 1).toUpperCase(), innerL + r, profileY + 1)
        ctx.textAlign = "left"
        nameStartX = innerL + r * 2 + 16
    }

    // 右側結果徽章
    const badgeText = battle
        ? (battle.isDraw ? "平手對決" : (battle.myRank === 1 ? "★ 第 1 名 · 勝出" : `第 ${battle.myRank} 名`))
        : (label || "完賽紀錄")
    ctx.font = `700 20px ${FONT}`
    const badgeTrunc = _Truncate_Text(ctx, badgeText, 280)
    const badgeW = ctx.measureText(badgeTrunc).width + 38
    const badgeX = innerR - badgeW
    const badgeY = profileY - 22
    const isHighlightBadge = !battle || battle.myRank === 1
    _Round_Rect(ctx, badgeX, badgeY, badgeW, 44, 22)
    ctx.fillStyle = isHighlightBadge ? T.goldPillBg : T.tileBg
    ctx.fill()
    if(!isHighlightBadge){
        ctx.strokeStyle = T.tileBorder
        ctx.lineWidth = 1.5
        ctx.stroke()
    }
    ctx.fillStyle = isHighlightBadge ? T.goldPillInk : T.inkPrimary
    ctx.fillText(badgeTrunc, badgeX + 19, profileY + 1)

    // 玩家名稱
    ctx.fillStyle = T.inkPrimary
    ctx.font = `700 28px ${FONT}`
    const maxNameW = Math.max(120, badgeX - nameStartX - 18)
    ctx.fillText(_Truncate_Text(ctx, playerName, maxNameW), nameStartX, profileY - 4)

    ctx.fillStyle = T.inkMuted
    ctx.font = `500 17px ${FONT}`
    ctx.fillText(_Get_Speed_Vibe_Tag(wpm), nameStartX, profileY + 24)

    // 5. 核心視覺焦點：超大 WPM ＋ 正確率
    const heroY = cardY + 375
    ctx.textBaseline = "alphabetic"
    const wpmStr = String(wpm)
    ctx.fillStyle = T.inkPrimary
    ctx.font = `700 168px ${FONT}`
    ctx.fillText(wpmStr, innerL - 6, heroY)

    const wpmW = ctx.measureText(wpmStr).width
    ctx.fillStyle = T.gold
    ctx.font = `700 34px ${FONT}`
    ctx.fillText("字 / 分", innerL + wpmW + 12, heroY - 12)

    ctx.fillStyle = T.inkMuted
    ctx.font = `500 20px ${FONT}`
    ctx.fillText("WPM", innerL + wpmW + 14, heroY - 56)

    // 正確率膠囊列
    const accRowY = heroY + 46
    ctx.textBaseline = "middle"
    const accLabel = `正確率 ${acc}%`
    ctx.font = `600 22px ${FONT}`
    const accPillW = ctx.measureText(accLabel).width + 38
    _Round_Rect(ctx, innerL, accRowY - 22, accPillW, 44, 22)
    ctx.fillStyle = T.tileBg
    ctx.fill()
    ctx.strokeStyle = T.tileBorder
    ctx.lineWidth = 1.5
    ctx.stroke()
    ctx.fillStyle = T.inkPrimary
    ctx.fillText(accLabel, innerL + 19, accRowY + 1)

    // 若非對戰模式且有副標題，放旁邊
    if(!battle && label){
        ctx.fillStyle = T.inkSecondary
        ctx.font = `500 21px ${FONT}`
        ctx.fillText(_Truncate_Text(ctx, label, innerW - accPillW - 24), innerL + accPillW + 20, accRowY + 1)
    }

    // 6. 中間區塊：多人對戰 VS 對決卡 OR 單人 6 格細項方磚
    const midTopY = cardY + 510

    if(battle && Array.isArray(battle.players) && battle.players.length > 0){
        const players = battle.players.slice(0, 3)
        const maxWpm = Math.max(20, ...players.map(function(p){ return Number(p.wpm) || 0 }))
        const boxH = players.length <= 2 ? 250 : 300

        _Round_Rect(ctx, innerL, midTopY, innerW, boxH, 24)
        ctx.fillStyle = T.tileBg
        ctx.fill()
        ctx.strokeStyle = T.tileBorder
        ctx.lineWidth = 1.5
        ctx.stroke()

        // 區塊小標
        ctx.fillStyle = T.inkMuted
        ctx.font = `600 18px ${FONT}`
        ctx.fillText(players.length === 2 ? "1v1 對決速報" : "同場排名速報", innerL + 28, midTopY + 36)

        // 1v1 速度差提示
        if(players.length === 2){
            const meP = players.find(function(p){ return p.isMe }) || players[0]
            const oppP = players.find(function(p){ return !p.isMe }) || players[1]
            const diff = (Number(meP.wpm) || 0) - (Number(oppP.wpm) || 0)
            const diffText = diff > 0
                ? `快了對手 +${diff} 字/分`
                : (diff < 0 ? `僅差對手 ${Math.abs(diff)} 字/分` : "與對手同速拉鋸")
            ctx.font = `600 18px ${FONT}`
            ctx.fillStyle = diff >= 0 ? T.gold : T.inkSecondary
            ctx.textAlign = "right"
            ctx.fillText(diffText, innerR - 28, midTopY + 36)
            ctx.textAlign = "left"
        }

        const rowStartY = midTopY + 86
        const rowStep = players.length <= 2 ? 80 : 68
        const barX = innerL + 28
        const barW = innerW - 56

        players.forEach(function(p, idx){
            const y = rowStartY + idx * rowStep
            const pName = _Truncate_Text(ctx, (p.isMe ? `${p.name}（你）` : p.name) || "玩家", 420)
            const pWpm = Number(p.wpm) || 0
            const pAcc = p.acc !== undefined ? p.acc : 100

            ctx.fillStyle = p.isMe ? T.inkPrimary : T.inkSecondary
            ctx.font = `${p.isMe ? "700" : "500"} 22px ${FONT}`
            ctx.fillText(`#${idx + 1}  ${pName}`, barX, y)

            ctx.textAlign = "right"
            ctx.fillStyle = p.isMe ? T.gold : T.inkSecondary
            ctx.font = `700 22px ${FONT}`
            ctx.fillText(`${pWpm} 字/分  ·  ${pAcc}%`, innerR - 28, y)
            ctx.textAlign = "left"

            // 橫向速度條
            const trackY = y + 20
            _Round_Rect(ctx, barX, trackY, barW, 12, 6)
            ctx.fillStyle = T.trackBg
            ctx.fill()

            const ratio = Math.max(0.06, Math.min(1, pWpm / maxWpm))
            _Round_Rect(ctx, barX, trackY, Math.round(barW * ratio), 12, 6)
            ctx.fillStyle = p.isMe ? T.gold : T.oppBar
            ctx.fill()
        })

        // 下方 3 格精華數據磚
        const bottomDetails = (options.details || []).slice(0, 3)
        if(bottomDetails.length > 0){
            const tilesY = midTopY + boxH + 22
            const gap = 16
            const tileW = (innerW - gap * (bottomDetails.length - 1)) / bottomDetails.length
            const tileH = 112

            bottomDetails.forEach(function(item, i){
                const tx = innerL + i * (tileW + gap)
                _Round_Rect(ctx, tx, tilesY, tileW, tileH, 18)
                ctx.fillStyle = T.tileBg
                ctx.fill()
                ctx.strokeStyle = T.tileBorder
                ctx.lineWidth = 1.5
                ctx.stroke()

                ctx.fillStyle = T.inkMuted
                ctx.font = `500 17px ${FONT}`
                ctx.fillText(_Truncate_Text(ctx, item.label, tileW - 36), tx + 20, tilesY + 36)

                ctx.fillStyle = T.inkPrimary
                ctx.font = `700 26px ${FONT}`
                ctx.fillText(_Truncate_Text(ctx, item.value, tileW - 36), tx + 20, tilesY + 76)
            })
        }
    } else {
        // 單人模式：最多取 6 筆重點數據畫成 2x3 現代數據磚
        const tiles = (options.details || []).slice(0, 6)
        const cols = 3
        const gap = 16
        const tileW = (innerW - gap * (cols - 1)) / cols
        const tileH = 122

        tiles.forEach(function(item, index){
            const col = index % cols
            const row = Math.floor(index / cols)
            const tx = innerL + col * (tileW + gap)
            const ty = midTopY + row * (tileH + gap)

            _Round_Rect(ctx, tx, ty, tileW, tileH, 18)
            ctx.fillStyle = T.tileBg
            ctx.fill()
            ctx.strokeStyle = T.tileBorder
            ctx.lineWidth = 1.5
            ctx.stroke()

            ctx.fillStyle = T.inkMuted
            ctx.font = `500 17px ${FONT}`
            ctx.fillText(_Truncate_Text(ctx, item.label, tileW - 36), tx + 20, ty + 40)

            ctx.fillStyle = T.inkPrimary
            ctx.font = `700 26px ${FONT}`
            ctx.fillText(_Truncate_Text(ctx, item.value, tileW - 36), tx + 20, ty + 82)
        })
    }

    // 7. 卡片底部品牌與日期
    const footerY = cardY + cardH - 58
    ctx.strokeStyle = T.divider
    ctx.lineWidth = 1.5
    ctx.beginPath()
    ctx.moveTo(innerL, footerY - 38)
    ctx.lineTo(innerR, footerY - 38)
    ctx.stroke()

    ctx.fillStyle = T.inkMuted
    ctx.font = `500 19px ${FONT}`
    ctx.fillText(`tctc-typing.pages.dev  ·  ${played_date}`, innerL, footerY)

    ctx.textAlign = "right"
    ctx.fillStyle = T.gold
    ctx.font = `600 20px ${FONT}`
    ctx.fillText("敢不敢來破紀錄 →", innerR, footerY)
    ctx.textAlign = "left"

    return canvas.toDataURL("image/png")
}

// ===== 彈窗樣式（吃全站紙墨語意變數，深淺色一致） =====
let _share_card_style_injected = false
function _Ensure_Share_Card_Style(){
    if(_share_card_style_injected) return
    _share_card_style_injected = true

    const style = document.createElement("style")
    style.textContent = `
        .tctc_share_overlay{
            position: fixed;
            inset: 0;
            background-color: var(--overlay-backdrop, rgba(20, 20, 20, 0.52));
            backdrop-filter: blur(6px);
            -webkit-backdrop-filter: blur(6px);
            display: flex;
            align-items: center;
            justify-content: center;
            z-index: 25000;
            padding: 16px;
            box-sizing: border-box;
        }
        .tctc_share_modal{
            background-color: var(--bg-surface, #FFFFFF);
            color: var(--ink-primary, #141414);
            border: 1px solid var(--border-hairline, rgba(20, 20, 20, 0.1));
            border-radius: 22px;
            padding: 22px 24px;
            width: min(460px, 94vw);
            max-height: 92vh;
            overflow-y: auto;
            box-sizing: border-box;
            box-shadow: var(--toast-shadow, 0 24px 60px rgba(20, 20, 20, 0.2));
            font-family: "Noto Sans TC", -apple-system, BlinkMacSystemFont, sans-serif;
            text-align: center;
        }
        .tctc_share_head{
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 12px;
            margin-bottom: 14px;
        }
        .tctc_share_modal_title{
            margin: 0;
            color: var(--ink-primary, #141414);
            font-size: 1.05rem;
            font-weight: 700;
        }
        .tctc_share_theme_switch{
            display: inline-flex;
            padding: 3px;
            border-radius: 999px;
            background-color: var(--bg-warm, #E9E6DF);
            gap: 2px;
        }
        .tctc_share_theme_btn{
            border: none;
            background: transparent;
            color: var(--ink-secondary, #57534E);
            font-family: inherit;
            font-size: 0.76rem;
            font-weight: 500;
            padding: 5px 12px;
            border-radius: 999px;
            cursor: pointer;
            transition: background-color 0.15s ease, color 0.15s ease;
        }
        .tctc_share_theme_btn.is_active{
            background-color: var(--bg-surface, #FFFFFF);
            color: var(--ink-primary, #141414);
            font-weight: 600;
            box-shadow: 0 2px 6px rgba(20, 20, 20, 0.08);
        }
        .tctc_share_preview_img{
            display: block;
            max-width: 100%;
            max-height: 58vh;
            width: auto;
            height: auto;
            object-fit: contain;
            border-radius: 14px;
            margin: 0 auto 16px;
            border: 1px solid var(--border-hairline, rgba(20, 20, 20, 0.08));
        }
        .tctc_share_loading{
            color: var(--ink-muted, #858078);
            padding: 56px 24px;
            font-size: 0.9rem;
        }
        .tctc_share_modal_actions{
            display: flex;
            flex-wrap: wrap;
            gap: 8px;
            justify-content: center;
        }
        .tctc_share_btn{
            padding: 10px 18px;
            font-size: 0.88rem;
            font-weight: 600;
            border-radius: 999px;
            cursor: pointer;
            font-family: inherit;
            text-decoration: none;
            display: inline-flex;
            align-items: center;
            justify-content: center;
            gap: 6px;
            transition: opacity 0.15s ease, border-color 0.15s ease;
        }
        .tctc_share_btn:hover{
            opacity: 0.88;
        }
        .tctc_share_btn_download{
            background-color: var(--btn-primary-bg, #141414);
            color: var(--btn-primary-ink, #F4F2EE);
            border: none;
        }
        .tctc_share_btn_secondary{
            background-color: var(--bg-canvas, #F4F2EE);
            color: var(--ink-primary, #141414);
            border: 1px solid var(--border-hairline, rgba(20, 20, 20, 0.14));
        }
        .tctc_share_btn_close{
            background-color: transparent;
            color: var(--ink-secondary, #57534E);
            border: 1px solid var(--border-hairline, rgba(20, 20, 20, 0.14));
        }
    `
    document.head.appendChild(style)
}

function _DataURL_To_File(dataUrl, filename){
    const parts = dataUrl.split(",")
    const mime = (parts[0].match(/:(.*?);/) || [])[1] || "image/png"
    const binStr = atob(parts[1])
    const arr = new Uint8Array(binStr.length)
    for(let i = 0; i < binStr.length; i++) arr[i] = binStr.charCodeAt(i)
    return new File([arr], filename, { type: mime })
}

async function Open_Share_Card_Modal(options){
    _Ensure_Share_Card_Style()

    let currentTheme = _Get_Default_Card_Theme()
    let currentDataUrl = ""

    const overlay = document.createElement("div")
    overlay.className = "tctc_share_overlay"
    overlay.innerHTML = `
        <div class="tctc_share_modal">
            <div class="tctc_share_head">
                <p class="tctc_share_modal_title">成績分享卡</p>
                <div class="tctc_share_theme_switch">
                    <button type="button" class="tctc_share_theme_btn ${currentTheme === "light" ? "is_active" : ""}" data-card-theme="light">白</button>
                    <button type="button" class="tctc_share_theme_btn ${currentTheme === "dark" ? "is_active" : ""}" data-card-theme="dark">黑</button>
                </div>
            </div>
            <div class="tctc_share_stage">
                <div class="tctc_share_loading">成績卡繪製中...</div>
            </div>
            <div class="tctc_share_modal_actions"></div>
        </div>
    `
    document.body.appendChild(overlay)

    overlay.addEventListener("click", function(event){
        if(event.target === overlay) overlay.remove()
    })

    const modalEl = overlay.querySelector(".tctc_share_modal")
    const stageEl = overlay.querySelector(".tctc_share_stage")
    const actionsEl = overlay.querySelector(".tctc_share_modal_actions")
    const themeBtns = overlay.querySelectorAll(".tctc_share_theme_btn")

    async function renderCard(themeKey){
        currentTheme = themeKey
        themeBtns.forEach(function(b){
            b.classList.toggle("is_active", b.dataset.cardTheme === themeKey)
        })
        try {
            currentDataUrl = await Generate_Result_Share_Card(options, themeKey)
        } catch (error) {
            console.log("[share_card] 產生成績卡失敗", error)
            stageEl.innerHTML = `<div class="tctc_share_loading">圖片產生失敗，請稍後再試一次</div>`
            actionsEl.innerHTML = `<button class="tctc_share_btn tctc_share_btn_close" type="button" data-action="close">關閉</button>`
            return
        }

        stageEl.innerHTML = `<img class="tctc_share_preview_img" src="${currentDataUrl}" alt="TCTC 打字成績卡">`

        let canNativeFileShare = false
        try {
            if(navigator.share && navigator.canShare){
                const testFile = _DataURL_To_File(currentDataUrl, "TCTC-成績分享卡.png")
                canNativeFileShare = navigator.canShare({ files: [testFile] })
            }
        } catch (e) {}

        const hasShareLink = Boolean(options.share_url)

        actionsEl.innerHTML = `
            <a class="tctc_share_btn tctc_share_btn_download" href="${currentDataUrl}" download="tctc_result.png">下載圖片</a>
            ${canNativeFileShare ? `<button class="tctc_share_btn tctc_share_btn_secondary" type="button" data-action="native_share">分享至 IG / LINE</button>` : ""}
            ${hasShareLink ? `<button class="tctc_share_btn tctc_share_btn_secondary" type="button" data-action="copy_link">分享給朋友挑戰</button>` : ""}
            <button class="tctc_share_btn tctc_share_btn_close" type="button" data-action="close">關閉</button>
        `
    }

    themeBtns.forEach(function(btn){
        btn.addEventListener("click", function(){
            renderCard(btn.dataset.cardTheme)
        })
    })

    modalEl.addEventListener("click", async function(e){
        const btn = e.target.closest("[data-action]")
        if(!btn) return
        const act = btn.dataset.action
        if(act === "close"){
            overlay.remove()
        } else if(act === "native_share" && currentDataUrl){
            try {
                const file = _DataURL_To_File(currentDataUrl, "tctc_result.png")
                await navigator.share({
                    files: [file],
                    title: "TCTC 繁中打字中心成績卡",
                    text: options.share_text || `我在 TCTC 打出 ${options.wpm ?? 0} 字/分（正確率 ${options.acc ?? 100}%）！`
                })
            } catch (err) {}
        } else if(act === "copy_link" && options.share_url){
            const copyText = options.share_text || options.share_url
            let copied = false
            if(window.isSecureContext && navigator.clipboard && navigator.clipboard.writeText){
                try {
                    await navigator.clipboard.writeText(copyText)
                    copied = true
                } catch (err) {}
            }
            if(!copied){
                try {
                    const ta = document.createElement("textarea")
                    ta.value = copyText
                    ta.setAttribute("readonly", "")
                    ta.style.position = "fixed"
                    ta.style.top = "-9999px"
                    ta.style.left = "-9999px"
                    ta.style.opacity = "0"
                    document.body.appendChild(ta)
                    ta.focus()
                    ta.select()
                    try { ta.setSelectionRange(0, copyText.length) } catch (e) {}
                    copied = !!document.execCommand("copy")
                    document.body.removeChild(ta)
                } catch (e) {}
            }
            const orig = btn.textContent
            btn.textContent = copied ? "✓ 已複製挑戰文案" : "複製失敗，請重試"
            setTimeout(function(){ btn.textContent = orig }, 2000)
        }
    })

    await renderCard(currentTheme)
}
