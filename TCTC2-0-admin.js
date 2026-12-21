let _adm_feedback_cache = []
let _adm_feedback_filter = "all"
let _adm_reports_cache = []
let _adm_current_user = null

function Adm_Toast(msg, is_error) {
    const el = document.getElementById("adm_toast")
    if (!el) return
    el.textContent = msg
    el.classList.toggle("is_error", !!is_error)
    el.classList.add("is_show")
    clearTimeout(el._t)
    el._t = setTimeout(function () { el.classList.remove("is_show") }, 2800)
}

function Adm_Copy(text, label) {
    const value = String(text || "").trim()
    if (!value) return
    if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
        navigator.clipboard.writeText(value).then(function () {
            Adm_Toast("已複製" + (label || "內容"))
        }).catch(function () { Adm_Toast("複製失敗", true) })
        return
    }
    const ta = document.createElement("textarea")
    ta.value = value
    document.body.appendChild(ta)
    ta.select()
    try { document.execCommand("copy"); Adm_Toast("已複製" + (label || "內容")) }
    catch (e) { Adm_Toast("複製失敗", true) }
    document.body.removeChild(ta)
}

function Adm_Fmt_Time(ts) {
    if (!ts) return "—"
    const d = new Date(ts)
    const p = function (n) { return String(n).padStart(2, "0") }
    return `${d.getFullYear()}/${p(d.getMonth() + 1)}/${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`
}

function Adm_Fmt_Duration(seconds) {
    const s = Math.max(0, Math.floor(Number(seconds) || 0))
    if (s < 60) return `${s} 秒`
    const h = Math.floor(s / 3600)
    const m = Math.floor((s % 3600) / 60)
    const r = s % 60
    if (h > 0) return `${h} 時 ${m} 分 ${r} 秒`
    return `${m} 分 ${r} 秒`
}

function Adm_Esc(str) {
    return String(str == null ? "" : str).replace(/[&<>"']/g, function (c) {
        return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]
    })
}

function Adm_Switch_Tab(tab) {
    ;["feedback", "reports", "player", "classrooms", "admins"].forEach(function (t) {
        const panel = document.getElementById("adm_tab_" + t)
        if (panel) panel.classList.toggle("is_hidden", t !== tab)
    })
    document.querySelectorAll(".adm_tab").forEach(function (el) {
        el.classList.toggle("adm_tab_active", el.dataset.tab === tab)
    })
}

/* ===== KPI 總覽 ===== */
function Adm_Load_Overview() {
    const viewsEl = document.getElementById("adm_kpi_page_views")
    const keysEl = document.getElementById("adm_kpi_total_keys")
    tctc_db.ref("site_meta").once("value").then(function (snap) {
        const meta = snap.val() || {}
        const views = Number(meta.total_page_views) || 0
        const totalChars = Number(meta.total_chars_typed) || 0
        const totalZhuyin = Number(meta.total_zhuyin_keys_typed) || 0
        if (viewsEl) viewsEl.textContent = views.toLocaleString("zh-TW")
        if (keysEl) keysEl.textContent = (totalChars * 3 + totalZhuyin).toLocaleString("zh-TW")
    }).catch(function () {
        if (viewsEl) viewsEl.textContent = "—"
        if (keysEl) keysEl.textContent = "—"
    })
}

function Adm_Update_Counters() {
    const openFeedback = _adm_feedback_cache.filter(function (i) { return (i.val || {}).status !== "resolved" }).length
    const reportsCount = _adm_reports_cache.length

    const fbKpi = document.getElementById("adm_kpi_feedback_open")
    const fbTab = document.getElementById("adm_tab_count_feedback")
    if (fbKpi) {
        fbKpi.textContent = String(openFeedback)
        fbKpi.classList.toggle("is_alert", openFeedback > 0)
    }
    if (fbTab) fbTab.textContent = String(openFeedback)

    const rpKpi = document.getElementById("adm_kpi_reports_count")
    const rpTab = document.getElementById("adm_tab_count_reports")
    if (rpKpi) {
        rpKpi.textContent = String(reportsCount)
        rpKpi.classList.toggle("is_alert", reportsCount > 0)
    }
    if (rpTab) rpTab.textContent = String(reportsCount)
}

/* ===== 意見回報 ===== */
const ADM_CATEGORY_LABEL = { bug: "錯誤回報", suggestion: "功能建議", other: "其他" }

function Adm_Render_Feedback() {
    const listEl = document.getElementById("adm_feedback_list")
    if (!listEl) return

    const filtered = _adm_feedback_cache.filter(function (item) {
        const v = item.val || {}
        if (_adm_feedback_filter === "new") return v.status !== "resolved"
        if (_adm_feedback_filter === "resolved") return v.status === "resolved"
        if (_adm_feedback_filter === "bug") return v.category === "bug"
        return true
    })

    if (filtered.length === 0) {
        listEl.innerHTML = '<div class="adm_card"><p class="adm_empty">這個篩選條件下沒有意見回報</p></div>'
        return
    }

    listEl.innerHTML = filtered.map(function (item) {
        const v = item.val || {}
        const cat = ADM_CATEGORY_LABEL[v.category] || "其他"
        const is_resolved = v.status === "resolved"
        const idAttr = Adm_Esc(item.id)
        const nextStatus = is_resolved ? "new" : "resolved"
        const nextLabel = is_resolved ? "標記為未處理" : "標記為已處理"
        return `
        <article class="adm_item">
            <div class="adm_item_head">
                <span class="adm_badge ${v.category === "bug" ? "adm_badge_bug" : ""}">${Adm_Esc(cat)}</span>
                ${is_resolved ? '<span class="adm_badge adm_badge_resolved">已處理</span>' : ""}
                <span class="adm_item_title">${Adm_Esc(v.title || "（無標題）")}</span>
                <span class="adm_item_meta">${Adm_Fmt_Time(v.timestamp)}</span>
            </div>
            <div class="adm_item_body">${Adm_Esc(v.content || "")}</div>
            <div class="adm_kv">
                <div class="adm_kv_key">回報者暱稱</div><div class="adm_kv_val">${Adm_Esc(v.name || "（未取名的訪客）")}</div>
                <div class="adm_kv_key">anon_id</div><div class="adm_kv_val"><span class="adm_code">${Adm_Esc(v.anon_id || "—")}</span></div>
                <div class="adm_kv_key">聯絡方式</div><div class="adm_kv_val">${Adm_Esc(v.contact || "—")}</div>
                <div class="adm_kv_key">回報頁面</div><div class="adm_kv_val">${Adm_Esc(v.page_url || "—")}</div>
            </div>
            <div class="adm_item_actions">
                <button type="button" class="adm_btn" data-action="fb-toggle" data-id="${idAttr}" data-status="${nextStatus}">${nextLabel}</button>
                ${v.anon_id ? `<button type="button" class="adm_btn" data-action="lookup-player" data-anon-id="${Adm_Esc(v.anon_id)}">查詢此玩家</button>` : ""}
                <button type="button" class="adm_btn adm_btn_danger" data-action="fb-delete" data-id="${idAttr}">刪除</button>
            </div>
        </article>`
    }).join("")
}

function Adm_Load_Feedback() {
    const listEl = document.getElementById("adm_feedback_list")
    tctc_db.ref("site_feedback").orderByChild("timestamp").limitToLast(200).once("value")
        .then(function (snapshot) {
            const items = []
            snapshot.forEach(function (child) { items.push({ id: child.key, val: child.val() }) })
            items.reverse()
            _adm_feedback_cache = items
            Adm_Update_Counters()
            Adm_Render_Feedback()
        })
        .catch(function (error) {
            listEl.innerHTML = `<div class="adm_card"><p class="adm_empty">讀取失敗：${Adm_Esc(error.message)}（若剛加入新管理員 Email，請確認其 UID 已加入 Firebase admins 節點）</p></div>`
        })
}

function Adm_Mark_Feedback(id, status) {
    Admin_Set_Feedback_Status(id, status, function (ok) {
        if (!ok) { Adm_Toast("更新失敗", true); return }
        Adm_Toast("已更新狀態")
        Adm_Load_Feedback()
    })
}

function Adm_Delete_Feedback_Item(id) {
    if (!confirm("確定要刪除這筆意見回報嗎？")) return
    Admin_Delete_Feedback(id, function (ok) {
        if (!ok) { Adm_Toast("刪除失敗", true); return }
        Adm_Toast("已刪除回報")
        Adm_Load_Feedback()
    })
}

/* ===== 玩家檢舉 ===== */
function Adm_Load_Reports() {
    const listEl = document.getElementById("adm_reports_list")
    tctc_db.ref("player_reports").once("value")
        .then(function (snapshot) {
            const items = []
            snapshot.forEach(function (targetSnap) {
                const target_anon_id = targetSnap.key
                targetSnap.forEach(function (reportSnap) {
                    items.push({ target_anon_id: target_anon_id, id: reportSnap.key, val: reportSnap.val() })
                })
            })
            items.sort(function (a, b) { return ((b.val && b.val.timestamp) || 0) - ((a.val && a.val.timestamp) || 0) })
            _adm_reports_cache = items
            Adm_Update_Counters()

            if (items.length === 0) {
                listEl.innerHTML = '<div class="adm_card"><p class="adm_empty">目前沒有任何待審檢舉</p></div>'
                return
            }

            listEl.innerHTML = items.map(function (item) {
                const v = item.val || {}
                const cats = Array.isArray(v.categories) ? v.categories.join("、") : ""
                return `
                <article class="adm_item">
                    <div class="adm_item_head">
                        <span class="adm_badge adm_badge_bug">檢舉</span>
                        <span class="adm_item_title">被檢舉者：${Adm_Esc(v.target_name || "（無暱稱）")}</span>
                        <span class="adm_item_meta">${Adm_Fmt_Time(v.timestamp)}</span>
                    </div>
                    <div class="adm_item_body">${Adm_Esc(v.reason || "")}</div>
                    <div class="adm_kv">
                        <div class="adm_kv_key">分類</div><div class="adm_kv_val">${Adm_Esc(cats || "—")}</div>
                        <div class="adm_kv_key">被檢舉者 anon_id</div><div class="adm_kv_val"><span class="adm_code">${Adm_Esc(item.target_anon_id)}</span></div>
                        <div class="adm_kv_key">檢舉者 anon_id</div><div class="adm_kv_val"><span class="adm_code">${Adm_Esc(v.reporter_anon_id || "—")}</span></div>
                    </div>
                    <div class="adm_item_actions">
                        <button type="button" class="adm_btn" data-action="lookup-player" data-anon-id="${Adm_Esc(item.target_anon_id)}">查看此玩家</button>
                        <button type="button" class="adm_btn" data-action="rp-delete" data-target="${Adm_Esc(item.target_anon_id)}" data-id="${Adm_Esc(item.id)}">刪除此檢舉</button>
                        <button type="button" class="adm_btn adm_btn_danger" data-action="player-delete" data-anon-id="${Adm_Esc(item.target_anon_id)}">刪除此玩家資料</button>
                    </div>
                </article>`
            }).join("")
        })
        .catch(function (error) {
            listEl.innerHTML = `<div class="adm_card"><p class="adm_empty">讀取失敗：${Adm_Esc(error.message)}</p></div>`
        })
}

function Adm_Lookup_From_Report(anon_id) {
    Adm_Switch_Tab("player")
    const input = document.getElementById("adm_player_search")
    if (input) input.value = anon_id
    Adm_Search_Player()
}

function Adm_Delete_Report_Item(target_anon_id, report_id) {
    if (!confirm("確定要刪除這筆檢舉紀錄嗎？（只刪檢舉紀錄本身，不會動到被檢舉玩家的資料）")) return
    Admin_Delete_Report(target_anon_id, report_id, function (ok) {
        if (!ok) { Adm_Toast("刪除失敗", true); return }
        Adm_Toast("已刪除檢舉紀錄")
        Adm_Load_Reports()
    })
}

/* ===== 查詢玩家（支援 anon_id / public_id / 暱稱） ===== */
function Adm_Search_Player() {
    const input = document.getElementById("adm_player_search")
    const resultEl = document.getElementById("adm_player_result")
    const q = (input ? input.value : "").trim()
    if (!q) { resultEl.innerHTML = '<div class="adm_card"><p class="adm_empty">請先輸入 anon_id、public_id 或暱稱</p></div>'; return }

    resultEl.innerHTML = '<div class="adm_card"><p class="adm_empty">查詢中…</p></div>'

    tctc_db.ref(`player_stats/${q}`).once("value")
        .then(function (snap) {
            if (snap.exists()) {
                Adm_Render_Player(q, snap.val())
                return
            }
            return tctc_db.ref("player_stats").orderByChild("public_id").equalTo(q).limitToFirst(1).once("value")
                .then(function (pubSnap) {
                    let found = null, key = null
                    pubSnap.forEach(function (c) { found = c.val(); key = c.key })
                    if (found) {
                        Adm_Render_Player(key, found)
                        return
                    }
                    return tctc_db.ref("player_stats").orderByChild("name").equalTo(q).limitToFirst(1).once("value")
                        .then(function (nameSnap) {
                            let nFound = null, nKey = null
                            nameSnap.forEach(function (c) { nFound = c.val(); nKey = c.key })
                            if (!nFound) {
                                resultEl.innerHTML = '<div class="adm_card"><p class="adm_empty">查無此玩家（anon_id、public_id 與暱稱皆無符合結果）</p></div>'
                                return
                            }
                            Adm_Render_Player(nKey, nFound)
                        })
                })
        })
        .catch(function (error) {
            resultEl.innerHTML = `<div class="adm_card"><p class="adm_empty">查詢失敗：${Adm_Esc(error.message)}</p></div>`
        })
}

function Adm_Render_Player(anon_id, v) {
    const resultEl = document.getElementById("adm_player_result")
    v = v || {}
    const xp = Number(v.xp) || 0
    const level = (typeof XP_Get_Level === "function") ? XP_Get_Level(xp) : "—"
    const rows = [
        ["暱稱", v.name || "（未取名）"],
        ["anon_id", anon_id],
        ["public_id", v.public_id || "—"],
        ["簡介", v.intro || "—"],
        ["等級 / XP", `LV ${level}（${xp.toLocaleString("zh-TW")} XP）`],
        ["平均 WPM / 正確率", `${v.avg_wpm != null ? Math.round(v.avg_wpm) : "—"} WPM / ${v.avg_acc != null ? Math.round(v.avg_acc) + "%" : "—"}`],
        ["挑戰平均 WPM / 正確率", `${v.avg_challenge_wpm != null ? Math.round(v.avg_challenge_wpm) : "—"} WPM / ${v.avg_challenge_acc != null ? Math.round(v.avg_challenge_acc) + "%" : "—"}`],
        ["練習局數（主線 / 挑戰）", `${v.wpm_count || 0} / ${v.cg_wpm_count || 0} 局`],
        ["累積中文字數", `${(Number(v.total_chars_typed) || 0).toLocaleString("zh-TW")} 字`],
        ["累積注音鍵數", `${(Number(v.total_zhuyin_keys_typed) || 0).toLocaleString("zh-TW")} 鍵`],
        ["線上總時長", Adm_Fmt_Duration(v.online_seconds || 0)],
        ["已解鎖成就", `${v.achievements_unlocked || 0} 個`],
        ["連續登入（目前 / 最長）", `${v.streak_current || 0} / ${v.streak_longest || 0} 天`],
        ["被按讚數", `${v.like_count || 0}`],
        ["隱藏於排行榜 / 公開頁", `${v.hide_from_leaderboard === true ? "是" : "否"} / ${v.hide_profile_view === true ? "是" : "否"}`],
        ["所屬教室 id", v.classroom_id || "—"]
    ]

    resultEl.innerHTML = `
    <article class="adm_item">
        <div class="adm_item_head">
            <span class="adm_badge">玩家資料</span>
            <span class="adm_item_title">${Adm_Esc(v.name || "（未取名的玩家）")}</span>
        </div>
        <div class="adm_kv">
            ${rows.map(function (r) {
                return `<div class="adm_kv_key">${Adm_Esc(r[0])}</div><div class="adm_kv_val">${Adm_Esc(r[1])}</div>`
            }).join("")}
        </div>
        <div class="adm_item_actions">
            <button type="button" class="adm_btn" data-action="copy-text" data-text="${Adm_Esc(anon_id)}" data-label=" anon_id">複製 anon_id</button>
            ${v.public_id ? `<button type="button" class="adm_btn" data-action="open-profile" data-pub="${Adm_Esc(v.public_id)}">開啟公開頁</button>` : ""}
            <button type="button" class="adm_btn adm_btn_danger" data-action="player-delete" data-anon-id="${Adm_Esc(anon_id)}">刪除此玩家資料</button>
        </div>
    </article>`
}

function Adm_Delete_Player(anon_id) {
    if (!confirm(`確定要刪除這個玩家的所有雲端資料嗎？\n\nanon_id: ${anon_id}\n\n這個動作無法復原。`)) return
    const typed = prompt("這個動作無法復原。請輸入「刪除」兩個字以確認：")
    if (typed !== "刪除") { Adm_Toast("已取消"); return }

    Admin_Delete_Player_Data(anon_id, function (ok) {
        if (!ok) { Adm_Toast("刪除失敗", true); return }
        Adm_Toast("已刪除該玩家的資料")
        const resultEl = document.getElementById("adm_player_result")
        if (resultEl) resultEl.innerHTML = '<div class="adm_card"><p class="adm_empty">該玩家資料已刪除</p></div>'
        Adm_Load_Reports()
    })
}

/* ===== 管理員權限 ===== */
function Adm_Load_Admins() {
    const listEl = document.getElementById("adm_admins_list")
    const defEl = document.getElementById("adm_default_emails")
    if (defEl) {
        const list = (typeof TCTC_DEFAULT_ADMIN_EMAILS !== "undefined" && Array.isArray(TCTC_DEFAULT_ADMIN_EMAILS))
            ? TCTC_DEFAULT_ADMIN_EMAILS.join("、")
            : "—"
        defEl.textContent = list
    }
    if (!listEl) return

    tctc_db.ref("admins").once("value").then(function (snap) {
        const uids = []
        snap.forEach(function (child) {
            if (child.val() === true) uids.push(child.key)
        })
        if (uids.length === 0) {
            listEl.innerHTML = '<p class="adm_empty" style="padding:0.8rem 0;">目前 admins 節點尚無額外授權的 UID</p>'
            return
        }
        listEl.innerHTML = uids.map(function (uid) {
            const isDefault = (typeof TCTC_DEFAULT_ADMIN_UID !== "undefined" && uid === TCTC_DEFAULT_ADMIN_UID)
            return `
            <div class="adm_admin_row">
                <div>
                    <span class="adm_code">${Adm_Esc(uid)}</span>
                    ${isDefault ? '<span class="adm_badge" style="margin-left:6px;">主管理員</span>' : ""}
                </div>
                ${isDefault ? "" : `<button type="button" class="adm_btn adm_btn_danger" data-action="admin-remove" data-uid="${Adm_Esc(uid)}">移除權限</button>`}
            </div>`
        }).join("")
    }).catch(function (error) {
        listEl.innerHTML = `<p class="adm_empty" style="padding:0.8rem 0;">讀取失敗：${Adm_Esc(error.message)}</p>`
    })
}

function Adm_Add_Admin() {
    const input = document.getElementById("adm_new_admin_uid")
    const uid = (input ? input.value : "").trim()
    if (!uid) { Adm_Toast("請輸入要授權的 Firebase Auth UID", true); return }
    if (typeof Admin_Set_Admin_Role !== "function") { Adm_Toast("缺少 Admin_Set_Admin_Role", true); return }
    Admin_Set_Admin_Role(uid, true, function (ok, err) {
        if (!ok) { Adm_Toast("新增失敗：" + (err || ""), true); return }
        if (input) input.value = ""
        Adm_Toast("已授權管理員權限")
        Adm_Load_Admins()
    })
}

function Adm_Remove_Admin(uid) {
    if (!confirm(`確定要移除此 UID 的管理員權限嗎？\n\n${uid}`)) return
    Admin_Set_Admin_Role(uid, false, function (ok, err) {
        if (!ok) { Adm_Toast("移除失敗：" + (err || ""), true); return }
        Adm_Toast("已移除管理員權限")
        Adm_Load_Admins()
    })
}

/* ===== 教室總覽 ===== */
function Adm_Load_Classrooms() {
    const listEl = document.getElementById("adm_classrooms_list")
    const countBadge = document.getElementById("adm_tab_count_classrooms")
    if (!listEl) return

    Promise.all([
        tctc_db.ref("classrooms").once("value"),
        tctc_db.ref("classroom_students").once("value")
    ]).then(function (snaps) {
        const roomsObj = snaps[0].val() || {}
        const allStudents = snaps[1].val() || {}
        const rooms = Object.keys(roomsObj).map(function (id) {
            return { id: id, meta: roomsObj[id] || {}, students: allStudents[id] || {} }
        })
        rooms.sort(function (a, b) { return (b.meta.created_at || 0) - (a.meta.created_at || 0) })
        if (countBadge) countBadge.textContent = String(rooms.length)

        if (rooms.length === 0) {
            listEl.innerHTML = '<div class="adm_card"><p class="adm_empty">目前尚無任何老師建立教室</p></div>'
            return
        }

        listEl.innerHTML = rooms.map(function (r) {
            const m = r.meta
            const studentIds = Object.keys(r.students)
            const studentsHtml = studentIds.length === 0
                ? '<p style="margin:0.5rem 0 0; font-size:0.84rem; color:var(--ink-muted,#858078);">尚無學生加入</p>'
                : studentIds.map(function (aid) {
                    const s = r.students[aid] || {}
                    return `
                    <div class="adm_admin_row" style="padding:0.45rem 0;">
                        <div>
                            <button type="button" class="adm_btn" style="padding:2px 8px; font-size:0.8rem;" data-action="lookup-player" data-anon-id="${Adm_Esc(aid)}">${Adm_Esc(s.name || "（未取名）")}</button>
                        </div>
                        <div style="font-size:0.82rem; color:var(--ink-secondary,#57534E); font-variant-numeric:tabular-nums;">
                            LV ${s.level != null ? s.level : "—"} · ${Math.round(s.avg_wpm || 0)} WPM · ${Math.round(s.avg_acc || 0)}%
                        </div>
                    </div>`
                }).join("")

            return `
            <article class="adm_item">
                <div class="adm_item_head">
                    <span class="adm_badge">${Adm_Esc(m.join_code || "—")}</span>
                    <span class="adm_item_title">${Adm_Esc(m.name || "（未命名教室）")}</span>
                    <span class="adm_item_meta">${Adm_Fmt_Time(m.created_at)}</span>
                </div>
                <div class="adm_kv">
                    <div class="adm_kv_key">授課老師</div><div class="adm_kv_val">${Adm_Esc(m.teacher_name || "—")}</div>
                    <div class="adm_kv_key">學生人數</div><div class="adm_kv_val">${studentIds.length} 位</div>
                    <div class="adm_kv_key">教室 ID</div><div class="adm_kv_val"><span class="adm_code">${Adm_Esc(r.id)}</span></div>
                </div>
                <div style="margin-top:0.8rem; padding-top:0.65rem; border-top:1px solid var(--border-hairline,rgba(20,20,20,0.08));">
                    <p style="margin:0 0 0.25rem; font-size:0.78rem; font-weight:700; color:var(--ink-muted,#858078);">學生名單</p>
                    ${studentsHtml}
                </div>
            </article>`
        }).join("")
    }).catch(function (error) {
        listEl.innerHTML = `<div class="adm_card"><p class="adm_empty">讀取失敗：${Adm_Esc(error.message)}</p></div>`
    })
}

function Adm_Refresh_All() {
    Adm_Load_Overview()
    Adm_Load_Feedback()
    Adm_Load_Reports()
    Adm_Load_Classrooms()
    Adm_Load_Admins()
}

/* ===== 事件綁定與初始化 ===== */
function Adm_Bind_Events() {
    document.querySelectorAll(".adm_tab").forEach(function (btn) {
        btn.addEventListener("click", function () { Adm_Switch_Tab(btn.dataset.tab) })
    })

    const filtersWrap = document.getElementById("adm_feedback_filters")
    if (filtersWrap) {
        filtersWrap.addEventListener("click", function (e) {
            const chip = e.target.closest(".adm_chip")
            if (!chip) return
            _adm_feedback_filter = chip.dataset.filter || "all"
            filtersWrap.querySelectorAll(".adm_chip").forEach(function (c) {
                c.classList.toggle("is_active", c === chip)
            })
            Adm_Render_Feedback()
        })
    }

    const searchBtn = document.getElementById("adm_player_search_btn")
    const searchInput = document.getElementById("adm_player_search")
    if (searchBtn) searchBtn.addEventListener("click", Adm_Search_Player)
    if (searchInput) {
        searchInput.addEventListener("keydown", function (e) {
            if (e.key === "Enter") { e.preventDefault(); Adm_Search_Player() }
        })
    }

    const refreshBtn = document.getElementById("adm_refresh_btn")
    if (refreshBtn) refreshBtn.addEventListener("click", function () {
        Adm_Refresh_All()
        Adm_Toast("已重新整理資料")
    })

    const loginBtn = document.getElementById("adm_login_btn")
    if (loginBtn) loginBtn.addEventListener("click", function () {
        if (typeof window.TCTC_Open_Auth_Modal === "function") {
            window.TCTC_Open_Auth_Modal("auth_view_login")
        }
    })

    const copyDeniedBtn = document.getElementById("adm_copy_denied_uid_btn")
    if (copyDeniedBtn) copyDeniedBtn.addEventListener("click", function () {
        Adm_Copy(_adm_current_user && _adm_current_user.uid, " UID")
    })

    const copySelfBtn = document.getElementById("adm_copy_self_uid_btn")
    if (copySelfBtn) copySelfBtn.addEventListener("click", function () {
        Adm_Copy(_adm_current_user && _adm_current_user.uid, " UID")
    })

    const addAdminBtn = document.getElementById("adm_add_admin_btn")
    if (addAdminBtn) addAdminBtn.addEventListener("click", Adm_Add_Admin)

    // 事件委派處理清單操作按鈕，避免 inline onclick 跳脫問題
    document.addEventListener("click", function (e) {
        const btn = e.target.closest("[data-action]")
        if (!btn) return
        const act = btn.dataset.action
        if (act === "fb-toggle") Adm_Mark_Feedback(btn.dataset.id, btn.dataset.status)
        else if (act === "fb-delete") Adm_Delete_Feedback_Item(btn.dataset.id)
        else if (act === "rp-delete") Adm_Delete_Report_Item(btn.dataset.target, btn.dataset.id)
        else if (act === "lookup-player") Adm_Lookup_From_Report(btn.dataset.anonId)
        else if (act === "player-delete") Adm_Delete_Player(btn.dataset.anonId)
        else if (act === "copy-text") Adm_Copy(btn.dataset.text, btn.dataset.label)
        else if (act === "open-profile") window.open("TCTC2-0-view_profile.html?id=" + encodeURIComponent(btn.dataset.pub), "_blank")
        else if (act === "admin-remove") Adm_Remove_Admin(btn.dataset.uid)
    })
}

document.addEventListener("DOMContentLoaded", function () {
    Adm_Bind_Events()

    const subtitleEl = document.getElementById("adm_subtitle")
    const deniedEl = document.getElementById("adm_denied")
    const deniedTextEl = document.getElementById("adm_denied_text")
    const panelEl = document.getElementById("adm_panel")
    const identityPill = document.getElementById("adm_identity_pill")
    const refreshBtn = document.getElementById("adm_refresh_btn")

    if (typeof Check_Is_Admin !== "function") {
        subtitleEl.textContent = "系統錯誤"
        deniedTextEl.textContent = "firebase.js 沒有正確載入，請確認檔案版本。"
        deniedEl.classList.remove("is_hidden")
        return
    }

    Wait_For_Auth_Ready(function (user) {
        _adm_current_user = user
        Check_Is_Admin(function (is_admin) {
            if (!is_admin) {
                subtitleEl.textContent = "沒有權限"
                deniedTextEl.textContent = "這個頁面只有管理員能存取。請先使用已授權的管理員帳號登入。"
                if (user && !user.isAnonymous) {
                    const box = document.getElementById("adm_denied_uid_box")
                    if (box) box.classList.remove("is_hidden")
                    const em = document.getElementById("adm_denied_email")
                    const uidEl = document.getElementById("adm_denied_uid")
                    if (em) em.textContent = user.email || "—"
                    if (uidEl) uidEl.textContent = user.uid || "—"
                }
                deniedEl.classList.remove("is_hidden")
                return
            }

            subtitleEl.textContent = "意見回報處理、檢舉審查、玩家查詢與權限管理"
            const label = (user && (user.email || user.uid)) || "管理員"
            if (identityPill) {
                identityPill.textContent = label
                identityPill.classList.remove("is_hidden")
            }
            if (refreshBtn) refreshBtn.classList.remove("is_hidden")

            const selfEmail = document.getElementById("adm_self_email")
            const selfUid = document.getElementById("adm_self_uid")
            if (selfEmail) selfEmail.textContent = (user && user.email) || "—"
            if (selfUid) selfUid.textContent = (user && user.uid) || "—"

            panelEl.classList.remove("is_hidden")
            Adm_Refresh_All()
        })
    })
})
