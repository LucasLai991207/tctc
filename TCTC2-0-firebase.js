const firebaseConfig = {
    apiKey: "AIzaSyCoizdcDbOjUjsx1UNjbEzm2Px2YP7-S1Q",
    authDomain: "tctc-official.firebaseapp.com",
    databaseURL: "https://tctc-official-default-rtdb.asia-southeast1.firebasedatabase.app",
    projectId: "tctc-official",
    storageBucket: "tctc-official.firebasestorage.app",
    messagingSenderId: "1098169583658",
    appId: "1:1098169583658:web:dfdeae095ccefecc459b53"
}

if (!firebase.apps.length) {
    firebase.initializeApp(firebaseConfig)
}
const tctc_db = firebase.database()

let _tctc_current_auth_user = null
let _tctc_auth_ready_waiters = []
let _tctc_auth_flow_in_progress = false

const AUTH_ACCOUNT_UID_KEY = "tctc2.0-account_uid"
const AUTH_ACCOUNT_DISPLAY_KEY = "tctc2.0-account_display"
const AUTH_GUEST_BACKUP_KEY = "tctc2.0-guest_backup_anon_id"
const AUTH_REDIRECT_PENDING_KEY = "tctc2.0-auth_redirect_pending"
const AUTH_REDIRECT_INHERIT_KEY = "tctc2.0-auth_redirect_inherit"

function _Dispatch_Auth_State_Changed() {
    try { window.dispatchEvent(new CustomEvent("tctc:auth-state-changed")) } catch (e) {}
}

function _Sync_Auth_Local_State(user) {
    if (_tctc_auth_flow_in_progress) return

    if (user && !user.isAnonymous) {
        tctc_db.ref(`accounts/${user.uid}/anon_id`).once("value").then(function (snapshot) {
            if (_tctc_auth_flow_in_progress) return
            const account_anon_id = snapshot.val()
            if (account_anon_id) {
                localStorage.setItem(AUTH_ACCOUNT_UID_KEY, user.uid)
                localStorage.setItem(AUTH_ACCOUNT_DISPLAY_KEY, user.displayName || user.email || "已登入玩家")
                if (localStorage.getItem("tctc_anon_id") !== account_anon_id) {
                    Switch_Active_Identity(account_anon_id, _Dispatch_Auth_State_Changed)
                } else {
                    _Dispatch_Auth_State_Changed()
                }
                return
            }

            // 舊版半登入殘留狀態：自動補建 accounts/{uid} 對照表避免死路
            const is_google = !!(user.providerData && user.providerData[0] && user.providerData[0].providerId === "google.com")
            _Finish_Account_Write(user, is_google ? "google" : "email", _Generate_New_Anon_Id(), function () {
                _Dispatch_Auth_State_Changed()
            })
        }).catch(function (error) {
        })
        return
    }

    if (localStorage.getItem(AUTH_ACCOUNT_UID_KEY)) {
        localStorage.removeItem(AUTH_ACCOUNT_UID_KEY)
        localStorage.removeItem(AUTH_ACCOUNT_DISPLAY_KEY)
        _Dispatch_Auth_State_Changed()
    }
}

function _Tctc_Notify_Auth_Waiters(user) {
    _tctc_current_auth_user = user
    if (_tctc_auth_ready_waiters.length === 0) return
    const waiters = _tctc_auth_ready_waiters
    _tctc_auth_ready_waiters = []
    waiters.forEach(function (fn) { fn(user) })
}

let _tctc_anon_signin_retry_count = 0
function _Tctc_Try_Anonymous_Signin() {
    firebase.auth().signInAnonymously().then(function () {
        _tctc_anon_signin_retry_count = 0
    }).catch(function (error) {


        const is_environment_error = error && (
            error.code === "auth/unauthorized-domain" ||
            error.code === "auth/operation-not-supported-in-this-environment"
        )
        if (is_environment_error) {
            return
        }

        _tctc_anon_signin_retry_count++
        if (_tctc_anon_signin_retry_count > 5) {
            return
        }

        const delay_ms = Math.min(1000 * Math.pow(2, _tctc_anon_signin_retry_count - 1), 16000)
        setTimeout(_Tctc_Try_Anonymous_Signin, delay_ms)
    })
}

if (typeof firebase.auth === "function") {
    try {
        if (sessionStorage.getItem(AUTH_REDIRECT_PENDING_KEY) === "1") {
            _tctc_auth_flow_in_progress = true
            const redirect_should_inherit = (sessionStorage.getItem(AUTH_REDIRECT_INHERIT_KEY) === "1")
            sessionStorage.removeItem(AUTH_REDIRECT_PENDING_KEY)
            sessionStorage.removeItem(AUTH_REDIRECT_INHERIT_KEY)

            firebase.auth().getRedirectResult().then(function (result) {
                if (result && result.user) {
                    _Handle_Google_SignIn_User(result.user, redirect_should_inherit, function (ok) {
                        _tctc_auth_flow_in_progress = false
                        if (ok) {
                            const dn = localStorage.getItem("username") || localStorage.getItem(AUTH_ACCOUNT_DISPLAY_KEY) || "已登入玩家"
                            sessionStorage.setItem("tctc2.0-auth_toast_pending", "已登入：" + dn)
                            window.location.reload()
                        } else {
                            _Dispatch_Auth_State_Changed()
                        }
                    })
                } else {
                    _tctc_auth_flow_in_progress = false
                    _Sync_Auth_Local_State(firebase.auth().currentUser)
                }
            }).catch(function (error) {
                _tctc_auth_flow_in_progress = false
                _Sync_Auth_Local_State(firebase.auth().currentUser)
            })
        }
    } catch (e) {
        _tctc_auth_flow_in_progress = false
    }

    firebase.auth().onAuthStateChanged(function (user) {
        if (user) {
            _Tctc_Notify_Auth_Waiters(user)
            _Sync_Auth_Local_State(user)
            return
        }

        _tctc_current_auth_user = null
        _Sync_Auth_Local_State(null)
        _Tctc_Try_Anonymous_Signin()
    })
} else {
}

function Wait_For_Auth_Ready(callback, timeout_ms) {

    if (_tctc_current_auth_user) {
        callback(_tctc_current_auth_user)
        return
    }

    if (typeof firebase.auth === "function" && firebase.auth().currentUser) {
        callback(firebase.auth().currentUser)
        return
    }

    let already_finished = false
    function finish(user) {
        if (already_finished) return
        already_finished = true
        callback(user)
    }

    _tctc_auth_ready_waiters.push(finish)

    setTimeout(function () {
        if (already_finished) return
        const idx = _tctc_auth_ready_waiters.indexOf(finish)
        if (idx !== -1) _tctc_auth_ready_waiters.splice(idx, 1)
        finish(null)
    }, timeout_ms || 8000)
}

function Get_Anon_Id() {
    let anon_id = localStorage.getItem("tctc_anon_id")
    if (!anon_id) {
        anon_id = (crypto.randomUUID ? crypto.randomUUID() : ("anon-" + Date.now() + "-" + Math.random().toString(16).slice(2)))
        localStorage.setItem("tctc_anon_id", anon_id)
    }
    return anon_id
}

function _Hash_Anon_Id_To_Public_Id(anon_id) {
    function _hash32(str, seed) {
        let h1 = 0xdeadbeef ^ seed
        let h2 = 0x41c6ce57 ^ seed
        for (let i = 0; i < str.length; i++) {
            const ch = str.charCodeAt(i)
            h1 = Math.imul(h1 ^ ch, 2654435761)
            h2 = Math.imul(h2 ^ ch, 1597334677)
        }
        h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909)
        h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909)
        return (h1 >>> 0).toString(16).padStart(8, "0") + (h2 >>> 0).toString(16).padStart(8, "0")
    }

    return _hash32(anon_id, 0x9e3779b9) + _hash32(anon_id, 0x85ebca6b)
}

function Get_Public_Id() {
    return _Hash_Anon_Id_To_Public_Id(Get_Anon_Id())
}

function _Normalize_Entry_Key_To_Public_Id(key) {
    if (typeof key === "string" && /^[0-9a-f]{32}$/.test(key)) return key
    return _Hash_Anon_Id_To_Public_Id(key)
}

function _Ensure_Player_Public_Id(anon_id) {
    if (!anon_id || typeof tctc_db === "undefined") return Promise.resolve()
    const public_id = _Hash_Anon_Id_To_Public_Id(anon_id)
    return tctc_db.ref(`player_stats/${anon_id}/public_id`).set(public_id).catch(function () {})
}

function _Wait_For_Streak_If_Available(callback) {
    if (typeof Wait_For_Streak_Sync === "function") {
        Wait_For_Streak_Sync(callback)
    } else {
        callback()
    }
}

const _FB_STREAK_BREAK_MS = 48 * 60 * 60 * 1000
function _Get_Effective_Current_Streak_Fb(entry) {
    if (!entry || !entry.streak_current) return 0
    if (typeof entry.streak_last_ts === "number" && (Date.now() - entry.streak_last_ts) >= _FB_STREAK_BREAK_MS) {
        return 0
    }
    return entry.streak_current
}

const _AUTO_GUEST_NAME_RE = /^訪客(#\d+|[0-9a-f]{4}|anon)$/

function Is_Auto_Guest_Name(name) {
    return typeof name === "string" && _AUTO_GUEST_NAME_RE.test(name.trim())
}

// 舊版會把系統配發的訪客名寫進 username，導致之後被當成玩家自取的名字永久顯示
if (Is_Auto_Guest_Name(localStorage.getItem("username") || "")) {
    localStorage.removeItem("username")
}

let _guest_number_pending = null

function Get_Guest_Number(callback) {
    const cached = localStorage.getItem("tctc_guest_number")
    if (cached) {
        callback(Number(cached))
        return
    }

    // 同頁多處同時呼叫時共用一次請求，否則每處各跑一次 transaction 會讓 guest_counter 連跳
    if (!_guest_number_pending) {
        _guest_number_pending = new Promise(function (resolve) {
            // guest_counter 規則要求 auth != null，匿名登入完成前寫入必定被拒
            Wait_For_Auth_Ready(function (user) {
                if (!user) {
                    resolve(null)
                    return
                }
                const assign_ref = tctc_db.ref(`guest_numbers/${Get_Anon_Id()}`)
                assign_ref.once("value").then(function (snapshot) {
                    if (snapshot.exists()) {
                        resolve(snapshot.val())
                        return
                    }
                    tctc_db.ref("guest_counter").transaction(function (current) {
                        return (current || 0) + 1
                    }, function (error, committed, snap) {
                        if (error || !committed) {
                            resolve(null)
                            return
                        }
                        const n = snap.val()
                        assign_ref.set(n)
                        resolve(n)
                    })
                }).catch(function () {
                    resolve(null)
                })
            })
        }).then(function (n) {
            if (n) {
                localStorage.setItem("tctc_guest_number", n)
            }
            _guest_number_pending = null
            return n
        })
    }
    _guest_number_pending.then(callback)
}

function Get_Player_Display_Name(callback) {
    const saved_name = (localStorage.getItem("username") || "").trim()
    if (saved_name && !Is_Auto_Guest_Name(saved_name)) {
        callback(saved_name)
        return
    }

    // 拿不到編號時回傳 null，由呼叫端略過寫入名字，避免把暫時性名稱寫進雲端
    Get_Guest_Number(function (n) {
        callback(n ? ("訪客#" + String(n).padStart(4, "0")) : null)
    })
}

const FORBIDDEN_WORDS = [
  "fuck", "shit", "bitch", "asshole", "bastard", "pussy", "cunt", "fk",
  "幹你娘", "操你媽", "機掰", "靠北", "靠腰", "三小", "我操", "去死", "死一死",
  "他媽的", "你媽的", "渣男", "雜碎", "垃圾", "白痴", "智障", "腦殘",
  "賤人", "婊子", "死全家", "草泥馬", "我是gay"
];

function Validate_Username_Format(raw_name) {
  if (typeof raw_name !== "string" || raw_name.trim().length === 0) {
    return { valid: false, reason: "名字不可為空白" };
  }

  if (/^\s/.test(raw_name)) {
    return { valid: false, reason: "名字開頭不可以是空格" };
  }

  const actualLength = [...raw_name].length;
  if (actualLength > 13) {
    return { valid: false, reason: "名字不可超過 13 個字" };
  }

  const normalized = raw_name
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\s_\-.\u200B-\u200D\uFEFF`~!@#$%^&*()_+=[\]{}|\\:;"'<>,.?/~\u3000-\u303F\uFF00-\uFFEF]/g, "");

  if (normalized.length === 0) {
    return { valid: false, reason: "名字不可全為標點符號或空格" };
  }

  const isForbidden = FORBIDDEN_WORDS.some(word => normalized.includes(word));
  if (isForbidden) {
    return { valid: false, reason: "名稱不雅" };
  }

  if (Is_Auto_Guest_Name(raw_name)) {
    return { valid: false, reason: "此為系統保留的訪客名稱" };
  }

  return { valid: true };
}

function _Username_To_Key(name) {
    return name.trim().toLowerCase().replace(/[.#$\[\]\/]/g, "_")
}

const _username_avail_cache = {}
const _USERNAME_CACHE_TTL_MS = 30000

function Check_Username_Availability(raw_name, callback) {
    if (typeof callback !== "function") return
    if (typeof raw_name !== "string" || raw_name.trim().length === 0) {
        callback({ status: "empty", reason: "" })
        return
    }

    const validation = Validate_Username_Format(raw_name)
    if (!validation.valid) {
        callback({ status: "invalid", reason: validation.reason })
        return
    }

    const key = _Username_To_Key(raw_name)
    const saved = (localStorage.getItem("username") || "").trim()
    if (saved && _Username_To_Key(saved) === key) {
        callback({ status: "current", reason: "" })
        return
    }

    const cached = _username_avail_cache[key]
    if (cached && (Date.now() - cached.ts) < _USERNAME_CACHE_TTL_MS) {
        callback(cached.result)
        return
    }

    if (typeof tctc_db === "undefined" || !tctc_db) {
        callback({ status: "error", reason: "" })
        return
    }

    tctc_db.ref(`usernames/${key}`).once("value").then(function (snap) {
        const val = snap.val()
        const curUser = (typeof firebase !== "undefined" && firebase.auth && firebase.auth().currentUser) || null
        const curUid = curUser ? curUser.uid : null
        const curAnon = typeof Get_Anon_Id === "function" ? Get_Anon_Id() : null
        const isFree = (val === null)
            || (curUid && val.owner_uid === curUid)
            || (curAnon && val.anon_id === curAnon)
        const result = isFree
            ? { status: "available", reason: "這個名稱可以使用" }
            : { status: "taken", reason: "這個名稱已經有人使用了" }
        _username_avail_cache[key] = { ts: Date.now(), result: result }
        callback(result)
    }).catch(function () {
        callback({ status: "error", reason: "" })
    })
}

function Attach_Username_Live_Check(inputEl, statusEl) {
    if (!inputEl || !statusEl || inputEl.dataset.liveCheckBound) return
    inputEl.dataset.liveCheckBound = "1"

    let timer = null
    let seq = 0

    function setStatus(stateClass, text) {
        statusEl.classList.remove("is_ok", "is_bad", "is_checking")
        if (stateClass) statusEl.classList.add(stateClass)
        statusEl.textContent = text || ""
    }

    function runCheck(delayMs) {
        if (timer) clearTimeout(timer)
        const raw = inputEl.value
        const mySeq = ++seq

        if (!raw || raw.trim().length === 0) {
            setStatus("", "")
            return
        }

        const validation = Validate_Username_Format(raw)
        if (!validation.valid) {
            setStatus("is_bad", validation.reason)
            return
        }

        const saved = (localStorage.getItem("username") || "").trim()
        if (saved && _Username_To_Key(saved) === _Username_To_Key(raw)) {
            setStatus("", "")
            return
        }

        setStatus("is_checking", "檢查名稱中...")
        timer = setTimeout(function () {
            Check_Username_Availability(raw, function (res) {
                if (mySeq !== seq) return
                if (res.status === "available") setStatus("is_ok", "✓ " + res.reason)
                else if (res.status === "taken" || res.status === "invalid") setStatus("is_bad", res.reason)
                else setStatus("", "")
            })
        }, delayMs)
    }

    inputEl.addEventListener("input", function (e) {
        if (e && e.isComposing) return
        runCheck(450)
    })
    inputEl.addEventListener("compositionend", function () {
        runCheck(200)
    })
}

function Claim_Username(name, callback) {
    if (typeof Wait_For_Auth_Ready !== "function") {
        callback(false, "系統尚未準備好，請稍後再試")
        return
    }

    Wait_For_Auth_Ready(function (user) {
        if (!user) {
            callback(false, "登入尚未完成，請稍後再試")
            return
        }

        const anon_id = Get_Anon_Id()
        const owner_uid = user.uid
        const key = _Username_To_Key(name)
        const claim_ref = tctc_db.ref(`usernames/${key}`)

        claim_ref.transaction(function (current) {
            if (current === null) return { anon_id: anon_id, owner_uid: owner_uid }
            if (current.owner_uid === owner_uid) return { anon_id: anon_id, owner_uid: owner_uid }
            return undefined
        }, function (error, committed) {
            if (error) {
                callback(false, "檢查名字時發生錯誤，請稍後再試")
                return
            }
            if (!committed) {
                callback(false, "這個名字已經有人使用了，換一個試試看吧")
                return
            }

            const old_name = (localStorage.getItem("username") || "").trim()
            const old_key = old_name ? _Username_To_Key(old_name) : null
            delete _username_avail_cache[key]
            if (old_key) delete _username_avail_cache[old_key]
            if (old_key && old_key !== key) {
                tctc_db.ref(`usernames/${old_key}`).transaction(function (current) {

                    return (current && current.owner_uid === owner_uid) ? null : current
                })
            }

            callback(true)
        })
    })
}

function _Is_Cloudflare_Api_Available() {
    if (window.location.protocol !== "https:") return false
    const h = window.location.hostname || ""
    if (h === "localhost" || h === "127.0.0.1" || /^192\.168\./.test(h) || /^10\./.test(h)) return false
    return true
}

// ===== 共用後端 API 呼叫器（Cloudflare Pages Functions）=====
// 回傳 Promise<{ ok: true, data } | { fallback: true } | { ok: false, status }>
function _Call_TCTC_Server_Api(endpoint, payload) {
    const anon_id = Get_Anon_Id()
    if (!anon_id) return Promise.resolve({ ok: false, status: 0 })
    if (!_Is_Cloudflare_Api_Available() || typeof firebase === "undefined" || !firebase.auth) {
        return Promise.resolve({ fallback: true })
    }

    return new Promise(function (resolve) {
        const send = function (user) {
            if (!user || typeof user.getIdToken !== "function") {
                resolve({ fallback: true })
                return
            }
            user.getIdToken().then(function (idToken) {
                return fetch(endpoint, {
                    method: "POST",
                    headers: {
                        "Content-Type": "application/json",
                        "Authorization": "Bearer " + idToken
                    },
                    body: JSON.stringify(Object.assign({ anon_id: anon_id }, payload))
                })
            }).then(function (res) {
                if (res.status === 404 || res.status === 503) {
                    resolve({ fallback: true })
                    return
                }
                if (!res.ok) {
                    res.text().then(function (txt) {
                        console.warn(`[api] ${endpoint} 拒絕請求 (HTTP ${res.status}):`, txt)
                        if (typeof ACHV_Record_Secret_Unlock === "function" && /UNTRUSTED_EVENTS|IMPLAUSIBLE_SPEED|INVALID_WPM|ANON_ID_MISMATCH|INVALID_CHALLENGE_PAYLOAD/.test(txt || "")) {
                            ACHV_Record_Secret_Unlock("secret_caught_cheating")
                        }
                        resolve({ ok: false, status: res.status })
                    }).catch(function () { resolve({ ok: false, status: res.status }) })
                    return
                }
                res.json().then(function (data) {
                    resolve({ ok: true, data: data })
                }).catch(function () { resolve({ ok: true, data: {} }) })
            }).catch(function () {
                resolve({ fallback: true })
            })
        }

        const curUser = firebase.auth().currentUser || _tctc_current_auth_user
        if (curUser) {
            send(curUser)
        } else {
            _tctc_auth_ready_waiters.push(send)
        }
    })
}

function _Submit_Best_Score(node_path, id, wpm, acc, raw_stats) {
    if (!id || typeof wpm !== "number" || isNaN(wpm)) {
        return Promise.resolve()
    }

    return new Promise(function (resolve) {
        Get_Player_Display_Name(function (player_name) {
            player_name = player_name || "訪客"
            const public_id = Get_Public_Id()
            const safe_acc = (typeof acc === "number" && !isNaN(acc)) ? acc : 0
            const apiAction = node_path === "challenge_leaderboard" ? "challenge_leaderboard" : "main_leaderboard"

            _Call_TCTC_Server_Api("/api/submit-score", {
                action: apiAction,
                bucket_id: id,
                public_id: public_id,
                name: player_name,
                wpm: wpm,
                acc: safe_acc,
                raw_stats: raw_stats || null
            }).then(function (apiRes) {
                if (apiRes.ok) {
                    resolve()
                    return
                }
                if (!apiRes.fallback) {
                    resolve()
                    return
                }

                const entry_ref = tctc_db.ref(`${node_path}/${id}/${public_id}`)
                entry_ref.transaction(function (current) {
                    if (!current) {
                        const entry = {
                            name: player_name,
                            wpm: wpm,
                            acc: safe_acc,
                            timestamp: firebase.database.ServerValue.TIMESTAMP
                        }
                        if (raw_stats) Object.assign(entry, raw_stats)
                        return entry
                    }

                    const is_new_best = wpm > current.wpm
                    const entry = {
                        name: player_name,
                        wpm: is_new_best ? wpm : current.wpm,
                        acc: is_new_best ? safe_acc : current.acc,
                        timestamp: is_new_best ? firebase.database.ServerValue.TIMESTAMP : current.timestamp
                    }
                    if (is_new_best && raw_stats) {
                        Object.assign(entry, raw_stats)
                    } else if (!is_new_best) {
                        ;["correct", "wrong", "duration_seconds", "correction_count", "skip_count"].forEach(function (k) {
                            if (current[k] !== undefined) entry[k] = current[k]
                        })
                    }
                    return entry
                }, function (error, committed) {
                    if (error) {
                    } else if (committed) {
                    }
                    resolve()
                })
            })
        })
    })
}

function _Filter_Out_Hidden_Players(list, callback) {
    if (list.length === 0) {
        callback(list)
        return
    }

    const checks = list.map(function (entry) {

        return tctc_db.ref("player_stats")
            .orderByChild("public_id")
            .equalTo(entry._public_id)
            .limitToFirst(1)
            .once("value")
            .then(function (snapshot) {
                let stats = {}
                snapshot.forEach(function (child) { stats = child.val() || {} })
                return { entry: entry, hidden: stats.hide_from_leaderboard === true, live_name: stats.name }
            })
            .catch(function () {
                return { entry: entry, hidden: false, live_name: null }
            })
    })

    Promise.all(checks).then(function (results) {
        const visible_list = results
            .filter(function (r) { return !r.hidden })
            .map(function (r) {

                if (r.live_name) r.entry.name = r.live_name
                return r.entry
            })
        callback(visible_list)
    })
}

function _Get_Leaderboard(node_path, id, callback, limit) {
    limit = limit || 50

    const fetch_limit = limit + 50

    tctc_db.ref(`${node_path}/${id}`)
        .orderByChild("wpm")
        .limitToLast(fetch_limit)
        .once("value")
        .then(function (snapshot) {
            const list = []
            snapshot.forEach(function (child) {
                const val = child.val()
                val._public_id = _Normalize_Entry_Key_To_Public_Id(child.key)
                list.push(val)
            })

            list.sort(function (a, b) {
                if (b.wpm !== a.wpm) return b.wpm - a.wpm
                return (b.acc || 0) - (a.acc || 0)
            })

            _Filter_Out_Hidden_Players(list, function (visible_list) {
                callback(visible_list.slice(0, limit))
            })
        })
        .catch(function (error) {
            callback([])
        })
}

const MOBILE_LEADERBOARD_PREFIX = "mobile__"
const MOBILE_LEADERBOARD_MAX_WPM = 150

function Is_Mobile_Leaderboard_Device() {
    try {
        const isCoarsePointer = Boolean(window.matchMedia && window.matchMedia("(pointer: coarse)").matches)
        const isMobileUA = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || "")
        const isIPadDesktop = navigator.platform === "MacIntel" && (navigator.maxTouchPoints || 0) > 1
        return isCoarsePointer || isMobileUA || isIPadDesktop
    } catch (e) {
        return false
    }
}

function Resolve_Leaderboard_Bucket_Id(raw_id, device_mode) {
    if (!raw_id) return raw_id
    const mode = (device_mode === "mobile" || device_mode === "desktop")
        ? device_mode
        : (Is_Mobile_Leaderboard_Device() ? "mobile" : "desktop")
    return mode === "mobile" ? `${MOBILE_LEADERBOARD_PREFIX}${raw_id}` : raw_id
}

function Submit_Score_To_Leaderboard(stageId, wpm, acc, raw_stats) {
    const is_mobile = Is_Mobile_Leaderboard_Device()
    if (is_mobile && typeof wpm === "number" && wpm > MOBILE_LEADERBOARD_MAX_WPM) {
        return Promise.resolve()
    }
    const bucket_id = Resolve_Leaderboard_Bucket_Id(stageId, is_mobile ? "mobile" : "desktop")
    return _Submit_Best_Score("leaderboard", bucket_id, wpm, acc, raw_stats)
}
function Get_Stage_Leaderboard(stageId, callback, limit, deviceMode) {
    const bucket_id = Resolve_Leaderboard_Bucket_Id(stageId, deviceMode || "desktop")
    _Get_Leaderboard("leaderboard", bucket_id, callback, limit)
}

function Submit_Challenge_Score_To_Leaderboard(comboId, wpm, acc, raw_stats) {
    const is_mobile = Is_Mobile_Leaderboard_Device()
    if (is_mobile && typeof wpm === "number" && wpm > MOBILE_LEADERBOARD_MAX_WPM) {
        return Promise.resolve()
    }

    const bucket_id = Resolve_Leaderboard_Bucket_Id(comboId, is_mobile ? "mobile" : "desktop")
    return _Submit_Best_Score("challenge_leaderboard", bucket_id, wpm, acc, raw_stats).then(function () {
        if (typeof ACHV_Schedule_Notify_Check === "function") {
            ACHV_Schedule_Notify_Check()
        }
    })
}
function Get_Challenge_Leaderboard(comboId, callback, limit, deviceMode) {
    const bucket_id = Resolve_Leaderboard_Bucket_Id(comboId, deviceMode || "desktop")
    _Get_Leaderboard("challenge_leaderboard", bucket_id, callback, limit)
}

function Sync_Player_Stats(wpm, acc) {
    if (typeof wpm !== "number" || isNaN(wpm)) return Promise.resolve()
    if (Is_Mobile_Leaderboard_Device() && wpm > MOBILE_LEADERBOARD_MAX_WPM) return Promise.resolve()

    const anon_id = Get_Anon_Id()
    const acc_value = (typeof acc === "number" && !isNaN(acc)) ? acc : 0
    const public_id = Get_Public_Id()

    return new Promise(function (resolve) {
        Get_Player_Display_Name(function (player_name) {
            _Call_TCTC_Server_Api("/api/submit-score", {
                action: "main_stats",
                wpm: wpm,
                acc: acc_value,
                name: player_name,
                public_id: public_id
            }).then(function (apiRes) {
                if (apiRes.ok || !apiRes.fallback) {
                    resolve()
                    return
                }
                const base_ref = tctc_db.ref(`player_stats/${anon_id}`)
                base_ref.child("public_id").set(public_id)
                if (player_name) base_ref.child("name").set(player_name)
                base_ref.child("wpm_sum").transaction(function (c) { return (c || 0) + wpm }).finally(resolve)
            })
        })
    })
}

function Sync_Stage_Completion(stageId){
    if(typeof get_difficulty_by_stageid !== "function"){
        console.warn("[player_stats] 找不到 get_difficulty_by_stageid，請確認有先載入 TCTC2-0-level_data.js")
        return Promise.resolve()
    }

    const difficulty = get_difficulty_by_stageid(stageId)
    const anon_id = Get_Anon_Id()
    if(!anon_id || !difficulty) return Promise.resolve()

    const field = `stages_completed_${difficulty}`
    _Ensure_Player_Public_Id(anon_id)

    const onCommitted = function () {
        if(typeof ACHV_Schedule_Notify_Check === "function") ACHV_Schedule_Notify_Check()
        if(typeof CLS_Schedule_Task_Notify_Check === "function") CLS_Schedule_Task_Notify_Check()
        if(typeof Sync_XP === "function" && typeof XP_CONFIG !== "undefined"){
            Sync_XP(XP_CONFIG.actions.stage_first_clear, { action: "stage_first_clear", stageId: stageId })
        }
    }

    return _Call_TCTC_Server_Api("/api/submit-score", {
        action: "stage_completion",
        difficulty: difficulty,
        stageId: stageId
    }).then(function (apiRes) {
        if (apiRes.ok) {
            if (!apiRes.data || !apiRes.data.duplicate) onCommitted()
            return
        }
        if (!apiRes.fallback) return
        return tctc_db.ref(`player_stats/${anon_id}/${field}`).transaction(function(current){
            return (current || 0) + 1
        }).then(function(result){
            if(result && result.committed) onCommitted()
        }).catch(function(error){
            console.warn(`[player_stats] ${field} 同步失敗：`, error.message)
        })
    })
}

function Sync_Chars_Typed(charCount){
    if(typeof charCount !== "number" || isNaN(charCount) || charCount <= 0) return Promise.resolve()

    const anon_id = Get_Anon_Id()
    if(!anon_id) return Promise.resolve()

    const rounded = Math.round(charCount)
    _Ensure_Player_Public_Id(anon_id)

    const onCommitted = function () {
        if(typeof ACHV_Schedule_Notify_Check === "function") ACHV_Schedule_Notify_Check()
        if(typeof CLS_Schedule_Task_Notify_Check === "function") CLS_Schedule_Task_Notify_Check()
        if(typeof Sync_XP === "function" && typeof XP_CONFIG !== "undefined"){
            const chars_xp = Math.floor(rounded / XP_CONFIG.actions.chars_per_xp)
            if(chars_xp > 0) Sync_XP(chars_xp, { action: "chars_bonus", chars: rounded })
        }
    }

    return _Call_TCTC_Server_Api("/api/submit-score", {
        action: "chars_typed",
        count: rounded
    }).then(function (apiRes) {
        if (apiRes.ok) {
            onCommitted()
            return
        }
        if (!apiRes.fallback) return
        return tctc_db.ref(`player_stats/${anon_id}/total_chars_typed`).transaction(function(current){
            return (current || 0) + rounded
        }).then(function(result){
            if(result && result.committed) onCommitted()
        }).catch(function(error){
            console.warn("[player_stats] total_chars_typed 同步失敗：", error.message)
        })
    })
}

function Sync_Zhuyin_Keys_Typed(keyCount){
    if(typeof keyCount !== "number" || isNaN(keyCount) || keyCount <= 0) return Promise.resolve()

    const anon_id = Get_Anon_Id()
    if(!anon_id) return Promise.resolve()

    const rounded = Math.round(keyCount)
    _Ensure_Player_Public_Id(anon_id)

    return _Call_TCTC_Server_Api("/api/submit-score", {
        action: "zhuyin_keys",
        count: rounded
    }).then(function (apiRes) {
        if (apiRes.ok) {
            if(typeof CLS_Schedule_Task_Notify_Check === "function") CLS_Schedule_Task_Notify_Check()
            return
        }
        if (!apiRes.fallback) return
        return tctc_db.ref(`player_stats/${anon_id}/total_zhuyin_keys_typed`).transaction(function(current){
            return (current || 0) + rounded
        }).then(function(result){
            if(result && result.committed && typeof CLS_Schedule_Task_Notify_Check === "function"){
                CLS_Schedule_Task_Notify_Check()
            }
        }).catch(function(error){
            console.warn("[player_stats] total_zhuyin_keys_typed 同步失敗：", error.message)
        })
    })
}

function Sync_Achievements_Unlocked(count){
    if(typeof count !== "number" || isNaN(count) || count < 0) return Promise.resolve()

    const anon_id = Get_Anon_Id()
    if(!anon_id) return Promise.resolve()
    _Ensure_Player_Public_Id(anon_id)

    const rounded = Math.round(count)
    return _Call_TCTC_Server_Api("/api/sync-activity", {
        action: "achievements_count",
        count: rounded
    }).then(function (apiRes) {
        if (apiRes.ok || !apiRes.fallback) return
        return tctc_db.ref(`player_stats/${anon_id}/achievements_unlocked`).set(rounded)
            .catch(function(error){
                console.warn("[player_stats] achievements_unlocked 同步失敗：", error.message)
            })
    })
}

function Sync_Challenge_Player_Stats(wpm, acc) {
    if (typeof wpm !== "number" || isNaN(wpm)) return Promise.resolve()

    const anon_id = Get_Anon_Id()
    const acc_value = (typeof acc === "number" && !isNaN(acc)) ? acc : 0
    _Ensure_Player_Public_Id(anon_id)

    return _Call_TCTC_Server_Api("/api/submit-score", {
        action: "challenge_stats",
        wpm: wpm,
        acc: acc_value
    }).then(function (apiRes) {
        if (apiRes.ok || !apiRes.fallback) return
        const base_ref = tctc_db.ref(`player_stats/${anon_id}`)
        return base_ref.child("cg_wpm_sum").transaction(function (c) { return (c || 0) + wpm })
    })
}

function Sync_Battle_Avg_Wpm_Server(wpm) {
    if (typeof wpm !== "number" || isNaN(wpm) || wpm < 0 || wpm >= 300) return Promise.resolve(null)
    return _Call_TCTC_Server_Api("/api/submit-score", {
        action: "battle_stats",
        wpm: wpm
    }).then(function (apiRes) {
        return (apiRes.ok && apiRes.data) ? apiRes.data : null
    })
}

function Sync_Player_Points(points) {
    if (typeof points !== "number" || isNaN(points) || points <= 0) return Promise.resolve()

    const anon_id = Get_Anon_Id()
    const base_ref = tctc_db.ref(`player_stats/${anon_id}`)
    _Ensure_Player_Public_Id(anon_id)

    const points_promise = new Promise(function (resolve) {
        base_ref.child("total_points").transaction(function (current) {
            return (current || 0) + points
        }, function (error, committed) {
            if (error) {
            }

            if (committed && typeof ACHV_Schedule_Notify_Check === "function") {
                ACHV_Schedule_Notify_Check()
            }
            resolve()
        })
    })

    const name_promise = new Promise(function (resolve) {
        Get_Player_Display_Name(function (name) {
            if (!name) {
                resolve()
                return
            }
            base_ref.child("name").set(name).finally(resolve)
        })
    })

    return Promise.all([points_promise, name_promise])
}

function _Dispatch_XP_Update_UI(xp_before, xp_after){
    const gained = xp_after - xp_before
    try { localStorage.setItem("tctc_cached_xp", String(xp_after)) } catch(e){}
    if(gained > 0){
        window.dispatchEvent(new CustomEvent("tctc:xp-updated", {
            detail: { xp: xp_after, gained: gained }
        }))
        if(typeof XP_Notify_Show === "function"){
            XP_Notify_Show(gained, xp_before, xp_after)
        }
    }
}

function _Sync_XP_Direct_Fallback(anon_id, amount){
    let xp_before = 0
    return tctc_db.ref(`player_stats/${anon_id}/xp`).transaction(function(current){
        xp_before = current || 0
        return xp_before + Math.round(amount)
    }).then(function(result){
        if(result && result.committed){
            const xp_after = (result.snapshot ? result.snapshot.val() : null) || 0
            _Dispatch_XP_Update_UI(xp_before, xp_after)
        }
        return result
    }).catch(function(error){
        if(typeof ACHV_Record_Secret_Unlock === "function" && error && /PERMISSION_DENIED|permission_denied/i.test(String(error.message || error.code || ""))){
            ACHV_Record_Secret_Unlock("secret_caught_cheating")
        }
        console.warn("[ WARNING ] 請勿嘗試篡改成績，後端系統已標記此帳號，如再次出現此情形將處以封號，並下架排行榜成績。", error.message)
    })
}

function Sync_XP(amount, meta){
    if(typeof amount !== "number" || isNaN(amount) || amount <= 0) return Promise.resolve()

    const anon_id = Get_Anon_Id()
    if(!anon_id) return Promise.resolve()
    _Ensure_Player_Public_Id(anon_id)

    const canUseServerApi = meta && meta.action && _Is_Cloudflare_Api_Available()
    if(canUseServerApi && typeof firebase !== "undefined" && firebase.auth){
        return new Promise(function(resolve){
            const sendToServer = function(user){
                if(!user || typeof user.getIdToken !== "function"){
                    resolve(_Sync_XP_Direct_Fallback(anon_id, amount))
                    return
                }
                user.getIdToken().then(function(idToken){
                    const payload = Object.assign({ anon_id: anon_id }, meta)
                    return fetch("/api/award-xp", {
                        method: "POST",
                        headers: {
                            "Content-Type": "application/json",
                            "Authorization": "Bearer " + idToken
                        },
                        body: JSON.stringify(payload)
                    })
                }).then(function(res){
                    if(res.status === 404 || res.status === 503){
                        console.warn("[award-xp] 後端未啟用或環境變數未設定（HTTP " + res.status + "），暫時降級走前端寫入")
                        return _Sync_XP_Direct_Fallback(anon_id, amount)
                    }
                    if(!res.ok){
                        return res.text().then(function(txt){
                            console.warn("[award-xp] 後端拒絕發放 XP（HTTP " + res.status + "）：", txt)
                            return null
                        })
                    }
                    return res.json().then(function(data){
                        if(data && data.ok && data.gained > 0){
                            _Dispatch_XP_Update_UI(data.xp_before || 0, data.xp_after || 0)
                        }
                        return data
                    })
                }).then(resolve).catch(function(err){
                    console.warn("[award-xp] 呼叫後端失敗，暫時降級走前端寫入：", err)
                    resolve(_Sync_XP_Direct_Fallback(anon_id, amount))
                })
            }

            const curUser = firebase.auth().currentUser || _tctc_current_auth_user
            if(curUser){
                sendToServer(curUser)
            } else {
                _tctc_auth_ready_waiters.push(sendToServer)
            }
        })
    }

    return _Sync_XP_Direct_Fallback(anon_id, amount)
}

let _online_time_sync_in_flight = null

function Wait_For_Online_Time_Sync(callback) {
    if (_online_time_sync_in_flight) {
        _online_time_sync_in_flight.then(callback)
    } else {
        callback()
    }
}

function Sync_Pending_Online_Time() {
    if (_online_time_sync_in_flight) return
    const PENDING_KEY = "tctc2.0-pending_online_seconds"
    const pending_seconds = Math.floor(Number(localStorage.getItem(PENDING_KEY)) || 0)
    if (pending_seconds <= 0) return

    const anon_id = Get_Anon_Id()
    _Ensure_Player_Public_Id(anon_id)

    _online_time_sync_in_flight = _Call_TCTC_Server_Api("/api/sync-activity", {
        action: "online_time",
        seconds: pending_seconds
    }).then(function (apiRes) {
        if (apiRes.ok) {
            const still_pending = Number(localStorage.getItem(PENDING_KEY)) || 0
            localStorage.setItem(PENDING_KEY, Math.max(0, still_pending - pending_seconds))
        }
        _online_time_sync_in_flight = null
    })

    Get_Player_Display_Name(function (name) {
        if (name) tctc_db.ref(`player_stats/${anon_id}/name`).set(name)
    })
}

let _page_views_sync_in_flight = null

function Wait_For_Page_Views_Sync(callback) {
    if (_page_views_sync_in_flight) {
        _page_views_sync_in_flight.then(callback)
    } else {
        callback()
    }
}

let _last_pv_sync_attempt_ts = 0
function Sync_Pending_Page_Views() {
    if (_page_views_sync_in_flight) return
    const now_ts = Date.now()
    if (now_ts - _last_pv_sync_attempt_ts < 4000) return
    const PENDING_VIEWS_KEY = "tctc2.0-pending_page_views"
    const pending_views = Math.floor(Number(localStorage.getItem(PENDING_VIEWS_KEY)) || 0)
    if (pending_views <= 0) return
    _last_pv_sync_attempt_ts = now_ts

    const anon_id = Get_Anon_Id()
    _Ensure_Player_Public_Id(anon_id)

    _page_views_sync_in_flight = _Call_TCTC_Server_Api("/api/sync-activity", {
        action: "page_views",
        count: pending_views
    }).then(function (apiRes) {
        if (apiRes.ok && !(apiRes.data && apiRes.data.throttled)) {
            const still_pending = Math.floor(Number(localStorage.getItem(PENDING_VIEWS_KEY)) || 0)
            localStorage.setItem(PENDING_VIEWS_KEY, Math.max(0, still_pending - pending_views))
        }
        _page_views_sync_in_flight = null
    })

    Get_Player_Display_Name(function (name) {
        if (name) tctc_db.ref(`player_stats/${anon_id}/name`).set(name)
    })
}

function Get_Total_Page_Views(callback) {
    Wait_For_Page_Views_Sync(function () {
        tctc_db.ref("site_meta/total_page_views").once("value")
            .then(function (snapshot) {
                callback(snapshot.val() || 0)
            })
            .catch(function (error) {
                callback(null)
            })
    })
}

function _Get_Top_Players(order_by_field, min_count_field, min_count, callback, fetch_limit) {
    fetch_limit = fetch_limit || 200

    tctc_db.ref("player_stats")
        .orderByChild(order_by_field)
        .limitToLast(fetch_limit)
        .once("value")
        .then(function (snapshot) {
            const list = []
            snapshot.forEach(function (child) {
                const val = child.val()

                val._public_id = _Hash_Anon_Id_To_Public_Id(child.key)

                if (val.hide_from_leaderboard === true) return

                if (!min_count_field || (val[min_count_field] || 0) >= min_count) {
                    list.push(val)
                }
            })

            list.sort(function (a, b) {
                const diff = (b[order_by_field] || 0) - (a[order_by_field] || 0)
                if (diff !== 0) return diff
                if (order_by_field === "streak_longest") {
                    return _Get_Effective_Current_Streak_Fb(b) - _Get_Effective_Current_Streak_Fb(a)
                }
                return 0
            })
            callback(list)
        })
        .catch(function (error) {
            callback([])
        })
}

function Get_Top_Players_By_Avg_Wpm(callback, limit) {
    _Get_Top_Players("avg_wpm", "wpm_count", 50, function (list) {
        callback(list.slice(0, limit || 50))
    })
}

function Get_Top_Players_By_Avg_Acc(callback, limit) {
    _Get_Top_Players("avg_acc", "acc_count", 50, function (list) {
        callback(list.slice(0, limit || 50))
    })
}

function Get_Top_Players_By_Online_Time(callback, limit) {
    Wait_For_Online_Time_Sync(function () {
        _Get_Top_Players("online_seconds", null, 0, function (list) {
            callback(list.slice(0, limit || 50))
        })
    })
}

function Get_Top_Players_By_Points(callback, limit) {
    _Get_Top_Players("total_points", "total_points", 1, function (list) {
        callback(list.slice(0, limit || 50))
    })
}

function Get_Top_Players_By_Page_Views(callback, limit) {
    Wait_For_Page_Views_Sync(function () {
        _Get_Top_Players("page_views", null, 0, function (list) {
            callback(list.slice(0, limit || 50))
        })
    })
}

function Get_Top_Players_By_Streak(callback, limit) {
    _Wait_For_Streak_If_Available(function () {
        _Get_Top_Players("streak_longest", null, 0, function (list) {
            callback(list.slice(0, limit || 50))
        })
    })
}

function Get_Top_Players_By_Total_Login_Days(callback, limit) {
    _Wait_For_Streak_If_Available(function () {
        _Get_Top_Players("streak_total_days", null, 0, function (list) {
            callback(list.slice(0, limit || 50))
        })
    })
}

function Get_All_Player_Stats_For_Achievement_Level(callback) {
    if (typeof _Is_Cloudflare_Api_Available === "function" && _Is_Cloudflare_Api_Available()) {
        fetch("/api/leaderboard?type=all&limit=100")
            .then(function (r) { return r.ok ? r.json() : null })
            .then(function (data) {
                if (data && data.ok && Array.isArray(data.list)) {
                    callback(data.list)
                    return
                }
                callback([])
            })
            .catch(function () { callback([]) })
        return
    }
    _Wait_For_Streak_If_Available(function () {
        tctc_db.ref("player_stats").once("value")
            .then(function (snapshot) {
                const list = []
                snapshot.forEach(function (child) {
                    const val = child.val()
                    val._public_id = _Hash_Anon_Id_To_Public_Id(child.key)
                    if (val.hide_from_leaderboard === true) return
                    list.push(val)
                })
                callback(list)
            })
            .catch(function (error) {
                callback([])
            })
    })
}

function Get_Top_Players_By_XP(callback, limit) {
    _Get_Top_Players("xp", "xp", 1, function (list) {
        callback(list.slice(0, limit || 50))
    })
}

function _Compute_Combined_Keystrokes(entry) {
    if (!entry) return 0
    const chars = Math.max(0, Math.floor(Number(entry.total_chars_typed) || 0))
    const zhuyin = Math.max(0, Math.floor(Number(entry.total_zhuyin_keys_typed) || 0))
    return (chars * 3) + zhuyin
}

function Get_Top_Players_By_Total_Chars(callback, limit) {
    const max = limit || 50
    if (typeof _Is_Cloudflare_Api_Available === "function" && _Is_Cloudflare_Api_Available()) {
        fetch(`/api/leaderboard?type=keys&limit=${max}`)
            .then(function (r) { return r.ok ? r.json() : null })
            .then(function (data) {
                if (data && data.ok && Array.isArray(data.list)) {
                    callback(data.list.slice(0, max))
                    return
                }
                callback([])
            })
            .catch(function () { callback([]) })
        return
    }
    Get_All_Player_Stats_For_Achievement_Level(function (list) {
        const mapped = list.map(function (entry) {
            entry._combined_keys = _Compute_Combined_Keystrokes(entry)
            return entry
        }).filter(function (entry) {
            return entry._combined_keys > 0
        })
        mapped.sort(function (a, b) { return b._combined_keys - a._combined_keys })
        callback(mapped.slice(0, max))
    })
}

function Get_Site_Total_Typing_Stats(callback) {
    if (typeof _Is_Cloudflare_Api_Available === "function" && _Is_Cloudflare_Api_Available()) {
        fetch("/api/site-stats")
            .then(function (r) { return r.ok ? r.json() : null })
            .then(function (data) {
                if (data && data.ok) {
                    callback({ total_keys: Math.max(0, Math.floor(Number(data.keys) || 0)) })
                    return
                }
                callback(null)
            })
            .catch(function () { callback(null) })
        return
    }
    if (typeof tctc_db === "undefined") {
        callback(null)
        return
    }
    tctc_db.ref("player_stats").once("value")
        .then(function (snapshot) {
            let totalKeys = 0
            snapshot.forEach(function (child) {
                totalKeys += _Compute_Combined_Keystrokes(child.val())
            })
            callback({ total_keys: totalKeys })
        })
        .catch(function (error) {
            callback(null)
        })
}

function _Get_Own_Rank_In_Node(node_path, id, callback) {
    tctc_db.ref(`${node_path}/${id}`)
        .orderByChild("wpm")
        .once("value")
        .then(function (snapshot) {
            const list = []
            snapshot.forEach(function (child) {
                const val = child.val()
                val._public_id = _Normalize_Entry_Key_To_Public_Id(child.key)
                list.push(val)
            })

            list.sort(function (a, b) {
                if (b.wpm !== a.wpm) return b.wpm - a.wpm
                return (b.acc || 0) - (a.acc || 0)
            })

            _Filter_Out_Hidden_Players(list, function (visible_list) {
                const own_index = visible_list.findIndex(function (entry) { return entry._public_id === Get_Public_Id() })
                if (own_index === -1) {
                    callback(null)
                    return
                }

                let rank = own_index + 1
                let i = own_index
                while (i > 0 && visible_list[i].wpm === visible_list[i - 1].wpm && visible_list[i].acc === visible_list[i - 1].acc) {
                    rank--
                    i--
                }

                callback({
                    rank: rank,
                    total: visible_list.length,
                    name: visible_list[own_index].name,
                    wpm: visible_list[own_index].wpm,
                    acc: visible_list[own_index].acc
                })
            })
        })
        .catch(function (error) {
            callback(null)
        })
}

function Get_Own_Stage_Rank(stageId, callback, deviceMode) {
    const bucket_id = Resolve_Leaderboard_Bucket_Id(stageId, deviceMode || "desktop")
    _Get_Own_Rank_In_Node("leaderboard", bucket_id, callback)
}
function Get_Own_Challenge_Rank(comboId, callback, deviceMode) {
    const bucket_id = Resolve_Leaderboard_Bucket_Id(comboId, deviceMode || "desktop")
    _Get_Own_Rank_In_Node("challenge_leaderboard", bucket_id, callback)
}

function _Wait_For_Metric_Sync(order_by_field, callback) {
    if (order_by_field === "online_seconds") {
        Wait_For_Online_Time_Sync(callback)
    } else if (order_by_field === "page_views") {
        Wait_For_Page_Views_Sync(callback)
    } else if (order_by_field === "streak_longest" || order_by_field === "streak_total_days") {
        _Wait_For_Streak_If_Available(callback)
    } else {
        callback()
    }
}

function Get_Own_Player_Rank(order_by_field, min_count_field, min_count, callback) {
    const anon_id = Get_Anon_Id()

    _Wait_For_Metric_Sync(order_by_field, function () {
        tctc_db.ref("player_stats")
            .orderByChild(order_by_field)
            .once("value")
            .then(function (snapshot) {
                const own_snapshot = snapshot.child(anon_id)
                if (!own_snapshot.exists()) {
                    callback(null)
                    return
                }

                const own_val = own_snapshot.val()
                if (own_val.hide_from_leaderboard === true) {
                    callback(null)
                    return
                }

                if (min_count_field && (own_val[min_count_field] || 0) < min_count) {
                    callback(null)
                    return
                }

                const list = []
                snapshot.forEach(function (child) {
                    const val = child.val()
                    if (val.hide_from_leaderboard === true) return
                    val._public_id = _Hash_Anon_Id_To_Public_Id(child.key)
                    if (!min_count_field || (val[min_count_field] || 0) >= min_count) {
                        list.push(val)
                    }
                })

                list.sort(function (a, b) {
                    const diff = (b[order_by_field] || 0) - (a[order_by_field] || 0)
                    if (diff !== 0) return diff
                    if (order_by_field === "streak_longest") {
                        return _Get_Effective_Current_Streak_Fb(b) - _Get_Effective_Current_Streak_Fb(a)
                    }
                    return 0
                })

                const own_index = list.findIndex(function (entry) { return entry._public_id === Get_Public_Id() })
                if (own_index === -1) {
                    callback(null)
                    return
                }

                function get_tie_key(entry) {
                    if (order_by_field === "streak_longest") {
                        return (entry.streak_longest || 0) + "_" + _Get_Effective_Current_Streak_Fb(entry)
                    }
                    return entry[order_by_field] || 0
                }

                let rank = own_index + 1
                let i = own_index
                while (i > 0 && get_tie_key(list[i]) === get_tie_key(list[i - 1])) {
                    rank--
                    i--
                }

                callback({
                    rank: rank,
                    total: list.length,
                    name: own_val.name,
                    value: own_val[order_by_field]
                })
            })
            .catch(function (error) {
                callback(null)
            })
    })
}

function Get_Own_Player_Stats(callback) {
    const anon_id = Get_Anon_Id()

    Wait_For_Online_Time_Sync(function () {
        Wait_For_Page_Views_Sync(function () {
            tctc_db.ref(`player_stats/${anon_id}`)
                .once("value")
                .then(function (snapshot) {
                    callback(snapshot.val() || {})
                })
                .catch(function (error) {
                    callback(null)
                })
        })
    })
}

function Get_Own_Leaderboard_Visibility(callback) {
    const anon_id = Get_Anon_Id()
    tctc_db.ref(`player_stats/${anon_id}/hide_from_leaderboard`)
        .once("value")
        .then(function (snapshot) {

            callback(snapshot.val() === true)
        })
        .catch(function (error) {
            callback(null)
        })
}

function Set_Own_Leaderboard_Visibility(hide, callback) {
    const anon_id = Get_Anon_Id()
    _Ensure_Player_Public_Id(anon_id)
    tctc_db.ref(`player_stats/${anon_id}/hide_from_leaderboard`).set(!!hide)
        .then(function () {
            if (callback) callback(true)
        })
        .catch(function (error) {
            if (callback) callback(false)
        })
}

function Get_Own_Profile_Visibility(callback) {
    const anon_id = Get_Anon_Id()
    tctc_db.ref(`player_stats/${anon_id}/hide_profile_view`)
        .once("value")
        .then(function (snapshot) {
            callback(snapshot.val() === true)
        })
        .catch(function (error) {
            callback(null)
        })
}

function Set_Own_Profile_Visibility(hide, callback) {
    const anon_id = Get_Anon_Id()
    _Ensure_Player_Public_Id(anon_id)
    tctc_db.ref(`player_stats/${anon_id}/hide_profile_view`).set(!!hide)
        .then(function () {
            if (callback) callback(true)
        })
        .catch(function (error) {
            if (callback) callback(false)
        })
}

function Set_Own_Intro(intro_text, callback) {
    const anon_id = Get_Anon_Id()
    _Ensure_Player_Public_Id(anon_id)
    tctc_db.ref(`player_stats/${anon_id}/intro`).set(intro_text || "")
        .then(function () {
            if (callback) callback(true)
        })
        .catch(function (error) {
            if (callback) callback(false)
        })
}

function Get_Public_Player_Profile(id, callback) {
    if (!id) {
        callback({ exists: false })
        return
    }

    function _finish_with(val, resolved_key) {
        if (!val) {
            callback({ exists: false })
            return
        }
        if (val.hide_profile_view === true) {

            callback({
                hidden: true,
                exists: true,
                name: val.name || "訪客",
                intro: val.intro || "",
                _real_anon_id: resolved_key || null
            })
            return
        }

        val.hidden = false
        val.exists = true
        val._real_anon_id = resolved_key || null
        callback(val)
    }

    tctc_db.ref("player_stats")
        .orderByChild("public_id")
        .equalTo(id)
        .limitToFirst(1)
        .once("value")
        .then(function (snapshot) {
            let val = null
            let key = null
            snapshot.forEach(function (child) {
                val = child.val()
                key = child.key
            })

            if (val) {
                _finish_with(val, key)
                return
            }

            tctc_db.ref(`player_stats/${id}`)
                .once("value")
                .then(function (fallbackSnapshot) {
                    const direct_val = fallbackSnapshot.val()
                    if (direct_val) {
                        _finish_with(direct_val, id)
                        return
                    }

                    if (!/^[0-9a-f]{32}$/.test(id)) {
                        _finish_with(null, null)
                        return
                    }

                    tctc_db.ref("player_stats").once("value")
                        .then(function (allSnap) {
                            let matched_val = null
                            let matched_key = null
                            allSnap.forEach(function (child) {
                                if (!matched_val && _Hash_Anon_Id_To_Public_Id(child.key) === id) {
                                    matched_val = child.val()
                                    matched_key = child.key
                                }
                            })
                            if (matched_key && matched_val && !matched_val.public_id) {
                                tctc_db.ref(`player_stats/${matched_key}/public_id`).set(id).catch(function () {})
                            }
                            _finish_with(matched_val, matched_key)
                        })
                        .catch(function (error) {
                            callback(null)
                        })
                })
                .catch(function (error) {
                    callback(null)
                })
        })
        .catch(function (error) {
            callback(null)
        })
}

function _Resolve_Real_Anon_Id(id, callback) {
    if (!id) { callback(id); return }

    tctc_db.ref("player_stats")
        .orderByChild("public_id")
        .equalTo(id)
        .limitToFirst(1)
        .once("value")
        .then(function (snapshot) {
            let real_id = null
            snapshot.forEach(function (child) { real_id = child.key })
            if (real_id) {
                callback(real_id)
                return
            }

            if (!/^[0-9a-f]{32}$/.test(id)) {
                callback(id)
                return
            }

            tctc_db.ref("player_stats").once("value")
                .then(function (allSnap) {
                    let scanned_id = null
                    allSnap.forEach(function (child) {
                        if (!scanned_id && _Hash_Anon_Id_To_Public_Id(child.key) === id) {
                            scanned_id = child.key
                        }
                    })
                    if (scanned_id) {
                        tctc_db.ref(`player_stats/${scanned_id}/public_id`).set(id).catch(function () {})
                    }
                    callback(scanned_id || id)
                })
                .catch(function () {
                    callback(id)
                })
        })
        .catch(function (error) {
            console.warn("[like] 反查真正的 anon_id 失敗：", error.message)
            callback(id)
        })
}

function Get_Own_Like_Status(target_anon_id, callback) {
    const anon_id = Get_Anon_Id()
    if (!target_anon_id) {
        callback(false)
        return
    }

    _Resolve_Real_Anon_Id(target_anon_id, function (real_target_id) {
        if (!real_target_id || real_target_id === anon_id) {
            callback(false)
            return
        }

        tctc_db.ref(`player_likes/${real_target_id}/${anon_id}`)
            .once("value")
            .then(function (snapshot) {
                callback(snapshot.val() === true)
            })
            .catch(function (error) {
                console.warn("[like] 讀取按讚狀態失敗：", error.message)
                callback(false)
            })
    })
}

function Like_Player(target_anon_id, callback) {
    const anon_id = Get_Anon_Id()
    if (!target_anon_id) {
        callback(false)
        return
    }

    _Resolve_Real_Anon_Id(target_anon_id, function (real_target_id) {
        if (!real_target_id || real_target_id === anon_id) {
            callback(false)
            return
        }

        _Call_TCTC_Server_Api("/api/sync-activity", {
            action: "like_player",
            target_anon_id: real_target_id
        }).then(function (apiRes) {
            if (apiRes.ok) {
                callback(true, { already_liked: false })
                return
            }
            if (apiRes.status === 409) {
                callback(false, { already_liked: true, status: 409 })
                return
            }
            if (!apiRes.fallback) {
                callback(false, { already_liked: false, status: apiRes.status })
                return
            }

            tctc_db.ref(`player_likes/${real_target_id}/${anon_id}`)
                .set(true)
                .then(function () {
                    tctc_db.ref(`player_stats/${real_target_id}/like_count`).transaction(function (current) {
                        return (current || 0) + 1
                    }).catch(function (error) {
                        console.warn("[like] 更新讚數計數器失敗：", error.message)
                    })
                    callback(true, { already_liked: false })
                })
                .catch(function (error) {
                    console.warn("[like] 按讚失敗：", error.message)
                    callback(false, { already_liked: false })
                })
        })
    })
}

function Report_Player(target_anon_id, target_name, categories, reason, callback) {
    const anon_id = Get_Anon_Id()
    if (!target_anon_id) {
        callback(false)
        return
    }

    const trimmed_reason = (reason || "").trim()
    if (!trimmed_reason) {
        callback(false)
        return
    }

    _Resolve_Real_Anon_Id(target_anon_id, function (real_target_id) {
        if (!real_target_id || real_target_id === anon_id) {
            callback(false)
            return
        }

        const report_id = tctc_db.ref(`player_reports/${real_target_id}`).push().key
        const updates = {}
        updates[`player_reports/${real_target_id}/${report_id}`] = {
            reporter_anon_id: anon_id,

            target_name: (target_name || "訪客").slice(0, 20),
            categories: Array.isArray(categories) ? categories : [],
            reason: trimmed_reason.slice(0, 500),
            timestamp: firebase.database.ServerValue.TIMESTAMP
        }
        updates[`rate_limits/player_reports/${anon_id}`] = firebase.database.ServerValue.TIMESTAMP

        tctc_db.ref().update(updates)
            .then(function () {
                callback(true)
            })
            .catch(function (error) {
                console.warn("[report] 送出檢舉失敗：", error.message)

                const is_probably_rate_limited = error.code === "PERMISSION_DENIED"
                callback(false, is_probably_rate_limited ? "檢舉太頻繁了，請稍等一下再試" : "送出失敗，請稍後再試一次")
            })
    })
}

function Submit_Site_Feedback(category, title, content, contact, callback) {
    const anon_id = Get_Anon_Id()
    const trimmed_content = (content || "").trim()
    if (!trimmed_content) {
        callback(false, "詳細內容不能空白")
        return
    }

    const valid_categories = ["bug", "suggestion", "other"]
    const safe_category = valid_categories.indexOf(category) !== -1 ? category : "other"

    const saved_name = (localStorage.getItem("username") || "").trim()

    const feedback_id = tctc_db.ref("site_feedback").push().key
    const updates = {}
    updates[`site_feedback/${feedback_id}`] = {
        category: safe_category,
        title: (title || "").trim().slice(0, 50),
        content: trimmed_content.slice(0, 1000),
        contact: (contact || "").trim().slice(0, 100),
        anon_id: anon_id,
        name: saved_name.slice(0, 20),
        page_url: (typeof location !== "undefined" ? location.href : "").slice(0, 200),
        status: "new",
        timestamp: firebase.database.ServerValue.TIMESTAMP
    }
    updates[`rate_limits/site_feedback/${anon_id}`] = firebase.database.ServerValue.TIMESTAMP

    tctc_db.ref().update(updates)
        .then(function () {
            callback(true)
        })
        .catch(function (error) {
            console.warn("[feedback] 送出意見回報失敗：", error.message)
            const is_probably_rate_limited = error.code === "PERMISSION_DENIED"
            callback(false, is_probably_rate_limited ? "送出太頻繁了，請等一下再試" : "送出失敗，請稍後再試一次")
        })
}

function Delete_All_Player_Data(callback) {
    const anon_id = Get_Anon_Id()
    const public_id = Get_Public_Id()
    const updates = {}

    ;[
        "name", "wpm_sum", "wpm_count", "avg_wpm",
        "acc_sum", "acc_count", "avg_acc",
        "cg_wpm_sum", "cg_wpm_count", "avg_challenge_wpm",
        "cg_acc_sum", "cg_acc_count", "avg_challenge_acc",
        "online_seconds", "total_points", "hide_from_leaderboard",
        "streak_current", "streak_longest", "streak_last_ts", "streak_total_days",

        "longest_gap_days",

        "hide_profile_view", "intro",

        "public_id"
    ].forEach(function (field) {
        updates[`player_stats/${anon_id}/${field}`] = null
    })

    updates[`guest_numbers/${anon_id}`] = null
    localStorage.removeItem("tctc_guest_number")

    const CHALLENGE_DIFFICULTIES = ["easy", "medium", "hard", "extreme"]
    const CHALLENGE_STAGES = ["article", "word"]
    const CHALLENGE_SECONDS = [30, 60, 180, 300, 600]
    CHALLENGE_DIFFICULTIES.forEach(function (diff) {
        CHALLENGE_STAGES.forEach(function (stage) {
            CHALLENGE_SECONDS.forEach(function (seconds) {
                updates[`challenge_leaderboard/${diff}-${stage}-${seconds}/${public_id}`] = null
                updates[`challenge_leaderboard/${MOBILE_LEADERBOARD_PREFIX}${diff}-${stage}-${seconds}/${public_id}`] = null
            })
        })
    })

    if (typeof Level_Data === "object" && Level_Data) {
        Object.keys(Level_Data).forEach(function (difficultyKey) {
            const chapters = (Level_Data[difficultyKey] && Level_Data[difficultyKey].chapter) || []
            chapters.forEach(function (chapter) {
                const stages = chapter.stage || []
                stages.forEach(function (stage) {
                    if (stage && stage.id) {
                        updates[`leaderboard/${stage.id}/${public_id}`] = null
                        updates[`leaderboard/${MOBILE_LEADERBOARD_PREFIX}${stage.id}/${public_id}`] = null
                    }
                })
            })
        })
    } else {
    }

    const saved_username = (localStorage.getItem("username") || "").trim()
    const username_key = saved_username ? _Username_To_Key(saved_username) : null

    function Finish_Delete() {
        tctc_db.ref().update(updates)
            .then(function () {
                callback(true)
            })
            .catch(function (error) {
                callback(false)
            })
    }

    if (username_key) {

        const owner_uid = (firebase.auth().currentUser && firebase.auth().currentUser.uid) || null
        tctc_db.ref(`usernames/${username_key}`).transaction(function (current) {

            return (current && owner_uid && current.owner_uid === owner_uid) ? null : current
        }, function () {

            Finish_Delete()
        })
    } else {
        Finish_Delete()
    }
}

function Get_Current_Account_Uid() {
    return localStorage.getItem(AUTH_ACCOUNT_UID_KEY)
}
function Get_Current_Account_Display() {
    return localStorage.getItem(AUTH_ACCOUNT_DISPLAY_KEY)
}

function _Generate_New_Anon_Id() {
    return crypto.randomUUID ? crypto.randomUUID() : ("anon-" + Date.now() + "-" + Math.random().toString(16).slice(2))
}

const IDENTITY_BOUND_LOCAL_KEYS = [
    "average_wpm", "average_acc", "wpm_sum", "wpm_times", "acc_sum", "acc_times",
    "average_challenge_wpm", "average_challenge_acc", "cg_wpm_sum", "cg_wpm_times", "cg_acc_sum", "cg_acc_times",
    "tctc2.0-challenge_total_points",
    "tctc2.0-challenge_history", "tctc2.0-profile_avatar", "stage_progress", "intro"
]

function Switch_Active_Identity(new_anon_id, callback) {

    const anon_id_unchanged = (Get_Anon_Id() === new_anon_id)

    localStorage.setItem("tctc_anon_id", new_anon_id)
    localStorage.removeItem("tctc_guest_number")

    if (!anon_id_unchanged) {
        IDENTITY_BOUND_LOCAL_KEYS.forEach(function (key) { localStorage.removeItem(key) })
    }

    tctc_db.ref(`player_stats/${new_anon_id}`).once("value").then(function (snapshot) {
        const cloud_stats = snapshot.val() || {}

        if (cloud_stats.name && !Is_Auto_Guest_Name(cloud_stats.name)) {
            localStorage.setItem("username", cloud_stats.name)
        } else {
            localStorage.removeItem("username")
        }

        if (typeof cloud_stats.wpm_sum === "number") localStorage.setItem("wpm_sum", cloud_stats.wpm_sum)
        if (typeof cloud_stats.wpm_count === "number") localStorage.setItem("wpm_times", cloud_stats.wpm_count)
        if (typeof cloud_stats.avg_wpm === "number") localStorage.setItem("average_wpm", Math.round(cloud_stats.avg_wpm))

        if (typeof cloud_stats.acc_sum === "number") localStorage.setItem("acc_sum", cloud_stats.acc_sum)
        if (typeof cloud_stats.acc_count === "number") localStorage.setItem("acc_times", cloud_stats.acc_count)
        if (typeof cloud_stats.avg_acc === "number") localStorage.setItem("average_acc", Math.round(cloud_stats.avg_acc))

        if (typeof cloud_stats.cg_wpm_sum === "number") localStorage.setItem("cg_wpm_sum", cloud_stats.cg_wpm_sum)
        if (typeof cloud_stats.cg_wpm_count === "number") localStorage.setItem("cg_wpm_times", cloud_stats.cg_wpm_count)
        if (typeof cloud_stats.avg_challenge_wpm === "number") localStorage.setItem("average_challenge_wpm", Math.round(cloud_stats.avg_challenge_wpm))

        if (typeof cloud_stats.cg_acc_sum === "number") localStorage.setItem("cg_acc_sum", cloud_stats.cg_acc_sum)
        if (typeof cloud_stats.cg_acc_count === "number") localStorage.setItem("cg_acc_times", cloud_stats.cg_acc_count)
        if (typeof cloud_stats.avg_challenge_acc === "number") localStorage.setItem("average_challenge_acc", Math.round(cloud_stats.avg_challenge_acc))

        if (typeof cloud_stats.total_points === "number") localStorage.setItem("tctc2.0-challenge_total_points", cloud_stats.total_points)

        if (callback) callback()
    }).catch(function (error) {
        localStorage.removeItem("username")
        if (callback) callback()
    })
}

function _Translate_Auth_Error(error) {
    const code = error && error.code
    const MESSAGE_MAP = {
        "auth/email-already-in-use": "這個 Email 已經被註冊過了，直接登入看看？",
        "auth/invalid-email": "Email 格式不正確",
        "auth/missing-email": "請輸入 Email",
        "auth/weak-password": "密碼強度不夠，至少需要 6 個字元",
        "auth/wrong-password": "密碼錯誤",
        "auth/user-not-found": "找不到這個帳號",
        "auth/user-disabled": "這個帳號已被停用，請聯絡管理員",
        "auth/invalid-credential": "帳號或密碼錯誤",
        "auth/invalid-login-credentials": "帳號或密碼錯誤",
        "auth/popup-closed-by-user": "登入視窗被關閉了，請再試一次",
        "auth/popup-blocked": "瀏覽器擋下了登入彈窗，正在為你切換跳轉登入",
        "auth/cancelled-popup-request": "已取消重複的登入請求，請再點一次",
        "auth/unauthorized-domain": "目前網址未在 Firebase 授權網域中，請從正式網址 tctc-typing.com 開啟",
        "auth/operation-not-allowed": "目前未啟用此登入方式，請聯絡管理員",
        "auth/operation-not-supported-in-this-environment": "目前瀏覽器環境不支援彈窗登入，請改用 Safari / Chrome 開啟",
        "auth/account-exists-with-different-credential": "這個 Email 已使用其他方式註冊過，請改用原本的方式登入",
        "auth/credential-already-in-use": "這個 Google 帳號已經綁定既有帳號，正在為你登入",
        "auth/network-request-failed": "網路連線發生問題，請檢查網路後再試一次",
        "auth/too-many-requests": "嘗試次數過多，請稍後再試"
    }
    return (code && MESSAGE_MAP[code]) || (error && error.message) || "發生未知錯誤，請稍後再試"
}

function Get_Guest_Inherit_Preview(callback) {
    const anon_id = Get_Anon_Id()
    tctc_db.ref(`player_stats/${anon_id}`).once("value").then(function (snapshot) {
        callback(snapshot.val() || {})
    }).catch(function (error) {
        callback(null)
    })
}
function Should_Prompt_Guest_Inherit(stats) {
    if (!stats) return false
    return !!(
        (stats.wpm_count && stats.wpm_count > 0) ||
        (stats.acc_count && stats.acc_count > 0) ||
        (stats.xp && stats.xp > 0) ||
        (stats.total_chars_typed && stats.total_chars_typed > 0) ||
        (stats.total_zhuyin_keys_typed && stats.total_zhuyin_keys_typed > 0) ||
        (stats.online_seconds && stats.online_seconds > 0)
    )
}

function _Create_Google_Provider() {
    const provider = new firebase.auth.GoogleAuthProvider()
    provider.setCustomParameters({ prompt: "select_account" })
    return provider
}

function _Should_Fallback_To_Redirect(error) {
    const code = error && error.code
    return code === "auth/popup-blocked" || code === "auth/operation-not-supported-in-this-environment"
}

function _Start_Google_Redirect(should_inherit_if_new, callback) {
    try {
        sessionStorage.setItem(AUTH_REDIRECT_PENDING_KEY, "1")
        sessionStorage.setItem(AUTH_REDIRECT_INHERIT_KEY, should_inherit_if_new ? "1" : "0")
    } catch (e) {}
    firebase.auth().signInWithRedirect(_Create_Google_Provider()).catch(function (err) {
        try {
            sessionStorage.removeItem(AUTH_REDIRECT_PENDING_KEY)
            sessionStorage.removeItem(AUTH_REDIRECT_INHERIT_KEY)
        } catch (e) {}
        _tctc_auth_flow_in_progress = false
        callback(false, _Translate_Auth_Error(err))
    })
}

function _Finish_Login_With_Anon_Id(user, account_anon_id, callback) {
    if (!Get_Current_Account_Uid()) {
        localStorage.setItem(AUTH_GUEST_BACKUP_KEY, Get_Anon_Id())
    }

    Switch_Active_Identity(account_anon_id, function () {
        localStorage.setItem(AUTH_ACCOUNT_UID_KEY, user.uid)
        localStorage.setItem(AUTH_ACCOUNT_DISPLAY_KEY, user.displayName || user.email || "已登入玩家")
        _Dispatch_Auth_State_Changed()
        callback(true)
    })
}

function _Handle_Google_SignIn_User(user, should_inherit_if_new, callback) {
    tctc_db.ref(`accounts/${user.uid}/anon_id`).once("value").then(function (snapshot) {
        const existing_anon_id = snapshot.val()
        if (existing_anon_id) {
            // 既有帳號一律走登入流程，絕不覆蓋原有進度
            _Finish_Login_With_Anon_Id(user, existing_anon_id, callback)
            return
        }

        const final_anon_id = should_inherit_if_new ? Get_Anon_Id() : _Generate_New_Anon_Id()
        _Finish_Account_Write(user, "google", final_anon_id, callback)
    }).catch(function (error) {
        callback(false, "登入時發生錯誤，請稍後再試一次")
    })
}

function Continue_With_Google(should_inherit_if_new, callback) {
    _tctc_auth_flow_in_progress = true
    firebase.auth().signInWithPopup(_Create_Google_Provider()).then(function (result) {
        _Handle_Google_SignIn_User(result.user, !!should_inherit_if_new, function (ok, err) {
            _tctc_auth_flow_in_progress = false
            callback(ok, err)
        })
    }).catch(function (error) {
        if (_Should_Fallback_To_Redirect(error)) {
            _Start_Google_Redirect(!!should_inherit_if_new, callback)
            return
        }
        _tctc_auth_flow_in_progress = false
        callback(false, _Translate_Auth_Error(error))
    })
}

function Register_With_Email_Inherit(email, password, callback) {
    const user = firebase.auth().currentUser
    if (!user || !user.isAnonymous) {
        callback(false, "匿名登入尚未完成，請重新整理頁面再試一次")
        return
    }
    _tctc_auth_flow_in_progress = true
    const credential = firebase.auth.EmailAuthProvider.credential(email, password)
    user.linkWithCredential(credential).then(function (result) {
        _Finish_Account_Write(result.user, "email", Get_Anon_Id(), function (ok, err) {
            _tctc_auth_flow_in_progress = false
            callback(ok, err)
        })
    }).catch(function (error) {
        _tctc_auth_flow_in_progress = false
        callback(false, _Translate_Auth_Error(error))
    })
}
function Register_With_Google_Inherit(callback) {
    const user = firebase.auth().currentUser
    if (!user || !user.isAnonymous) {
        Continue_With_Google(true, callback)
        return
    }
    _tctc_auth_flow_in_progress = true
    user.linkWithPopup(_Create_Google_Provider()).then(function (result) {
        _Handle_Google_SignIn_User(result.user, true, function (ok, err) {
            _tctc_auth_flow_in_progress = false
            callback(ok, err)
        })
    }).catch(function (error) {
        const code = error && error.code
        if (code === "auth/credential-already-in-use" || code === "auth/provider-already-linked") {
            if (error.credential) {
                firebase.auth().signInWithCredential(error.credential).then(function (res) {
                    _Handle_Google_SignIn_User(res.user, false, function (ok, err) {
                        _tctc_auth_flow_in_progress = false
                        callback(ok, err)
                    })
                }).catch(function (signInErr) {
                    _tctc_auth_flow_in_progress = false
                    callback(false, _Translate_Auth_Error(signInErr))
                })
                return
            }
            _tctc_auth_flow_in_progress = false
            Continue_With_Google(false, callback)
            return
        }
        if (_Should_Fallback_To_Redirect(error)) {
            _Start_Google_Redirect(true, callback)
            return
        }
        _tctc_auth_flow_in_progress = false
        callback(false, _Translate_Auth_Error(error))
    })
}

function Register_With_Email_Fresh(email, password, callback) {
    _tctc_auth_flow_in_progress = true
    firebase.auth().createUserWithEmailAndPassword(email, password).then(function (result) {
        _Finish_Account_Write(result.user, "email", _Generate_New_Anon_Id(), function (ok, err) {
            _tctc_auth_flow_in_progress = false
            callback(ok, err)
        })
    }).catch(function (error) {
        _tctc_auth_flow_in_progress = false
        callback(false, _Translate_Auth_Error(error))
    })
}
function Register_With_Google_Fresh(callback) {
    Continue_With_Google(false, callback)
}

function _Finish_Account_Write(user, provider, final_anon_id, callback) {
    Switch_Active_Identity(final_anon_id, function () {
        tctc_db.ref(`accounts/${user.uid}`).set({
            anon_id: final_anon_id,
            email: user.email || null,
            provider: provider,
            created_at: firebase.database.ServerValue.TIMESTAMP
        }).then(function () {
            localStorage.setItem(AUTH_ACCOUNT_UID_KEY, user.uid)
            localStorage.setItem(AUTH_ACCOUNT_DISPLAY_KEY, user.displayName || user.email || "已登入玩家")
            _Dispatch_Auth_State_Changed()

            if (provider === "email" && user.emailVerified === false && typeof user.sendEmailVerification === "function") {
                user.sendEmailVerification().catch(function (error) {
                })
            }
            callback(true)
        }).catch(function (error) {
            callback(false, "註冊時發生錯誤，請稍後再試一次")
        })
    })
}

function Login_With_Email(email, password, callback) {
    _tctc_auth_flow_in_progress = true
    firebase.auth().signInWithEmailAndPassword(email, password).then(function (result) {
        _Finish_Login(result.user, function (ok, err) {
            _tctc_auth_flow_in_progress = false
            callback(ok, err)
        })
    }).catch(function (error) {
        _tctc_auth_flow_in_progress = false
        callback(false, _Translate_Auth_Error(error))
    })
}
function Login_With_Google(callback) {
    Continue_With_Google(false, callback)
}
function _Finish_Login(user, callback) {
    tctc_db.ref(`accounts/${user.uid}/anon_id`).once("value").then(function (snapshot) {
        const account_anon_id = snapshot.val()
        if (!account_anon_id) {
            // 自癒：補建對照表，避免 Firebase Auth 已有帳號卻被永久鎖在門外
            _Finish_Account_Write(user, "email", _Generate_New_Anon_Id(), callback)
            return
        }

        _Finish_Login_With_Anon_Id(user, account_anon_id, callback)
    }).catch(function (error) {
        callback(false, "登入時發生錯誤，請稍後再試一次")
    })
}

function Send_Password_Reset_Email(email, callback) {
    try {
        firebase.auth().languageCode = "zh-TW"
    } catch (e) {}
    firebase.auth().sendPasswordResetEmail(email).then(function () {
        callback(true)
    }).catch(function (error) {
        callback(false, _Translate_Auth_Error(error))
    })
}

function Logout_Account(callback) {
    firebase.auth().signOut().then(function () {
        localStorage.removeItem(AUTH_ACCOUNT_UID_KEY)
        localStorage.removeItem(AUTH_ACCOUNT_DISPLAY_KEY)

        const backup_anon_id = localStorage.getItem(AUTH_GUEST_BACKUP_KEY)
        const restore_to_anon_id = backup_anon_id || _Generate_New_Anon_Id()
        if (backup_anon_id) localStorage.removeItem(AUTH_GUEST_BACKUP_KEY)

        Switch_Active_Identity(restore_to_anon_id, function () {
            if (typeof firebase.auth === "function") {
                firebase.auth().signInAnonymously().catch(function (error) {
                })
            }
            if (callback) callback(true)
        })
    }).catch(function (error) {
        if (callback) callback(false)
    })
}

function Logout_And_Clear_Guest_Backup(callback) {
    firebase.auth().signOut().then(function () {
        localStorage.removeItem(AUTH_ACCOUNT_UID_KEY)
        localStorage.removeItem(AUTH_ACCOUNT_DISPLAY_KEY)
        localStorage.removeItem(AUTH_GUEST_BACKUP_KEY)

        Switch_Active_Identity(_Generate_New_Anon_Id(), function () {
            if (typeof firebase.auth === "function") {
                firebase.auth().signInAnonymously().catch(function (error) {
                })
            }
            if (callback) callback(true)
        })
    }).catch(function (error) {
        if (callback) callback(false)
    })
}

function TCTC_Migrate_Existing_Stage_Progress(){

    const MIGRATION_FLAG_KEY = "tctc_stage_migration_v2_done"

    if(localStorage.getItem(MIGRATION_FLAG_KEY) === "1") return
    if(typeof get_difficulty_by_stageid !== "function") return

    const progress = JSON.parse(localStorage.getItem("stage_progress")) || {}
    const counts = { easy: 0, medium: 0, hard: 0 }

    Object.keys(progress).forEach(function(stageId){
        if(progress[stageId] !== true) return
        const difficulty = get_difficulty_by_stageid(stageId)
        if(difficulty && counts.hasOwnProperty(difficulty)) counts[difficulty] += 1
    })

    const anon_id = Get_Anon_Id()
    if(!anon_id) return

    let allSucceeded = true

    const writes = ["easy", "medium", "hard"].map(function(difficulty){
        if(counts[difficulty] === 0) return Promise.resolve()
        return tctc_db.ref(`player_stats/${anon_id}/stages_completed_${difficulty}`).transaction(function(current){

            if(current !== null) return undefined
            return counts[difficulty]
        }).catch(function(error){
            console.warn(`[player_stats] stages_completed_${difficulty} 回填失敗：`, error.message)
            allSucceeded = false
        })
    })

    Promise.all(writes).then(function(){
        if(allSucceeded){
            localStorage.setItem(MIGRATION_FLAG_KEY, "1")
        }
    })
}

const TCTC_DEFAULT_ADMIN_UID = "itDBv0nzERgayUVmFQvGpLtdFnw2"
const TCTC_DEFAULT_ADMIN_EMAILS = ["s1506237@taivs.tp.edu.tw"]

function Check_Is_Admin(callback) {
    Wait_For_Auth_Ready(function (user) {
        if (!user) {
            callback(false)
            return
        }
        if (user.uid === TCTC_DEFAULT_ADMIN_UID) {
            callback(true)
            return
        }
        if (!user.isAnonymous && user.email && TCTC_DEFAULT_ADMIN_EMAILS.indexOf(user.email.toLowerCase()) !== -1) {
            callback(true)
            return
        }
        tctc_db.ref(`admins/${user.uid}`).once("value")
            .then(function (snapshot) {
                callback(snapshot.val() === true)
            })
            .catch(function () {

                callback(false)
            })
    })
}

function Admin_Set_Admin_Role(target_uid, enabled, callback) {
    const uid = String(target_uid || "").trim()
    if (!uid) {
        callback(false, "請輸入有效的 UID")
        return
    }
    tctc_db.ref(`admins/${uid}`).set(enabled ? true : null)
        .then(function () { callback(true) })
        .catch(function (error) {
            console.warn("[admin] 更新管理員權限失敗：", error.message)
            callback(false, error.message || "寫入失敗")
        })
}

function Admin_Set_Feedback_Status(feedback_id, status, callback) {
    const valid_status = ["new", "read", "resolved"]
    if (valid_status.indexOf(status) === -1) {
        callback(false)
        return
    }
    tctc_db.ref(`site_feedback/${feedback_id}/status`).set(status)
        .then(function () { callback(true) })
        .catch(function (error) {
            console.warn("[admin] 更新意見回報狀態失敗：", error.message)
            callback(false)
        })
}

function Admin_Delete_Feedback(feedback_id, callback) {
    tctc_db.ref(`site_feedback/${feedback_id}`).remove()
        .then(function () { callback(true) })
        .catch(function (error) {
            console.warn("[admin] 刪除意見回報失敗：", error.message)
            callback(false)
        })
}

function Admin_Delete_Report(target_anon_id, report_id, callback) {
    tctc_db.ref(`player_reports/${target_anon_id}/${report_id}`).remove()
        .then(function () { callback(true) })
        .catch(function (error) {
            console.warn("[admin] 刪除檢舉失敗：", error.message)
            callback(false)
        })
}

function Admin_Delete_Player_Data(target_anon_id, callback) {
    if (!target_anon_id) {
        callback(false)
        return
    }

    const updates = {}
    ;[
        "name", "wpm_sum", "wpm_count", "avg_wpm",
        "acc_sum", "acc_count", "avg_acc",
        "cg_wpm_sum", "cg_wpm_count", "avg_challenge_wpm",
        "cg_acc_sum", "cg_acc_count", "avg_challenge_acc",
        "online_seconds", "total_points", "hide_from_leaderboard",
        "streak_current", "streak_longest", "streak_last_ts", "streak_total_days",
        "longest_gap_days", "hide_profile_view", "intro", "public_id"
    ].forEach(function (field) {
        updates[`player_stats/${target_anon_id}/${field}`] = null
    })
    updates[`guest_numbers/${target_anon_id}`] = null

    tctc_db.ref().update(updates)
        .then(function () {

            tctc_db.ref("usernames").orderByChild("anon_id").equalTo(target_anon_id)
                .once("value")
                .then(function (snapshot) {
                    const key_updates = {}
                    snapshot.forEach(function (child) { key_updates[child.key] = null })
                    if (Object.keys(key_updates).length === 0) {
                        callback(true)
                        return
                    }
                    tctc_db.ref("usernames").update(key_updates)
                        .then(function () { callback(true) })
                        .catch(function (error) {
                            console.warn("[admin] 釋放暱稱失敗（其餘資料已刪除）：", error.message)
                            callback(true)
                        })
                })
                .catch(function () {
                    callback(true)
                })
        })
        .catch(function (error) {
            console.warn("[admin] 刪除玩家資料失敗：", error.message)
            callback(false)
        })
}

// =========================================================================
// 小遊戲（星際打字防線）獨立排行榜節點：ztype_leaderboard/{bucketId}/{uid}
// =========================================================================
const ZTYPE_ALLOWED_BUCKETS = [
    "zhuyin_normal", "zhuyin_hard", "zhuyin_veryhard", "zhuyin_extreme",
    "text_normal", "text_hard", "text_veryhard", "text_extreme"
]

function Submit_ZType_Score(bucket_id, score, wave, acc, kills) {
    if (!tctc_db || ZTYPE_ALLOWED_BUCKETS.indexOf(bucket_id) === -1) return
    const safeScore = Math.max(0, Math.min(500000, Math.floor(Number(score) || 0)))
    const safeWave = Math.max(1, Math.min(999, Math.floor(Number(wave) || 1)))
    const safeAcc = Math.max(0, Math.min(100, Math.round(Number(acc) || 0)))
    const safeKills = Math.max(0, Math.min(100000, Math.floor(Number(kills) || 0)))
    if (safeScore <= 0) return

    const runWithUser = function (user) {
        if (!user || !user.uid) return
        const ref = tctc_db.ref(`ztype_leaderboard/${bucket_id}/${user.uid}`)
        ref.child("score").once("value").then(function (snap) {
            const prev = Number(snap.val()) || 0
            if (safeScore <= prev) return
            Get_Player_Display_Name(function (playerName) {
                const safeName = String(playerName || "訪客").trim().slice(0, 20) || "訪客"
                const pubId = (typeof Get_Public_Id === "function") ? String(Get_Public_Id() || "") : ""
                const payload = {
                    name: safeName,
                    score: safeScore,
                    wave: safeWave,
                    acc: safeAcc,
                    kills: safeKills,
                    timestamp: firebase.database.ServerValue.TIMESTAMP
                }
                if (pubId.length === 32) payload.public_id = pubId
                ref.set(payload).catch(function () {})
            })
        }).catch(function () {})
    }

    if (typeof firebase !== "undefined" && typeof firebase.auth === "function") {
        const cur = firebase.auth().currentUser
        if (cur) {
            runWithUser(cur)
        } else if (typeof _tctc_auth_waiters !== "undefined" && Array.isArray(_tctc_auth_waiters)) {
            _tctc_auth_waiters.push(runWithUser)
        }
    }
}

function Get_ZType_Leaderboard(bucket_id, callback, limit) {
    if (!tctc_db || ZTYPE_ALLOWED_BUCKETS.indexOf(bucket_id) === -1) {
        callback([])
        return
    }
    const max = limit || 50
    tctc_db.ref(`ztype_leaderboard/${bucket_id}`)
        .orderByChild("score")
        .limitToLast(max)
        .once("value")
        .then(function (snapshot) {
            const list = []
            snapshot.forEach(function (child) {
                const v = child.val()
                if (!v || typeof v.score !== "number") return
                list.push({
                    _uid: child.key,
                    public_id: v.public_id || "",
                    name: v.name || "訪客",
                    score: v.score,
                    wave: v.wave || 1,
                    acc: typeof v.acc === "number" ? v.acc : 100,
                    kills: v.kills || 0,
                    timestamp: v.timestamp || 0
                })
            })
            list.sort(function (a, b) {
                if (b.score !== a.score) return b.score - a.score
                if (b.wave !== a.wave) return b.wave - a.wave
                return (a.timestamp || 0) - (b.timestamp || 0)
            })
            callback(list)
        })
        .catch(function () {
            callback([])
        })
}

document.addEventListener("DOMContentLoaded", function(){
    TCTC_Migrate_Existing_Stage_Progress()
})