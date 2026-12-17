(function () {
    var OLD_HOST = "lucaslai991207.github.io"
    var NEW_ORIGIN = "https://tctc-typing.pages.dev"

    if (location.hostname !== OLD_HOST) return

    var new_path = location.pathname.replace(/^\/tctc(\/|$)/, "/")

    var target = NEW_ORIGIN + new_path + location.search + location.hash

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