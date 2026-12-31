let _achv_cached_streak = null
let _achv_cached_stats = null
let _achv_active_category = "all"
let _achv_active_status = "all"

function ACHV_Evaluate_Item(achv, streakData, statsData){
    const data = achv.dataSource === "streak" ? streakData : statsData
    const value = achv.getValue ? achv.getValue(data) : (data ? (data[achv.metric] || 0) : 0)
    const unlockedCount = ACHV_Get_Tier_Index(value, achv.thresholds)
    const maxTiers = achv.thresholds.length
    const isLocked = unlockedCount === 0
    const isMaxed = unlockedCount >= maxTiers
    const displayTier = (typeof ACHV_Get_Display_Tier_Index === "function")
        ? ACHV_Get_Display_Tier_Index(achv, unlockedCount)
        : unlockedCount
    const fillPercent = ACHV_Get_Tier_Progress_Percent(value, achv.thresholds, unlockedCount)
    const nextTierForXp = isMaxed ? 0 : (achv.isSecret ? (achv.rewardTier || 3) : (unlockedCount + 1))
    const nextXp = isMaxed
        ? 0
        : (typeof achv.xpReward === "number"
            ? achv.xpReward
            : ((typeof ACHV_Get_Tier_XP === "function" && nextTierForXp > 0)
                ? ACHV_Get_Tier_XP(nextTierForXp, !!achv.isSecret)
                : 0))

    return {
        achv: achv,
        value: value,
        unlockedCount: unlockedCount,
        maxTiers: maxTiers,
        isLocked: isLocked,
        isMaxed: isMaxed,
        displayTier: displayTier,
        fillPercent: fillPercent,
        nextXp: nextXp
    }
}

function ACHV_Build_Badge_HTML(evalItem){
    const achv = evalItem.achv
    const tierClass = ACHV_TIER_CLASSES[evalItem.displayTier]
    const tierTitle = achv.isSecret
        ? (evalItem.isLocked ? "未解鎖" : "彩蛋")
        : ACHV_TIER_TITLES_DEFAULT[evalItem.displayTier]

    const displayName = (achv.isSecret && evalItem.isLocked) ? "？？？" : achv.name
    const displayDesc = (achv.isSecret && evalItem.isLocked) ? "" : (achv.desc || "")

    const xpTextHTML = (!evalItem.isMaxed && !achv.isSecret && evalItem.nextXp > 0)
        ? `<span class="achv_xp_text">+${evalItem.nextXp} XP</span>`
        : ""

    const progressRight = achv.isSecret
        ? (evalItem.isMaxed ? "已達成" : "未達成")
        : (evalItem.isMaxed
            ? `已滿階 · ${achv.format(evalItem.value)}`
            : `${achv.format(evalItem.value)} / ${achv.format(achv.thresholds[evalItem.unlockedCount])}`)

    let dotsHTML = ""
    if(!achv.isSecret && achv.thresholds.length > 1){
        dotsHTML = `<div class="achv_tier_dots" aria-label="四階進度">` + achv.thresholds.map(function(th, idx){
            const tierIdx = idx + 1
            const reached = evalItem.unlockedCount >= tierIdx
            const cls = reached ? `is_reached ${ACHV_TIER_CLASSES[tierIdx]}` : ""
            const tip = `${ACHV_TIER_TITLES_DEFAULT[tierIdx]}：${achv.format(th)}`
            return `<span class="achv_tier_dot ${cls}" title="${tip}"></span>`
        }).join("") + `</div>`
    }

    return `
        <div class="achv_badge_row ${evalItem.isLocked ? "achv_badge_is_locked" : ""} ${evalItem.isMaxed ? "achv_badge_is_maxed" : ""} ${achv.isSecret ? "achv_badge_is_secret" : ""}">
            <div class="pach_medal achv_medal_row ${tierClass}">${achv.icon}</div>
            <div class="achv_badge_info">
                <div class="achv_badge_info_top">
                    <span class="achv_badge_name">${displayName}</span>
                    <div class="achv_badge_right_meta">
                        ${!evalItem.isLocked ? `<span class="achv_badge_tier_text ${tierClass}">${tierTitle}</span>` : ""}
                        ${xpTextHTML}
                    </div>
                </div>
                ${displayDesc ? `<p class="achv_badge_desc">${displayDesc}</p>` : ""}
                ${!achv.isSecret ? `
                <div class="achv_badge_progress_track">
                    <div class="achv_badge_progress_fill ${tierClass}" style="width:${evalItem.fillPercent}%;"></div>
                </div>` : ""}
                <div class="achv_badge_foot">
                    ${dotsHTML}
                    <span class="achv_badge_caption">${progressRight}</span>
                </div>
            </div>
        </div>
    `
}

function ACHV_Render_Near_Section(allEvaluated){
    const sectionEl = document.getElementById("achv_near_section")
    const gridEl = document.getElementById("achv_near_grid")
    if(!sectionEl || !gridEl) return

    const candidates = allEvaluated
        .filter(function(item){
            return !item.achv.isSecret && !item.isMaxed && item.fillPercent > 0
        })
        .sort(function(a, b){
            return b.fillPercent - a.fillPercent
        })
        .slice(0, 3)

    if(candidates.length === 0){
        sectionEl.classList.add("is_hidden")
        return
    }

    sectionEl.classList.remove("is_hidden")
    gridEl.innerHTML = candidates.map(function(item){
        const nextTierIdx = item.unlockedCount + 1
        const nextTierClass = ACHV_TIER_CLASSES[nextTierIdx]
        const nextTarget = item.achv.format(item.achv.thresholds[item.unlockedCount])
        return `
            <div class="achv_near_card">
                <div class="achv_near_card_top">
                    <div class="pach_medal achv_near_medal ${nextTierClass}">${item.achv.icon}</div>
                    <div class="achv_near_meta">
                        <div class="achv_near_name">${item.achv.name}</div>
                        <div class="achv_near_subrow">
                            <span class="achv_near_target">${item.achv.format(item.value)} / ${nextTarget}</span>
                            <span class="achv_xp_text">+${item.nextXp} XP</span>
                        </div>
                    </div>
                </div>
                <div class="achv_badge_progress_track">
                    <div class="achv_badge_progress_fill ${nextTierClass}" style="width:${item.fillPercent}%;"></div>
                </div>
            </div>
        `
    }).join("")
}

function ACHV_Render_Filter_Tabs(streakData, statsData){
    const catTabsEl = document.getElementById("achv_cat_tabs")
    if(!catTabsEl) return

    let allUnlocked = 0
    let allTotal = 0
    const catMeta = ACHV_CATEGORIES.map(function(c){
        let u = 0
        let t = 0
        c.achievements.forEach(function(achv){
            const ev = ACHV_Evaluate_Item(achv, streakData, statsData)
            u += ev.unlockedCount
            t += ev.maxTiers
        })
        allUnlocked += u
        allTotal += t
        return { key: c.key, title: c.title, countText: `${u}/${t}` }
    })

    const tabs = [{ key: "all", title: "全部成就", countText: `${allUnlocked}/${allTotal}` }].concat(catMeta)

    catTabsEl.innerHTML = tabs.map(function(t){
        const active = _achv_active_category === t.key ? "is_active" : ""
        return `<button type="button" class="achv_cat_tab_btn ${active}" data-achv-cat="${t.key}"><span class="achv_cat_tab_label">${t.title}</span><span class="achv_cat_tab_count">${t.countText}</span></button>`
    }).join("")

    const headingEl = document.getElementById("achv_active_heading")
    if(headingEl){
        const cur = tabs.find(function(t){ return t.key === _achv_active_category }) || tabs[0]
        headingEl.textContent = cur.title
    }

    catTabsEl.querySelectorAll(".achv_cat_tab_btn").forEach(function(btn){
        btn.addEventListener("click", function(){
            _achv_active_category = btn.dataset.achvCat || "all"
            ACHV_Render_Filter_Tabs(_achv_cached_streak, _achv_cached_stats)
            if(_achv_cached_streak !== null || _achv_cached_stats !== null){
                ACHV_Render_Categories_List(_achv_cached_streak, _achv_cached_stats)
            }
        })
    })
}

function ACHV_Init_Status_Tabs(){
    const statusWrap = document.getElementById("achv_status_tabs")
    if(!statusWrap) return
    statusWrap.querySelectorAll(".achv_status_btn").forEach(function(btn){
        btn.addEventListener("click", function(){
            _achv_active_status = btn.dataset.achvStatus || "all"
            statusWrap.querySelectorAll(".achv_status_btn").forEach(function(b){
                b.classList.toggle("is_active", b === btn)
            })
            if(_achv_cached_streak !== null || _achv_cached_stats !== null){
                ACHV_Render_Categories_List(_achv_cached_streak, _achv_cached_stats)
            }
        })
    })
}

function ACHV_Render_Categories_List(streakData, statsData){
    const categoriesEl = document.getElementById("achv_categories")
    if(!categoriesEl) return

    const blocks = []
    ACHV_CATEGORIES.forEach(function(category){
        if(_achv_active_category !== "all" && _achv_active_category !== category.key) return

        const evaluatedList = category.achievements.map(function(achv){
            return ACHV_Evaluate_Item(achv, streakData, statsData)
        })

        let categoryUnlocked = 0
        let categoryTotal = 0
        evaluatedList.forEach(function(ev){
            categoryUnlocked += ev.unlockedCount
            categoryTotal += ev.maxTiers
        })

        const filteredList = evaluatedList.filter(function(ev){
            if(_achv_active_status === "in_progress") return !ev.isMaxed
            if(_achv_active_status === "maxed") return ev.isMaxed
            return true
        })

        if(filteredList.length === 0) return

        const percent = categoryTotal > 0 ? Math.round((categoryUnlocked / categoryTotal) * 100) : 0
        blocks.push(`
            <div class="achv_category_block">
                <div class="achv_category_head">
                    <h2 class="achv_category_title">
                        <span class="achv_category_title_icon">${category.titleIcon}</span>${category.title}
                    </h2>
                    <div class="achv_category_progress_wrap">
                        <div class="achv_category_progress_track">
                            <div class="achv_category_progress_fill" style="width:${percent}%;"></div>
                        </div>
                        <span class="achv_category_progress_text">${categoryUnlocked}/${categoryTotal}</span>
                    </div>
                </div>
                <div class="achv_badge_list">${filteredList.map(ACHV_Build_Badge_HTML).join("")}</div>
            </div>
        `)
    })

    categoriesEl.innerHTML = blocks.length > 0
        ? blocks.join("")
        : `<div class="achv_empty_filter_box">目前篩選條件下沒有對應的成就項目</div>`
}

function ACHV_Build_Streak_Hint(streakData){
    if(!streakData) return ""

    const current = streakData.current_streak || 0
    if(current === 0){
        return "尚未有登入紀錄，明天再回來就會開始累積囉！"
    }
    if(current === 1){
        return "今天是新的開始，明天再登入就會累積成 2 天連續！"
    }
    if(current >= 3){
        return `已經連續 ${current} 天（已解鎖每週一次自動保簽），明天記得回來維持紀錄！`
    }
    return `已經連續 ${current} 天，明天記得回來維持紀錄！`
}

function ACHV_Get_Player_Stats(){
    return new Promise(function(resolve){
        if(typeof Get_Anon_Id !== "function" || typeof tctc_db === "undefined"){
            resolve({})
            return
        }

        const anon_id = Get_Anon_Id()
        const wait_online = (typeof Wait_For_Online_Time_Sync === "function")
            ? Wait_For_Online_Time_Sync
            : function(cb){ cb() }
        const wait_views = (typeof Wait_For_Page_Views_Sync === "function")
            ? Wait_For_Page_Views_Sync
            : function(cb){ cb() }

        wait_online(function(){
            wait_views(function(){
                tctc_db.ref(`player_stats/${anon_id}`).once("value")
                    .then(function(snapshot){
                        resolve(snapshot.val() || {})
                    })
                    .catch(function(error){
                        console.warn("[achievements] 讀取打字成就資料失敗：", error.message)
                        resolve({})
                    })
            })
        })
    })
}

function ACHV_Render_All(streakData, statsData){
    _achv_cached_streak = streakData
    _achv_cached_stats = statsData

    const currentEl = document.getElementById("achv_current_streak")
    const longestEl = document.getElementById("achv_longest_streak")
    const totalEl = document.getElementById("achv_total_days")
    const hintEl = document.getElementById("achv_streak_hint")

    if(currentEl) currentEl.textContent = streakData ? (streakData.current_streak || 0) : 0
    if(longestEl) longestEl.textContent = streakData ? (streakData.longest_streak || 0) : 0
    if(totalEl) totalEl.textContent = streakData ? (streakData.total_login_days || 0) : 0
    if(hintEl) hintEl.textContent = ACHV_Build_Streak_Hint(streakData)

    const allEvaluated = []
    let overallUnlocked = 0
    let overallTotal = 0
    const tierCounts = { 1: 0, 2: 0, 3: 0, 4: 0 }

    ACHV_CATEGORIES.forEach(function(category){
        category.achievements.forEach(function(achv){
            const ev = ACHV_Evaluate_Item(achv, streakData, statsData)
            allEvaluated.push(ev)
            overallUnlocked += ev.unlockedCount
            overallTotal += ev.maxTiers
            if(achv.isSecret){
                if(ev.unlockedCount > 0) tierCounts[ev.displayTier] = (tierCounts[ev.displayTier] || 0) + 1
            } else {
                for(let t = 1; t <= ev.unlockedCount; t++){
                    tierCounts[t] = (tierCounts[t] || 0) + 1
                }
            }
        })
    })

    const overviewCountEl = document.getElementById("achv_overview_count")
    const overviewFillEl = document.getElementById("achv_overview_fill")
    const overviewPercentEl = document.getElementById("achv_overview_percent")
    const ringFillEl = document.getElementById("achv_ring_fill")
    const overallPercent = overallTotal > 0 ? Math.round((overallUnlocked / overallTotal) * 100) : 0

    if(overviewCountEl) overviewCountEl.innerHTML = `${overallUnlocked} <span>/ ${overallTotal}</span>`
    if(overviewFillEl) overviewFillEl.style.width = `${overallPercent}%`
    if(overviewPercentEl) overviewPercentEl.textContent = `${overallPercent}%`
    if(ringFillEl){
        const circ = 2 * Math.PI * 32
        ringFillEl.style.strokeDasharray = circ.toFixed(2)
        ringFillEl.style.strokeDashoffset = (circ * (1 - overallPercent / 100)).toFixed(2)
    }

    const setCount = function(id, val){
        const el = document.getElementById(id)
        if(el) el.textContent = String(val)
    }
    setCount("achv_count_bronze", tierCounts[1])
    setCount("achv_count_silver", tierCounts[2])
    setCount("achv_count_gold", tierCounts[3])
    setCount("achv_count_platinum", tierCounts[4])

    ACHV_Render_Near_Section(allEvaluated)
    ACHV_Render_Filter_Tabs(streakData, statsData)
    ACHV_Render_Categories_List(streakData, statsData)

    return { unlocked: overallUnlocked, total: overallTotal }
}

document.addEventListener("DOMContentLoaded", function(){
    ACHV_Init_Status_Tabs()

    const streakPromise = (typeof TCTC_Get_Streak_Data === "function")
        ? TCTC_Get_Streak_Data()
        : Promise.resolve({ current_streak: 0, longest_streak: 0, total_login_days: 0, longest_gap_days: 0 })

    Promise.all([
        new Promise(function(resolve){ setTimeout(function(){ resolve(streakPromise) }, 450) }),
        ACHV_Get_Player_Stats()
    ]).then(function(results){
        const overview = ACHV_Render_All(results[0], results[1])

        if(typeof Sync_Achievements_Unlocked === "function" && overview){
            Sync_Achievements_Unlocked(overview.unlocked)
        }

        if(typeof ACHV_Notify_Diff === "function"){
            ACHV_Notify_Diff(results[0], results[1]).forEach(function(item){
                if(typeof ACHV_Notify_Show_Toast === "function") ACHV_Notify_Show_Toast(item)
            })
        }
    })
})
