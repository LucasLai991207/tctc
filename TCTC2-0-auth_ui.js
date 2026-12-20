(function () {

    if (typeof firebase === "undefined" || typeof firebase.auth !== "function") {
        console.log("[auth_ui] Firebase Auth 尚未載入，略過帳號 UI 注入")
        return
    }

    let pending_register = null
    let is_auth_busy = false
    let guest_preview_stats = null
    let guest_preview_should_prompt = false
    let last_focused_element = null

    const AUTH_TOAST_PENDING_KEY = "tctc2.0-auth_toast_pending"
    const IS_IN_APP_BROWSER = /Line\/|FBAN|FBAV|Instagram|Threads|MicroMessenger/i.test(navigator.userAgent || "")

    const VIEW_META = {
        auth_view_login: {
            eyebrow: "TCTC 帳號系統",
            title: "歡迎回來",
            subtitle: "登入後即可同步打字紀錄、成就與教室進度",
            show_head: true,
            show_tabs: true,
            active_tab: "login",
            show_inapp: true
        },
        auth_view_register: {
            eyebrow: "TCTC 帳號系統",
            title: "建立免費帳號",
            subtitle: "把你的打字進度存到雲端，換裝置也能繼續練習",
            show_head: true,
            show_tabs: true,
            active_tab: "register",
            show_inapp: true
        },
        auth_view_forgot: {
            eyebrow: "重設密碼",
            title: "忘記密碼了嗎？",
            subtitle: "輸入你的註冊 Email，我們會寄送重設密碼連結給你",
            show_head: true,
            show_tabs: false,
            active_tab: null,
            show_inapp: false
        },
        auth_view_inherit_confirm: {
            eyebrow: "保留練習紀錄",
            title: "要繼承這台裝置的進度嗎？",
            subtitle: "偵測到你目前在這台裝置上已有訪客練習紀錄：",
            show_head: true,
            show_tabs: false,
            active_tab: null,
            show_inapp: false
        },
        auth_view_loading: {
            show_head: false,
            show_tabs: false,
            active_tab: null,
            show_inapp: false
        }
    }

    const GOOGLE_ICON_SVG = `<svg class="auth_google_icon" viewBox="0 0 18 18" aria-hidden="true"><path fill="#4285F4" d="M17.64 9.2c0-.64-.06-1.25-.16-1.84H9v3.48h4.84a4.14 4.14 0 0 1-1.8 2.72v2.26h2.9c1.7-1.57 2.7-3.88 2.7-6.62z"/><path fill="#34A853" d="M9 18c2.43 0 4.47-.8 5.96-2.18l-2.9-2.26c-.8.54-1.83.86-3.06.86-2.35 0-4.34-1.59-5.05-3.72H.98v2.33A9 9 0 0 0 9 18z"/><path fill="#FBBC05" d="M3.95 10.7A5.4 5.4 0 0 1 3.67 9c0-.59.1-1.17.28-1.7V4.97H.98A9 9 0 0 0 0 9c0 1.45.35 2.83.98 4.03z"/><path fill="#EA4335" d="M9 3.58c1.32 0 2.51.45 3.44 1.35l2.58-2.58C13.46.89 11.43 0 9 0A9 9 0 0 0 .98 4.97l2.97 2.33C4.66 5.17 6.65 3.58 9 3.58z"/></svg>`

    function Escape_Html(str) {
        const div = document.createElement("div")
        div.textContent = String(str == null ? "" : str)
        return div.innerHTML
    }

    function Normalize_View_Id(view_id) {
        const ALIAS_MAP = {
            auth_view_login: "auth_view_login",
            login: "auth_view_login",
            auth_view_register: "auth_view_register",
            register: "auth_view_register",
            auth_view_forgot: "auth_view_forgot",
            forgot: "auth_view_forgot",
            auth_view_inherit_confirm: "auth_view_inherit_confirm",
            auth_view_loading: "auth_view_loading"
        }
        return (view_id && ALIAS_MAP[view_id]) || "auth_view_login"
    }

    function Build_Modal_Html() {
        const wrap = document.createElement("div")
        wrap.id = "auth_modal_overlay"
        wrap.className = "auth_modal_overlay is_hidden"
        const google_blocked_cls = IS_IN_APP_BROWSER ? " is_blocked" : ""

        wrap.innerHTML = `
            <div class="auth_modal_box" role="dialog" aria-modal="true" aria-labelledby="auth_head_title">
                <button type="button" class="auth_modal_close" id="auth_modal_close" aria-label="關閉">✕</button>

                <div class="auth_head" id="auth_head">
                    <p class="auth_modal_eyebrow" id="auth_head_eyebrow">TCTC 帳號系統</p>
                    <h2 class="auth_modal_title" id="auth_head_title">歡迎回來</h2>
                    <p class="auth_modal_subtitle" id="auth_head_subtitle">登入後即可同步打字紀錄、成就與教室進度</p>
                </div>

                <div class="auth_tabs" id="auth_tabs" role="tablist">
                    <button type="button" class="auth_tab is_active" id="auth_tab_login" role="tab" aria-selected="true">登入</button>
                    <button type="button" class="auth_tab" id="auth_tab_register" role="tab" aria-selected="false">建立帳號</button>
                </div>

                <div class="auth_inapp_notice${IS_IN_APP_BROWSER ? "" : " is_hidden"}" id="auth_inapp_notice">
                    <strong>偵測到 App 內建瀏覽器</strong>
                    LINE / IG / FB 內建瀏覽器可能無法使用 Google 登入。建議改用 Safari 或 Chrome 開啟，或直接以 Email 登入。
                    <div>
                        <button type="button" class="auth_inapp_copy_btn" id="auth_inapp_copy_btn">複製網址，改用瀏覽器開啟</button>
                    </div>
                </div>

                <!-- ===== 登入畫面 ===== -->
                <div id="auth_view_login" class="auth_view">
                    <button type="button" class="auth_google_btn${google_blocked_cls}" id="auth_login_google_btn">
                        ${GOOGLE_ICON_SVG}
                        <span>使用 Google 繼續</span>
                    </button>
                    <div class="auth_divider"><span>或使用 Email</span></div>

                    <form id="auth_login_form" onsubmit="return false;" autocomplete="on">
                        <label class="auth_field_label" for="auth_login_email">Email</label>
                        <input type="email" class="auth_input" id="auth_login_email" placeholder="you@example.com" autocomplete="email">

                        <label class="auth_field_label" for="auth_login_password">密碼</label>
                        <div class="auth_password_wrap">
                            <input type="password" class="auth_input" id="auth_login_password" placeholder="輸入密碼" autocomplete="current-password">
                            <button type="button" class="auth_pw_toggle" data-target="auth_login_password" aria-label="切換密碼顯示">顯示</button>
                        </div>

                        <div class="auth_forgot_row">
                            <button type="button" class="auth_text_link" id="auth_open_forgot_btn">忘記密碼？</button>
                        </div>

                        <p class="auth_error_text" id="auth_login_error" role="alert"></p>

                        <button type="button" class="auth_submit_btn" id="auth_login_submit_btn">登入</button>
                    </form>

                    <p class="auth_switch_text">還沒有帳號？<span class="auth_switch_link" id="auth_switch_to_register" role="button" tabindex="0">建立帳號</span></p>
                </div>

                <!-- ===== 註冊畫面 ===== -->
                <div id="auth_view_register" class="auth_view is_hidden">
                    <button type="button" class="auth_google_btn${google_blocked_cls}" id="auth_register_google_btn">
                        ${GOOGLE_ICON_SVG}
                        <span>使用 Google 繼續</span>
                    </button>
                    <div class="auth_divider"><span>或使用 Email 註冊</span></div>

                    <form id="auth_register_form" onsubmit="return false;" autocomplete="on">
                        <label class="auth_field_label" for="auth_register_email">Email</label>
                        <input type="email" class="auth_input" id="auth_register_email" placeholder="you@example.com" autocomplete="email">

                        <label class="auth_field_label" for="auth_register_password">密碼</label>
                        <div class="auth_password_wrap">
                            <input type="password" class="auth_input" id="auth_register_password" placeholder="設定密碼" autocomplete="new-password">
                            <button type="button" class="auth_pw_toggle" data-target="auth_register_password" aria-label="切換密碼顯示">顯示</button>
                        </div>
                        <p class="auth_field_hint">至少 6 個字元</p>

                        <label class="auth_field_label" for="auth_register_password2">確認密碼</label>
                        <div class="auth_password_wrap">
                            <input type="password" class="auth_input" id="auth_register_password2" placeholder="再輸入一次密碼" autocomplete="new-password">
                            <button type="button" class="auth_pw_toggle" data-target="auth_register_password2" aria-label="切換密碼顯示">顯示</button>
                        </div>

                        <p class="auth_error_text" id="auth_register_error" role="alert"></p>

                        <button type="button" class="auth_submit_btn" id="auth_register_submit_btn">建立帳號</button>
                    </form>

                    <p class="auth_switch_text">已經有帳號了？<span class="auth_switch_link" id="auth_switch_to_login" role="button" tabindex="0">登入</span></p>
                </div>

                <!-- ===== 忘記密碼畫面 ===== -->
                <div id="auth_view_forgot" class="auth_view is_hidden">
                    <form id="auth_forgot_form" onsubmit="return false;" autocomplete="on">
                        <label class="auth_field_label" for="auth_forgot_email">註冊 Email</label>
                        <input type="email" class="auth_input" id="auth_forgot_email" placeholder="you@example.com" autocomplete="email">

                        <p class="auth_error_text" id="auth_forgot_error" role="alert"></p>
                        <p class="auth_success_text" id="auth_forgot_success" role="status"></p>

                        <button type="button" class="auth_submit_btn" id="auth_forgot_submit_btn">寄送重設密碼信</button>
                        <button type="button" class="auth_secondary_btn" id="auth_forgot_back_btn">返回登入</button>
                    </form>
                </div>

                <!-- ===== 繼承訪客進度確認 ===== -->
                <div id="auth_view_inherit_confirm" class="auth_view is_hidden">
                    <div class="auth_inherit_stats" id="auth_inherit_stats"></div>

                    <button type="button" class="auth_submit_btn" id="auth_inherit_yes_btn">要，保留這些進度並註冊</button>
                    <button type="button" class="auth_secondary_btn" id="auth_inherit_no_btn">不要，建立全新帳號</button>

                    <p class="auth_error_text" id="auth_inherit_error" role="alert"></p>
                </div>

                <!-- ===== 處理中 ===== -->
                <div id="auth_view_loading" class="auth_view is_hidden">
                    <div class="auth_view_loading_inner">
                        <div class="auth_spinner" aria-hidden="true"></div>
                        <p class="auth_loading_text" id="auth_loading_text">處理中...</p>
                        <p class="auth_loading_hint" id="auth_loading_hint">請稍候，完成後將自動為你更新頁面</p>
                    </div>
                </div>
            </div>
        `
        document.body.appendChild(wrap)
    }

    function Show_Auth_View(view_id) {
        const normalized = Normalize_View_Id(view_id)
        const meta = VIEW_META[normalized] || VIEW_META.auth_view_login

        document.querySelectorAll(".auth_view").forEach(function (el) {
            el.classList.add("is_hidden")
        })
        const target = document.getElementById(normalized)
        if (target) {
            target.classList.remove("is_hidden")
        }

        const head = document.getElementById("auth_head")
        if (head) {
            head.classList.toggle("is_hidden", !meta.show_head)
            if (meta.show_head) {
                const eyebrow_el = document.getElementById("auth_head_eyebrow")
                const title_el = document.getElementById("auth_head_title")
                const sub_el = document.getElementById("auth_head_subtitle")
                if (eyebrow_el) eyebrow_el.textContent = meta.eyebrow || ""
                if (title_el) title_el.textContent = meta.title || ""
                if (sub_el) sub_el.textContent = meta.subtitle || ""
            }
        }

        const tabs = document.getElementById("auth_tabs")
        if (tabs) {
            tabs.classList.toggle("is_hidden", !meta.show_tabs)
            const tab_login = document.getElementById("auth_tab_login")
            const tab_register = document.getElementById("auth_tab_register")
            if (tab_login) {
                const active = (meta.active_tab === "login")
                tab_login.classList.toggle("is_active", active)
                tab_login.setAttribute("aria-selected", active ? "true" : "false")
            }
            if (tab_register) {
                const active = (meta.active_tab === "register")
                tab_register.classList.toggle("is_active", active)
                tab_register.setAttribute("aria-selected", active ? "true" : "false")
            }
        }

        const inapp = document.getElementById("auth_inapp_notice")
        if (inapp) {
            inapp.classList.toggle("is_hidden", !(IS_IN_APP_BROWSER && meta.show_inapp))
        }

        if (target && normalized !== "auth_view_loading") {
            const first_input = target.querySelector("input")
            if (first_input) {
                setTimeout(function () {
                    try { first_input.focus() } catch (e) {}
                }, 0)
            }
        }
    }

    function Set_Loading_State(text, hint) {
        is_auth_busy = true
        const text_el = document.getElementById("auth_loading_text")
        const hint_el = document.getElementById("auth_loading_hint")
        if (text_el) text_el.textContent = text || "處理中..."
        if (hint_el) hint_el.textContent = hint || "請稍候，完成後將自動為你更新頁面"
        Show_Auth_View("auth_view_loading")
    }

    function Open_Auth_Modal(default_view) {
        const overlay = document.getElementById("auth_modal_overlay")
        if (!overlay) return
        is_auth_busy = false
        Clear_Auth_Errors()
        overlay.classList.remove("is_hidden")
        Show_Auth_View(Normalize_View_Id(default_view))

        last_focused_element = document.activeElement
        document.body.style.overflow = "hidden"

        Preload_Guest_Preview()
    }

    function Close_Auth_Modal() {
        const overlay = document.getElementById("auth_modal_overlay")
        if (overlay) overlay.classList.add("is_hidden")
        pending_register = null
        is_auth_busy = false

        document.body.style.overflow = ""
        if (last_focused_element && typeof last_focused_element.focus === "function") {
            try { last_focused_element.focus() } catch (e) {}
        }
        last_focused_element = null
    }

    function Handle_Modal_Keydown(event) {
        const overlay = document.getElementById("auth_modal_overlay")
        if (!overlay || overlay.classList.contains("is_hidden")) return

        if (event.key === "Escape") {
            event.preventDefault()
            Close_Auth_Modal()
            return
        }

        if (event.key === "Enter") {
            if (!event.target.classList || !event.target.classList.contains("auth_input")) return
            event.preventDefault()
            if (is_auth_busy) return

            if (!document.getElementById("auth_view_login").classList.contains("is_hidden")) {
                Handle_Login_Submit()
            } else if (!document.getElementById("auth_view_register").classList.contains("is_hidden")) {
                Handle_Register_Submit()
            } else if (!document.getElementById("auth_view_forgot").classList.contains("is_hidden")) {
                Handle_Forgot_Submit()
            }
            return
        }

        if (event.key === "Tab") {
            Trap_Focus_In_Modal(event)
        }
    }

    function Trap_Focus_In_Modal(event) {
        const box = document.querySelector(".auth_modal_box")
        if (!box) return

        const candidates = box.querySelectorAll('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])')
        const visible = Array.prototype.filter.call(candidates, function (el) {
            return el.offsetParent !== null && !el.disabled
        })
        if (visible.length === 0) return

        const first = visible[0]
        const last = visible[visible.length - 1]

        if (event.shiftKey && document.activeElement === first) {
            event.preventDefault()
            last.focus()
        } else if (!event.shiftKey && document.activeElement === last) {
            event.preventDefault()
            first.focus()
        }
    }

    function Clear_Auth_Errors() {
        ;["auth_register_error", "auth_login_error", "auth_inherit_error", "auth_forgot_error", "auth_forgot_success"].forEach(function (id) {
            const el = document.getElementById(id)
            if (el) el.textContent = ""
        })
    }

    function Show_Auth_Error(field_error_id, message) {
        const el = document.getElementById(field_error_id)
        if (el) el.textContent = message || ""
    }

    /* 提前預讀訪客資料，確保按下 Google 按鈕時能同步觸發 signInWithPopup */
    function Preload_Guest_Preview() {
        guest_preview_stats = null
        guest_preview_should_prompt = false
        if (typeof Get_Guest_Inherit_Preview !== "function") return
        Get_Guest_Inherit_Preview(function (stats) {
            guest_preview_stats = stats
            guest_preview_should_prompt = (typeof Should_Prompt_Guest_Inherit === "function") && Should_Prompt_Guest_Inherit(stats)
        })
    }

    function Render_Inherit_Confirm() {
        const stats = guest_preview_stats || {}
        const container = document.getElementById("auth_inherit_stats")
        if (!container) return

        const xp_val = (typeof stats.xp === "number") ? Math.round(stats.xp) : 0
        const rows = [
            ["主線練習局數", stats.wpm_count || 0],
            ["平均 WPM", stats.avg_wpm ? stats.avg_wpm.toFixed(1) : "0"],
            ["平均正確率", (stats.avg_acc ? stats.avg_acc.toFixed(1) : "0") + "%"],
            ["累積經驗值 XP", xp_val.toLocaleString()]
        ]
        container.innerHTML = rows.map(function (row) {
            return `<div class="auth_inherit_row"><span>${row[0]}</span><span class="auth_inherit_value">${row[1]}</span></div>`
        }).join("")
    }

    /* ===== 註冊流程 ===== */
    function Handle_Register_Submit() {
        if (is_auth_busy) return
        Clear_Auth_Errors()

        const email = (document.getElementById("auth_register_email").value || "").trim()
        const password = document.getElementById("auth_register_password").value || ""
        const password2 = document.getElementById("auth_register_password2").value || ""

        if (!email || !password) {
            Show_Auth_Error("auth_register_error", "請填寫 Email 與密碼")
            return
        }
        if (password.length < 6) {
            Show_Auth_Error("auth_register_error", "密碼至少需要 6 個字元")
            return
        }
        if (password !== password2) {
            Show_Auth_Error("auth_register_error", "兩次輸入的密碼不一致")
            return
        }

        pending_register = { method: "email", email: email, password: password }
        if (!guest_preview_should_prompt) {
            Execute_Register(false)
            return
        }
        Render_Inherit_Confirm()
        Show_Auth_View("auth_view_inherit_confirm")
    }

    function Handle_Register_Google_Click() {
        if (is_auth_busy) return
        Clear_Auth_Errors()
        pending_register = { method: "google" }

        if (!guest_preview_should_prompt) {
            // 同步觸發 signInWithPopup，避免瀏覽器彈窗攔截
            Set_Loading_State("正在開啟 Google 登入...", "若已登入過 TCTC，會直接幫你載入原本的進度")
            Continue_With_Google(false, Handle_Register_Result)
            return
        }
        Render_Inherit_Confirm()
        Show_Auth_View("auth_view_inherit_confirm")
    }

    function Execute_Register(should_inherit) {
        if (is_auth_busy) return
        if (!pending_register) return

        Set_Loading_State("建立帳號中...", "請稍候，完成後將自動為你更新頁面")

        if (pending_register.method === "google") {
            const fn = should_inherit ? Register_With_Google_Inherit : Register_With_Google_Fresh
            fn(Handle_Register_Result)
            return
        }

        const fn = should_inherit ? Register_With_Email_Inherit : Register_With_Email_Fresh
        fn(pending_register.email, pending_register.password, Handle_Register_Result)
    }

    function Handle_Register_Result(success, error_message) {
        is_auth_busy = false
        if (!success) {
            Show_Auth_View("auth_view_register")
            Show_Auth_Error("auth_register_error", error_message || "註冊失敗，請稍後再試")
            return
        }
        pending_register = null
        Refresh_Nav_Account_State()
        Close_Auth_Modal()

        const display_name = localStorage.getItem("username") || localStorage.getItem(AUTH_ACCOUNT_DISPLAY_KEY) || "已登入玩家"
        sessionStorage.setItem(AUTH_TOAST_PENDING_KEY, "歡迎加入：" + display_name)
        window.location.reload()
    }

    /* ===== 登入流程 ===== */
    function Handle_Login_Submit() {
        if (is_auth_busy) return
        Clear_Auth_Errors()

        const email = (document.getElementById("auth_login_email").value || "").trim()
        const password = document.getElementById("auth_login_password").value || ""
        if (!email || !password) {
            Show_Auth_Error("auth_login_error", "請填寫 Email 與密碼")
            return
        }

        Set_Loading_State("登入中...", "請稍候，完成後將自動為你更新頁面")
        Login_With_Email(email, password, Handle_Login_Result)
    }

    function Handle_Login_Google_Click() {
        if (is_auth_busy) return
        Clear_Auth_Errors()

        // 同步觸發 signInWithPopup，避免瀏覽器彈窗攔截
        Set_Loading_State("正在開啟 Google 登入...", "如果是第一次使用，系統會自動為你建立帳號")
        Continue_With_Google(false, Handle_Login_Result)
    }

    function Handle_Login_Result(success, error_message) {
        is_auth_busy = false
        if (!success) {
            Show_Auth_View("auth_view_login")
            Show_Auth_Error("auth_login_error", error_message || "登入失敗，請稍後再試")
            return
        }
        Refresh_Nav_Account_State()
        Close_Auth_Modal()

        const display_name = localStorage.getItem("username") || localStorage.getItem(AUTH_ACCOUNT_DISPLAY_KEY) || "已登入玩家"
        sessionStorage.setItem(AUTH_TOAST_PENDING_KEY, "已登入：" + display_name)
        window.location.reload()
    }

    /* ===== 忘記密碼 ===== */
    function Handle_Forgot_Submit() {
        if (is_auth_busy) return
        Clear_Auth_Errors()

        const email = (document.getElementById("auth_forgot_email").value || "").trim()
        if (!email) {
            Show_Auth_Error("auth_forgot_error", "請輸入你註冊時使用的 Email")
            return
        }

        const btn = document.getElementById("auth_forgot_submit_btn")
        is_auth_busy = true
        if (btn) {
            btn.disabled = true
            btn.textContent = "寄送中..."
        }

        Send_Password_Reset_Email(email, function (success, error_message) {
            is_auth_busy = false
            if (btn) {
                btn.disabled = false
                btn.textContent = "寄送重設密碼信"
            }
            if (!success) {
                Show_Auth_Error("auth_forgot_error", error_message || "寄送失敗，請確認 Email 是否正確")
                return
            }
            const ok_el = document.getElementById("auth_forgot_success")
            if (ok_el) {
                ok_el.textContent = "重設密碼信已寄出，請至信箱（含垃圾郵件匣）查看連結。"
            }
        })
    }

    /* ===== Toast ===== */
    function Build_Auth_Toast_Html() {
        if (document.getElementById("auth_toast")) return
        const toast = document.createElement("div")
        toast.id = "auth_toast"
        toast.className = "auth_toast"
        document.body.appendChild(toast)
    }

    let auth_toast_hide_timer = null
    function Show_Auth_Toast(message) {
        const toast = document.getElementById("auth_toast")
        if (!toast) return
        toast.textContent = message
        toast.classList.add("auth_toast_show")
        clearTimeout(auth_toast_hide_timer)
        auth_toast_hide_timer = setTimeout(function () {
            toast.classList.remove("auth_toast_show")
        }, 2800)
    }

    /* ===== 導覽列帳號狀態 ===== */
    function Build_Nav_Account_Item() {
        const item = document.createElement("div")
        item.id = "auth_nav_item"
        return item
    }

    function Refresh_Nav_Account_State() {
        const items = document.querySelectorAll("#auth_nav_item")
        if (!items.length) return

        const uid = (typeof Get_Current_Account_Uid === "function") ? Get_Current_Account_Uid() : null
        const display_name = localStorage.getItem("username") || localStorage.getItem(AUTH_ACCOUNT_DISPLAY_KEY) || "已登入玩家"

        items.forEach(function (item) {
            if (!uid) {
                item.innerHTML = `<span class="auth_nav_login" onclick="TCTC_Open_Auth_Modal('auth_view_login')">登入 / 註冊</span>`
                return
            }
            item.innerHTML = `<span class="auth_nav_name" title="${Escape_Html(display_name)}">${Escape_Html(display_name)}</span><span class="auth_nav_sep">·</span><span class="auth_nav_logout" id="auth_nav_logout_btn" onclick="TCTC_Logout_Account()">登出</span>`
        })
    }

    window.TCTC_Open_Auth_Modal = function (view_id) { Open_Auth_Modal(view_id) }
    window.TCTC_Logout_Account = function () {
        Logout_Account(function () {
            sessionStorage.setItem(AUTH_TOAST_PENDING_KEY, "已登出，你現在是訪客身份")
            window.location.href = "index.html"
        })
    }

    function Copy_Current_Url() {
        const url = window.location.href
        if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
            navigator.clipboard.writeText(url).then(function () {
                Show_Auth_Toast("已複製網址，請貼到 Safari 或 Chrome 開啟")
            }).catch(function () {
                Show_Auth_Toast("複製失敗，請手動複製網址列")
            })
            return
        }
        const input = document.createElement("input")
        input.value = url
        document.body.appendChild(input)
        input.select()
        try {
            document.execCommand("copy")
            Show_Auth_Toast("已複製網址，請貼到 Safari 或 Chrome 開啟")
        } catch (e) {
            Show_Auth_Toast("複製失敗，請手動複製網址列")
        }
        document.body.removeChild(input)
    }

    function Bind_Modal_Events() {
        document.getElementById("auth_modal_close").addEventListener("click", Close_Auth_Modal)
        document.getElementById("auth_modal_overlay").addEventListener("click", function (event) {
            if (event.target.id === "auth_modal_overlay") Close_Auth_Modal()
        })

        document.getElementById("auth_tab_login").addEventListener("click", function () {
            if (is_auth_busy) return
            Clear_Auth_Errors()
            Show_Auth_View("auth_view_login")
        })
        document.getElementById("auth_tab_register").addEventListener("click", function () {
            if (is_auth_busy) return
            Clear_Auth_Errors()
            Show_Auth_View("auth_view_register")
        })

        const sw_login = document.getElementById("auth_switch_to_login")
        const sw_register = document.getElementById("auth_switch_to_register")
        sw_login.addEventListener("click", function () {
            if (is_auth_busy) return
            Clear_Auth_Errors()
            Show_Auth_View("auth_view_login")
        })
        sw_register.addEventListener("click", function () {
            if (is_auth_busy) return
            Clear_Auth_Errors()
            Show_Auth_View("auth_view_register")
        })
        sw_login.addEventListener("keydown", function (e) {
            if (e.key === "Enter" || e.key === " ") { e.preventDefault(); sw_login.click() }
        })
        sw_register.addEventListener("keydown", function (e) {
            if (e.key === "Enter" || e.key === " ") { e.preventDefault(); sw_register.click() }
        })

        document.getElementById("auth_open_forgot_btn").addEventListener("click", function () {
            if (is_auth_busy) return
            Clear_Auth_Errors()
            const login_email = (document.getElementById("auth_login_email").value || "").trim()
            if (login_email) {
                document.getElementById("auth_forgot_email").value = login_email
            }
            Show_Auth_View("auth_view_forgot")
        })
        document.getElementById("auth_forgot_back_btn").addEventListener("click", function () {
            if (is_auth_busy) return
            Clear_Auth_Errors()
            Show_Auth_View("auth_view_login")
        })
        document.getElementById("auth_forgot_submit_btn").addEventListener("click", Handle_Forgot_Submit)

        document.getElementById("auth_register_submit_btn").addEventListener("click", Handle_Register_Submit)
        document.getElementById("auth_register_google_btn").addEventListener("click", Handle_Register_Google_Click)
        document.getElementById("auth_login_submit_btn").addEventListener("click", Handle_Login_Submit)
        document.getElementById("auth_login_google_btn").addEventListener("click", Handle_Login_Google_Click)

        document.getElementById("auth_inherit_yes_btn").addEventListener("click", function () { Execute_Register(true) })
        document.getElementById("auth_inherit_no_btn").addEventListener("click", function () { Execute_Register(false) })

        const copy_btn = document.getElementById("auth_inapp_copy_btn")
        if (copy_btn) copy_btn.addEventListener("click", Copy_Current_Url)

        document.querySelectorAll(".auth_pw_toggle").forEach(function (btn) {
            btn.addEventListener("click", function () {
                const input = document.getElementById(btn.getAttribute("data-target"))
                if (!input) return
                const showing = (input.type === "text")
                input.type = showing ? "password" : "text"
                btn.textContent = showing ? "顯示" : "隱藏"
            })
        })

        document.addEventListener("keydown", Handle_Modal_Keydown)
    }

    document.addEventListener("DOMContentLoaded", function () {
        Build_Modal_Html()
        Bind_Modal_Events()
        Build_Auth_Toast_Html()

        const pending_toast = sessionStorage.getItem(AUTH_TOAST_PENDING_KEY)
        if (pending_toast) {
            sessionStorage.removeItem(AUTH_TOAST_PENDING_KEY)
            setTimeout(function () { Show_Auth_Toast(pending_toast) }, 300)
        }

        const legacyNavs = document.querySelectorAll(".nav_css")
        if (legacyNavs.length > 0) {
            legacyNavs.forEach(function (nav_css_el) {
                const item = Build_Nav_Account_Item()
                nav_css_el.insertBefore(item, nav_css_el.firstChild)
            })
        } else {
            document.querySelectorAll(".site_nav .nav_actions").forEach(function (actions_el) {
                const item = Build_Nav_Account_Item()
                actions_el.insertBefore(item, actions_el.firstChild)
            })
        }
        Refresh_Nav_Account_State()
    })

    window.addEventListener("tctc:auth-state-changed", Refresh_Nav_Account_State)

    window.addEventListener("pageshow", function (event) {
        if (event.persisted) {
            Refresh_Nav_Account_State()
        }
    })
})()
