let username_exists = localStorage.getItem("username")

const profile_input_block = document.getElementById("profile_username_input_block");

const profile_intro_input_block = document.getElementById("profile_intro_input_block")

if (username_exists){
    profile_input_block.value = username_exists

    const profile_username_default = document.getElementById("profile_history_default_name")
    profile_username_default.textContent = `${localStorage.getItem("username")}`
}
else{
}

if(localStorage.getItem("intro") === "" || localStorage.getItem("intro") === null){
}
else{
    profile_intro_input_block.value = localStorage.getItem("intro")
    const heroIntroEl = document.getElementById("profile_hero_intro")
    if(heroIntroEl) heroIntroEl.textContent = localStorage.getItem("intro")
}

let profile_toast_timer = null
function Show_Profile_Toast(message, is_error){
    const toastEl = document.getElementById("profile_toast")
    if(!toastEl) return

    toastEl.textContent = message
    toastEl.classList.toggle("profile_toast_error", !!is_error)
    toastEl.classList.add("profile_toast_show")

    if(profile_toast_timer) clearTimeout(profile_toast_timer)
    profile_toast_timer = setTimeout(function(){
        toastEl.classList.remove("profile_toast_show")
    }, 2600)
}

function Save_Profile_Intro_Only(profile_intro_input_value){
    if(profile_intro_input_value){
        localStorage.setItem("intro", profile_intro_input_value)
    } else {
        localStorage.removeItem("intro")
    }

    const heroIntroEl = document.getElementById("profile_hero_intro")
    if(heroIntroEl){
        heroIntroEl.textContent = profile_intro_input_value.trim() || "尚未填寫個人簡介"
    }

    if(typeof Set_Own_Intro === "function"){
        Set_Own_Intro(profile_intro_input_value)
    }
}

function Update_profile(){

    const warningEl = document.getElementById("profile_username_warning")
    const btnEl = document.getElementById("profile_update_btn")
    if(warningEl){
        warningEl.classList.remove("is_ok", "is_bad", "is_checking")
        warningEl.textContent = ""
    }

    const raw_username_value = profile_input_block.value
    const trimmed_username_value = raw_username_value.trim()
    const current_saved_username = (localStorage.getItem("username") || "").trim()
    const profile_intro_input_value = profile_intro_input_block.value

    // 若使用者沒有修改名字，直接只更新個人簡介，不重複觸發 Claim_Username 驗證
    if(trimmed_username_value === current_saved_username){
        Save_Profile_Intro_Only(profile_intro_input_value)
        Show_Profile_Toast("個人簡介已更新", false)
        return
    }

    // ===== 【新增】改名字現在要過兩關：1) 格式規則  2) 全站不能重複 =====
    // 格式檢查要用「原始輸入」（不能先 trim），不然開頭空格會被靜靜吃掉，
    // 玩家永遠不會知道自己違反了規則
    if(typeof Validate_Username_Format !== "function" || typeof Claim_Username !== "function"){
        if(warningEl) warningEl.textContent = "系統暫時無法確認名字，請重新整理頁面再試一次"
        Show_Profile_Toast("更新失敗，請重新整理頁面再試一次", true)
        return
    }

    const validation = Validate_Username_Format(raw_username_value)
    if(!validation.valid){
        if(warningEl) warningEl.textContent = validation.reason
        Show_Profile_Toast(validation.reason, true)
        return
    }

    if(btnEl){
        btnEl.disabled = true
        btnEl.textContent = "更新中..."
    }

    Claim_Username(trimmed_username_value, function(success, reason){
        if(!success){
            if(warningEl) warningEl.textContent = reason
            Show_Profile_Toast(reason, true)
            if(btnEl){
                btnEl.disabled = false
                btnEl.textContent = "更新資料"
            }
            return
        }

        localStorage.setItem("username", trimmed_username_value)

        const profile_username_default = document.getElementById("profile_history_default_name")
        if(profile_username_default) profile_username_default.textContent = trimmed_username_value

        Save_Profile_Intro_Only(profile_intro_input_value)

        Show_Profile_Toast("資料已更新", false)
        if(btnEl){
            btnEl.disabled = false
            btnEl.textContent = "更新資料"
        }
    })

}

const main_average_wpm = localStorage.getItem("average_wpm") || 0
const main_average_acc = localStorage.getItem("average_acc") || 0

if(document.querySelector("#profile_history_main_wpm")){
    document.querySelector("#profile_history_main_wpm").textContent = `${main_average_wpm} WPM`
}
if(document.querySelector("#profile_history_main_acc")){
    document.querySelector("#profile_history_main_acc").textContent = `${main_average_acc}%`
}
if(document.getElementById("profile_hero_main_wpm")){
    document.getElementById("profile_hero_main_wpm").textContent = `${main_average_wpm} WPM`
}
if(document.getElementById("profile_hero_main_acc")){
    document.getElementById("profile_hero_main_acc").textContent = `正確率 ${main_average_acc}%`
}

const challenge_average_wpm = localStorage.getItem("average_challenge_wpm") || 0
const challenge_average_acc = localStorage.getItem("average_challenge_acc") || 0

if(document.querySelector("#profile_history_challenge_wpm")){
    document.querySelector("#profile_history_challenge_wpm").textContent = `${challenge_average_wpm} WPM`
}
if(document.querySelector("#profile_history_challenge_acc")){
    document.querySelector("#profile_history_challenge_acc").textContent = `${challenge_average_acc}%`
}
if(document.getElementById("profile_hero_challenge_wpm")){
    document.getElementById("profile_hero_challenge_wpm").textContent = `${challenge_average_wpm} WPM`
}
if(document.getElementById("profile_hero_challenge_acc")){
    document.getElementById("profile_hero_challenge_acc").textContent = `正確率 ${challenge_average_acc}%`
}

function Render_Profile_Hero_XP(xpValue){
    const safeXp = Math.max(0, Math.floor(Number(xpValue) || 0))
    const prog = (typeof XP_Get_Level_Progress === "function")
        ? XP_Get_Level_Progress(safeXp)
        : { level: 0, current: 0, needed: 120, percent: 0 }
    const title = (typeof XP_Get_Level_Title === "function")
        ? XP_Get_Level_Title(prog.level)
        : "新手學徒"
    const nextInfo = (typeof XP_Get_Next_Title_Info === "function")
        ? XP_Get_Next_Title_Info(prog.level)
        : null

    const lvBadge = document.getElementById("profile_hero_level_badge")
    const titleBadge = document.getElementById("profile_hero_title_badge")
    const nextTitleEl = document.getElementById("profile_hero_next_title")
    const xpTextEl = document.getElementById("profile_hero_xp_text")
    const xpFillEl = document.getElementById("profile_hero_xp_fill")
    const totalXpEl = document.getElementById("profile_history_total_xp")
    const currentTitleEl = document.getElementById("profile_history_current_title")
    const ladderMetaEl = document.getElementById("profile_title_ladder_meta")

    if(lvBadge) lvBadge.textContent = `LV.${prog.level}`
    if(titleBadge) titleBadge.textContent = title
    if(nextTitleEl){
        nextTitleEl.textContent = nextInfo
            ? `再升 ${nextInfo.levelsRemaining} 等解鎖「${nextInfo.title}」`
            : "已達最高等級稱號"
    }
    if(xpTextEl){
        xpTextEl.textContent = (prog.level >= (typeof XP_CONFIG !== "undefined" ? XP_CONFIG.max_level : 100))
            ? `MAX · ${safeXp.toLocaleString()} XP`
            : `${prog.current.toLocaleString()} / ${prog.needed.toLocaleString()} XP`
    }
    if(xpFillEl) xpFillEl.style.width = `${Math.max(0, Math.min(100, prog.percent))}%`
    if(totalXpEl) totalXpEl.textContent = `${safeXp.toLocaleString()} XP`
    if(currentTitleEl) currentTitleEl.textContent = `LV.${prog.level} ${title}`
    if(ladderMetaEl) ladderMetaEl.textContent = `LV.${prog.level} · ${title}`

    Render_Profile_Title_Ladder(prog.level)
}

function Render_Profile_Title_Ladder(currentLevel){
    const grid = document.getElementById("profile_title_ladder_grid")
    if(!grid || typeof XP_LEVEL_TITLES === "undefined") return

    const lv = Math.max(0, Math.floor(Number(currentLevel) || 0))
    grid.innerHTML = XP_LEVEL_TITLES.map(function(item){
        const isCurrent = lv >= item.min && lv <= item.max
        const isUnlocked = lv >= item.min
        const rangeText = item.min === item.max ? `LV.${item.min}` : `LV.${item.min}–${item.max}`
        const stateClass = isCurrent ? "is_current" : (isUnlocked ? "is_unlocked" : "is_locked")
        const statusLabel = isCurrent ? "目前稱號" : (isUnlocked ? "已解鎖" : "未解鎖")
        return `
            <div class="profile_title_tier ${stateClass}">
                <div class="profile_title_tier_top">
                    <span class="profile_title_tier_lv">${rangeText}</span>
                    <span class="profile_title_tier_state">${statusLabel}</span>
                </div>
                <div class="profile_title_tier_name">${item.title}</div>
            </div>
        `
    }).join("")
}

function Format_Online_Seconds_For_Profile(total_seconds){
    const seconds_int = Math.floor(total_seconds || 0)
    if(seconds_int < 60) return `${seconds_int} 秒`

    const hours = Math.floor(seconds_int / 3600)
    const minutes = Math.floor((seconds_int % 3600) / 60)
    const seconds = seconds_int % 60

    if(hours > 0) return `${hours}時${minutes}分${seconds}秒`
    return `${minutes} 分 ${seconds} 秒`
}

function Load_Cloud_Player_Stats(){
    const onlineTimeEl = document.getElementById("profile_history_online_time")
    const heroOnlineTimeEl = document.getElementById("profile_hero_online_time")
    const pageViewsEl = document.getElementById("profile_history_page_views")
    const likeCountEl = document.getElementById("profile_history_like_count")
    const heroLikesEl = document.getElementById("profile_hero_likes")
    const battleWpmEl = document.getElementById("profile_history_battle_wpm")
    const streakLongestEl = document.getElementById("profile_history_streak_longest")
    const totalCharsEl = document.getElementById("profile_history_total_chars")
    const heroStreakEl = document.getElementById("profile_hero_streak")
    const heroStreakBestEl = document.getElementById("profile_hero_streak_best")
    const leaderboardToggleEl = document.getElementById("profile_leaderboard_toggle")
    const profileViewToggleEl = document.getElementById("profile_view_toggle")
    const copyPublicBtn = document.getElementById("profile_copy_public_link_btn")

    // 先用本機快取快速渲染 XP 與等級稱號，避免空白等待
    const cachedXp = Number(localStorage.getItem("tctc_cached_xp")) || 0
    Render_Profile_Hero_XP(cachedXp)

    if(typeof Get_Own_Player_Stats !== "function"){
        if(onlineTimeEl) onlineTimeEl.textContent = "無法載入"
        if(heroOnlineTimeEl) heroOnlineTimeEl.textContent = "無法載入"
        if(pageViewsEl) pageViewsEl.textContent = "無法載入"
        if(likeCountEl) likeCountEl.textContent = "無法載入"
        return
    }

    Get_Own_Player_Stats(function(stats){

        if(stats === null){
            if(onlineTimeEl) onlineTimeEl.textContent = "讀取失敗"
            if(heroOnlineTimeEl) heroOnlineTimeEl.textContent = "讀取失敗"
            if(pageViewsEl) pageViewsEl.textContent = "讀取失敗"
            if(likeCountEl) likeCountEl.textContent = "讀取失敗"
            return
        }

        const formattedOnline = Format_Online_Seconds_For_Profile(stats.online_seconds ?? 0)
        const likeCount = stats.like_count ?? 0
        const streakCurrent = Number(stats.streak_current) || 0
        const streakLongest = Math.max(streakCurrent, Number(stats.streak_longest) || 0)
        const battleWpm = Math.round(Number(stats.avg_battle_wpm) || 0)
        const totalChars = Number(stats.total_chars_typed) || 0

        Render_Profile_Hero_XP(stats.xp ?? cachedXp)

        if(onlineTimeEl) onlineTimeEl.textContent = formattedOnline
        if(heroOnlineTimeEl) heroOnlineTimeEl.textContent = formattedOnline
        if(pageViewsEl) pageViewsEl.textContent = `${stats.page_views ?? 0} 次`
        if(likeCountEl) likeCountEl.textContent = `${likeCount} 讚`
        if(heroLikesEl) heroLikesEl.textContent = `獲得 ${likeCount} 讚`
        if(battleWpmEl) battleWpmEl.textContent = `${battleWpm} WPM`
        if(streakLongestEl) streakLongestEl.textContent = `${streakLongest} 天`
        if(totalCharsEl) totalCharsEl.textContent = `${totalChars.toLocaleString()} 字`
        if(heroStreakEl) heroStreakEl.textContent = `${streakCurrent} 天`
        if(heroStreakBestEl) heroStreakBestEl.textContent = `最長紀錄 ${streakLongest} 天`

        if(typeof stats.avg_wpm === "number" && stats.avg_wpm > 0){
            const wpmVal = Math.round(stats.avg_wpm)
            if(document.getElementById("profile_history_main_wpm")) document.getElementById("profile_history_main_wpm").textContent = `${wpmVal} WPM`
            if(document.getElementById("profile_hero_main_wpm")) document.getElementById("profile_hero_main_wpm").textContent = `${wpmVal} WPM`
        }
        if(typeof stats.avg_acc === "number" && stats.avg_acc > 0){
            const accVal = Math.round(stats.avg_acc)
            if(document.getElementById("profile_history_main_acc")) document.getElementById("profile_history_main_acc").textContent = `${accVal}%`
            if(document.getElementById("profile_hero_main_acc")) document.getElementById("profile_hero_main_acc").textContent = `正確率 ${accVal}%`
        }
        if(typeof stats.avg_challenge_wpm === "number" && stats.avg_challenge_wpm > 0){
            const cwpm = Math.round(stats.avg_challenge_wpm)
            if(document.getElementById("profile_history_challenge_wpm")) document.getElementById("profile_history_challenge_wpm").textContent = `${cwpm} WPM`
            if(document.getElementById("profile_hero_challenge_wpm")) document.getElementById("profile_hero_challenge_wpm").textContent = `${cwpm} WPM`
        }
        if(typeof stats.avg_challenge_acc === "number" && stats.avg_challenge_acc > 0){
            const cacc = Math.round(stats.avg_challenge_acc)
            if(document.getElementById("profile_history_challenge_acc")) document.getElementById("profile_history_challenge_acc").textContent = `${cacc}%`
            if(document.getElementById("profile_hero_challenge_acc")) document.getElementById("profile_hero_challenge_acc").textContent = `正確率 ${cacc}%`
        }

        if(copyPublicBtn && stats.public_id){
            copyPublicBtn.classList.remove("is_hidden")
            copyPublicBtn.onclick = function(){
                const url = `${window.location.origin}${window.location.pathname.replace(/[^/]*$/, "")}TCTC2-0-view_profile.html?id=${encodeURIComponent(stats.public_id)}`
                if(navigator.clipboard && navigator.clipboard.writeText){
                    navigator.clipboard.writeText(url).then(function(){
                        Show_Profile_Toast("已複製公開個人檔案連結", false)
                    }).catch(function(){
                        Show_Profile_Toast("複製失敗，請手動複製網址", true)
                    })
                } else {
                    Show_Profile_Toast("瀏覽器不支援自動複製", true)
                }
            }
        }

        if(leaderboardToggleEl){
            leaderboardToggleEl.checked = !(stats.hide_from_leaderboard === true)
            leaderboardToggleEl.disabled = false
        }

        if(profileViewToggleEl){
            profileViewToggleEl.checked = !(stats.hide_profile_view === true)
            profileViewToggleEl.disabled = false
        }
    })
}

function Toggle_Leaderboard_Visibility(is_visible){
    const toggleEl = document.getElementById("profile_leaderboard_toggle")

    if(typeof Set_Own_Leaderboard_Visibility !== "function"){
        Show_Profile_Toast("更新失敗，請重新整理頁面再試一次", true)

        if(toggleEl) toggleEl.checked = !is_visible
        return
    }

    const should_hide = !is_visible

    Set_Own_Leaderboard_Visibility(should_hide, function(success){
        if(!success){
            Show_Profile_Toast("更新排行榜顯示設定失敗，請稍後再試", true)
            if(toggleEl) toggleEl.checked = !is_visible
            return
        }

        Show_Profile_Toast(should_hide ? "已從排行榜隱藏你的成績" : "已恢復在排行榜上顯示", false)
    })
}

function Toggle_Profile_Visibility(is_public){
    const toggleEl = document.getElementById("profile_view_toggle")

    if(typeof Set_Own_Profile_Visibility !== "function"){
        Show_Profile_Toast("更新失敗，請重新整理頁面再試一次", true)
        if(toggleEl) toggleEl.checked = !is_public
        return
    }

    const should_hide = !is_public

    Set_Own_Profile_Visibility(should_hide, function(success){
        if(!success){
            Show_Profile_Toast("更新個人資料公開設定失敗，請稍後再試", true)
            if(toggleEl) toggleEl.checked = !is_public
            return
        }

        Show_Profile_Toast(should_hide ? "已將個人資料設為不公開" : "已將個人資料設為公開", false)
    })
}

function Show_Delete_Confirm(){
    const confirmEl = document.getElementById("profile_delete_confirm")
    if(confirmEl) confirmEl.classList.remove("is_hidden")
}

function Hide_Delete_Confirm(){
    const confirmEl = document.getElementById("profile_delete_confirm")
    if(confirmEl) confirmEl.classList.add("is_hidden")
}

function Clear_Local_Player_Data(){
    const KEYS_TO_REMOVE = [
        "username", "intro",
        "wpm_sum", "wpm_times", "average_wpm",
        "acc_sum", "acc_times", "average_acc",
        "average_challenge_wpm", "average_challenge_acc",
        "tctc2.0-saved_difficulty",
        "tctc2.0-saved_challenge_difficulty",
        "tctc2.0-saved_challenge_seconds",
        "tctc2.0-saved_challenge_stage",
        "tctc2.0-challenge_history",
        "tctc2.0-challenge_total_points",
        "tctc2.0-profile_avatar"

    ]
    KEYS_TO_REMOVE.forEach(function(key){
        localStorage.removeItem(key)
    })
}

function Init_Logout_Zone_Visibility(){
    const zoneEl = document.getElementById("profile_logout_zone")
    if(!zoneEl) return

    const is_logged_in = (typeof Get_Current_Account_Uid === "function") && !!Get_Current_Account_Uid()
    zoneEl.classList.toggle("is_hidden", !is_logged_in)
}

function Logout_And_Clear_Clicked(){
    const btnEl = document.getElementById("profile_logout_clear_btn")

    if(typeof Logout_And_Clear_Guest_Backup !== "function"){
        Show_Profile_Toast("系統暫時無法登出，請重新整理頁面再試一次", true)
        return
    }

    if(btnEl){
        btnEl.disabled = true
        btnEl.textContent = "處理中..."
    }

    Logout_And_Clear_Guest_Backup(function(success){
        if(!success){
            Show_Profile_Toast("登出失敗，請稍後再試一次", true)
            if(btnEl){
                btnEl.disabled = false
                btnEl.textContent = "登出並清除這台裝置的訪客紀錄"
            }
            return
        }

        window.location.reload()
    })
}

function Delete_All_Data_Clicked(){
    const confirmBtnEl = document.getElementById("profile_delete_confirm_btn")

    if(typeof Delete_All_Player_Data !== "function"){
        Show_Profile_Toast("系統暫時無法刪除資料，請重新整理頁面再試一次", true)
        return
    }

    if(confirmBtnEl){
        confirmBtnEl.disabled = true
        confirmBtnEl.textContent = "刪除中..."
    }

    Delete_All_Player_Data(function(success){
        if(!success){
            Show_Profile_Toast("刪除失敗，請稍後再試一次", true)
            if(confirmBtnEl){
                confirmBtnEl.disabled = false
                confirmBtnEl.textContent = "確認刪除"
            }
            return
        }

        Clear_Local_Player_Data()
        Show_Profile_Toast("資料已全部刪除", false)

        setTimeout(function(){
            window.location.reload()
        }, 900)
    })
}

document.addEventListener("DOMContentLoaded", function(){
    Init_Profile_Tabs()
    Load_Cloud_Player_Stats()
    Init_Logout_Zone_Visibility()
    Init_Typing_Sound_Toggle()
    Init_Typing_Prefs()
    Init_Theme_Picker()
    Init_Hero_Edit_Shortcuts()
})

function Init_Hero_Edit_Shortcuts(){
    function jumpToField(inputEl){
        if(!inputEl) return
        const generalTab = document.querySelector('[data-profile-tab="general"]')
        if(generalTab && !generalTab.classList.contains("is_active")){
            generalTab.click()
        }
        inputEl.scrollIntoView({ behavior: "smooth", block: "center" })
        setTimeout(function(){
            inputEl.focus({ preventScroll: true })
            if(typeof inputEl.select === "function") inputEl.select()
            inputEl.classList.remove("is_shortcut_flash")
            void inputEl.offsetWidth
            inputEl.classList.add("is_shortcut_flash")
            setTimeout(function(){ inputEl.classList.remove("is_shortcut_flash") }, 950)
        }, 120)
    }

    const nameShortcutBtn = document.getElementById("profile_hero_name_shortcut")
    if(nameShortcutBtn){
        nameShortcutBtn.addEventListener("click", function(){
            jumpToField(profile_input_block)
        })
    }

    const introShortcutEl = document.getElementById("profile_hero_intro")
    if(introShortcutEl){
        introShortcutEl.addEventListener("click", function(){
            jumpToField(profile_intro_input_block)
        })
        introShortcutEl.addEventListener("keydown", function(e){
            if(e.key === "Enter" || e.key === " "){
                e.preventDefault()
                jumpToField(profile_intro_input_block)
            }
        })
    }

    if(profile_input_block){
        profile_input_block.addEventListener("keydown", function(e){
            if(e.key === "Enter" && !e.isComposing){
                e.preventDefault()
                Update_profile()
            }
        })
        const warningEl = document.getElementById("profile_username_warning")
        if(warningEl && typeof Attach_Username_Live_Check === "function"){
            Attach_Username_Live_Check(profile_input_block, warningEl)
        }
    }
}

function Init_Profile_Tabs(){
    const btns = Array.from(document.querySelectorAll("[data-profile-tab]"))
    const panels = Array.from(document.querySelectorAll("[data-profile-panel]"))
    if(!btns.length || !panels.length) return

    function activate(tabId){
        const valid = btns.some(function(b){ return b.dataset.profileTab === tabId })
        const target = valid ? tabId : "general"
        btns.forEach(function(b){
            const on = b.dataset.profileTab === target
            b.classList.toggle("is_active", on)
            b.setAttribute("aria-selected", on ? "true" : "false")
        })
        panels.forEach(function(p){
            p.classList.toggle("is_active", p.dataset.profilePanel === target)
        })
    }

    btns.forEach(function(btn){
        btn.addEventListener("click", function(){
            const tab = btn.dataset.profileTab
            activate(tab)
            if(window.history && window.history.replaceState){
                window.history.replaceState(null, "", "#" + tab)
            }
        })
    })

    const initialHash = (window.location.hash || "").replace("#", "")
    if(initialHash) activate(initialHash)
}

function Init_Typing_Prefs(){
    if(typeof TCTC_USER_PREFS === "undefined") return

    function bindSegmented(groupId, getter, setter, onUpdated){
        const group = document.getElementById(groupId)
        if(!group) return
        const render = function(){
            const cur = getter()
            group.querySelectorAll(".profile_seg_btn").forEach(function(btn){
                btn.classList.toggle("is_active", btn.dataset.prefValue === cur)
            })
        }
        group.querySelectorAll(".profile_seg_btn").forEach(function(btn){
            btn.addEventListener("click", function(){
                const val = btn.dataset.prefValue
                if(!val) return
                setter(val)
                render()
                if(typeof onUpdated === "function") onUpdated(val)
                Show_Profile_Toast("設定已儲存", false)
            })
        })
        render()
    }

    const updatePreview = function(){
        const box = document.getElementById("profile_font_preview_box")
        if(!box) return
        const size = TCTC_USER_PREFS.getFontSize()
        const family = TCTC_USER_PREFS.getFontFamily()
        box.dataset.previewSize = size
        box.dataset.previewFamily = family
    }

    bindSegmented("profile_pref_font_size",
        function(){ return TCTC_USER_PREFS.getFontSize() },
        function(v){ TCTC_USER_PREFS.setFontSize(v) },
        updatePreview
    )
    bindSegmented("profile_pref_font_family",
        function(){ return TCTC_USER_PREFS.getFontFamily() },
        function(v){ TCTC_USER_PREFS.setFontFamily(v) },
        updatePreview
    )
    bindSegmented("profile_pref_medium_input",
        function(){ return TCTC_USER_PREFS.getMediumInputMode() },
        function(v){ TCTC_USER_PREFS.setMediumInputMode(v) }
    )
    bindSegmented("profile_pref_tut_os",
        function(){ return TCTC_USER_PREFS.getTutorialOs() },
        function(v){ TCTC_USER_PREFS.setTutorialOs(v) }
    )
    updatePreview()

    const showKbEl = document.getElementById("profile_pref_show_kb")
    if(showKbEl){
        showKbEl.checked = TCTC_USER_PREFS.getShowKeyboard()
        showKbEl.addEventListener("change", function(){
            TCTC_USER_PREFS.setShowKeyboard(showKbEl.checked)
            Show_Profile_Toast(showKbEl.checked ? "預設顯示模擬鍵盤" : "預設收合模擬鍵盤", false)
        })
    }

    const focusEl = document.getElementById("profile_pref_focus_hide_live")
    if(focusEl){
        focusEl.checked = TCTC_USER_PREFS.getFocusHideLive()
        focusEl.addEventListener("change", function(){
            TCTC_USER_PREFS.setFocusHideLive(focusEl.checked)
            Show_Profile_Toast(focusEl.checked ? "已開啟專注模式" : "已關閉專注模式", false)
        })
    }
}

function Init_Theme_Picker(){
    const gridEl = document.getElementById("profile_theme_grid")
    if(!gridEl) return

    if(typeof TCTC_THEME === "undefined"){
        return
    }

    const themes = TCTC_THEME.THEMES
    const currentId = TCTC_THEME.getCurrent()

    gridEl.innerHTML = Object.keys(themes).map(function(id){
        const t = themes[id]
        const isActive = (id === currentId)
        return `
            <div class="profile_theme_option${isActive ? " profile_theme_option_active" : ""}"
                 data-theme-id="${id}"
                 role="button"
                 aria-label="切換為${t.name}主題">
                <div class="profile_theme_swatch">
                    <div class="profile_theme_swatch_fill" style="background: linear-gradient(135deg, ${t.darker} 0%, ${t.darker} 50%, ${t.accent} 50%, ${t.accent} 100%);"></div>
                </div>
                <div class="profile_theme_name">${t.name}</div>
                <div class="profile_theme_desc">${t.desc}</div>
            </div>
        `
    }).join("")

    gridEl.querySelectorAll(".profile_theme_option").forEach(function(el){
        el.addEventListener("click", function(){
            const themeId = el.dataset.themeId
            TCTC_THEME.save(themeId)

            gridEl.querySelectorAll(".profile_theme_option").forEach(function(opt){
                opt.classList.remove("profile_theme_option_active")
            })
            el.classList.add("profile_theme_option_active")
        })
    })
}

function Init_Typing_Sound_Toggle(){
    const toggleEl = document.getElementById("profile_typing_sound_toggle")
    if(!toggleEl) return

    if(typeof Get_Typing_Sound_Enabled !== "function"){
        return
    }
    toggleEl.checked = Get_Typing_Sound_Enabled()
    Init_Typing_Sound_Style_Selector()
}

function Init_Typing_Sound_Style_Selector(){
    if(typeof Init_Typing_Sound === "function") Init_Typing_Sound()

    const grid = document.getElementById("profile_sound_style_grid")
    if(!grid || typeof Get_Typing_Sound_Style !== "function") return

    function renderActive(){
        const cur = Get_Typing_Sound_Style()
        grid.querySelectorAll(".profile_sound_style_btn").forEach(function(btn){
            btn.classList.toggle("is_active", btn.dataset.soundStyle === cur)
        })
    }

    grid.querySelectorAll(".profile_sound_style_btn").forEach(function(btn){
        btn.addEventListener("click", function(){
            const next = btn.dataset.soundStyle
            if(!next) return
            if(typeof Preview_Typing_Sound_Style === "function"){
                Preview_Typing_Sound_Style(next)
            } else if(typeof Set_Typing_Sound_Style === "function"){
                Set_Typing_Sound_Style(next)
            }
            renderActive()
            Show_Profile_Toast("已切換鍵盤音效：" + btn.textContent.trim(), false)
        })
    })

    const previewBtn = document.getElementById("profile_sound_preview_btn")
    if(previewBtn){
        previewBtn.addEventListener("click", function(){
            if(typeof Preview_Typing_Sound_Style === "function"){
                Preview_Typing_Sound_Style(Get_Typing_Sound_Style())
            }
        })
    }

    const volSlider = document.getElementById("profile_sound_volume_slider")
    const volVal = document.getElementById("profile_sound_volume_val")
    if(volSlider && typeof Get_Typing_Sound_Volume === "function"){
        const curVol = Get_Typing_Sound_Volume()
        volSlider.value = String(curVol)
        if(volVal) volVal.textContent = `${curVol}%`

        volSlider.addEventListener("input", function(){
            const v = Set_Typing_Sound_Volume(volSlider.value)
            if(volVal) volVal.textContent = `${v}%`
        })
        volSlider.addEventListener("change", function(){
            const v = Set_Typing_Sound_Volume(volSlider.value)
            if(volVal) volVal.textContent = `${v}%`
            if(v > 0 && typeof Play_Correct_Sound === "function"){
                if(typeof Init_Typing_Sound === "function") Init_Typing_Sound()
                Play_Correct_Sound()
            }
        })
    }

    renderActive()
}

function Toggle_Typing_Sound(is_enabled){
    if(typeof Set_Typing_Sound_Enabled !== "function"){
        Show_Profile_Toast("更新失敗，請重新整理頁面再試一次", true)
        return
    }
    Set_Typing_Sound_Enabled(is_enabled)
    Show_Profile_Toast(is_enabled ? "已開啟打字音效" : "已關閉打字音效", false)
}

const AVATAR_STORAGE_KEY = "tctc2.0-profile_avatar"

const AVATAR_TARGET_SIZE = 160

const AVATAR_JPEG_QUALITY = 0.8

const avatar_preview_el = document.getElementById("profile_avatar_preview")
const avatar_placeholder_el = document.getElementById("profile_avatar_placeholder")
const avatar_img_el = document.getElementById("profile_avatar_img")
const hero_avatar_placeholder_el = document.getElementById("profile_hero_avatar_placeholder")
const hero_avatar_img_el = document.getElementById("profile_hero_avatar_img")
const avatar_input_el = document.getElementById("profile_avatar_input")
const avatar_remove_btn_el = document.getElementById("profile_avatar_remove_btn")

function Render_Avatar_Preview(data_url){
    const pairs = [
        { img: avatar_img_el, placeholder: avatar_placeholder_el },
        { img: hero_avatar_img_el, placeholder: hero_avatar_placeholder_el }
    ]
    pairs.forEach(function(pair){
        if(!pair.img || !pair.placeholder) return
        if(data_url){
            pair.img.src = data_url
            pair.img.style.display = "block"
            pair.placeholder.style.display = "none"
        } else {
            pair.img.removeAttribute("src")
            pair.img.style.display = "none"
            pair.placeholder.style.display = "block"
        }
    })
}

Render_Avatar_Preview(localStorage.getItem(AVATAR_STORAGE_KEY))

function Resize_Image_To_Avatar(file, callback){
    const reader = new FileReader()

    reader.onerror = function(){
        callback(null)
    }

    reader.onload = function(){
        const img = new Image()

        img.onerror = function(){
            callback(null)
        }

        img.onload = function(){
            const canvas = document.createElement("canvas")
            canvas.width = AVATAR_TARGET_SIZE
            canvas.height = AVATAR_TARGET_SIZE
            const ctx = canvas.getContext("2d")

            const min_side = Math.min(img.width, img.height)
            const crop_x = (img.width - min_side) / 2
            const crop_y = (img.height - min_side) / 2

            ctx.drawImage(
                img,
                crop_x, crop_y, min_side, min_side,
                0, 0, AVATAR_TARGET_SIZE, AVATAR_TARGET_SIZE
            )

            const data_url = canvas.toDataURL("image/jpeg", AVATAR_JPEG_QUALITY)
            callback(data_url)
        }

        img.src = reader.result
    }

    reader.readAsDataURL(file)
}

if(avatar_input_el){
    avatar_input_el.addEventListener("change", function(){
        const file = avatar_input_el.files && avatar_input_el.files[0]
        if(!file) return

        if(!file.type.startsWith("image/")){
            Show_Profile_Toast("請選擇圖片檔案", true)
            avatar_input_el.value = "" // 清空選擇，避免使用者選同一個檔案時 change 事件不會再次觸發
            return
        }

        Resize_Image_To_Avatar(file, function(data_url){
            if(!data_url){
                Show_Profile_Toast("頭像解析度太高了，換一張圖片試試", true)
                avatar_input_el.value = ""
                return
            }

            // ===== 【新增】localStorage.setItem 可能會因為超過容量上限而丟出例外 =====
            // 雖然已經壓縮過，正常情況下一張 160x160 的 JPEG 縮圖只有幾十 KB，
            // 幾乎不可能塞爆，但還是要用 try/catch 包起來，避免真的遇到極端情況
            // （例如瀏覽器的隱私瀏覽模式限制更嚴格的容量）時，讓整頁 JS 直接報錯中斷
            try{
                localStorage.setItem(AVATAR_STORAGE_KEY, data_url)
                Render_Avatar_Preview(data_url)
                Show_Profile_Toast("頭像已更新", false)
            }
            catch(error){
                Show_Profile_Toast("頭像儲存失敗，可能是瀏覽器儲存空間已滿", true)
            }

            avatar_input_el.value = "" // 清空選擇，讓使用者可以重選同一張圖片（觸發 change 事件）
        })
    })
}

if(avatar_remove_btn_el){
    avatar_remove_btn_el.addEventListener("click", function(){

        const had_avatar = !!localStorage.getItem(AVATAR_STORAGE_KEY)

        localStorage.removeItem(AVATAR_STORAGE_KEY)
        Render_Avatar_Preview(null)

        if(had_avatar){
            Show_Profile_Toast("已移除頭像", false)
        }
        else{
            Show_Profile_Toast("啊你就沒設定頭像是要移除什麼", false)
        }
    })
}