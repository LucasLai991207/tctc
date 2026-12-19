const TCTC_STREAK_HOURS_MIN = 20 * 60 * 60 * 1000
const TCTC_STREAK_HOURS_MAX = 48 * 60 * 60 * 1000
const TCTC_STREAK_FREEZE_MAX = 72 * 60 * 60 * 1000
const TCTC_STREAK_FREEZE_COOLDOWN_MS = 7 * 24 * 60 * 60 * 1000
const TCTC_STREAK_FREEZE_MIN_DAYS = 3

const TCTC_ONE_DAY_MS = 24 * 60 * 60 * 1000

const TCTC_STREAK_BOUNDARY_BUFFER_MS = 1000

function _Compute_Freeze_Status(streakDays, freezeLastTs, serverNow){
    const eligible = (streakDays || 0) >= TCTC_STREAK_FREEZE_MIN_DAYS
    if(!eligible){
        return { freeze_available: false, freeze_locked: true, freeze_cooldown_days: 0 }
    }
    if(typeof freezeLastTs === "number" && freezeLastTs > 0){
        const sinceFreeze = serverNow - freezeLastTs
        if(sinceFreeze < TCTC_STREAK_FREEZE_COOLDOWN_MS){
            const remainDays = Math.max(1, Math.ceil((TCTC_STREAK_FREEZE_COOLDOWN_MS - sinceFreeze) / TCTC_ONE_DAY_MS))
            return { freeze_available: false, freeze_locked: false, freeze_cooldown_days: remainDays }
        }
    }
    return { freeze_available: true, freeze_locked: false, freeze_cooldown_days: 0 }
}

let _streak_sync_in_flight = null

function Wait_For_Streak_Sync(callback) {
    if (_streak_sync_in_flight) {
        _streak_sync_in_flight.then(callback)
    } else {
        callback()
    }
}

function _Get_Server_Now_Estimate() {
    return tctc_db.ref(".info/serverTimeOffset").once("value")
        .then(function (snap) {
            const offset = typeof snap.val() === "number" ? snap.val() : 0
            return Date.now() + offset
        })
        .catch(function () {
            return Date.now()
        })
}

function _Resolve_Default_Player_Fields(current) {
    return new Promise(function (resolve) {
        const extra = {}
        if (!current.public_id && typeof Get_Public_Id === "function") {
            const pid = Get_Public_Id()
            if (pid) extra.public_id = pid
        }
        if (!current.name && typeof Get_Player_Display_Name === "function") {
            Get_Player_Display_Name(function (display_name) {
                if (display_name) extra.name = display_name
                resolve(extra)
            })
            return
        }
        resolve(extra)
    })
}

function TCTC_Record_Daily_Login(){
    if(typeof Get_Anon_Id !== "function" || typeof tctc_db === "undefined"){
        console.warn("[login_streak] 找不到 Get_Anon_Id / tctc_db，請確認有先載入 TCTC2-0-firebase.js")
        return
    }

    if(_streak_sync_in_flight) return

    const anon_id = Get_Anon_Id()
    if(!anon_id) return

    const statsRef = tctc_db.ref(`player_stats/${anon_id}`)
    let did_write_streak = false
    let used_freeze_this_login = false
    let written_streak_days = 1
    let latest_streak_summary = null

    const serverFirstPromise = (typeof _Call_TCTC_Server_Api === "function")
        ? _Call_TCTC_Server_Api("/api/sync-activity", { action: "login_streak" })
        : Promise.resolve({ fallback: true })

    _streak_sync_in_flight = serverFirstPromise.then(function(apiRes){
        if(apiRes && apiRes.ok && apiRes.data){
            const d = apiRes.data
            const nowMs = Date.now()
            did_write_streak = !!d.wrote
            used_freeze_this_login = !!d.used_freeze
            written_streak_days = Number(d.streak_current) || 1
            latest_streak_summary = Object.assign({
                current_streak: Number(d.streak_current) || 0,
                longest_streak: Number(d.streak_longest) || 0,
                total_login_days: Number(d.streak_total_days) || 0
            }, _Compute_Freeze_Status(Number(d.streak_current) || 0, d.streak_freeze_last_ts, nowMs))
            return
        }
        if(apiRes && !apiRes.fallback) return

        return Promise.all([
            statsRef.once("value"),
            _Get_Server_Now_Estimate()
        ]).then(function(results){
            const snapshot = results[0]
            const server_now = results[1]
            const current = snapshot.val() || {}

            return _Resolve_Default_Player_Fields(current).then(function(base_fields){

                if(!current.streak_last_ts){
                    did_write_streak = true
                    written_streak_days = 1
                    latest_streak_summary = Object.assign({
                        current_streak: 1,
                        longest_streak: Math.max(1, current.streak_longest || 0),
                        total_login_days: (current.streak_total_days || 0) + 1
                    }, _Compute_Freeze_Status(1, current.streak_freeze_last_ts, server_now))
                    return statsRef.update(Object.assign({}, base_fields, {
                        streak_current: 1,
                        streak_longest: latest_streak_summary.longest_streak,
                        streak_last_ts: firebase.database.ServerValue.TIMESTAMP,
                        streak_total_days: latest_streak_summary.total_login_days
                    }))
                }

                const elapsed = server_now - current.streak_last_ts

            if(elapsed < TCTC_STREAK_HOURS_MIN + TCTC_STREAK_BOUNDARY_BUFFER_MS){
                const curDays = current.streak_current || 1
                latest_streak_summary = Object.assign({
                    current_streak: curDays,
                    longest_streak: current.streak_longest || 1,
                    total_login_days: current.streak_total_days || 1
                }, _Compute_Freeze_Status(curDays, current.streak_freeze_last_ts, server_now))
                if(Object.keys(base_fields).length > 0){
                    return statsRef.update(base_fields)
                }
                return
            }

            const freezeStatusBefore = _Compute_Freeze_Status(current.streak_current || 0, current.streak_freeze_last_ts, server_now)
            const can_auto_freeze = elapsed >= TCTC_STREAK_HOURS_MAX
                && elapsed < TCTC_STREAK_FREEZE_MAX - TCTC_STREAK_BOUNDARY_BUFFER_MS
                && freezeStatusBefore.freeze_available

            let update
            if(elapsed < TCTC_STREAK_HOURS_MAX - TCTC_STREAK_BOUNDARY_BUFFER_MS){

                const next_current = (current.streak_current || 0) + 1
                written_streak_days = next_current
                latest_streak_summary = Object.assign({
                    current_streak: next_current,
                    longest_streak: Math.max(next_current, current.streak_longest || 0),
                    total_login_days: (current.streak_total_days || 0) + 1
                }, _Compute_Freeze_Status(next_current, current.streak_freeze_last_ts, server_now))
                update = Object.assign({}, base_fields, {
                    streak_current: next_current,
                    streak_longest: latest_streak_summary.longest_streak,
                    streak_last_ts: firebase.database.ServerValue.TIMESTAMP,
                    streak_total_days: latest_streak_summary.total_login_days
                })
            } else if(can_auto_freeze){

                const next_current = (current.streak_current || 0) + 1
                written_streak_days = next_current
                used_freeze_this_login = true
                latest_streak_summary = Object.assign({
                    current_streak: next_current,
                    longest_streak: Math.max(next_current, current.streak_longest || 0),
                    total_login_days: (current.streak_total_days || 0) + 1
                }, _Compute_Freeze_Status(next_current, server_now, server_now))
                update = Object.assign({}, base_fields, {
                    streak_current: next_current,
                    streak_longest: latest_streak_summary.longest_streak,
                    streak_last_ts: firebase.database.ServerValue.TIMESTAMP,
                    streak_total_days: latest_streak_summary.total_login_days,
                    streak_freeze_last_ts: firebase.database.ServerValue.TIMESTAMP
                })
            } else {

                const gap_days = Math.min(3650, Math.floor(elapsed / TCTC_ONE_DAY_MS))
                const is_new_gap_record = gap_days > (current.longest_gap_days || 0)
                written_streak_days = 1
                latest_streak_summary = Object.assign({
                    current_streak: 1,
                    longest_streak: Math.max(1, current.streak_longest || 1),
                    total_login_days: (current.streak_total_days || 0) + 1
                }, _Compute_Freeze_Status(1, current.streak_freeze_last_ts, server_now))

                update = Object.assign({}, base_fields, {
                    streak_current: 1,
                    streak_longest: latest_streak_summary.longest_streak,
                    streak_last_ts: firebase.database.ServerValue.TIMESTAMP,
                    streak_total_days: latest_streak_summary.total_login_days
                })
                if(is_new_gap_record){
                    update.longest_gap_days = gap_days
                }
            }

            did_write_streak = true
            return statsRef.update(update)
        })
        })
    }).then(function(){
        if(latest_streak_summary){
            try { localStorage.setItem("tctc_cached_streak", JSON.stringify(latest_streak_summary)) } catch(e){}
            window.dispatchEvent(new CustomEvent("tctc:streak-updated", { detail: latest_streak_summary }))
        }
        if(did_write_streak){
            if(typeof Sync_XP === "function" && typeof XP_CONFIG !== "undefined" && XP_CONFIG.actions.daily_login > 0){
                Sync_XP(XP_CONFIG.actions.daily_login, { action: "daily_login" })
            }
            TCTC_Show_Streak_Toast(written_streak_days, used_freeze_this_login)
            if(typeof ACHV_Schedule_Notify_Check === "function"){
                ACHV_Schedule_Notify_Check()
            }
        }
    }).catch(function(error){
        console.warn("[login_streak] 寫入被拒絕或失敗：", error.message)
    }).finally(function(){
        _streak_sync_in_flight = null
    })
}

function TCTC_Get_Streak_Data(){
    return new Promise(function(resolve){
        if(typeof Get_Anon_Id !== "function" || typeof tctc_db === "undefined"){
            resolve({ current_streak: 0, longest_streak: 0, total_login_days: 0, longest_gap_days: 0 })
            return
        }

        Wait_For_Streak_Sync(function(){
            const anon_id = Get_Anon_Id()
            Promise.all([
                tctc_db.ref(`player_stats/${anon_id}`).once("value"),
                _Get_Server_Now_Estimate()
            ]).then(function(results){
                    const val = results[0].val() || {}
                    const server_now = results[1]
                    const rawStreak = val.streak_current || 0
                    const freezeStatus = _Compute_Freeze_Status(rawStreak, val.streak_freeze_last_ts, server_now)
                    const maxAllowed = freezeStatus.freeze_available ? TCTC_STREAK_FREEZE_MAX : TCTC_STREAK_HOURS_MAX
                    const is_broken = typeof val.streak_last_ts === "number"
                        && (server_now - val.streak_last_ts) >= maxAllowed
                    const finalStreak = is_broken ? 0 : rawStreak
                    const finalFreeze = _Compute_Freeze_Status(finalStreak, val.streak_freeze_last_ts, server_now)
                    resolve(Object.assign({
                        current_streak: finalStreak,
                        longest_streak: val.streak_longest || 0,
                        total_login_days: val.streak_total_days || 0,
                        longest_gap_days: val.longest_gap_days || 0
                    }, finalFreeze))
                })
                .catch(function(error){
                    console.warn("[login_streak] 讀取失敗：", error.message)
                    resolve({ current_streak: 0, longest_streak: 0, total_login_days: 0, longest_gap_days: 0 })
                })
        })
    })
}

function TCTC_Show_Streak_Toast(streakDays, usedFreeze){
    if(!document.body) return
    const existing = document.getElementById("tctc_streak_toast")
    if(existing) existing.remove()

    const toast = document.createElement("div")
    toast.id = "tctc_streak_toast"
    toast.className = "tctc_streak_toast" + (usedFreeze ? " is_milestone" : "")
    const msg = usedFreeze
        ? `保簽生效！已自動延續連續第 ${streakDays} 天`
        : `今日已打卡 · 連續登入第 ${streakDays} 天`
    toast.innerHTML = `
        <div class="tctc_streak_toast_body">
            <span class="tctc_streak_toast_title">${msg}</span>
        </div>
        <button type="button" class="tctc_streak_toast_close" aria-label="關閉通知">&times;</button>
    `
    document.body.appendChild(toast)

    const closeBtn = toast.querySelector(".tctc_streak_toast_close")
    const dismiss = function(){
        toast.classList.remove("is_show")
        setTimeout(function(){ toast.remove() }, 200)
    }
    if(closeBtn) closeBtn.addEventListener("click", dismiss)

    requestAnimationFrame(function(){ toast.classList.add("is_show") })
    setTimeout(dismiss, 5200)
}

document.addEventListener("DOMContentLoaded", function(){
    TCTC_Record_Daily_Login()
})