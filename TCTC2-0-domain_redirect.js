(function () {
    var NEW_HOST = "tctc-typing.com"
    var NEW_ORIGIN = "https://tctc-typing.com"
    var OLD_HOSTS = ["lucaslai991207.github.io", "tctc-typing.pages.dev", "www.tctc-typing.com"]
    var MIGRATE_PREFIX = "#tctc_migrate="
    var MIGRATED_FLAG_KEY = "tctc_migrated_from_old_domain"
    var MAX_TOTAL_JSON = 48000
    var MAX_SINGLE_VAL = 8000
    var PRIORITY_KEYS = [
        "tctc_anon_id",
        "anon_id",
        "username",
        "tctc_paper_theme",
        "tctc2.0-user_prefs",
        "tctc2.0-login_streak",
        "tctc_my_ghost_ids"
    ]

    function encodeBase64Url(str) {
        var bytes
        if (typeof TextEncoder !== "undefined") {
            bytes = new TextEncoder().encode(str)
            var bin = ""
            for (var i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i])
            return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")
        }
        return btoa(unescape(encodeURIComponent(str))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")
    }

    function decodeBase64Url(b64url) {
        var pad = (4 - (b64url.length % 4)) % 4
        var b64 = b64url.replace(/-/g, "+").replace(/_/g, "/") + new Array(pad + 1).join("=")
        var bin = atob(b64)
        if (typeof TextDecoder !== "undefined") {
            var bytes = new Uint8Array(bin.length)
            for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
            return new TextDecoder().decode(bytes)
        }
        return decodeURIComponent(escape(bin))
    }

    // 接收端：在新網域還原舊網域帶過來的 localStorage
    // 首次搬移（尚未標記 tctc_migrated_from_old_domain）時直接覆寫，避免先開過新網域產生的空白訪客 key 擋住舊紀錄
    if (location.hostname === NEW_HOST && location.hash && location.hash.indexOf(MIGRATE_PREFIX) === 0) {
        try {
            var rawPayload = location.hash.slice(MIGRATE_PREFIX.length)
            var decoded = decodeBase64Url(rawPayload)
            var data = JSON.parse(decoded)
            if (data && typeof data === "object") {
                var firstMigration = localStorage.getItem(MIGRATED_FLAG_KEY) !== "1"
                var keys = Object.keys(data)
                for (var k = 0; k < keys.length; k++) {
                    var key = keys[k]
                    if (key === MIGRATED_FLAG_KEY) continue
                    if (typeof data[key] !== "string") continue
                    if (firstMigration || localStorage.getItem(key) === null) {
                        localStorage.setItem(key, data[key])
                    }
                }
                if (keys.length > 0) {
                    localStorage.setItem(MIGRATED_FLAG_KEY, "1")
                }
            }
        } catch (e) {}
        try {
            history.replaceState(null, "", location.pathname + location.search)
        } catch (e) {}
        return
    }

    // 發送端：舊網域自動轉址到正式網域
    if (OLD_HOSTS.indexOf(location.hostname) === -1) return

    var new_path = location.pathname
    if (location.hostname === "lucaslai991207.github.io") {
        new_path = new_path.replace(/^\/tctc(\/|$)/, "/")
    }

    var targetHash = location.hash || ""
    if (location.hostname === "tctc-typing.pages.dev" || location.hostname === "lucaslai991207.github.io") {
        try {
            var allKeys = []
            for (var idx = 0; idx < localStorage.length; idx++) {
                var lsKey = localStorage.key(idx)
                if (lsKey) allKeys.push(lsKey)
            }

            // 依優先順序排序：核心身份與進度 key 放最前面，確保即使總容量很大也不會遺漏
            var orderedKeys = []
            var seen = {}
            for (var p = 0; p < PRIORITY_KEYS.length; p++) {
                var pk = PRIORITY_KEYS[p]
                if (allKeys.indexOf(pk) !== -1 && !seen[pk]) {
                    orderedKeys.push(pk)
                    seen[pk] = true
                }
            }
            for (var a = 0; a < allKeys.length; a++) {
                var ak = allKeys[a]
                if (seen[ak]) continue
                if (/cache/i.test(ak)) continue
                orderedKeys.push(ak)
                seen[ak] = true
            }

            var snapshot = {}
            var count = 0
            var estLen = 2
            for (var m = 0; m < orderedKeys.length; m++) {
                var mk = orderedKeys[m]
                var mv = localStorage.getItem(mk)
                if (typeof mv !== "string" || mv.length > MAX_SINGLE_VAL) continue
                var pairJson = JSON.stringify(mk) + ":" + JSON.stringify(mv)
                var addedLen = pairJson.length + (count > 0 ? 1 : 0)
                if (estLen + addedLen > MAX_TOTAL_JSON) continue
                snapshot[mk] = mv
                estLen += addedLen
                count++
            }
            if (count > 0) {
                var json = JSON.stringify(snapshot)
                targetHash = MIGRATE_PREFIX + encodeBase64Url(json)
            }
        } catch (e) {}
    }

    var target = NEW_ORIGIN + new_path + location.search + targetHash
    location.replace(target)
})()

/* 全站深淺色主題預載與切換器（預設淺色紙墨，切換後立即同步並記憶） */
;(function () {
    var STORAGE_KEY = "tctc_paper_theme"

    function Get_Saved_Theme() {
        try {
            return localStorage.getItem(STORAGE_KEY) === "dark" ? "dark" : "light"
        } catch (e) {
            return "light"
        }
    }

    function Apply_Theme(theme) {
        var resolved = theme === "dark" ? "dark" : "light"
        document.documentElement.setAttribute("data-theme", resolved)
        Update_Toggle_Button(resolved)
        return resolved
    }

    function Update_Toggle_Button(theme) {
        var btn = document.getElementById("site_theme_toggle")
        if (!btn) return
        var isDark = theme === "dark"
        btn.setAttribute("aria-pressed", isDark ? "true" : "false")
        btn.setAttribute("title", isDark ? "切換為淺色紙墨模式" : "切換為深色護眼模式")
        btn.innerHTML = isDark
            ? '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.93 4.93 1.41 1.41"/><path d="m17.66 17.66 1.41 1.41"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m6.34 17.66-1.41 1.41"/><path d="m19.07 4.93-1.41 1.41"/></svg>'
            : '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/></svg>'
    }

    window.TCTC_Set_Theme = function (theme) {
        var resolved = Apply_Theme(theme)
        try {
            localStorage.setItem(STORAGE_KEY, resolved)
        } catch (e) {}
    }

    window.TCTC_Toggle_Theme = function () {
        var current = document.documentElement.getAttribute("data-theme") === "dark" ? "dark" : "light"
        window.TCTC_Set_Theme(current === "dark" ? "light" : "dark")
    }

    Apply_Theme(Get_Saved_Theme())

    function Inject_Theme_Toggle() {
        var actions = document.querySelector(".site_nav .nav_actions")
        if (!actions || document.getElementById("site_theme_toggle")) return

        var btn = document.createElement("button")
        btn.type = "button"
        btn.id = "site_theme_toggle"
        btn.className = "site_theme_toggle_btn"
        btn.setAttribute("aria-label", "切換深淺色主題")
        btn.addEventListener("click", window.TCTC_Toggle_Theme)
        actions.insertBefore(btn, actions.firstChild)

        Update_Toggle_Button(Get_Saved_Theme())
    }

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", Inject_Theme_Toggle)
    } else {
        Inject_Theme_Toggle()
    }

    window.addEventListener("storage", function (e) {
        if (e.key === STORAGE_KEY) {
            Apply_Theme(e.newValue === "dark" ? "dark" : "light")
        }
    })
})()