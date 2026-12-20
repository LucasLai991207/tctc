function VP_Get_Target_Anon_Id(){
    const params = new URLSearchParams(window.location.search)
    return params.get("id")
}

function VP_Show_Loading(){
    const el = document.getElementById("vp_loading_state")
    if(el) el.classList.remove("is_hidden")
    const blockedEl = document.getElementById("vp_blocked_state")
    if(blockedEl) blockedEl.classList.add("is_hidden")
    const contentEl = document.getElementById("vp_content")
    if(contentEl) contentEl.classList.add("is_hidden")
}

function VP_Show_Blocked(title, text, bioData){
    const loadingEl = document.getElementById("vp_loading_state")
    if(loadingEl) loadingEl.classList.add("is_hidden")
    const contentEl = document.getElementById("vp_content")
    if(contentEl) contentEl.classList.add("is_hidden")

    const blockedEl = document.getElementById("vp_blocked_state")
    if(blockedEl) blockedEl.classList.remove("is_hidden")

    const titleEl = document.getElementById("vp_blocked_title")
    const textEl = document.getElementById("vp_blocked_text")
    if(titleEl && title) titleEl.textContent = title
    if(textEl && text) textEl.textContent = text

    const bioWrapEl = document.getElementById("vp_blocked_bio")
    const bioNameEl = document.getElementById("vp_blocked_bio_name")
    const bioIntroEl = document.getElementById("vp_blocked_bio_intro")

    if(bioWrapEl){
        if(bioData){
            bioWrapEl.classList.remove("is_hidden")

            if(bioNameEl) bioNameEl.textContent = bioData.name || "訪客"
            if(bioIntroEl) bioIntroEl.textContent = bioData.intro || "這位玩家還沒有寫簡介。"
        } else {
            bioWrapEl.classList.add("is_hidden")
        }
    }
}

function VP_Format_Online_Seconds(total_seconds){
    const seconds_int = Math.floor(total_seconds || 0)
    if(seconds_int < 60) return `${seconds_int} 秒`

    const hours = Math.floor(seconds_int / 3600)
    const minutes = Math.floor((seconds_int % 3600) / 60)
    const seconds = seconds_int % 60

    if(hours > 0) return `${hours}時${minutes}分${seconds}秒`
    return `${minutes} 分 ${seconds} 秒`
}

function VP_Build_Unlocked_List_Item(achv, tierIndex){
    const tierClass = ACHV_TIER_CLASSES[tierIndex]
    const tierTitle = ACHV_TIER_TITLES_DEFAULT[tierIndex]

    return `
        <div class="vp_achv_item">
            <span class="vp_achv_icon ${tierClass}">${achv.icon}</span>
            <span class="vp_achv_name">${achv.name}</span>
            <span class="vp_achv_tier ${tierClass}">${tierTitle}</span>
        </div>
    `
}

function VP_Render_Achievements(streakData, statsData){
    let overallUnlocked = 0
    let overallTotal = 0
    const unlockedItems = []

    ACHV_CATEGORIES.forEach(function(category){
        category.achievements.forEach(function(achv){
            if(achv.pending || achv.localOnly) return
            overallTotal += achv.thresholds.length

            const data = achv.dataSource === "streak" ? streakData : statsData
            const value = achv.getValue ? achv.getValue(data) : (data ? (data[achv.metric] || 0) : 0)
            const tierIndex = ACHV_Get_Tier_Index(value, achv.thresholds)

            overallUnlocked += tierIndex

            if(tierIndex > 0){
                const displayTier = (typeof ACHV_Get_Display_Tier_Index === "function")
                    ? ACHV_Get_Display_Tier_Index(achv, tierIndex)
                    : tierIndex
                unlockedItems.push({ tierIndex: displayTier, html: VP_Build_Unlocked_List_Item(achv, displayTier) })
            }
        })
    })

    unlockedItems.sort(function(a, b){ return b.tierIndex - a.tierIndex })

    const listEl = document.getElementById("vp_achv_list")
    if(listEl){
        listEl.innerHTML = unlockedItems.length > 0
            ? unlockedItems.map(function(item){ return item.html }).join("")
            : `<p class="vp_achv_empty">無（成就系統自2026/8/12才發佈，在此之前獲得的成積不納入）</p>`
    }

    const overviewCountEl = document.getElementById("vp_overview_count")
    const overviewFillEl = document.getElementById("vp_overview_fill")
    if(overviewCountEl) overviewCountEl.innerHTML = `${overallUnlocked} <span>/ ${overallTotal}</span>`
    if(overviewFillEl){
        const overallPercent = overallTotal > 0 ? Math.round((overallUnlocked / overallTotal) * 100) : 0
        overviewFillEl.style.width = `${overallPercent}%`
    }
}

// ===== 主渲染：把整包 player_stats 原始資料畫成頁面內容 =====
// raw：player_stats/{anon_id} 的原始節點內容（Get_Public_Player_Profile 或
// Get_Own_Player_Stats 回傳的物件）。is_self 用來決定要不要顯示提示條。
/* ------------------------------------------------------------
   ===== 【新增】按讚按鈕邏輯 =====
   跟 VP_Render_Profile 分開寫成獨立函式，單純是不想讓那支已經很長的
   函式再變得更長——邏輯上完全是 VP_Render_Profile 的一部分，只在那裡
   被呼叫一次，不是給其他頁面共用的通用工具。
   ------------------------------------------------------------ */
function VP_Init_Like_Button(raw, is_self){
    const btnEl = document.getElementById("vp_like_btn")
    if(!btnEl) return

    const iconEl = document.getElementById("vp_like_icon")
    const countEl = document.getElementById("vp_like_count")

    if(is_self){
        // 看自己：讚數還是要看得到（想知道自己被讚幾次），但不能讚自己，
        // 所以顯示歸顯示，按鈕鎖住不能點，也不套用「已讚」那個實心愛心樣式
        // ——空心愛心 + 鎖住的視覺，跟「還沒讚過別人」但「可以點」的狀態
        // 明確區分開來，靠 disabled 本身的灰階效果做出差異
        btnEl.classList.remove("is_hidden")
        btnEl.disabled = true
        if(countEl) countEl.textContent = raw.like_count || 0
        return
    }

    const target_id = (raw && raw._real_anon_id) || VP_Get_Target_Anon_Id()

    btnEl.classList.remove("is_hidden")
    if(countEl) countEl.textContent = raw.like_count || 0

    function Set_Liked_Visual(){
        btnEl.classList.add("vp_like_btn_liked")
        btnEl.disabled = true
        btnEl.removeAttribute("title")
        if(iconEl) iconEl.textContent = "♥"
    }

    if(typeof Get_Own_Like_Status !== "function" || typeof Like_Player !== "function"){
        btnEl.classList.add("is_hidden")
        return
    }

    Get_Own_Like_Status(target_id, function(already_liked){
        if(already_liked) Set_Liked_Visual()
    })

    if(btnEl.dataset.likeBound === "1") return
    btnEl.dataset.likeBound = "1"

    btnEl.addEventListener("click", function(){
        if(btnEl.disabled) return
        btnEl.disabled = true

        Like_Player(target_id, function(success, info){
            if(success){
                Set_Liked_Visual()
                if(countEl) countEl.textContent = (raw.like_count || 0) + 1
            } else if(info && info.already_liked){
                Set_Liked_Visual()
            } else {
                btnEl.disabled = false
                btnEl.title = "按讚失敗，請稍後再試"
            }
        })
    })
}

/* ------------------------------------------------------------
   ===== 【新增】檢舉按鈕邏輯 =====
   跟 VP_Init_Like_Button 同一個層級，一樣分開寫成獨立函式，只在
   VP_Render_Profile 裡被呼叫一次，不是共用工具。

   跟按讚不同的地方：
   - 檢舉可以重複送出（同一個人可能想換個理由、或這個玩家又犯了一次），
     所以沒有「先查有沒有檢舉過」這一步，也沒有「已檢舉」的鎖住視覺，
     每次點開都是一個全新、空白的表單。
   - 一定要寫理由（純文字，必填），分類勾選框是額外的結構化資訊，
     方便之後人工看 player_reports 時快速分類，兩者都要有內容才能送出。
   - 用跳出視窗（modal）而不是像讚一樣單純切換按鈕樣式，因為需要
     使用者額外輸入內容，不能靠一次點擊就完成。
   ------------------------------------------------------------ */
let vp_toast_timer = null
function VP_Show_Toast(message, is_error){
    const toastEl = document.getElementById("vp_toast")
    if(!toastEl) return

    toastEl.textContent = message
    toastEl.classList.toggle("profile_toast_error", !!is_error)
    toastEl.classList.add("profile_toast_show")

    if(vp_toast_timer) clearTimeout(vp_toast_timer)
    vp_toast_timer = setTimeout(function(){
        toastEl.classList.remove("profile_toast_show")
    }, 2600)
}

function VP_Init_Report_Button(is_self, target_name){
    const btnEl = document.getElementById("vp_report_btn")
    if(!btnEl) return

    // 看自己的預覽頁：不能檢舉自己，按鈕直接不顯示，跟讚按鈕的處理一致
    if(is_self) return

    const target_id = VP_Get_Target_Anon_Id()

    if(typeof Report_Player !== "function"){
        // 找不到 Report_Player 代表沒載入到新版 firebase.js，
        // 按鈕先關掉比顯示一顆按了沒反應的死按鈕誠實
        return
    }

    btnEl.classList.remove("is_hidden")

    const backdropEl = document.getElementById("vp_report_backdrop")
    const textareaEl = document.getElementById("vp_report_textarea")
    const errorEl = document.getElementById("vp_report_error")
    const submitBtnEl = document.getElementById("vp_report_submit_btn")
    const cancelBtnEl = document.getElementById("vp_report_cancel_btn")
    const categoryInputs = document.querySelectorAll("#vp_report_category_list input[type=checkbox]")

    function Reset_Form(){
        if(textareaEl) textareaEl.value = ""
        categoryInputs.forEach(function(input){ input.checked = false })
        if(errorEl){
            errorEl.textContent = ""
            errorEl.classList.add("is_hidden")
        }
        if(submitBtnEl){
            submitBtnEl.disabled = false
            submitBtnEl.textContent = "送出檢舉"
        }
    }

    function Open_Modal(){
        Reset_Form()
        if(backdropEl) backdropEl.classList.remove("is_hidden")
    }

    function Close_Modal(){
        if(backdropEl) backdropEl.classList.add("is_hidden")
    }

    btnEl.addEventListener("click", Open_Modal)
    if(cancelBtnEl) cancelBtnEl.addEventListener("click", Close_Modal)

    // 點背景（陰影區）也能關閉，但點模態視窗本體不能，靠事件冒泡判斷
    // 是不是「直接點在背景」上，是常見的 modal 關閉手法
    if(backdropEl){
        backdropEl.addEventListener("click", function(event){
            if(event.target === backdropEl) Close_Modal()
        })
    }

    if(submitBtnEl){
        submitBtnEl.addEventListener("click", function(){
            const reason = textareaEl ? textareaEl.value.trim() : ""
            const categories = Array.from(categoryInputs)
                .filter(function(input){ return input.checked })
                .map(function(input){ return input.value })

            if(!reason){
                if(errorEl){
                    errorEl.textContent = "請填寫檢舉原因"
                    errorEl.classList.remove("is_hidden")
                }
                return
            }
            if(categories.length === 0){
                if(errorEl){
                    errorEl.textContent = "請至少勾選一個檢舉分類"
                    errorEl.classList.remove("is_hidden")
                }
                return
            }

            if(errorEl){
                errorEl.textContent = ""
                errorEl.classList.add("is_hidden")
            }
            submitBtnEl.disabled = true   // 送出前先鎖住，避免手滑連點兩次同時發出兩個請求
            submitBtnEl.textContent = "送出中..."

            Report_Player(target_id, target_name, categories, reason, function(success, reason_msg){
                Close_Modal()
                if(success){
                    VP_Show_Toast("已送出檢舉，感謝你的回報")
                } else {
                    VP_Show_Toast(reason_msg || "檢舉送出失敗，請稍後再試一次", true)
                }
            })
        })
    }
}

function VP_Render_Profile(raw, is_self){
    raw = raw || {}

    const loadingEl = document.getElementById("vp_loading_state")
    if(loadingEl) loadingEl.classList.add("is_hidden")
    const blockedEl = document.getElementById("vp_blocked_state")
    if(blockedEl) blockedEl.classList.add("is_hidden")
    const contentEl = document.getElementById("vp_content")
    if(contentEl) contentEl.classList.remove("is_hidden")

    const selfBannerEl = document.getElementById("vp_self_banner")
    if(selfBannerEl) selfBannerEl.classList.toggle("is_hidden", !is_self)

    // ----- 名字 / 簡介 / LV 標籤 -----
    // 用 textContent 而不是 innerHTML：玩家自訂的名字/簡介是不可信的使用者輸入，
    // textContent 不會把裡面的內容當 HTML 解析，天生就不會有 XSS 問題，
    // 不需要另外呼叫 Escape_Html（那是 ranking.js 用 innerHTML 拼字串時才需要的做法）。
    const nameEl = document.getElementById("vp_player_name")
    if(nameEl) nameEl.textContent = raw.name || "訪客"

    const introEl = document.getElementById("vp_player_intro")
    if(introEl) introEl.textContent = raw.intro || ""

    const levelSlotEl = document.getElementById("vp_level_badge_slot")
    if(levelSlotEl){
        if(typeof XP_Get_Level === "function"){
            const xp = typeof raw.xp === "number" ? raw.xp : 0
            const lv = XP_Get_Level(xp)
            const title = (typeof XP_Get_Level_Title === "function") ? XP_Get_Level_Title(lv) : ""
            levelSlotEl.innerHTML = `<span class="rank_level_badge">LV ${lv}</span>`
                + (title ? `<span class="vp_title_badge">${title}</span>` : "")
        } else {
            levelSlotEl.innerHTML = ""
        }
    }

    VP_Init_Like_Button(raw, is_self)

    VP_Init_Report_Button(is_self, raw.name)

    const xpWrapEl = document.getElementById("vp_xp_wrap")
    if(xpWrapEl){
        if(typeof XP_Get_Level_Progress === "function"){
            const xp = typeof raw.xp === "number" ? raw.xp : 0
            const progress = XP_Get_Level_Progress(xp)
            const fillEl = document.getElementById("vp_xp_fill")
            const textEl = document.getElementById("vp_xp_text")

            if(fillEl) fillEl.style.width = `${progress.percent}%`
            if(textEl){
                // 已經封頂等級：不再顯示「還差多少」，改顯示總 XP，跟 xp_display.js 的寫法一致
                textEl.textContent = (typeof XP_CONFIG !== "undefined" && progress.level >= XP_CONFIG.max_level)
                    ? `已達最高等級・${xp} XP`
                    : `${progress.current} / ${progress.needed} XP`
            }
        } else {

            xpWrapEl.classList.add("is_hidden")
        }
    }

    const set_text = function(id, text){
        const el = document.getElementById(id)
        if(el) el.textContent = text
    }
    set_text("vp_stat_avg_wpm", `${raw.avg_wpm ?? 0} WPM`)
    set_text("vp_stat_avg_acc", `${raw.avg_acc ?? 0}%`)
    set_text("vp_stat_online_time", VP_Format_Online_Seconds(raw.online_seconds ?? 0))
    set_text("vp_stat_total_chars", `${(Number(raw.total_chars_typed) || 0).toLocaleString()} 字`)
    set_text("vp_stat_streak", `${raw.streak_current ?? 0} 天`)

    set_text("vp_stat_views", `${raw.page_views ?? 0} 次`)
    set_text("vp_stat_longest_streak", `${raw.streak_longest ?? 0} 天`)
    set_text("vp_stat_total_days", `${raw.streak_total_days ?? 0} 天`)

    const streakData = {
        current_streak: raw.streak_current || 0,
        longest_streak: raw.streak_longest || 0,
        total_login_days: raw.streak_total_days || 0,
        longest_gap_days: raw.longest_gap_days || 0
    }
    const statsData = raw

    if(typeof ACHV_CATEGORIES !== "undefined"){
        VP_Render_Achievements(streakData, statsData)
    }
}

document.addEventListener("DOMContentLoaded", function(){
    VP_Show_Loading()

    const target_id = VP_Get_Target_Anon_Id()
    if(!target_id){
        VP_Show_Blocked("找不到這位玩家", "這個連結缺少玩家資訊，請從排行榜重新點擊玩家名字進來。")
        return
    }

    if(typeof Get_Anon_Id !== "function" || typeof tctc_db === "undefined"){
        VP_Show_Blocked("暫時無法載入", "系統暫時無法連線，請重新整理頁面再試一次。")
        return
    }

    const is_self = (typeof Get_Public_Id === "function" && target_id === Get_Public_Id())
        || target_id === Get_Anon_Id()

    if(is_self){

        if(typeof Get_Own_Player_Stats !== "function"){
            VP_Show_Blocked("暫時無法載入", "系統暫時無法連線，請重新整理頁面再試一次。")
            return
        }
        Get_Own_Player_Stats(function(stats){
            if(stats === null){
                VP_Show_Blocked("讀取失敗", "讀取你的資料時發生錯誤，請稍後再試一次。")
                return
            }
            VP_Render_Profile(stats, true)
        })
        return
    }

    if(typeof Get_Public_Player_Profile !== "function"){
        VP_Show_Blocked("暫時無法載入", "系統暫時無法連線，請重新整理頁面再試一次。")
        return
    }

    Get_Public_Player_Profile(target_id, function(result){
        if(result === null){
            VP_Show_Blocked("讀取失敗", "讀取這位玩家的資料時發生錯誤，請稍後再試一次。")
            return
        }
        if(!result.exists){
            VP_Show_Blocked("找不到這位玩家", "這個玩家還沒有任何資料，或連結有誤。")
            return
        }
        if(result.hidden){

            VP_Show_Blocked(
                "此玩家沒有公開個人資料",
                "這位玩家已將個人資料設為不公開，無法查看成就與統計數字。",
                { name: result.name, intro: result.intro }
            )
            return
        }
        VP_Render_Profile(result, false)
    })
})