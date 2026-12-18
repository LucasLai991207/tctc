const TCTC_STREAK_HOURS_MIN = 20 * 60 * 60 * 1000
const TCTC_STREAK_HOURS_MAX = 48 * 60 * 60 * 1000

const TCTC_ONE_DAY_MS = 24 * 60 * 60 * 1000

const TCTC_STREAK_BOUNDARY_BUFFER_MS = 1000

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

    _streak_sync_in_flight = Promise.all([
        statsRef.once("value"),
        _Get_Server_Now_Estimate()
    ]).then(function(results){
        const snapshot = results[0]
        const server_now = results[1]
        const current = snapshot.val() || {}

        return _Resolve_Default_Player_Fields(current).then(function(base_fields){

            if(!current.streak_last_ts){
                did_write_streak = true
                return statsRef.update(Object.assign({}, base_fields, {
                    streak_current: 1,
                    streak_longest: Math.max(1, current.streak_longest || 0),
                    streak_last_ts: firebase.database.ServerValue.TIMESTAMP,
                    streak_total_days: (current.streak_total_days || 0) + 1
                }))
            }

            const elapsed = server_now - current.streak_last_ts

            if(elapsed < TCTC_STREAK_HOURS_MIN + TCTC_STREAK_BOUNDARY_BUFFER_MS){

                if(Object.keys(base_fields).length > 0){
                    return statsRef.update(base_fields)
                }
                return
            }

            let update
            if(elapsed < TCTC_STREAK_HOURS_MAX - TCTC_STREAK_BOUNDARY_BUFFER_MS){

                const next_current = (current.streak_current || 0) + 1
                update = Object.assign({}, base_fields, {
                    streak_current: next_current,
                    streak_longest: Math.max(next_current, current.streak_longest || 0),
                    streak_last_ts: firebase.database.ServerValue.TIMESTAMP,
                    streak_total_days: (current.streak_total_days || 0) + 1
                })
            } else {

                const gap_days = Math.min(3650, Math.floor(elapsed / TCTC_ONE_DAY_MS))
                const is_new_gap_record = gap_days > (current.longest_gap_days || 0)

                update = Object.assign({}, base_fields, {
                    streak_current: 1,
                    streak_longest: Math.max(1, current.streak_longest || 1),
                    streak_last_ts: firebase.database.ServerValue.TIMESTAMP,
                    streak_total_days: (current.streak_total_days || 0) + 1
                })
                if(is_new_gap_record){
                    update.longest_gap_days = gap_days
                }
            }

            did_write_streak = true
            return statsRef.update(update)
        })
    }).then(function(){
        if(did_write_streak){
            if(typeof Sync_XP === "function" && typeof XP_CONFIG !== "undefined" && XP_CONFIG.actions.daily_login > 0){
                Sync_XP(XP_CONFIG.actions.daily_login)
            }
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
                    const is_broken = typeof val.streak_last_ts === "number"
                        && (server_now - val.streak_last_ts) >= TCTC_STREAK_HOURS_MAX
                    resolve({
                        current_streak: is_broken ? 0 : (val.streak_current || 0),
                        longest_streak: val.streak_longest || 0,
                        total_login_days: val.streak_total_days || 0,
                        longest_gap_days: val.longest_gap_days || 0
                    })
                })
                .catch(function(error){
                    console.warn("[login_streak] 讀取失敗：", error.message)
                    resolve({ current_streak: 0, longest_streak: 0, total_login_days: 0, longest_gap_days: 0 })
                })
        })
    })
}

document.addEventListener("DOMContentLoaded", function(){
    TCTC_Record_Daily_Login()
})