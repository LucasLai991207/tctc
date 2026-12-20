(function () {
    const SESSION_ID = (window.crypto && typeof window.crypto.randomUUID === "function")
        ? window.crypto.randomUUID()
        : ("sess-" + Date.now() + "-" + Math.random().toString(36).slice(2))

    const MODIFIER_KEYS = {
        Shift: true,
        Control: true,
        Alt: true,
        Meta: true,
        CapsLock: true
    }

    let total_keydown_count = 0
    let total_composition_count = 0
    let total_untrusted_count = 0

    let attempt_start_ts = null
    let attempt_start_keydown = 0
    let attempt_start_composition = 0
    let attempt_start_untrusted = 0

    document.addEventListener("keydown", function (event) {
        if (event.isTrusted === false) {
            total_untrusted_count++
            return
        }
        if (event.key && MODIFIER_KEYS[event.key]) return
        total_keydown_count++
    }, true)

    document.addEventListener("compositionupdate", function (event) {
        if (event.isTrusted === false) return
        total_composition_count++
    }, true)

    function detect_is_mobile() {
        if (typeof Is_Mobile_Device === "function") return !!Is_Mobile_Device()
        return /Android|iPhone|iPad|iPod/i.test(navigator.userAgent || "")
    }

    window.TCTC_Integrity = {

        getSessionId: function () {
            return SESSION_ID
        },

        markAttemptStart: function () {
            attempt_start_ts = Date.now()
            attempt_start_keydown = total_keydown_count
            attempt_start_composition = total_composition_count
            attempt_start_untrusted = total_untrusted_count
        },

        getAttemptSnapshot: function () {
            const since_keydown = attempt_start_ts !== null ? attempt_start_keydown : 0
            const since_comp = attempt_start_ts !== null ? attempt_start_composition : 0
            const since_untrusted = attempt_start_ts !== null ? attempt_start_untrusted : 0
            return {
                session_id: SESSION_ID,
                keydown_count: Math.max(0, total_keydown_count - since_keydown),
                composition_update_count: Math.max(0, total_composition_count - since_comp),
                untrusted_key_events: Math.max(0, total_untrusted_count - since_untrusted),
                is_mobile: detect_is_mobile()
            }
        },

        isVoiceOrNonKeyboardSuspect: function (charCount, snapshot) {
            const count = Number(charCount) || 0
            const snap = snapshot || this.getAttemptSnapshot()
            const keydowns = Number(snap.keydown_count) || 0
            const comps = Number(snap.composition_update_count) || 0

            if (snap.is_mobile) {
                return count >= 20 && Math.max(keydowns, comps) < Math.ceil(count * 0.25)
            }
            return count >= 10 && keydowns < Math.ceil(count * 0.7)
        }
    }
})()
