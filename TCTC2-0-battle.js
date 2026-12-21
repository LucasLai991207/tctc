/* ============================================================
   TCTC 2.0 多人連線對戰核心邏輯 (TCTC2-0-battle.js)
   支援 2～6 人即時連線競速 · 使用現有 Firebase Realtime Database (tctc_db)
   ============================================================ */

(function () {
    // ---------- 1. 狀態與常數 ----------
    const DIFF_LABELS = {
        easy: "初級",
        medium: "中級",
        hard: "高級"
    };
    const DIFF_TIME_LIMITS = {
        easy: 60,
        medium: 90,
        hard: 120
    };
    const TYPE_LABELS = {
        article: "精選短文",
        word: "詞彙衝刺"
    };

    const FALLBACK_TEXTS = [
        "生活不可能一帆風順，難免會遇到挫折與挑戰。當面對困難時，保持冷靜並尋找解決方法，往往比焦慮更有幫助。每一次克服逆境，都是讓自己變得更成熟的機會。",
        "養成閱讀的習慣，能讓我們在忙碌的生活中找到一片安靜的天地。透過書本中的故事與知識，我們可以了解不同的世界與觀點，進而豐富自己的內涵與思考能力。",
        "良好的時間管理是成功的關鍵之一。學會分清事情的輕重緩急，合理安排每天的行程，不僅能提高工作與學習的效率，還能留出足夠的時間讓自己好好休息。"
    ];

    // 裝置分流判定：手機版與電腦版在隨機匹配與平均速度紀錄上獨立分開
    const IS_MOBILE_DEVICE = (window.matchMedia && window.matchMedia("(pointer: coarse)").matches) ||
        /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
    const DEVICE_BUCKET = IS_MOBILE_DEVICE ? "mobile" : "pc";

    // 正式環境綁定 Firebase auth.uid，關閉單機多分頁自己配自己的測試後門
    let myPlayerId = null;
    let serverTimeOffset = 0;
    let authReady = false;

    let selectedMaxPlayers = 2;
    let selectedDiff = "easy";
    let selectedType = "article"; // "article" | "word" | "custom"
    let selectedTimeSec = 60;
    let isCustomTimeSelected = false;
    let selectedEndMode = "finish"; // "finish" | "time"
    let quickMatchDiff = "easy";

    let currentRoomCode = null;
    let currentRoomRef = null;
    let currentRoomListener = null;
    let currentRoomData = null;
    let myRole = null; // "host" | "guest"

    // 隨機匹配與擬真單機對手狀態（對玩家完全透明，介面與真人無異）
    let isMatching = false;
    let matchQueueRef = null;
    let matchQueueListener = null;
    let matchingElapsedTimer = null;
    let matchingFallbackTimer = null;
    let matchingRescanTimer = null;
    let matchingStartMs = 0;

    let isLocalBotMatch = false;
    let localBotId = null;
    let localBotConfig = null;
    let botBurstTimer = null;
    let botRematchTimer = null;
    let botPostMatchScheduled = false;
    let botPostMatchIntent = "wait"; // "initiate" | "wait" | "leave"

    // 玩家對戰模式歷史平均 WPM（由 Firebase player_stats + localStorage 同步）
    let cachedPlayerBattleAvgWpm = 0;
    let hasRecordedThisMatch = false;
    let hasRecordedBattleHistoryThisMatch = false;
    let hasAwardedBattleXpThisMatch = false;
    const BATTLE_HISTORY_KEY = "tctc2.0-battle_history";
    const BATTLE_CHART_POINTS = 40;
    let battleChartMetric = "wpm";
    let cachedPlayerDisplayName = (localStorage.getItem("username") || "").trim();
    let roomSessionWins = {};
    let winRecordedForCurrentRound = false;

    // 對戰進行中狀態
    let targetText = "";
    let arenaSetupForRoomText = "";
    let enduranceRoundIdx = 0;
    let enduranceBaseCorrect = 0;
    let enduranceBaseTyped = 0;
    let charSpans = [];
    let isComposing = false;
    let matchStarted = false;
    let matchFinished = false;
    let matchStartLocalMs = 0;
    let prevTypedLen = 0;
    let lastValidInputValue = "";

    let countdownTimerId = null;
    let lastCountdownNum = null;
    let elapsedTimerId = null;
    let matchTimeLimitSec = 60;
    let matchDeadlineServerMs = 0;
    let lastEndTickSec = null;
    let timeUpSettleTimer = null;

    // 節流同步狀態（每 550ms 最多寫入一次 Firebase）
    let lastSyncMs = 0;
    let pendingSyncTimer = null;
    let latestStatsPayload = null;

    // ---------- 2. DOM 元素 ----------
    const $ = (id) => document.getElementById(id);

    const battleContainer = $("battle_container");
    const battleHeader = $("battle_header");
    const battleBackWrap = $("battle_back_wrap");
    const battleFooter = $("battle_footer");
    const connBadge = $("battle_conn_badge");
    const connText = $("battle_conn_text");
    const arenaSoundBtn = $("arena_sound_btn");
    const arenaSoundIcon = $("arena_sound_icon");
    const alertBox = $("battle_alert_box");
    const alertTitle = $("battle_alert_title");
    const alertBody = $("battle_alert_body");
    const toastEl = $("battle_toast");

    const screenLobby = $("screen_lobby");
    const screenGhostSetup = $("screen_ghost_setup");
    const screenMatching = $("screen_matching");
    const screenWaiting = $("screen_waiting");
    const screenArena = $("screen_arena");
    const screenResult = $("screen_result");

    const btnQuickMatch = $("btn_quick_match");
    const matchingMetaText = $("matching_meta_text");
    const matchingTimerText = $("matching_timer_text");
    const btnCancelMatch = $("btn_cancel_match");

    const joinCodeInput = $("join_room_code_input");
    const btnCreateRoom = $("btn_create_room");
    const btnJoinRoom = $("btn_join_room");

    const waitingRoomCode = $("waiting_room_code");
    const waitingCapacityBadge = $("waiting_capacity_badge");
    const waitingModeBadge = $("waiting_mode_badge");
    const waitingCharCount = $("waiting_char_count");
    const btnRerollText = $("btn_reroll_text");
    const btnCustomTextToggle = $("btn_custom_text_toggle");
    const customTextPanel = $("custom_text_panel");
    const customTextInput = $("custom_text_input");
    const customTextHint = $("custom_text_hint");
    const btnApplyCustomText = $("btn_apply_custom_text");
    const btnCancelCustomText = $("btn_cancel_custom_text");
    const btnCopyCode = $("btn_copy_code");
    const btnCopyLink = $("btn_copy_link");
    const waitingPlayersGrid = $("waiting_players_grid");
    const waitingTextPreview = $("waiting_text_preview");
    const btnToggleReady = $("btn_toggle_ready");
    const btnHostStartNow = $("btn_host_start_now");
    const btnLeaveWaiting = $("btn_leave_waiting");
    const waitingHintText = $("waiting_hint_text");

    const arenaTimer = $("arena_timer");
    const arenaCharProgress = $("arena_char_progress");
    const arenaMeWpm = $("arena_me_wpm");
    const arenaMeAcc = $("arena_me_acc");
    const btnQuitArena = $("btn_quit_arena");
    const arenaTextStage = $("arena_text_stage");
    const arenaTextDisplay = $("arena_text_display");
    const arenaInput = $("arena_input");
    const raceBoard = $("race_board");
    const countdownOverlay = $("countdown_overlay");
    const countdownNumber = $("countdown_number");

    const resultTrophyIcon = $("result_trophy_icon");
    const resultSubLabel = $("result_sub_label");
    const resultHeadline = $("result_headline");
    const resultSubtext = $("result_subtext");
    const resultRankList = $("result_rank_list");
    const btnRematch = $("btn_rematch");
    const btnBackToWaiting = $("btn_back_to_waiting");
    const btnShareResult = $("btn_share_result");
    const btnCopyChallengeLink = $("btn_copy_challenge_link");
    const btnBackToLobby = $("btn_back_to_lobby");
    const rematchHintText = $("rematch_hint_text");

    let lastShareCardPayload = null;

    // ---------- 3. 工具函式 ----------
    function getServerNow() {
        return Date.now() + serverTimeOffset;
    }

    function escapeHtml(str) {
        return String(str || "")
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;");
    }

    let toastTimer = null;
    function showToast(msg) {
        toastEl.textContent = msg;
        toastEl.classList.remove("is_hidden");
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => {
            toastEl.classList.add("is_hidden");
        }, 2600);
    }

    function showAlert(title, htmlBody) {
        alertTitle.textContent = title;
        alertBody.innerHTML = htmlBody;
        alertBox.classList.remove("is_hidden");
    }

    function hideAlert() {
        alertBox.classList.add("is_hidden");
    }

    function handleFirebaseError(err, actionName) {
        console.error("[battle] Firebase error:", actionName, err);
        const msg = (err && (err.code || err.message)) ? String(err.code || err.message) : "";
        if (msg.toUpperCase().includes("PERMISSION_DENIED")) {
            showAlert(
                "Firebase 資料庫權限尚未開放 battle_rooms",
                `請確認 Firebase Console → Realtime Database → Rules 已發布 <code>battle_rooms</code> 規則。`
            );
        } else {
            showToast(`${actionName}失敗：${msg || "請檢查網路連線"}`);
        }
    }

    function showScreen(target) {
        [screenLobby, screenGhostSetup, screenMatching, screenWaiting, screenArena, screenResult].forEach((el) => {
            if (el) el.classList.add("is_hidden");
        });
        target.classList.remove("is_hidden");

        // 進入對戰畫面時隱藏頁首、返回鍵與 footer，保持極簡專注
        const isArena = (target === screenArena);
        battleHeader.classList.toggle("is_hidden", isArena);
        if (battleBackWrap) battleBackWrap.classList.toggle("is_hidden", isArena);
        if (battleFooter) battleFooter.classList.toggle("is_hidden", isArena);
        battleContainer.classList.toggle("is_arena_mode", isArena);
    }

    function getMyNickname() {
        const val = (cachedPlayerDisplayName || localStorage.getItem("username") || "").trim();
        if (val) return val.slice(0, 16);
        return "玩家";
    }

    // 過濾自訂題目：僅保留繁體中文字元與中文標準標點，自動轉全形並剔除英數與特殊符號
    function sanitizeCustomChineseText(raw) {
        if (!raw) return "";
        const mapped = String(raw)
            .replace(/,/g, "，")
            .replace(/\./g, "。")
            .replace(/!/g, "！")
            .replace(/\?/g, "？")
            .replace(/;/g, "；")
            .replace(/:/g, "：")
            .replace(/\(/g, "（")
            .replace(/\)/g, "）");
        const cleaned = mapped.replace(/[^\u4E00-\u9FFF，。、；：！？「」『』（）—…]/g, "");
        return cleaned.slice(0, 300);
    }

    function generateRoomCode() {
        const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
        let code = "";
        for (let i = 0; i < 6; i++) {
            code += chars[Math.floor(Math.random() * chars.length)];
        }
        return code;
    }

    function getRoomMaxPlayers(room) {
        if (room && typeof room.guestId === "string") {
            const m = room.guestId.match(/^MAX_(\d+)(?:_T(\d+))?(?:_C)?(?:_E)?$/);
            if (m) {
                const n = Number(m[1]);
                if (n >= 2 && n <= 6) return n;
            }
        }
        return 2;
    }

    function getRoomTimeLimitSec(room) {
        if (room && typeof room.guestId === "string") {
            const m = room.guestId.match(/_T(\d+)/);
            if (m) {
                const sec = Number(m[1]);
                if (sec >= 15 && sec <= 600) return sec;
            }
        }
        return DIFF_TIME_LIMITS[(room && room.difficulty) || "easy"] || 60;
    }

    function isRoomCustomText(room) {
        return Boolean(room && typeof room.guestId === "string" && /_C(?:_E)?$/.test(room.guestId));
    }

    function isRoomEnduranceMode(room) {
        return Boolean(room && typeof room.guestId === "string" && /_E$/.test(room.guestId));
    }

    function pickDeterministicPassage(diff, type, seedStr) {
        let pool = [];
        if (typeof Challenge_Data !== "undefined" && Challenge_Data[diff] && Array.isArray(Challenge_Data[diff][type])) {
            pool = Challenge_Data[diff][type]
                .map((s) => (s || "").replace(/↵/g, " ").replace(/\s+/g, " ").trim())
                .filter((s) => s.length >= 20);
        }
        if (pool.length === 0) pool = FALLBACK_TEXTS;
        let hash = 2166136261;
        const s = String(seedStr || "");
        for (let i = 0; i < s.length; i++) {
            hash ^= s.charCodeAt(i);
            hash = Math.imul(hash, 16777619);
        }
        let chosen = pool[(hash >>> 0) % pool.length];
        if (chosen.length > 140) {
            const cutIdx = chosen.indexOf("。", 95);
            chosen = (cutIdx !== -1 && cutIdx <= 170) ? chosen.slice(0, cutIdx + 1) : chosen.slice(0, 140);
        }
        return chosen;
    }

    function getAllPlayers(room) {
        const playersObj = (room && room.players) || {};
        return Object.keys(playersObj)
            .filter((pid) => playersObj[pid])
            .map((pid) => {
                const p = playersObj[pid];
                const isHost = pid === room.hostId;
                const online = isHost
                    ? (p.online !== false && room.hostDisconnected !== true)
                    : (p.online !== false);
                return Object.assign({ id: pid, isHost: isHost, isOnline: online }, p);
            });
    }

    function getOnlinePlayers(room) {
        return getAllPlayers(room).filter((p) => p.isOnline);
    }

    function pickPassage(diff, type) {
        let pool = [];
        if (typeof Challenge_Data !== "undefined" && Challenge_Data[diff] && Array.isArray(Challenge_Data[diff][type])) {
            pool = Challenge_Data[diff][type]
                .map((s) => (s || "").replace(/↵/g, " ").replace(/\s+/g, " ").trim())
                .filter((s) => s.length >= 20);
        }
        if (pool.length === 0) {
            pool = FALLBACK_TEXTS;
        }
        let chosen = pool[Math.floor(Math.random() * pool.length)];
        if (chosen.length > 140) {
            const cutIdx = chosen.indexOf("。", 95);
            if (cutIdx !== -1 && cutIdx <= 170) {
                chosen = chosen.slice(0, cutIdx + 1);
            } else {
                chosen = chosen.slice(0, 140);
            }
        }
        return chosen;
    }

    function formatTimer(sec) {
        const s = Math.max(0, Math.floor(sec));
        const mm = String(Math.floor(s / 60)).padStart(2, "0");
        const ss = String(s % 60).padStart(2, "0");
        return `${mm}:${ss}`;
    }

    function updateSoundIcons() {
        const enabled = localStorage.getItem("tctc2.0-typing_sound_enabled") !== "false";
        if (arenaSoundBtn) {
            arenaSoundBtn.classList.toggle("is_muted", !enabled);
            arenaSoundBtn.setAttribute("aria-pressed", String(enabled));
        }
    }

    function toggleSound() {
        const currentlyEnabled = localStorage.getItem("tctc2.0-typing_sound_enabled") !== "false";
        const next = !currentlyEnabled;
        if (typeof Set_Typing_Sound_Enabled === "function") {
            Set_Typing_Sound_Enabled(next);
        } else {
            localStorage.setItem("tctc2.0-typing_sound_enabled", String(next));
        }
        updateSoundIcons();
        showToast(next ? "已開啟打字音效" : "已靜音");
    }

    // ---------- 4. 初始化連線與音效 ----------
    function initPage() {
        if (typeof Init_Typing_Sound === "function") {
            Init_Typing_Sound();
        }
        updateSoundIcons();

        if (arenaSoundBtn) arenaSoundBtn.addEventListener("click", toggleSound);

        if (typeof Get_Player_Display_Name === "function") {
            Get_Player_Display_Name((name) => {
                if (name) cachedPlayerDisplayName = String(name).trim().slice(0, 16);
            });
        }

        renderBattleProgressChart();
        maybeRenderFriendChallengeBanner();
        maybeLoadGhostChallengeBanner();
        renderMyGhostChallengesList();

        if (typeof tctc_db !== "undefined") {
            tctc_db.ref(".info/serverTimeOffset").on("value", (snap) => {
                serverTimeOffset = snap.val() || 0;
            });
            tctc_db.ref(".info/connected").on("value", (snap) => {
                if (snap.val() === true && authReady) {
                    connBadge.classList.remove("is_error");
                    connBadge.classList.add("is_online");
                    connText.textContent = "已連線";
                }
            });
        }

        if (typeof Wait_For_Auth_Ready === "function") {
            Wait_For_Auth_Ready((user) => {
                if (user) {
                    myPlayerId = user.uid;
                    authReady = true;
                    connBadge.classList.remove("is_error");
                    connBadge.classList.add("is_online");
                    connText.textContent = "連線就緒";
                    loadPlayerBattleAvgWpm();
                    checkUrlRoomParam();
                } else {
                    connBadge.classList.add("is_error");
                    connText.textContent = "連線失敗";
                    showAlert(
                        "Firebase 匿名登入尚未完成",
                        "若你正在本機測試，請透過 <code>http://localhost:port</code> 開啟（不要用 <code>file://</code> 或 <code>127.0.0.1</code>）。"
                    );
                }
            }, 8000);
        } else {
            connBadge.classList.add("is_error");
            connText.textContent = "Firebase 未載入";
        }
    }

    if (IS_MOBILE_DEVICE) {
        const battlePageEl = document.querySelector(".battle_page");
        const syncMobileViewport = () => {
            if (!window.visualViewport) return;
            const vv = window.visualViewport;
            const kbOpen = vv.height < window.innerHeight * 0.78;
            if (battlePageEl) {
                battlePageEl.classList.toggle("is_kb_open", kbOpen);
            }
            if (countdownOverlay) {
                if (kbOpen) {
                    countdownOverlay.style.top = vv.offsetTop + "px";
                    countdownOverlay.style.height = vv.height + "px";
                    countdownOverlay.style.bottom = "auto";
                } else {
                    countdownOverlay.style.top = "";
                    countdownOverlay.style.height = "";
                    countdownOverlay.style.bottom = "";
                }
            }
        };
        if (window.visualViewport) {
            window.visualViewport.addEventListener("resize", syncMobileViewport);
            window.visualViewport.addEventListener("scroll", syncMobileViewport);
        }
        arenaInput.addEventListener("focus", () => {
            setTimeout(() => {
                const topbar = document.querySelector(".arena_topbar");
                if (!topbar) return;
                const navEl = document.querySelector(".site_nav");
                const navH = navEl ? navEl.getBoundingClientRect().height : 68;
                const targetY = topbar.getBoundingClientRect().top + window.scrollY - navH - 12;
                window.scrollTo({ top: Math.max(0, targetY), behavior: "smooth" });
            }, 280);
        });
    }

    function checkUrlRoomParam() {
        const params = new URLSearchParams(window.location.search);
        const roomParam = (params.get("room") || "").trim().toUpperCase();
        if (roomParam.length === 6) {
            joinCodeInput.value = roomParam;
            joinRoom(roomParam);
        }
    }

    // ---------- 5. 大廳按鈕事件 ----------
    document.querySelectorAll("#quick_diff_pills .battle_pill").forEach((btn) => {
        btn.addEventListener("click", () => {
            document.querySelectorAll("#quick_diff_pills .battle_pill").forEach((b) => b.classList.remove("active"));
            btn.classList.add("active");
            quickMatchDiff = btn.dataset.diff;
        });
    });

    if (btnQuickMatch) {
        btnQuickMatch.addEventListener("click", () => {
            startQuickMatch();
        });
    }

    if (btnCancelMatch) {
        btnCancelMatch.addEventListener("click", () => {
            cancelQuickMatch(true);
        });
    }

    const createCustomTimeRow = $("create_custom_time_row");
    const createCustomTimeInput = $("create_custom_time_input");
    const createDiffField = $("create_diff_field");
    const createCustomTextArea = $("create_custom_text_area");
    const createCustomTextInput = $("create_custom_text_input");
    const createCustomTextHint = $("create_custom_text_hint");

    document.querySelectorAll("#create_players_pills .room_seg_btn, #create_players_pills .battle_pill").forEach((btn) => {
        btn.addEventListener("click", () => {
            document.querySelectorAll("#create_players_pills .room_seg_btn, #create_players_pills .battle_pill").forEach((b) => b.classList.remove("active"));
            btn.classList.add("active");
            selectedMaxPlayers = Number(btn.dataset.max) || 2;
        });
    });

    document.querySelectorAll("#create_time_pills .room_seg_btn").forEach((btn) => {
        btn.addEventListener("click", () => {
            document.querySelectorAll("#create_time_pills .room_seg_btn").forEach((b) => b.classList.remove("active"));
            btn.classList.add("active");
            if (btn.dataset.sec === "custom") {
                isCustomTimeSelected = true;
                if (createCustomTimeRow) createCustomTimeRow.classList.remove("is_hidden");
                if (createCustomTimeInput) createCustomTimeInput.focus();
            } else {
                isCustomTimeSelected = false;
                selectedTimeSec = Math.max(15, Math.min(600, Number(btn.dataset.sec) || 60));
                if (createCustomTimeRow) createCustomTimeRow.classList.add("is_hidden");
            }
        });
    });

    document.querySelectorAll("#create_end_mode_pills .room_seg_btn").forEach((btn) => {
        btn.addEventListener("click", () => {
            document.querySelectorAll("#create_end_mode_pills .room_seg_btn").forEach((b) => b.classList.remove("active"));
            btn.classList.add("active");
            selectedEndMode = btn.dataset.end === "time" ? "time" : "finish";
        });
    });

    document.querySelectorAll("#create_diff_pills .room_seg_btn, #create_diff_pills .battle_pill").forEach((btn) => {
        btn.addEventListener("click", () => {
            document.querySelectorAll("#create_diff_pills .room_seg_btn, #create_diff_pills .battle_pill").forEach((b) => b.classList.remove("active"));
            btn.classList.add("active");
            selectedDiff = btn.dataset.diff;
        });
    });

    function syncCreateRoomSourceUI() {
        const isCustom = selectedType === "custom";
        if (createDiffField) createDiffField.classList.toggle("is_hidden", isCustom);
        if (createCustomTextArea) createCustomTextArea.classList.toggle("is_hidden", !isCustom);
    }

    document.querySelectorAll("#create_type_pills .room_seg_btn, #create_type_pills .battle_pill").forEach((btn) => {
        btn.addEventListener("click", () => {
            document.querySelectorAll("#create_type_pills .room_seg_btn, #create_type_pills .battle_pill").forEach((b) => b.classList.remove("active"));
            btn.classList.add("active");
            selectedType = btn.dataset.type || "article";
            syncCreateRoomSourceUI();
        });
    });

    if (createCustomTextInput && createCustomTextHint) {
        createCustomTextInput.addEventListener("input", () => {
            const raw = createCustomTextInput.value || "";
            const cleaned = sanitizeCustomChineseText(raw);
            const hadInvalid = raw.replace(/\s+/g, "").length > cleaned.length;
            createCustomTextHint.textContent = hadInvalid
                ? `過濾後 ${cleaned.length} 字（已自動剔除英數或特殊符號，需 20～300 字）`
                : `${cleaned.length} 字（需 20～300 字）`;
        });
    }

    joinCodeInput.addEventListener("input", () => {
        joinCodeInput.value = joinCodeInput.value.toUpperCase().replace(/[^A-Z0-9]/g, "");
    });

    joinCodeInput.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
            btnJoinRoom.click();
        }
    });

    btnCreateRoom.addEventListener("click", () => {
        if (!authReady || !myPlayerId) {
            showToast("正在連線至伺服器，請稍候...");
            return;
        }
        createRoom();
    });

    btnJoinRoom.addEventListener("click", () => {
        if (!authReady || !myPlayerId) {
            showToast("正在連線至伺服器，請稍候...");
            return;
        }
        const code = joinCodeInput.value.trim().toUpperCase();
        if (code.length !== 6) {
            showToast("請輸入完整的 6 碼房間代碼");
            joinCodeInput.focus();
            return;
        }
        joinRoom(code);
    });

    // ---------- 6. 建立與加入房間 ----------
    function createPlayerPayload(role) {
        return {
            name: getMyNickname(),
            role: role,
            ready: false,
            online: true,
            progress: 0,
            correctChars: 0,
            typedChars: 0,
            wpm: 0,
            acc: 100,
            finished: false,
            finishTimeMs: null,
            rematch: false
        };
    }

    function createRoom() {
        if (!authReady || !myPlayerId) {
            showToast("正在連線至伺服器，請稍候...");
            return;
        }
        let finalTimeSec = selectedTimeSec;
        if (isCustomTimeSelected && createCustomTimeInput) {
            const parsed = Math.round(Number(createCustomTimeInput.value) || 0);
            if (parsed < 15 || parsed > 600) {
                showToast("自訂限時請輸入 15～600 秒！");
                createCustomTimeInput.focus();
                return;
            }
            finalTimeSec = parsed;
        }

        const isCustomMode = selectedType === "custom";
        let text = "";
        if (isCustomMode) {
            text = sanitizeCustomChineseText(createCustomTextInput ? createCustomTextInput.value : "");
            if (text.length < 20) {
                showToast("自訂文章有效繁體中文字數不足 20 字！");
                if (createCustomTextInput) createCustomTextInput.focus();
                return;
            }
        } else {
            text = pickPassage(selectedDiff, selectedType);
        }

        hideAlert();
        btnCreateRoom.disabled = true;
        btnCreateRoom.textContent = "建立中...";

        const code = generateRoomCode();
        const roomRef = tctc_db.ref(`battle_rooms/${code}`);
        const encodedMeta = `MAX_${selectedMaxPlayers}_T${finalTimeSec}${isCustomMode ? "_C" : ""}${selectedEndMode === "time" ? "_E" : ""}`;

        const roomPayload = {
            code: code,
            hostId: myPlayerId,
            guestId: encodedMeta,
            difficulty: selectedDiff,
            type: isCustomMode ? "article" : selectedType,
            text: text,
            status: "waiting",
            startAt: null,
            winnerId: null,
            createdAt: firebase.database.ServerValue.TIMESTAMP,
            players: {
                [myPlayerId]: createPlayerPayload("host")
            }
        };

        roomRef.set(roomPayload).then(() => {
            btnCreateRoom.disabled = false;
            btnCreateRoom.textContent = "建立房間";
            enterRoom(code, "host");
        }).catch((err) => {
            btnCreateRoom.disabled = false;
            btnCreateRoom.textContent = "建立房間";
            handleFirebaseError(err, "建立房間");
        });
    }

    function joinRoom(code) {
        if (!authReady || !myPlayerId) {
            showToast("正在連線至伺服器，請稍候...");
            return;
        }
        hideAlert();
        btnJoinRoom.disabled = true;
        btnJoinRoom.textContent = "加入中...";

        const roomRef = tctc_db.ref(`battle_rooms/${code}`);
        roomRef.once("value").then((snap) => {
            if (!snap.exists()) {
                btnJoinRoom.disabled = false;
                btnJoinRoom.textContent = "加入房間";
                showToast(`找不到房間 ${code}，請確認房號是否正確`);
                return;
            }
            const room = snap.val();
            if (room.status !== "waiting") {
                btnJoinRoom.disabled = false;
                btnJoinRoom.textContent = "加入房間";
                showToast("這個房間已經開始對戰或已結束囉！");
                return;
            }

            const existingMe = room.players && room.players[myPlayerId];
            if (room.hostId === myPlayerId || (existingMe && existingMe.online !== false)) {
                btnJoinRoom.disabled = false;
                btnJoinRoom.textContent = "加入房間";
                showToast("不能用同一個帳號重複加入自己的房間喔！");
                return;
            }

            const maxPlayers = getRoomMaxPlayers(room);
            const onlinePlayers = getOnlinePlayers(room);

            if (onlinePlayers.length >= maxPlayers) {
                btnJoinRoom.disabled = false;
                btnJoinRoom.textContent = "加入房間";
                showToast(`這個房間已經額滿（${onlinePlayers.length}/${maxPlayers}）！`);
                return;
            }

            const updates = {};
            updates[`players/${myPlayerId}`] = createPlayerPayload("guest");

            roomRef.update(updates).then(() => {
                btnJoinRoom.disabled = false;
                btnJoinRoom.textContent = "加入房間";
                enterRoom(code, "guest");
            }).catch((err) => {
                btnJoinRoom.disabled = false;
                btnJoinRoom.textContent = "加入房間";
                handleFirebaseError(err, "加入房間");
            });
        }).catch((err) => {
            btnJoinRoom.disabled = false;
            btnJoinRoom.textContent = "加入房間";
            handleFirebaseError(err, "查詢房間");
        });
    }

    function enterRoom(code, role) {
        detachCurrentRoom();
        currentRoomCode = code;
        myRole = role;
        currentRoomRef = tctc_db.ref(`battle_rooms/${code}`);

        const myNodeRef = currentRoomRef.child(`players/${myPlayerId}`);
        myNodeRef.child("online").onDisconnect().set(false);
        myNodeRef.child("ready").onDisconnect().set(false);
        if (role === "host") {
            currentRoomRef.child("hostDisconnected").onDisconnect().set(true);
        }

        try {
            const url = new URL(window.location.href);
            url.searchParams.set("room", code);
            window.history.replaceState({}, "", url.toString());
        } catch (e) {}

        currentRoomListener = currentRoomRef.on("value", (snap) => {
            if (!snap.exists()) {
                showToast("房主已解散房間");
                leaveRoom(false);
                return;
            }
            const data = snap.val();
            currentRoomData = data;
            handleRoomSnapshot(data);
        }, (err) => {
            handleFirebaseError(err, "同步房間");
        });

        showScreen(screenWaiting);
    }

    function detachCurrentRoom() {
        clearInterval(countdownTimerId);
        clearInterval(elapsedTimerId);
        clearTimeout(pendingSyncTimer);
        clearTimeout(timeUpSettleTimer);
        clearTimeout(botBurstTimer);
        clearTimeout(botRematchTimer);
        countdownTimerId = null;
        elapsedTimerId = null;
        pendingSyncTimer = null;
        timeUpSettleTimer = null;
        botBurstTimer = null;
        botRematchTimer = null;

        if (currentRoomRef && currentRoomListener) {
            currentRoomRef.off("value", currentRoomListener);
        }
        if (currentRoomRef) {
            currentRoomRef.child(`players/${myPlayerId}/online`).onDisconnect().cancel().catch(() => {});
            currentRoomRef.child(`players/${myPlayerId}/ready`).onDisconnect().cancel().catch(() => {});
            if (myRole === "host") {
                currentRoomRef.child("hostDisconnected").onDisconnect().cancel().catch(() => {});
            }
        }
        currentRoomRef = null;
        currentRoomListener = null;
        currentRoomData = null;
        currentRoomCode = null;
        myRole = null;
        isLocalBotMatch = false;
        localBotId = null;
        localBotConfig = null;
        botPostMatchScheduled = false;
        botPostMatchIntent = "wait";
        roomSessionWins = {};
        winRecordedForCurrentRound = false;
        matchStarted = false;
        matchFinished = false;
        targetText = "";
        arenaSetupForRoomText = "";
        enduranceRoundIdx = 0;
        enduranceBaseCorrect = 0;
        enduranceBaseTyped = 0;
        charSpans = [];
        hasRecordedThisMatch = false;
        hasRecordedBattleHistoryThisMatch = false;
        hasAwardedBattleXpThisMatch = false;
        lastCountdownNum = null;
    }

    function leaveRoom(writeToDb = true) {
        const refToClean = currentRoomRef;
        const roleToClean = myRole;
        const dataSnapshot = currentRoomData;

        detachCurrentRoom();

        if (writeToDb && refToClean) {
            if (roleToClean === "host" && dataSnapshot && dataSnapshot.status === "waiting") {
                refToClean.remove().catch(() => {});
            } else if (roleToClean === "guest" && dataSnapshot && dataSnapshot.status === "waiting") {
                refToClean.child(`players/${myPlayerId}`).remove().catch(() => {});
            } else {
                refToClean.child(`players/${myPlayerId}/online`).set(false).catch(() => {});
            }
        }

        try {
            const url = new URL(window.location.href);
            url.searchParams.delete("room");
            window.history.replaceState({}, "", url.toString());
        } catch (e) {}

        showScreen(screenLobby);
    }

    // ---------- 7. 房間狀態同步處理 ----------
    function triggerCountdownByHost() {
        if (!currentRoomRef || myRole !== "host") return;
        currentRoomRef.update({
            status: "countdown",
            startAt: getServerNow() + 3000,
            winnerId: null
        }).catch((err) => handleFirebaseError(err, "開始倒數"));
    }

    function handleRoomSnapshot(room) {
        const allPlayers = getAllPlayers(room);
        const onlinePlayers = allPlayers.filter((p) => p.isOnline);
        const maxPlayers = getRoomMaxPlayers(room);
        const me = allPlayers.find((p) => p.id === myPlayerId) || null;

        if (room.status === "waiting") {
            matchStarted = false;
            matchFinished = false;
            clearInterval(countdownTimerId);
            clearInterval(elapsedTimerId);
            countdownTimerId = null;
            showScreen(screenWaiting);
            renderWaitingRoom(room, onlinePlayers, maxPlayers, me);

            // 房間坐滿且全員準備完成時，房主自動發起倒數
            const allReady = onlinePlayers.length >= 2 && onlinePlayers.every((p) => p.ready);
            if (myRole === "host" && allReady && onlinePlayers.length >= maxPlayers) {
                triggerCountdownByHost();
            }
        } else if (room.status === "countdown" || room.status === "playing") {
            showScreen(screenArena);
            if (arenaSetupForRoomText !== room.text || charSpans.length === 0) {
                setupArenaForNewMatch(room);
            }
            if (ghostMode === "create" || ghostMode === "race") {
                if (raceBoard) raceBoard.classList.add("is_hidden");
            } else {
                if (raceBoard) raceBoard.classList.remove("is_hidden");
                renderCompactRaceBoard(allPlayers);
            }

            // 若其他所有對手皆已離線，只剩自己 1 位在線，直接判勝（建立幽靈紀錄為單人模式，不觸發斷線判勝）
            const iAmOnline = !!(me && me.isOnline);
            if (ghostMode !== "create" && iAmOnline && onlinePlayers.length <= 1 && !room.winnerId && !matchFinished) {
                claimVictoryByDisconnect();
                return;
            }

            if (room.status === "countdown" && !matchStarted) {
                startCountdownLoop(room.startAt);
            } else if (room.status === "playing" && !matchStarted) {
                beginMatchTyping(room);
            }

            if (room.winnerId && !matchFinished) {
                finishLocalMatch(room);
            }
        } else if (room.status === "finished") {
            if (!matchFinished) {
                finishLocalMatch(room);
            }
            if (!winRecordedForCurrentRound && room.winnerId && room.winnerId !== "DRAW") {
                winRecordedForCurrentRound = true;
                const winnerObj = allPlayers.find((p) => p.id === room.winnerId);
                const nextWins = Math.max(roomSessionWins[room.winnerId] || 0, (winnerObj && winnerObj.wins) || 0) + 1;
                roomSessionWins[room.winnerId] = nextWins;
                if (!isLocalBotMatch && currentRoomRef && myRole === "host") {
                    currentRoomRef.child(`players/${room.winnerId}/wins`).set(nextWins).catch(() => {});
                }
            }
            showScreen(screenResult);
            renderResultScreen(room, allPlayers, onlinePlayers, me);

            if (isLocalBotMatch && !ghostMode && !botPostMatchScheduled) {
                scheduleBotPostMatchBehavior();
            }

            // 只要在線人數 >= 2 且所有在線玩家都點了「再來一局」，房主重置開新局
            if (
                !isLocalBotMatch &&
                myRole === "host" &&
                onlinePlayers.length >= 2 &&
                onlinePlayers.every((p) => p.rematch)
            ) {
                resetRoomForRematch(room);
            }
        }
    }

    // ---------- 8. 等候室 UI 與互動（支援 2～6 人） ----------
    function renderWaitingRoom(room, onlinePlayers, maxPlayers, me) {
        const limitSec = getRoomTimeLimitSec(room);
        const isCustom = isRoomCustomText(room);
        const isEndurance = isRoomEnduranceMode(room);
        const endLabel = isEndurance ? "時間到結束" : "打完即結束";
        waitingRoomCode.textContent = room.code;
        waitingCapacityBadge.textContent = `${onlinePlayers.length} / ${maxPlayers} 人`;
        waitingModeBadge.textContent = isCustom
            ? `自訂文章 · 限時 ${limitSec} 秒 · ${endLabel}`
            : `${DIFF_LABELS[room.difficulty] || "初級"} · ${TYPE_LABELS[room.type] || "精選短文"} · 限時 ${limitSec} 秒 · ${endLabel}`;
        waitingCharCount.textContent = `字數：${(room.text || "").length} 字`;

        const preview = (room.text || "").slice(0, 56);
        waitingTextPreview.textContent = preview + ((room.text || "").length > 56 ? "..." : "");

        btnRerollText.classList.toggle("is_hidden", myRole !== "host");
        if (btnCustomTextToggle) {
            btnCustomTextToggle.classList.toggle("is_hidden", myRole !== "host");
        }
        if (myRole !== "host" && customTextPanel) {
            customTextPanel.classList.add("is_hidden");
        }

        // 排序：房主第一，其餘照加入順序
        const sorted = onlinePlayers.slice().sort((a, b) => (b.isHost ? 1 : 0) - (a.isHost ? 1 : 0));

        let html = "";
        sorted.forEach((p, idx) => {
            const isMe = p.id === myPlayerId;
            const roleLabel = p.isHost ? "房主 · P1" : `玩家 · P${idx + 1}`;
            const statusText = p.ready ? "✓ 已準備" : "準備中...";
            const initial = (p.name || "玩").slice(0, 1);
            const wins = Math.max(p.wins || 0, roomSessionWins[p.id] || 0);
            html += `
                <div class="player_slot_card ${p.ready ? "is_ready" : ""} ${isMe ? "is_me" : ""}">
                    <div class="player_role_badge">${roleLabel}${isMe ? " (你)" : ""}</div>
                    <div class="player_avatar_circle">${escapeHtml(initial)}</div>
                    <div class="player_slot_name">${escapeHtml(p.name || "玩家")}</div>
                    <div class="player_win_count ${wins > 0 ? "has_wins" : ""}">本房 ${wins} 勝</div>
                    <div class="player_ready_status">${statusText}</div>
                </div>
            `;
        });

        // 補上空位卡片
        for (let i = sorted.length; i < maxPlayers; i++) {
            html += `
                <div class="player_slot_card is_empty">
                    <div class="player_role_badge">空位 · P${i + 1}</div>
                    <div class="player_avatar_circle">?</div>
                    <div class="player_slot_name">等待加入...</div>
                    <div class="player_ready_status">尚無玩家</div>
                </div>
            `;
        }
        waitingPlayersGrid.innerHTML = html;

        const isMeReady = !!(me && me.ready);
        btnToggleReady.textContent = isMeReady ? "取消準備" : "準備完成";
        btnToggleReady.classList.toggle("is_ready", isMeReady);

        // 多人房（maxPlayers > 2）只要滿 2 人且目前在線者皆已準備，房主可以不等滿房就按「立即開始」
        const allReady = onlinePlayers.length >= 2 && onlinePlayers.every((p) => p.ready);
        const canHostEarlyStart = (myRole === "host" && maxPlayers > 2 && allReady && onlinePlayers.length < maxPlayers);
        btnHostStartNow.classList.toggle("is_hidden", !canHostEarlyStart);

        if (onlinePlayers.length < 2) {
            waitingHintText.textContent = "把 6 碼房號或連結分享給朋友，至少 2 位玩家即可開戰！";
        } else if (allReady && onlinePlayers.length < maxPlayers) {
            waitingHintText.textContent = (myRole === "host")
                ? `目前 ${onlinePlayers.length} 位玩家皆已就緒！你可以點「立即開始對戰」，或繼續等其他人加入。`
                : `目前 ${onlinePlayers.length} 位玩家皆已就緒，等待房主開始或更多玩家加入...`;
        } else if (allReady) {
            waitingHintText.textContent = "全員就緒，即將開始 3 秒倒數！";
        } else {
            waitingHintText.textContent = "所有人按下「準備完成」後即可開戰！";
        }
    }

    function copyTextSilently(text) {
        const tryExecCommand = () => {
            try {
                const ta = document.createElement("textarea");
                ta.value = text;
                ta.setAttribute("readonly", "");
                ta.style.position = "fixed";
                ta.style.top = "-9999px";
                ta.style.left = "-9999px";
                ta.style.opacity = "0";
                document.body.appendChild(ta);
                ta.focus();
                ta.select();
                try { ta.setSelectionRange(0, text.length); } catch (e) {}
                const ok = document.execCommand("copy");
                document.body.removeChild(ta);
                return !!ok;
            } catch (e) {
                return false;
            }
        };
        if (window.isSecureContext && navigator.clipboard && navigator.clipboard.writeText) {
            return navigator.clipboard.writeText(text).then(() => true).catch(() => tryExecCommand());
        }
        return Promise.resolve(tryExecCommand());
    }

    btnCopyCode.addEventListener("click", () => {
        if (!currentRoomCode) return;
        copyTextSilently(currentRoomCode).then((ok) => {
            showToast(ok ? `已複製房號：${currentRoomCode}` : `房號：${currentRoomCode}`);
        });
    });

    btnCopyLink.addEventListener("click", () => {
        if (!currentRoomCode) return;
        const url = new URL(window.location.href);
        url.searchParams.set("room", currentRoomCode);
        copyTextSilently(url.toString()).then((ok) => {
            showToast(ok ? "已複製邀請連結！直接傳給好友即可進房" : "複製失敗，請直接複製網址列");
        });
    });

    btnRerollText.addEventListener("click", () => {
        if (!currentRoomRef || myRole !== "host" || !currentRoomData) return;
        const newText = pickPassage(currentRoomData.difficulty, currentRoomData.type);
        currentRoomRef.child("text").set(newText).then(() => {
            showToast("已更換新題目！");
        });
    });

    if (btnCustomTextToggle && customTextPanel && customTextInput) {
        const refreshCustomHint = () => {
            const raw = customTextInput.value || "";
            const cleaned = sanitizeCustomChineseText(raw);
            const hadInvalid = raw.replace(/\s+/g, "").length > cleaned.length;
            if (customTextHint) {
                customTextHint.textContent = hadInvalid
                    ? `過濾後 ${cleaned.length} 字（已自動剔除英數或特殊符號，需 20～300 字）`
                    : `${cleaned.length} 字（需 20～300 字，自動過濾英數與特殊符號）`;
            }
        };

        btnCustomTextToggle.addEventListener("click", () => {
            customTextPanel.classList.toggle("is_hidden");
            if (!customTextPanel.classList.contains("is_hidden")) {
                refreshCustomHint();
                customTextInput.focus();
            }
        });

        customTextInput.addEventListener("input", refreshCustomHint);

        if (btnCancelCustomText) {
            btnCancelCustomText.addEventListener("click", () => {
                customTextPanel.classList.add("is_hidden");
            });
        }

        if (btnApplyCustomText) {
            btnApplyCustomText.addEventListener("click", () => {
                if (!currentRoomRef || myRole !== "host") return;
                const cleaned = sanitizeCustomChineseText(customTextInput.value);
                if (cleaned.length < 20) {
                    showToast("英文數字與特殊符號是不被允許的 / 最少需達到20個中文字");
                    return;
                }
                currentRoomRef.child("text").set(cleaned).then(() => {
                    customTextPanel.classList.add("is_hidden");
                    customTextInput.value = "";
                    showToast(`已套用自訂題目（${cleaned.length} 字）！`);
                }).catch((err) => handleFirebaseError(err, "套用自訂題目"));
            });
        }
    }

    btnToggleReady.addEventListener("click", () => {
        if (!currentRoomRef || !currentRoomData) return;
        const me = currentRoomData.players && currentRoomData.players[myPlayerId];
        const nextReady = !(me && me.ready);
        currentRoomRef.child(`players/${myPlayerId}/ready`).set(nextReady);
    });

    btnHostStartNow.addEventListener("click", () => {
        triggerCountdownByHost();
    });

    btnLeaveWaiting.addEventListener("click", () => {
        leaveRoom(true);
    });

    // ---------- 9. 對戰區準備、倒數與打字引擎 ----------
    function renderPassageIntoArena(newPassageText) {
        targetText = newPassageText || "";
        arenaTextDisplay.innerHTML = "";
        charSpans = [];

        const frag = document.createDocumentFragment();
        for (let i = 0; i < targetText.length; i++) {
            const span = document.createElement("span");
            span.className = "b_char" + (i === 0 ? " is_current" : "");
            span.textContent = targetText[i];
            charSpans.push(span);
            frag.appendChild(span);
        }
        arenaTextDisplay.appendChild(frag);
        arenaTextStage.scrollTop = 0;
    }

    function setupArenaForNewMatch(room) {
        arenaSetupForRoomText = room.text || "";
        enduranceRoundIdx = 0;
        enduranceBaseCorrect = 0;
        enduranceBaseTyped = 0;
        renderPassageIntoArena(room.text || "");

        arenaInput.value = "";
        arenaInput.disabled = true;
        prevTypedLen = 0;
        lastValidInputValue = "";
        isComposing = false;
        matchTimeLimitSec = getRoomTimeLimitSec(room);
        lastEndTickSec = null;
        arenaTimer.textContent = formatTimer(matchTimeLimitSec);
        arenaTimer.classList.remove("is_warn");
        arenaCharProgress.textContent = `0 / ${targetText.length}`;
        arenaMeWpm.textContent = "0";
        arenaMeAcc.textContent = "100%";
        lastCountdownNum = null;
        hasRecordedThisMatch = false;
        hasRecordedBattleHistoryThisMatch = false;
        hasAwardedBattleXpThisMatch = false;
        winRecordedForCurrentRound = false;
        botPostMatchScheduled = false;
    }

    function startCountdownLoop(startAt) {
        if (countdownTimerId) return;
        countdownOverlay.classList.remove("is_hidden");

        const tick = () => {
            const remainingMs = (startAt || 0) - getServerNow();
            if (remainingMs <= 0) {
                clearInterval(countdownTimerId);
                countdownTimerId = null;
                countdownOverlay.classList.add("is_hidden");
                beginMatchTyping(currentRoomData);
                if (myRole === "host" && currentRoomRef) {
                    currentRoomRef.child("status").set("playing").catch(() => {});
                }
                return;
            }
            const sec = Math.min(3, Math.max(1, Math.ceil(remainingMs / 1000)));
            if (sec !== lastCountdownNum) {
                lastCountdownNum = sec;
                countdownNumber.textContent = String(sec);
                countdownNumber.style.animation = "none";
                void countdownNumber.offsetWidth;
                countdownNumber.style.animation = "popScale 0.45s ease";
                if (typeof Play_Tick_Sound === "function") {
                    Play_Tick_Sound();
                }
            }
        };

        tick();
        countdownTimerId = setInterval(tick, 80);
    }

    function beginMatchTyping(room) {
        if (matchStarted) return;
        matchStarted = true;
        if (typeof TCTC_Integrity !== "undefined") {
            TCTC_Integrity.markAttemptStart();
        }
        matchFinished = false;
        matchStartLocalMs = Date.now();
        matchTimeLimitSec = getRoomTimeLimitSec(room);
        const startAnchorServer = (room && room.startAt) ? room.startAt : getServerNow();
        matchDeadlineServerMs = startAnchorServer + matchTimeLimitSec * 1000;
        lastEndTickSec = null;

        countdownOverlay.classList.add("is_hidden");
        arenaInput.disabled = false;
        arenaInput.focus();

        if (ghostMode === "create") {
            ghostRecordedSamples = [];
            clearInterval(ghostSampleTimerId);
            ghostSampleTimerId = setInterval(() => {
                if (matchFinished) return;
                ghostRecordedSamples.push(Number(latestStatsPayload.correctChars) || 0);
            }, 500);
        } else if (ghostMode === "race" && activeGhostRecord) {
            startGhostReplayLoop();
        } else if (isLocalBotMatch) {
            startBotTypingSimulation();
        }

        clearInterval(elapsedTimerId);
        elapsedTimerId = setInterval(() => {
            if (matchFinished) return;
            const remainingMs = matchDeadlineServerMs - getServerNow();
            const remainingSec = Math.max(0, Math.ceil(remainingMs / 1000));
            arenaTimer.textContent = formatTimer(remainingSec);
            arenaTimer.classList.toggle("is_warn", remainingSec <= 10);

            if (remainingSec >= 1 && remainingSec <= 3 && remainingSec !== lastEndTickSec) {
                lastEndTickSec = remainingSec;
                if (typeof Play_Tick_Sound === "function") {
                    Play_Tick_Sound();
                }
            }

            if (remainingMs <= 0) {
                handleMatchTimeUp();
                return;
            }

            updateTypingMetrics(false);
        }, 200);
    }

    // 精簡版多人進度條（縮小置於輸入框下方）
    function renderCompactRaceBoard(allPlayers) {
        const sorted = allPlayers.slice().sort((a, b) => {
            if (a.isOnline !== b.isOnline) return a.isOnline ? -1 : 1;
            if ((b.progress || 0) !== (a.progress || 0)) return (b.progress || 0) - (a.progress || 0);
            if ((b.correctChars || 0) !== (a.correctChars || 0)) return (b.correctChars || 0) - (a.correctChars || 0);
            return (b.wpm || 0) - (a.wpm || 0);
        });

        let html = "";
        sorted.forEach((p, idx) => {
            const isMe = p.id === myPlayerId;
            const pct = isMe && latestStatsPayload ? latestStatsPayload.progress : (p.progress || 0);
            const wpm = isMe && latestStatsPayload ? latestStatsPayload.wpm : (p.wpm || 0);
            const isLeader = idx === 0 && pct > 0 && p.isOnline;
            const rankText = `NO.${idx + 1}`;
            const label = escapeHtml(p.name || "玩家") + (isMe ? " (你)" : "") + (!p.isOnline ? " · 離線" : "");

            html += `
                <div class="race_row ${isMe ? "is_me" : ""} ${isLeader ? "is_leader" : ""} ${!p.isOnline ? "is_offline" : ""}" data-pid="${escapeHtml(p.id)}">
                    <span class="race_rank_num">${rankText}</span>
                    <span class="race_row_name">${label}</span>
                    <div class="race_track_slim">
                        <div class="race_fill_slim" style="width: ${pct}%"></div>
                    </div>
                    <span class="race_row_meta">${pct}% · ${wpm}字/分</span>
                </div>
            `;
        });
        raceBoard.innerHTML = html;
    }

    // ===== 全方位反作弊（禁止反白、複製、拖曳拉字進輸入框、貼上、異常批次灌字） =====
    ["copy", "cut", "dragstart", "selectstart", "contextmenu"].forEach((evt) => {
        arenaTextStage.addEventListener(evt, (e) => {
            e.preventDefault();
        });
    });

    arenaInput.addEventListener("paste", (e) => {
        e.preventDefault();
        showToast("對戰中禁止貼上文字喔！");
    });

    arenaInput.addEventListener("dragover", (e) => {
        e.preventDefault();
    });

    arenaInput.addEventListener("drop", (e) => {
        e.preventDefault();
        showToast("對戰中禁止拖曳文字進輸入框喔！");
    });

    arenaInput.addEventListener("beforeinput", (e) => {
        const blockedTypes = ["insertFromPaste", "insertFromDrop", "insertFromYank"];
        if (e.inputType && blockedTypes.includes(e.inputType)) {
            e.preventDefault();
            showToast("對戰中禁止貼上或拖曳輸入喔！");
        }
    });

    arenaInput.addEventListener("compositionstart", () => {
        isComposing = true;
    });

    arenaInput.addEventListener("compositionend", () => {
        isComposing = false;
        updateTypingMetrics(true);
    });

    const BATTLE_NON_TYPING_KEYS = new Set([
        "Tab", "ShiftLeft", "ShiftRight", "ControlLeft", "ControlRight",
        "AltLeft", "AltRight", "CapsLock", "Escape", "MetaLeft", "MetaRight",
        "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight",
        "Home", "End", "PageUp", "PageDown", "Delete", "Insert",
        "ContextMenu", "NumLock", "ScrollLock", "Pause", "PrintScreen"
    ]);

    arenaInput.addEventListener("keydown", (e) => {
        if (!matchStarted || matchFinished) return;
        if (e.ctrlKey || e.metaKey || e.altKey) return;
        if (e.code === "Space") {
            if (typeof Play_Space_Sound === "function") Play_Space_Sound();
            return;
        }
        if (e.code === "Enter" || e.code === "NumpadEnter" || e.code === "Backspace") {
            if (typeof Play_Enter_Sound === "function") Play_Enter_Sound();
            return;
        }
        if (BATTLE_NON_TYPING_KEYS.has(e.code) || /^F([1-9]|1[0-9]|2[0-4])$/.test(e.code)) return;
        if (typeof Play_Correct_Sound === "function") Play_Correct_Sound();
    });

    arenaInput.addEventListener("input", () => {
        // 僅在桌機攔截非組字狀態下的異常大量灌字（外掛/腳本），手機端不攔截以避免誤殺正常注音整段輸入
        if (!IS_MOBILE_DEVICE && !isComposing && arenaInput.value.length - lastValidInputValue.length >= 12) {
            arenaInput.value = lastValidInputValue;
            showToast("偵測到異常批次輸入，已攔截！");
            return;
        }
        updateTypingMetrics(!isComposing);
    });

    function alignTypedToTarget(typed, target) {
        let t = 0;
        let g = 0;
        const status = new Array(target.length).fill("pending");
        let extraCount = 0;
        const LOOKAHEAD = 2;

        function matchesAt(str, idx, needle) {
            if (needle.length === 0 || idx < 0 || idx + needle.length > str.length) return false;
            for (let k = 0; k < needle.length; k++) {
                if (str[idx + k] !== needle[k]) return false;
            }
            return true;
        }

        while (t < typed.length && g < target.length) {
            if (typed[t] === target[g]) {
                status[g] = "correct";
                t++;
                g++;
                continue;
            }

            let skipped = false;
            for (let skip = 1; skip <= 2; skip++) {
                const win = Math.min(LOOKAHEAD, typed.length - t, target.length - g - skip);
                if (win > 0 && matchesAt(typed, t, target.slice(g + skip, g + skip + win))) {
                    for (let s = 0; s < skip; s++) status[g + s] = "missed";
                    g += skip;
                    skipped = true;
                    break;
                }
            }
            if (skipped) continue;

            let extraded = false;
            for (let ex = 1; ex <= 2; ex++) {
                const win = Math.min(LOOKAHEAD, typed.length - t - ex, target.length - g);
                if (win > 0 && matchesAt(typed, t + ex, target.slice(g, g + win))) {
                    extraCount += ex;
                    t += ex;
                    extraded = true;
                    break;
                }
            }
            if (extraded) continue;

            status[g] = "wrong";
            t++;
            g++;
        }

        if (g < target.length) status[g] = "current";
        return { status, targetPointer: g, extraCount };
    }

    function updateTypingMetrics(shouldPlaySoundAndCheckFinish) {
        if (!matchStarted || matchFinished) return;

        const typed = arenaInput.value;
        let correctCount = 0;
        const targetLen = targetText.length;
        const alignment = alignTypedToTarget(typed, targetText);

        for (let i = 0; i < targetLen; i++) {
            const span = charSpans[i];
            const st = alignment.status[i];
            let nextCls = "b_char";
            if (st === "correct") {
                nextCls = "b_char is_correct";
                correctCount++;
            } else if (st === "wrong" || st === "missed") {
                nextCls = "b_char is_wrong";
            } else if (st === "current") {
                nextCls = "b_char is_current";
            }
            if (ghostMode === "race" && i === lastGhostCursorIdx) {
                nextCls += " is_ghost_cursor";
            }
            if (span.className !== nextCls) {
                span.className = nextCls;
            }
        }

        const activeSpan = charSpans[Math.min(alignment.targetPointer, targetLen - 1)];
        if (activeSpan && arenaTextStage) {
            const stageRect = arenaTextStage.getBoundingClientRect();
            const spanRect = activeSpan.getBoundingClientRect();
            const topInStage = spanRect.top - stageRect.top + arenaTextStage.scrollTop;
            const bottomInStage = spanRect.bottom - stageRect.top + arenaTextStage.scrollTop;
            const visibleH = arenaTextStage.clientHeight;
            const marginBottom = Math.min(56, Math.max(24, visibleH * 0.32));
            const marginTop = Math.min(36, Math.max(12, visibleH * 0.22));
            if (bottomInStage > arenaTextStage.scrollTop + visibleH - marginBottom || topInStage < arenaTextStage.scrollTop + marginTop) {
                arenaTextStage.scrollTop = Math.max(0, topInStage - marginTop);
            }
        }

        if (shouldPlaySoundAndCheckFinish && typed.length > prevTypedLen) {
            const checkIdx = Math.max(0, alignment.targetPointer - 1);
            if (checkIdx < targetLen && (alignment.status[checkIdx] === "wrong" || alignment.status[checkIdx] === "missed")) {
                if (typeof Play_Wrong_Sound === "function") {
                    Play_Wrong_Sound();
                }
            }
        }
        if (shouldPlaySoundAndCheckFinish) {
            prevTypedLen = typed.length;
            lastValidInputValue = typed;
        }

        const isEndurance = isRoomEnduranceMode(currentRoomData);
        const totalCorrect = enduranceBaseCorrect + correctCount;
        const totalTyped = enduranceBaseTyped + typed.length;
        const totalDenom = enduranceBaseTyped + Math.max(typed.length, alignment.targetPointer);

        const elapsedMs = Math.max(1000, Date.now() - matchStartLocalMs);
        const elapsedMin = elapsedMs / 60000;
        const wpm = Math.min(299, Math.round(totalCorrect / elapsedMin));
        const acc = totalDenom === 0 ? 100 : Math.min(100, Math.round((totalCorrect / totalDenom) * 100));
        const progress = targetLen === 0 ? 0 : Math.min(100, Math.round((correctCount / targetLen) * 100));

        arenaCharProgress.textContent = isEndurance
            ? `第 ${enduranceRoundIdx + 1} 篇 · 累積 ${totalCorrect} 字`
            : `${correctCount} / ${targetLen}`;
        arenaMeWpm.textContent = String(wpm);
        arenaMeAcc.textContent = `${acc}%`;

        latestStatsPayload = {
            progress: progress,
            correctChars: Math.min(1000, totalCorrect),
            typedChars: Math.min(5000, totalTyped),
            wpm: wpm,
            acc: acc
        };

        // 即時更新自己那條進度條（不用等 Firebase 回傳）
        const myRow = raceBoard.querySelector(`.race_row[data-pid="${myPlayerId}"]`);
        if (myRow) {
            const fill = myRow.querySelector(".race_fill_slim");
            const meta = myRow.querySelector(".race_row_meta");
            if (fill) fill.style.width = `${progress}%`;
            if (meta) meta.textContent = isEndurance ? `${totalCorrect}字 · ${wpm}字/分` : `${progress}% · ${wpm}字/分`;
        }

        if (ghostMode === "race" && activeGhostRecord) {
            updateGhostRaceVisuals(correctCount, ghostCurrentChars);
        }

        if (shouldPlaySoundAndCheckFinish && (alignment.targetPointer >= targetLen || typed.length >= targetLen)) {
            if (correctCount === targetLen) {
                if (isEndurance && currentRoomData) {
                    enduranceBaseCorrect += correctCount;
                    enduranceBaseTyped += typed.length;
                    enduranceRoundIdx++;
                    const nextText = isRoomCustomText(currentRoomData)
                        ? (currentRoomData.text || targetText)
                        : pickDeterministicPassage(currentRoomData.difficulty || "easy", currentRoomData.type || "article", `${currentRoomData.code}_${enduranceRoundIdx}`);
                    renderPassageIntoArena(nextText);
                    arenaInput.value = "";
                    prevTypedLen = 0;
                    lastValidInputValue = "";
                    showToast(`完成！已切換至第 ${enduranceRoundIdx + 1} 篇`);
                    scheduleProgressSync();
                    return;
                }
                completeMatchAsFinisher(elapsedMs);
                return;
            } else {
                showToast("已打到最後一字，請補齊或修正紅色錯字即可衝線！");
            }
        }

        scheduleProgressSync();
    }

    function scheduleProgressSync() {
        if ((!currentRoomRef && !isLocalBotMatch) || !latestStatsPayload) return;
        const now = Date.now();
        const elapsed = now - lastSyncMs;
        if (elapsed >= 550) {
            flushProgressSync();
        } else if (!pendingSyncTimer) {
            pendingSyncTimer = setTimeout(() => {
                pendingSyncTimer = null;
                flushProgressSync();
            }, 550 - elapsed);
        }
    }

    function flushProgressSync() {
        if (!latestStatsPayload) return;
        lastSyncMs = Date.now();
        if (isLocalBotMatch && currentRoomData && currentRoomData.players && currentRoomData.players[myPlayerId]) {
            Object.assign(currentRoomData.players[myPlayerId], latestStatsPayload);
            if (!ghostMode) {
                renderCompactRaceBoard(getAllPlayers(currentRoomData));
            }
            return;
        }
        if (!currentRoomRef) return;
        currentRoomRef.child(`players/${myPlayerId}`).update(latestStatsPayload).catch(() => {});
    }

    function completeMatchAsFinisher(finishTimeMs) {
        if (matchFinished || (!currentRoomRef && !isLocalBotMatch)) return;
        matchFinished = true;
        clearInterval(elapsedTimerId);
        clearTimeout(pendingSyncTimer);
        clearTimeout(botBurstTimer);
        arenaInput.disabled = true;

        if (typeof Play_Complete_Sound === "function") {
            Play_Complete_Sound();
        }

        const voiceCheated = typeof TCTC_Integrity !== "undefined"
            && TCTC_Integrity.isVoiceOrNonKeyboardSuspect(latestStatsPayload && latestStatsPayload.correctChars);

        const finalPayload = Object.assign({}, latestStatsPayload, {
            progress: voiceCheated ? 0 : 100,
            finished: !voiceCheated,
            finishTimeMs: finishTimeMs
        });
        if (voiceCheated) {
            finalPayload.disqualified = true;
        }

        const pickOpponentWinnerId = () => {
            if (isLocalBotMatch && localBotId) return localBotId;
            const players = (currentRoomData && currentRoomData.players) || {};
            const oppId = Object.keys(players).find((pid) => pid !== myPlayerId);
            return oppId || "DRAW";
        };

        if (!voiceCheated && finalPayload.wpm > 0) {
            recordBattleMatchWpm(finalPayload.wpm, finalPayload.typedChars);
        }

        if (isLocalBotMatch && currentRoomData) {
            Object.assign(currentRoomData.players[myPlayerId], finalPayload);
            if (!currentRoomData.winnerId) {
                currentRoomData.winnerId = voiceCheated ? pickOpponentWinnerId() : myPlayerId;
            }
            currentRoomData.status = "finished";
            handleRoomSnapshot(currentRoomData);
            return;
        }

        const declaredWinnerId = voiceCheated ? pickOpponentWinnerId() : myPlayerId;
        const updateMyPlayer = () => currentRoomRef.child(`players/${myPlayerId}`).update(finalPayload).catch((err) => {
            if (!voiceCheated) throw err;
            const fallbackPayload = Object.assign({}, finalPayload);
            delete fallbackPayload.disqualified;
            return currentRoomRef.child(`players/${myPlayerId}`).update(fallbackPayload);
        });

        updateMyPlayer().then(() => {
            return currentRoomRef.child("winnerId").transaction((current) => {
                return current || declaredWinnerId;
            });
        }).then(() => {
            return currentRoomRef.child("status").set("finished");
        }).catch((err) => {
            handleFirebaseError(err, "提交完賽成績");
        });
    }

    function claimVictoryByDisconnect() {
        if (matchFinished || !currentRoomRef) return;
        matchFinished = true;
        clearInterval(countdownTimerId);
        clearInterval(elapsedTimerId);
        clearTimeout(pendingSyncTimer);
        clearTimeout(timeUpSettleTimer);
        countdownTimerId = null;
        countdownOverlay.classList.add("is_hidden");
        arenaInput.disabled = true;

        if (typeof Play_Complete_Sound === "function") {
            Play_Complete_Sound();
        }
        showToast("對手已中斷連線，直接判定你獲勝！");

        const flushPromise = latestStatsPayload
            ? currentRoomRef.child(`players/${myPlayerId}`).update(latestStatsPayload).catch(() => {})
            : Promise.resolve();

        flushPromise.then(() => {
            return currentRoomRef.child("winnerId").transaction((current) => {
                return current || myPlayerId;
            });
        }).then(() => {
            return currentRoomRef.child("status").set("finished");
        }).catch((err) => {
            handleFirebaseError(err, "判定對手離線獲勝");
        });
    }

    function handleMatchTimeUp() {
        if (matchFinished || (!currentRoomRef && !isLocalBotMatch)) return;
        matchFinished = true;
        clearInterval(elapsedTimerId);
        clearTimeout(pendingSyncTimer);
        clearTimeout(botBurstTimer);
        arenaInput.disabled = true;
        arenaTimer.textContent = "00:00";

        const finalStats = latestStatsPayload || {
            progress: 0,
            correctChars: 0,
            typedChars: 0,
            wpm: 0,
            acc: 100
        };

        if (finalStats.wpm > 0) {
            recordBattleMatchWpm(finalStats.wpm, finalStats.typedChars);
        }

        if (isLocalBotMatch && currentRoomData) {
            Object.assign(currentRoomData.players[myPlayerId], finalStats);
            if (ghostMode === "create") {
                currentRoomData.winnerId = myPlayerId;
                currentRoomData.status = "finished";
                handleRoomSnapshot(currentRoomData);
                return;
            }
            const bot = currentRoomData.players[localBotId];
            const myC = finalStats.correctChars || 0;
            const botC = (bot && bot.correctChars) || 0;
            if (myC > botC) {
                currentRoomData.winnerId = myPlayerId;
            } else if (botC > myC) {
                currentRoomData.winnerId = localBotId;
            } else if ((finalStats.wpm || 0) > ((bot && bot.wpm) || 0)) {
                currentRoomData.winnerId = myPlayerId;
            } else if (((bot && bot.wpm) || 0) > (finalStats.wpm || 0)) {
                currentRoomData.winnerId = localBotId;
            } else {
                currentRoomData.winnerId = "DRAW";
            }
            currentRoomData.status = "finished";
            handleRoomSnapshot(currentRoomData);
            return;
        }

        currentRoomRef.child(`players/${myPlayerId}`).update(finalStats).catch(() => {});

        timeUpSettleTimer = setTimeout(() => {
            if (!currentRoomRef || !currentRoomData) return;
            if (currentRoomData.status === "finished" && currentRoomData.winnerId) return;

            const online = getOnlinePlayers(currentRoomData).map((p) => {
                if (p.id === myPlayerId) {
                    return Object.assign({}, p, finalStats);
                }
                return p;
            });

            if (online.length === 0) return;

            online.sort((a, b) => {
                if ((b.correctChars || 0) !== (a.correctChars || 0)) return (b.correctChars || 0) - (a.correctChars || 0);
                if ((b.wpm || 0) !== (a.wpm || 0)) return (b.wpm || 0) - (a.wpm || 0);
                return (b.acc || 0) - (a.acc || 0);
            });

            let computedWinner = online[0].id;
            if (
                online.length >= 2 &&
                (online[0].correctChars || 0) === (online[1].correctChars || 0) &&
                (online[0].wpm || 0) === (online[1].wpm || 0) &&
                (online[0].acc || 0) === (online[1].acc || 0)
            ) {
                computedWinner = "DRAW";
            }

            currentRoomRef.child("winnerId").transaction((current) => {
                return current || computedWinner;
            }).then(() => {
                return currentRoomRef.child("status").set("finished");
            }).catch(() => {});
        }, 450);
    }

    function finishLocalMatch(room) {
        if (matchFinished) return;
        matchFinished = true;
        clearInterval(countdownTimerId);
        clearInterval(elapsedTimerId);
        clearTimeout(pendingSyncTimer);
        clearTimeout(timeUpSettleTimer);
        countdownTimerId = null;
        countdownOverlay.classList.add("is_hidden");
        arenaInput.disabled = true;

        if (latestStatsPayload && latestStatsPayload.wpm > 0) {
            recordBattleMatchWpm(latestStatsPayload.wpm, latestStatsPayload.typedChars);
        }

        if (currentRoomRef && latestStatsPayload) {
            const elapsedMs = matchStartLocalMs ? (Date.now() - matchStartLocalMs) : null;
            currentRoomRef.child(`players/${myPlayerId}`).update(
                Object.assign({}, latestStatsPayload, { finishTimeMs: elapsedMs })
            ).catch(() => {});
        }
    }

    btnQuitArena.addEventListener("click", () => {
        stopGhostTimers();
        if (ghostRaceBanner) ghostRaceBanner.classList.add("is_hidden");
        ghostMode = null;
        activeGhostRecord = null;
        if (!isLocalBotMatch && currentRoomRef && currentRoomData && myRole === "host") {
            if (confirm("要結束本局並讓房間回到準備階段嗎？（不會解散房間）")) {
                resetRoomForRematch(currentRoomData);
            }
            return;
        }
        if (confirm("確定要中途退出這場對戰嗎？")) {
            leaveRoom(true);
        }
    });

    // ---------- 10. 多人結算排行榜與再來一局 ----------
    function renderResultScreen(room, allPlayers, onlinePlayers, me) {
        const iWon = room.winnerId === myPlayerId;
        const isDraw = !room.winnerId || room.winnerId === "DRAW";
        const otherOnlineCount = onlinePlayers.filter((p) => p.id !== myPlayerId).length;
        const anyoneFinished = allPlayers.some((p) => p.finished);
        const cheater = allPlayers.find((p) => p.disqualified === true);
        const iAmCheater = !!(cheater && cheater.id === myPlayerId);
        const oppCheated = !!(cheater && cheater.id !== myPlayerId);

        // 依名次排序所有玩家（作弊判負者一律排最後）
        const ranked = allPlayers.slice().sort((a, b) => {
            if (Boolean(a.disqualified) !== Boolean(b.disqualified)) return a.disqualified ? 1 : -1;
            if (a.id === room.winnerId) return -1;
            if (b.id === room.winnerId) return 1;
            if (a.finished !== b.finished) return a.finished ? -1 : 1;
            if (a.finished && b.finished) {
                return (a.finishTimeMs || 9999999) - (b.finishTimeMs || 9999999);
            }
            if ((b.correctChars || 0) !== (a.correctChars || 0)) return (b.correctChars || 0) - (a.correctChars || 0);
            if ((b.wpm || 0) !== (a.wpm || 0)) return (b.wpm || 0) - (a.wpm || 0);
            return (b.acc || 0) - (a.acc || 0);
        });

        const myRankIdx = ranked.findIndex((p) => p.id === myPlayerId);
        const myRank = myRankIdx >= 0 ? myRankIdx + 1 : ranked.length;

        if (!iAmCheater && !hasRecordedBattleHistoryThisMatch && me && (Number(me.typedChars) || 0) >= 5 && (Number(me.wpm) || 0) > 0) {
            hasRecordedBattleHistoryThisMatch = true;
            appendBattleHistory({
                wpm: Math.min(299, Math.round(Number(me.wpm) || 0)),
                acc: me.acc !== undefined ? Math.round(Number(me.acc)) : 100,
                win: Boolean(iWon),
                diff: room.difficulty || "easy",
                date: Date.now()
            });
        }

        if (!iAmCheater && !hasAwardedBattleXpThisMatch && me) {
            const myCorrect = Number(me.correctChars) || 0;
            const battleXp = (typeof XP_Calculate_Battle_XP === "function")
                ? XP_Calculate_Battle_XP(myCorrect, Boolean(iWon), Boolean(localBotId))
                : 0;
            if (battleXp > 0) {
                hasAwardedBattleXpThisMatch = true;
                if (typeof Sync_Chars_Typed === "function") Sync_Chars_Typed(myCorrect);
                if (typeof Sync_XP === "function") {
                    Sync_XP(battleXp, {
                        action: "battle_complete",
                        correctChars: myCorrect,
                        didWin: Boolean(iWon),
                        isBotMatch: Boolean(localBotId)
                    });
                }
                if (iWon && (Number(me.acc) || 0) >= 100 && myCorrect >= 10 && typeof ACHV_Record_Secret_Unlock === "function") {
                    ACHV_Record_Secret_Unlock("secret_battle_flawless");
                }
            }
        }

        if (resultTrophyIcon) {
            resultTrophyIcon.classList.toggle("is_hidden", !iWon);
        }

        if (ghostMode === "create") {
            resultSubLabel.textContent = "幽靈挑戰";
            resultHeadline.textContent = "幽靈紀錄完成！";
            resultSubtext.textContent = "在下方留一句嗆聲，產生專屬連結傳給朋友挑戰吧！";
        } else if (iAmCheater) {
            resultSubLabel.textContent = "判定落敗";
            resultHeadline.textContent = "偵測到偷作弊，已判對手獲勝";
            resultSubtext.textContent = "系統偵測到你使用語音／非鍵盤輸入（按鍵次數異常過低），本局判定落敗且不計入紀錄與 XP。";
        } else if (oppCheated && iWon) {
            resultSubLabel.textContent = "對手作弊 · 你獲勝";
            resultHeadline.textContent = "對方偷作弊，判定由你獲勝！";
            resultSubtext.textContent = `對手「${cheater.name || "對手"}」被偵測到使用語音／非鍵盤輸入作弊，系統已直接把勝利判給你。`;
        } else if (iWon && otherOnlineCount === 0 && !anyoneFinished) {
            resultSubLabel.textContent = "對戰勝利";
            resultHeadline.textContent = "對手離線，你直接獲勝";
            resultSubtext.textContent = "對手已中斷連線或中途退出，系統判定你取得本局勝利。";
        } else if (iWon && anyoneFinished) {
            resultSubLabel.textContent = "第 1 名";
            resultHeadline.textContent = "率先衝線，拿下冠軍";
            resultSubtext.textContent = "手指速度無人能敵，表現精彩！";
        } else if (iWon) {
            resultSubLabel.textContent = "時間到 · 第 1 名";
            resultHeadline.textContent = "以領先進度奪冠";
            resultSubtext.textContent = "在限時內穩住節奏，成功擊敗對手！";
        } else if (isDraw) {
            resultSubLabel.textContent = "時間到";
            resultHeadline.textContent = "雙方平手";
            resultSubtext.textContent = "勢均力敵的一場對決，再來一局分高下！";
        } else if (anyoneFinished) {
            resultSubLabel.textContent = `第 ${myRank} 名`;
            resultHeadline.textContent = "對手率先完賽";
            resultSubtext.textContent = "就差一點點，按「再來一局」立刻復仇！";
        } else {
            resultSubLabel.textContent = `時間到 · 第 ${myRank} 名`;
            resultHeadline.textContent = "對手進度領先";
            resultSubtext.textContent = "調整節奏，下一局一定能反超！";
        }

        const isEnduranceRoom = isRoomEnduranceMode(room);
        let html = "";
        ranked.forEach((p, idx) => {
            const isMe = p.id === myPlayerId;
            const rankBadge = `NO.${idx + 1}`;
            const timeOrPct = isEnduranceRoom
                ? `${p.correctChars || 0} 字`
                : ((p.finished && p.finishTimeMs)
                    ? `${(p.finishTimeMs / 1000).toFixed(1)}s`
                    : `${p.progress || 0}%`);
            const thirdMetricLabel = isEnduranceRoom ? "總正確字數" : (p.finished ? "完賽耗時" : "完成進度");

            html += `
                <div class="result_rank_row ${isMe ? "is_me" : ""} ${idx === 0 && !isDraw ? "is_first" : ""}">
                    <div class="result_rank_badge">${rankBadge}</div>
                    <div class="result_row_player">
                        <span>${escapeHtml(p.name || "玩家")}</span>
                        ${isMe ? '<span class="result_me_pill">你</span>' : ""}
                        ${!p.isOnline ? '<span class="result_dc_pill">離線</span>' : ""}
                        ${p.disqualified ? '<span class="result_dc_pill">作弊判負</span>' : ""}
                    </div>
                    <div class="result_metric_cell">
                        <span class="result_metric_val">${p.wpm || 0}</span>
                        <span class="result_metric_lbl">字 / 分</span>
                    </div>
                    <div class="result_metric_cell">
                        <span class="result_metric_val">${p.acc !== undefined ? p.acc : 100}%</span>
                        <span class="result_metric_lbl">正確率</span>
                    </div>
                    <div class="result_metric_cell">
                        <span class="result_metric_val">${timeOrPct}</span>
                        <span class="result_metric_lbl">${thirdMetricLabel}</span>
                    </div>
                </div>
            `;
        });
        resultRankList.innerHTML = html;

        const myRematch = !!(me && me.rematch);
        const readyRematchCount = onlinePlayers.filter((p) => p.rematch).length;

        if (btnBackToWaiting) {
            btnBackToWaiting.classList.toggle("is_hidden", isLocalBotMatch || !currentRoomRef);
        }

        // 準備成績分享卡資料（含 1v1 VS 對決數據 ＋ 永久有效戰績挑戰連結）
        const myTimeDisplay = (me && me.finished && me.finishTimeMs)
            ? `${(me.finishTimeMs / 1000).toFixed(1)} 秒`
            : `${(me && me.progress) || 0}%`;
        const myWpm = (me && me.wpm) || 0;
        const myAcc = (me && me.acc !== undefined) ? me.acc : 100;
        const myName = (me && me.name) || cachedPlayerDisplayName || "玩家";
        const oppObj = ranked.find((p) => p.id !== myPlayerId) || null;
        const shareSnapshot = {
            n: String(myName).slice(0, 16),
            w: myWpm,
            a: myAcc,
            r: myRank,
            t: ranked.length,
            d: room.difficulty || "easy",
            o: oppObj ? String(oppObj.name || "").slice(0, 16) : "",
            ow: oppObj ? (Number(oppObj.wpm) || 0) : 0,
            txt: String(room.text || "").slice(0, 220)
        };
        let shareUrl = "";
        try {
            const jsonStr = JSON.stringify(shareSnapshot);
            const utf8Bytes = new TextEncoder().encode(jsonStr);
            let bin = "";
            utf8Bytes.forEach((b) => { bin += String.fromCharCode(b); });
            const b64url = btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
            const urlObj = new URL(location.href);
            urlObj.search = "";
            urlObj.hash = "";
            urlObj.searchParams.set("res", b64url);
            shareUrl = urlObj.toString();
        } catch (e) {}

        const shareText = shareUrl
            ? `我在 TCTC 打出 ${myWpm} 字/分（正確率 ${myAcc}%），敢不敢打同一篇文章贏過我？\n${shareUrl}`
            : `我在 TCTC 多人對戰打出 ${myWpm} 字/分（正確率 ${myAcc}%，第 ${myRank} 名）！`;

        lastShareCardPayload = {
            wpm: myWpm,
            acc: myAcc,
            player_name: myName,
            label: isDraw ? "多人對戰 · 平手" : `多人對戰 · 第 ${myRank} 名`,
            sub_label: `${ranked.length <= 2 ? "1v1 即時對戰" : `${ranked.length} 人對戰`} · ${DIFF_LABELS[room.difficulty] || "初級"}`,
            battle: {
                myRank: myRank,
                totalPlayers: ranked.length,
                isDraw: isDraw,
                players: ranked.slice(0, 3).map((p) => ({
                    name: p.name || "玩家",
                    wpm: Number(p.wpm) || 0,
                    acc: p.acc !== undefined ? p.acc : 100,
                    isMe: p.id === myPlayerId
                }))
            },
            details: [
                { label: "本場名次", value: `第 ${myRank} / ${ranked.length} 名` },
                { label: me && me.finished ? "完賽耗時" : "完成進度", value: myTimeDisplay },
                { label: "正確字數", value: `${(me && me.correctChars) || 0} 字` }
            ],
            share_url: shareUrl,
            share_text: shareText
        };

        if (ghostMode === "create" || ghostMode === "race") {
            stopGhostTimers();
            if (ghostRaceBanner) ghostRaceBanner.classList.add("is_hidden");
            renderGhostResultPanel(room, me, iWon);

            // 幽靈模式結算：只保留「重打這題／再來一次」與「返回大廳」，隱藏與多人房間衝突或重複的按鈕
            if (btnBackToWaiting) btnBackToWaiting.classList.add("is_hidden");
            if (btnShareResult) btnShareResult.classList.add("is_hidden");
            if (btnCopyChallengeLink) btnCopyChallengeLink.classList.add("is_hidden");
            if (btnBackToLobby) {
                btnBackToLobby.classList.remove("is_hidden");
                btnBackToLobby.textContent = "返回大廳";
            }

            btnRematch.classList.remove("is_hidden");
            btnRematch.textContent = ghostMode === "create" ? "重打這題" : "再來一次";
            btnRematch.disabled = false;
            rematchHintText.textContent = "";
            return;
        }

        if (ghostResultPanel) ghostResultPanel.classList.add("is_hidden");
        if (btnShareResult) btnShareResult.classList.remove("is_hidden");
        if (btnCopyChallengeLink) btnCopyChallengeLink.classList.remove("is_hidden");
        if (btnBackToLobby) {
            btnBackToLobby.classList.remove("is_hidden");
            btnBackToLobby.textContent = "離開房間";
        }

        if (otherOnlineCount === 0) {
            btnRematch.textContent = "對方已離開";
            btnRematch.disabled = true;
            rematchHintText.textContent = "對方已離開房間，請返回對戰大廳重新開房。";
        } else {
            btnRematch.textContent = myRematch ? "已請求再戰..." : "再來一局";
            btnRematch.disabled = myRematch;

            if (myRematch) {
                rematchHintText.textContent = `已準備再戰（${readyRematchCount} / ${onlinePlayers.length} 人），等待其他在線玩家按下「再來一局」...`;
            } else if (readyRematchCount > 0) {
                rematchHintText.textContent = `已有 ${readyRematchCount} 位玩家請求再戰，快按「再來一局」！`;
            } else {
                rematchHintText.textContent = "";
            }
        }
    }

    function resetRoomForRematch(room) {
        if (!currentRoomRef) return;
        clearInterval(countdownTimerId);
        clearInterval(elapsedTimerId);
        clearTimeout(pendingSyncTimer);
        clearTimeout(timeUpSettleTimer);
        countdownTimerId = null;
        elapsedTimerId = null;
        pendingSyncTimer = null;
        timeUpSettleTimer = null;
        countdownOverlay.classList.add("is_hidden");
        matchStarted = false;
        matchFinished = false;

        const newText = pickPassage(room.difficulty, room.type);
        const updates = {
            status: "waiting",
            text: newText,
            startAt: null,
            winnerId: null
        };
        const playersObj = room.players || {};
        Object.keys(playersObj).forEach((pid) => {
            const p = playersObj[pid];
            if (p && p.online === false && pid !== room.hostId) {
                // 清理已離線的舊訪客
                updates[`players/${pid}`] = null;
            } else {
                updates[`players/${pid}/ready`] = false;
                updates[`players/${pid}/progress`] = 0;
                updates[`players/${pid}/correctChars`] = 0;
                updates[`players/${pid}/typedChars`] = 0;
                updates[`players/${pid}/wpm`] = 0;
                updates[`players/${pid}/acc`] = 100;
                updates[`players/${pid}/finished`] = false;
                updates[`players/${pid}/finishTimeMs`] = null;
                updates[`players/${pid}/rematch`] = false;
            }
        });
        targetText = "";
        arenaSetupForRoomText = "";
        charSpans = [];
        latestStatsPayload = null;
        winRecordedForCurrentRound = false;
        currentRoomRef.update(updates).catch((err) => handleFirebaseError(err, "重置房間"));
    }

    btnRematch.addEventListener("click", () => {
        if (ghostMode === "create") {
            startGhostCreateMatch(
                (currentRoomData && currentRoomData.difficulty) || selectedGhostDiff || "easy",
                (currentRoomData && currentRoomData.text) || ghostDraftText,
                (currentRoomData && currentRoomData.type) || selectedGhostType
            );
            return;
        }
        if (ghostMode === "race" && activeGhostRecord) {
            startGhostRaceMatch(activeGhostRecord);
            return;
        }
        if (isLocalBotMatch && currentRoomData) {
            const bot = currentRoomData.players && currentRoomData.players[localBotId];
            if (!bot || bot.online === false) return;

            currentRoomData.players[myPlayerId].rematch = true;
            handleRoomSnapshot(currentRoomData);

            // 若對手已經先按了再來一局，短暫停頓後立刻開下一局
            if (bot.rematch) {
                clearTimeout(botRematchTimer);
                botRematchTimer = setTimeout(() => {
                    if (!isLocalBotMatch || !currentRoomData) return;
                    restartLocalBotRematch();
                }, 350);
                return;
            }

            // 若對手原本決定要離開，稍等片刻後顯示離線；否則依自然延遲接受再戰
            clearTimeout(botRematchTimer);
            if (botPostMatchIntent === "leave") {
                botRematchTimer = setTimeout(() => {
                    if (!isLocalBotMatch || !currentRoomData) return;
                    const b = currentRoomData.players && currentRoomData.players[localBotId];
                    if (b) {
                        b.online = false;
                        handleRoomSnapshot(currentRoomData);
                    }
                }, 1200 + Math.random() * 1400);
            } else {
                const acceptDelayMs = 1100 + Math.random() * 1800;
                botRematchTimer = setTimeout(() => {
                    if (!isLocalBotMatch || !currentRoomData) return;
                    restartLocalBotRematch();
                }, acceptDelayMs);
            }
            return;
        }
        if (!currentRoomRef) return;
        currentRoomRef.child(`players/${myPlayerId}/rematch`).set(true);
    });

    if (btnBackToWaiting) {
        btnBackToWaiting.addEventListener("click", () => {
            if (!isLocalBotMatch && currentRoomRef && currentRoomData) {
                resetRoomForRematch(currentRoomData);
            }
        });
    }

    if (btnShareResult) {
        btnShareResult.addEventListener("click", () => {
            if (!lastShareCardPayload) return;
            if (typeof Open_Share_Card_Modal === "function") {
                Open_Share_Card_Modal(lastShareCardPayload);
            } else {
                showToast("成績卡模組尚未載入");
            }
        });
    }

    if (btnCopyChallengeLink) {
        btnCopyChallengeLink.addEventListener("click", () => {
            if (!lastShareCardPayload || !lastShareCardPayload.share_url) {
                showToast("暫時無法產生挑戰連結");
                return;
            }
            const copyText = lastShareCardPayload.share_text || lastShareCardPayload.share_url;
            copyTextSilently(copyText).then((ok) => {
                if (ok) {
                    const origText = btnCopyChallengeLink.textContent;
                    btnCopyChallengeLink.textContent = "已複製連結 ✓";
                    showToast("已複製挑戰連結與文案，直接貼給朋友吧！");
                    setTimeout(() => {
                        btnCopyChallengeLink.textContent = origText;
                    }, 2000);
                } else {
                    showToast("瀏覽器限制自動複製，請稍後再試");
                }
            });
        });
    }

    btnBackToLobby.addEventListener("click", () => {
        const wasGhost = Boolean(ghostMode);
        stopGhostTimers();
        if (ghostRaceBanner) ghostRaceBanner.classList.add("is_hidden");
        if (ghostResultPanel) ghostResultPanel.classList.add("is_hidden");
        ghostMode = null;
        activeGhostRecord = null;
        if (wasGhost) {
            isLocalBotMatch = false;
            localBotId = null;
            currentRoomData = null;
            showScreen(screenLobby);
            renderMyGhostChallengesList(false);
            return;
        }
        ghostMode = null;
        activeGhostRecord = null;
        leaveRoom(true);
    });

    // ---------- 11. 玩家對戰平均速度紀錄 ＋ 快速隨機匹配 1v1 ＋ 擬真對手引擎 ----------
    function getBattleHistory() {
        try {
            const raw = JSON.parse(localStorage.getItem(BATTLE_HISTORY_KEY));
            return Array.isArray(raw) ? raw : [];
        } catch (e) {
            return [];
        }
    }

    function appendBattleHistory(entry) {
        const list = getBattleHistory();
        list.push(entry);
        const trimmed = list.slice(-BATTLE_CHART_POINTS);
        try {
            localStorage.setItem(BATTLE_HISTORY_KEY, JSON.stringify(trimmed));
        } catch (e) {}
        renderBattleProgressChart();
    }

    function renderBattleProgressChart() {
        const chartEl = document.getElementById("battle_progress_chart");
        if (!chartEl) return;

        const history = getBattleHistory().slice(-BATTLE_CHART_POINTS);
        if (history.length < 2) {
            chartEl.innerHTML = `
                <div class="battle_chart_head">
                    <h3 class="battle_chart_title">對戰表現趨勢</h3>
                    <span class="battle_chart_summary">${history.length === 1 ? `已完成 1 場 · ${history[0].wpm} WPM` : "尚無足夠對戰紀錄"}</span>
                </div>
                <div class="battle_chart_empty">完成 2 場以上多人對戰後，這裡會自動繪製你的 WPM 趨勢與勝率變化</div>
                <p class="battle_chart_meta">&nbsp;</p>
            `;
            return;
        }

        const isAcc = battleChartMetric === "acc";
        const svgW = Math.max(260, Math.round((chartEl.clientWidth || 640) - 36));
        const svgH = 120;
        const padLeft = isAcc ? 42 : 36;
        const padRight = 14;
        const padTop = 12;
        const padBottom = 28;
        const plotBottom = svgH - padBottom;
        const plotH = plotBottom - padTop;
        const values = history.map((r) => Number(isAcc ? r.acc : r.wpm) || 0);
        const rawMax = Math.max.apply(null, values);
        const rawMin = Math.min.apply(null, values);
        let axisMin = rawMax === rawMin ? Math.max(0, rawMin - 5) : rawMin;
        let axisMax = rawMax === rawMin ? rawMax + 5 : rawMax;
        if (isAcc) {
            axisMin = Math.max(0, axisMin);
            axisMax = Math.min(100, axisMax);
            if (axisMax === axisMin) axisMin = Math.max(0, axisMax - 5);
        }
        const axisMid = Math.round((axisMin + axisMax) / 2);
        const range = Math.max(axisMax - axisMin, 1);
        const avgVal = Math.round(values.reduce((a, b) => a + b, 0) / values.length);
        const winCount = history.filter((r) => r.win).length;
        const winRate = Math.round((winCount / history.length) * 100);

        const formatDateLabel = (ts) => {
            if (!ts) return "—";
            const d = new Date(ts);
            if (Number.isNaN(d.getTime())) return "—";
            return `${d.getMonth() + 1}/${d.getDate()}`;
        };

        const formatFullDateTime = (ts) => {
            if (!ts) return "未知日期";
            const d = new Date(ts);
            if (Number.isNaN(d.getTime())) return "未知日期";
            const yyyy = d.getFullYear();
            const mm = String(d.getMonth() + 1).padStart(2, "0");
            const dd = String(d.getDate()).padStart(2, "0");
            const hh = String(d.getHours()).padStart(2, "0");
            const mi = String(d.getMinutes()).padStart(2, "0");
            return `${yyyy}/${mm}/${dd} ${hh}:${mi}`;
        };

        const coords = history.map((r, i) => {
            const val = Number(isAcc ? r.acc : r.wpm) || 0;
            const x = padLeft + (i / (history.length - 1)) * (svgW - padLeft - padRight);
            const y = plotBottom - ((val - axisMin) / range) * plotH;
            return { x, y, r, rawDate: r.date, dateLabel: formatDateLabel(r.date), fullDate: formatFullDateTime(r.date) };
        });

        const minGap = 62;
        const maxLabels = Math.max(2, Math.floor((svgW - padLeft - padRight) / minGap) + 1);
        const uniqueDates = new Set(coords.map((c) => c.dateLabel));
        const pickedIndices = [];
        if (uniqueDates.size <= 1) {
            pickedIndices.push(0);
            if (coords.length > 1 && coords[coords.length - 1].x - coords[0].x >= minGap) {
                const t0 = coords[0].rawDate ? new Date(coords[0].rawDate) : null;
                const t1 = coords[coords.length - 1].rawDate ? new Date(coords[coords.length - 1].rawDate) : null;
                if (t0 && t1 && !Number.isNaN(t0.getTime()) && !Number.isNaN(t1.getTime())
                    && (t0.getHours() !== t1.getHours() || t0.getMinutes() !== t1.getMinutes())) {
                    coords[0].axisText = `${coords[0].dateLabel} ${String(t0.getHours()).padStart(2, "0")}:${String(t0.getMinutes()).padStart(2, "0")}`;
                    coords[coords.length - 1].axisText = `${coords[coords.length - 1].dateLabel} ${String(t1.getHours()).padStart(2, "0")}:${String(t1.getMinutes()).padStart(2, "0")}`;
                    pickedIndices.push(coords.length - 1);
                }
            }
        } else {
            pickedIndices.push(0);
            if (coords.length > 2 && maxLabels > 2) {
                const step = Math.ceil((coords.length - 1) / (maxLabels - 1));
                let lastX = coords[0].x;
                let lastLabel = coords[0].dateLabel;
                for (let i = step; i < coords.length - 1; i += step) {
                    const c = coords[i];
                    if (c.x - lastX < minGap) continue;
                    if (coords[coords.length - 1].x - c.x < minGap) continue;
                    if (c.dateLabel === lastLabel) continue;
                    pickedIndices.push(i);
                    lastX = c.x;
                    lastLabel = c.dateLabel;
                }
            }
            if (coords.length > 1 && coords[coords.length - 1].x - coords[pickedIndices[pickedIndices.length - 1]].x >= 36) {
                pickedIndices.push(coords.length - 1);
            }
        }

        const dateAxis = pickedIndices.map((idx) => {
            const c = coords[idx];
            const text = c.axisText || c.dateLabel;
            let anchor = "middle";
            if (idx === 0 && c.x <= padLeft + 16) anchor = "start";
            else if (idx === coords.length - 1 && c.x >= svgW - padRight - 16) anchor = "end";
            return `
                <line x1="${c.x.toFixed(1)}" y1="${plotBottom}" x2="${c.x.toFixed(1)}" y2="${plotBottom + 4}" stroke="var(--border-hairline, rgba(128,128,128,0.3))" stroke-width="1" />
                <text x="${c.x.toFixed(1)}" y="${svgH - 6}" text-anchor="${anchor}" fill="var(--ink-muted, rgba(128,128,128,0.85))" font-size="10.5" font-family="Noto Sans TC, sans-serif">${text}</text>
            `;
        }).join("");

        const midY = (padTop + plotBottom) / 2;
        const unitSuffix = isAcc ? "%" : "";
        const yTicks = [
            { y: padTop, label: `${axisMax}${unitSuffix}`, solid: false },
            { y: midY, label: `${axisMid}${unitSuffix}`, solid: false },
            { y: plotBottom, label: `${axisMin}${unitSuffix}`, solid: true }
        ];
        const gridLines = yTicks.map((t) => {
            const dash = t.solid ? "" : `stroke-dasharray="3 3"`;
            const stroke = t.solid ? "var(--border-hairline, rgba(128,128,128,0.3))" : "var(--border-hairline, rgba(128,128,128,0.18))";
            return `
                <line x1="${padLeft}" y1="${t.y.toFixed(1)}" x2="${svgW - padRight}" y2="${t.y.toFixed(1)}" stroke="${stroke}" stroke-width="1" ${dash} />
                <text x="${padLeft - 7}" y="${t.y.toFixed(1)}" text-anchor="end" dominant-baseline="middle" fill="var(--ink-muted, rgba(128,128,128,0.85))" font-size="10" font-family="Noto Sans TC, sans-serif">${t.label}</text>
            `;
        }).join("");

        const points = coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(" ");
        const dots = coords.map((c, idx) => {
            const outcome = c.r.win ? "勝利" : "落敗";
            return `
                <circle class="tctc_chart_dot" data-idx="${idx}" cx="${c.x.toFixed(1)}" cy="${c.y.toFixed(1)}" r="4" fill="var(--bg-surface, #ffffff)" stroke="var(--accent-gold, #A9832E)" stroke-width="2" pointer-events="none" />
                <circle class="tctc_chart_hit" data-idx="${idx}" data-x="${c.x.toFixed(1)}" data-y="${c.y.toFixed(1)}" data-date="${c.fullDate}" data-wpm="${c.r.wpm}" data-acc="正確率 ${c.r.acc}% · ${outcome}" cx="${c.x.toFixed(1)}" cy="${c.y.toFixed(1)}" r="10" fill="transparent" style="cursor:pointer;" />
            `;
        }).join("");

        const summaryLine = isAcc
            ? `最高 ${rawMax}% · 平均 ${avgVal}% · 勝率 ${winRate}%`
            : `最高 ${rawMax} WPM · 平均 ${avgVal} WPM · 勝率 ${winRate}%`;

        chartEl.innerHTML = `
            <div class="battle_chart_head">
                <h3 class="battle_chart_title">對戰表現趨勢（最近 ${history.length} 場）</h3>
                <div class="tctc_chart_metric_tabs" role="tablist" aria-label="圖表指標切換">
                    <button type="button" class="tctc_chart_metric_btn ${battleChartMetric === "wpm" ? "is_active" : ""}" data-metric="wpm">WPM</button>
                    <button type="button" class="tctc_chart_metric_btn ${battleChartMetric === "acc" ? "is_active" : ""}" data-metric="acc">正確率 (%)</button>
                </div>
                <span class="battle_chart_summary">${summaryLine}</span>
            </div>
            <div class="tctc_chart_stage" data-svg-w="${svgW}" data-svg-h="${svgH}">
                <svg class="battle_chart_svg" viewBox="0 0 ${svgW} ${svgH}">
                    ${gridLines}
                    <polyline
                        points="${points}"
                        fill="none"
                        stroke="var(--accent-gold, #A9832E)"
                        stroke-width="2.2"
                        stroke-linejoin="round"
                        stroke-linecap="round"
                    />
                    ${dots}
                    ${dateAxis}
                </svg>
                <div class="tctc_chart_tooltip" aria-hidden="true"></div>
            </div>
            <p class="battle_chart_meta">將滑鼠移到節點上可即時查看完整日期與該場成績</p>
        `;

        const stage = chartEl.querySelector(".tctc_chart_stage");
        const tooltip = chartEl.querySelector(".tctc_chart_tooltip");
        const svg = chartEl.querySelector("svg");
        if (stage && tooltip && svg) {
            let activeDot = null;
            const showTip = (hit) => {
                const x = Number(hit.dataset.x);
                const y = Number(hit.dataset.y);
                const idx = hit.dataset.idx;
                if (activeDot) activeDot.setAttribute("r", "4");
                activeDot = svg.querySelector(`.tctc_chart_dot[data-idx="${idx}"]`);
                if (activeDot) activeDot.setAttribute("r", "5.5");

                tooltip.innerHTML = `
                    <div class="tctc_chart_tooltip_date">${hit.dataset.date || ""}</div>
                    <div class="tctc_chart_tooltip_val">${hit.dataset.wpm || "0"} WPM · ${hit.dataset.acc || ""}</div>
                `;
                tooltip.classList.add("is_visible");

                const stageW = stage.clientWidth || svgW;
                const stageH = stage.clientHeight || svgH;
                const rawX = (x / svgW) * stageW;
                const rawY = (y / svgH) * stageH;
                const halfW = (tooltip.offsetWidth || 130) / 2;
                const clampedX = Math.max(halfW + 4, Math.min(stageW - halfW - 4, rawX));
                tooltip.style.left = `${clampedX.toFixed(1)}px`;
                if (rawY < 50) {
                    tooltip.style.top = `${(rawY + 12).toFixed(1)}px`;
                    tooltip.style.transform = "translate(-50%, 0)";
                } else {
                    tooltip.style.top = `${(rawY - 12).toFixed(1)}px`;
                    tooltip.style.transform = "translate(-50%, -100%)";
                }
            };
            const hideTip = () => {
                tooltip.classList.remove("is_visible");
                if (activeDot) {
                    activeDot.setAttribute("r", "4");
                    activeDot = null;
                }
            };
            svg.querySelectorAll(".tctc_chart_hit").forEach((hit) => {
                hit.addEventListener("pointerenter", () => showTip(hit));
                hit.addEventListener("click", (e) => {
                    e.stopPropagation();
                    showTip(hit);
                });
            });
            svg.addEventListener("pointerleave", hideTip);
        }

        chartEl.querySelectorAll(".tctc_chart_metric_btn").forEach((btn) => {
            btn.addEventListener("click", () => {
                const next = btn.dataset.metric;
                if (next && next !== battleChartMetric) {
                    battleChartMetric = next;
                    renderBattleProgressChart();
                }
            });
        });
    }

    let battleChartResizeTimer = null;
    window.addEventListener("resize", () => {
        clearTimeout(battleChartResizeTimer);
        battleChartResizeTimer = setTimeout(renderBattleProgressChart, 150);
    });

    function loadPlayerBattleAvgWpm() {
        const localCached = Number(localStorage.getItem(`tctc_battle_avg_wpm_${DEVICE_BUCKET}`) || 0);
        if (localCached >= 10 && localCached < 300) {
            cachedPlayerBattleAvgWpm = localCached;
        }

        if (typeof tctc_db === "undefined" || typeof Get_Anon_Id !== "function") return;
        const anonId = Get_Anon_Id();
        if (!anonId) return;

        tctc_db.ref(`player_stats/${anonId}`).once("value").then((snap) => {
            if (!snap.exists()) return;
            const stats = snap.val() || {};
            const cloudAvg = Number(stats.avg_battle_wpm || stats.avg_challenge_wpm || stats.avg_wpm || 0);
            if (cloudAvg >= 10 && cloudAvg < 300) {
                cachedPlayerBattleAvgWpm = Math.round(cloudAvg);
                if (stats.avg_battle_wpm && !localCached) {
                    localStorage.setItem(`tctc_battle_avg_wpm_${DEVICE_BUCKET}`, String(Math.round(stats.avg_battle_wpm)));
                }
            }
        }).catch(() => {});
    }

    function recordBattleMatchWpm(wpm, typedChars) {
        if (hasRecordedThisMatch) return;
        const cleanWpm = Math.min(299, Math.max(0, Math.round(Number(wpm) || 0)));
        if (cleanWpm <= 0 || (Number(typedChars) || 0) < 5) return;
        hasRecordedThisMatch = true;

        sessionStorage.setItem(`tctc_battle_last_wpm_${DEVICE_BUCKET}`, String(cleanWpm));

        // 1. 本機依裝置（pc / mobile）分開累計平均（立刻生效）
        const sumKey = `tctc_battle_wpm_sum_${DEVICE_BUCKET}`;
        const countKey = `tctc_battle_wpm_count_${DEVICE_BUCKET}`;
        const avgKey = `tctc_battle_avg_wpm_${DEVICE_BUCKET}`;
        const prevSum = Number(localStorage.getItem(sumKey) || 0);
        const prevCount = Number(localStorage.getItem(countKey) || 0);
        const nextSum = prevSum + cleanWpm;
        const nextCount = prevCount + 1;
        const nextAvg = Math.min(299, Math.round(nextSum / nextCount));
        localStorage.setItem(sumKey, String(nextSum));
        localStorage.setItem(countKey, String(nextCount));
        localStorage.setItem(avgKey, String(nextAvg));
        cachedPlayerBattleAvgWpm = nextAvg;

        // 2. 同步到後端 Cloudflare Pages Function（無法連線時自動降級）
        if (typeof Sync_Battle_Avg_Wpm_Server === "function") {
            Sync_Battle_Avg_Wpm_Server(cleanWpm).then((res) => {
                if (res && typeof res.avg_battle_wpm === "number" && !IS_MOBILE_DEVICE) {
                    cachedPlayerBattleAvgWpm = Math.round(res.avg_battle_wpm);
                }
            }).catch(() => {});
            return;
        }
        if (typeof tctc_db === "undefined" || typeof Get_Anon_Id !== "function") return;
        const anonId = Get_Anon_Id();
        if (!anonId) return;

        const baseRef = tctc_db.ref(`player_stats/${anonId}`);
        let syncedSum = 0;
        baseRef.child("battle_wpm_sum").transaction((cur) => {
            return (Number(cur) || 0) + cleanWpm;
        }).then((sumRes) => {
            syncedSum = (sumRes && sumRes.snapshot) ? (Number(sumRes.snapshot.val()) || 0) : 0;
            return baseRef.child("battle_wpm_count").transaction((cur) => {
                return (Number(cur) || 0) + 1;
            });
        }).then((cntRes) => {
            const syncedCnt = (cntRes && cntRes.snapshot) ? (Number(cntRes.snapshot.val()) || 0) : 0;
            if (syncedCnt > 0 && syncedSum > 0) {
                const cloudAvg = Math.min(299, Math.round(syncedSum / syncedCnt));
                if (!IS_MOBILE_DEVICE) {
                    cachedPlayerBattleAvgWpm = cloudAvg;
                }
                return baseRef.child("avg_battle_wpm").set(cloudAvg);
            }
        }).catch(() => {});
    }

    function scheduleBotPostMatchBehavior() {
        if (!isLocalBotMatch || !currentRoomData || botPostMatchScheduled) return;
        botPostMatchScheduled = true;
        clearTimeout(botRematchTimer);

        // 45% 主動邀戰、35% 等玩家先按、20% 打完離開
        const roll = Math.random();
        if (roll < 0.45) {
            botPostMatchIntent = "initiate";
            const delayMs = 1800 + Math.random() * 2400;
            botRematchTimer = setTimeout(() => {
                if (!isLocalBotMatch || !currentRoomData || currentRoomData.status !== "finished") return;
                const bot = currentRoomData.players && currentRoomData.players[localBotId];
                const me = currentRoomData.players && currentRoomData.players[myPlayerId];
                if (!bot || bot.online === false) return;
                bot.rematch = true;
                handleRoomSnapshot(currentRoomData);
                if (me && me.rematch) {
                    setTimeout(() => {
                        if (isLocalBotMatch && currentRoomData) restartLocalBotRematch();
                    }, 350);
                } else {
                    // 主動邀戰後若玩家約 10~14 秒仍未回應，就取消邀戰並離開房間
                    const abandonDelayMs = 9500 + Math.random() * 4500;
                    botRematchTimer = setTimeout(() => {
                        if (!isLocalBotMatch || !currentRoomData || currentRoomData.status !== "finished") return;
                        const b = currentRoomData.players && currentRoomData.players[localBotId];
                        const player = currentRoomData.players && currentRoomData.players[myPlayerId];
                        if (!b || b.online === false || (player && player.rematch)) return;
                        b.rematch = false;
                        b.online = false;
                        handleRoomSnapshot(currentRoomData);
                    }, abandonDelayMs);
                }
            }, delayMs);
        } else if (roll < 0.80) {
            botPostMatchIntent = "wait";
            // 觀望狀態若玩家約 11~16 秒都沒有按再來一局，也會自然離開
            const idleLeaveDelayMs = 11000 + Math.random() * 5500;
            botRematchTimer = setTimeout(() => {
                if (!isLocalBotMatch || !currentRoomData || currentRoomData.status !== "finished") return;
                const b = currentRoomData.players && currentRoomData.players[localBotId];
                const player = currentRoomData.players && currentRoomData.players[myPlayerId];
                if (!b || b.online === false || (player && player.rematch)) return;
                b.online = false;
                handleRoomSnapshot(currentRoomData);
            }, idleLeaveDelayMs);
        } else {
            botPostMatchIntent = "leave";
            const leaveDelayMs = 2600 + Math.random() * 3200;
            botRematchTimer = setTimeout(() => {
                if (!isLocalBotMatch || !currentRoomData || currentRoomData.status !== "finished") return;
                const bot = currentRoomData.players && currentRoomData.players[localBotId];
                if (!bot) return;
                bot.online = false;
                handleRoomSnapshot(currentRoomData);
            }, leaveDelayMs);
        }
    }

    function getPlayerSkillWpm(diff) {
        const savedBattleAvg = Number(localStorage.getItem(`tctc_battle_avg_wpm_${DEVICE_BUCKET}`) || 0);
        if (savedBattleAvg >= 12 && savedBattleAvg < 300) return savedBattleAvg;

        const lastWpm = Number(sessionStorage.getItem(`tctc_battle_last_wpm_${DEVICE_BUCKET}`) || 0);
        if (lastWpm >= 12 && lastWpm < 300) return lastWpm;

        if (!IS_MOBILE_DEVICE && cachedPlayerBattleAvgWpm >= 12 && cachedPlayerBattleAvgWpm < 300) {
            return cachedPlayerBattleAvgWpm;
        }

        if (!IS_MOBILE_DEVICE) {
            const savedWpm = Number(
                localStorage.getItem("avg_wpm") ||
                localStorage.getItem("tctc_avg_wpm") ||
                localStorage.getItem("best_wpm") ||
                0
            );
            if (savedWpm >= 12 && savedWpm < 300) return savedWpm;
        }

        if (IS_MOBILE_DEVICE) {
            if (diff === "hard") return 48;
            if (diff === "medium") return 38;
            return 28;
        }
        if (diff === "hard") return 72;
        if (diff === "medium") return 55;
        return 42;
    }

    function pickBotNickname() {
        const myName = getMyNickname();
        const pool = (typeof TCTC_BOT_NAME_POOL !== "undefined" && Array.isArray(TCTC_BOT_NAME_POOL))
            ? TCTC_BOT_NAME_POOL.filter((n) => typeof n === "string" && n.trim() && n.trim() !== myName)
            : [];
        if (pool.length === 0) {
            return "玩家" + Math.floor(100 + Math.random() * 900);
        }
        return pool[Math.floor(Math.random() * pool.length)].trim().slice(0, 16);
    }

    function cleanupMatchQueue() {
        clearInterval(matchingElapsedTimer);
        clearInterval(matchingRescanTimer);
        clearTimeout(matchingFallbackTimer);
        matchingElapsedTimer = null;
        matchingRescanTimer = null;
        matchingFallbackTimer = null;
        isMatching = false;

        if (matchQueueRef && matchQueueListener) {
            matchQueueRef.child("roomCode").off("value", matchQueueListener);
        }
        if (matchQueueRef) {
            matchQueueRef.onDisconnect().cancel().catch(() => {});
            matchQueueRef.remove().catch(() => {});
        }
        matchQueueRef = null;
        matchQueueListener = null;
    }

    function cancelQuickMatch(returnToLobby) {
        cleanupMatchQueue();
        if (returnToLobby) {
            showScreen(screenLobby);
        }
    }

    function startQuickMatch() {
        if (!authReady || !myPlayerId) {
            showToast("正在連線至伺服器，請稍候...");
            return;
        }
        hideAlert();
        detachCurrentRoom();
        cleanupMatchQueue();

        isMatching = true;
        matchingStartMs = Date.now();
        const diff = quickMatchDiff;
        const limitSec = DIFF_TIME_LIMITS[diff] || 60;
        if (matchingMetaText) {
            matchingMetaText.textContent = `${DIFF_LABELS[diff] || "初級"} · 限時 ${limitSec} 秒 · ${IS_MOBILE_DEVICE ? "手機版" : "電腦版"} 1v1 隨機匹配`;
        }
        if (matchingTimerText) {
            matchingTimerText.textContent = "已等待 0 秒";
        }
        showScreen(screenMatching);

        matchingElapsedTimer = setInterval(() => {
            const sec = Math.floor((Date.now() - matchingStartMs) / 1000);
            if (matchingTimerText) {
                matchingTimerText.textContent = `已等待 ${sec} 秒`;
            }
        }, 500);

        // 三段式自然隨機等待：有時秒配（2.2～4.8秒）、有時普通（5～10.5秒）、有時等久一點（11～17.5秒）
        const waitRoll = Math.random();
        let fallbackDelayMs;
        if (waitRoll < 0.35) {
            fallbackDelayMs = 2200 + Math.random() * 2600;
        } else if (waitRoll < 0.75) {
            fallbackDelayMs = 5000 + Math.random() * 5500;
        } else {
            fallbackDelayMs = 11000 + Math.random() * 6500;
        }
        matchingFallbackTimer = setTimeout(() => {
            if (!isMatching) return;
            cleanupMatchQueue();
            launchLocalBotMatch(diff);
        }, fallbackDelayMs);

        // 嘗試搜尋 Firebase 排隊池中的真人對手
        if (authReady && typeof tctc_db !== "undefined") {
            tryRealPlayerMatch(diff);
        }
    }

    function tryRealPlayerMatch(diff, isRescan = false) {
        const mySkill = getPlayerSkillWpm(diff);
        const myMatchCount = Number(localStorage.getItem(`tctc_battle_wpm_count_${DEVICE_BUCKET}`) || 0);
        // 前 3 場不限制實力差距直接隨便配；累積 3 場以上平均速度後，差距過大(>30 WPM)才改走補位
        const shouldFilterBySkill = myMatchCount >= 3;
        const queueBucketRef = tctc_db.ref(`match_queue/${diff}_${DEVICE_BUCKET}`);

        queueBucketRef.once("value").then((snap) => {
            if (!isMatching) return;
            const nowServer = getServerNow();
            let bestCandidate = null;
            let bestDiff = Infinity;

            if (snap.exists()) {
                const entries = snap.val() || {};
                Object.keys(entries).forEach((pid) => {
                    const entry = entries[pid];
                    if (!entry || pid === myPlayerId || entry.roomCode) return;
                    const ageMs = nowServer - (entry.createdAt || 0);
                    if (ageMs > 25000 || ageMs < -10000) return;
                    const wpmGap = Math.abs((entry.wpm || 50) - mySkill);
                    if (shouldFilterBySkill && wpmGap > 30) return;
                    if (wpmGap < bestDiff) {
                        bestDiff = wpmGap;
                        bestCandidate = { id: pid, entry: entry };
                    }
                });
            }

            if (bestCandidate) {
                const code = generateRoomCode();
                const text = pickPassage(diff, "article");
                const roomRef = tctc_db.ref(`battle_rooms/${code}`);
                const roomPayload = {
                    code: code,
                    hostId: myPlayerId,
                    guestId: "MAX_2",
                    difficulty: diff,
                    type: "article",
                    text: text,
                    status: "countdown",
                    startAt: getServerNow() + 3100,
                    winnerId: null,
                    createdAt: firebase.database.ServerValue.TIMESTAMP,
                    players: {
                        [myPlayerId]: Object.assign(createPlayerPayload("host"), { ready: true }),
                        [bestCandidate.id]: {
                            name: (bestCandidate.entry.name || "對手").slice(0, 16),
                            role: "guest",
                            ready: true,
                            online: true,
                            progress: 0,
                            correctChars: 0,
                            typedChars: 0,
                            wpm: 0,
                            acc: 100,
                            finished: false,
                            finishTimeMs: null,
                            rematch: false
                        }
                    }
                };

                roomRef.set(roomPayload).then(() => {
                    return queueBucketRef.child(`${bestCandidate.id}/roomCode`).transaction((cur) => {
                        return cur || code;
                    });
                }).then((res) => {
                    if (!isMatching) return;
                    if (res && res.committed && res.snapshot.val() === code) {
                        cleanupMatchQueue();
                        enterRoom(code, "host");
                    } else {
                        roomRef.remove().catch(() => {});
                        if (!isRescan) enqueueSelfInMatchQueue(diff, mySkill);
                    }
                }).catch(() => {
                    // 靜默失敗，讓計時器自然補位
                });
            } else if (!isRescan) {
                enqueueSelfInMatchQueue(diff, mySkill);
            }
        }).catch(() => {
            // 若 Firebase Rules 尚未開 match_queue，靜默等待自然補位，不彈報錯
        });
    }

    function enqueueSelfInMatchQueue(diff, mySkill) {
        if (!isMatching || !myPlayerId || typeof tctc_db === "undefined") return;
        const myQueueRef = tctc_db.ref(`match_queue/${diff}_${DEVICE_BUCKET}/${myPlayerId}`);
        matchQueueRef = myQueueRef;

        myQueueRef.onDisconnect().remove();
        myQueueRef.set({
            name: getMyNickname(),
            wpm: mySkill,
            createdAt: firebase.database.ServerValue.TIMESTAMP
        }).then(() => {
            if (!isMatching) return;
            matchQueueListener = myQueueRef.child("roomCode").on("value", (snap) => {
                const claimedCode = snap.val();
                if (claimedCode && typeof claimedCode === "string" && claimedCode.length === 6 && isMatching) {
                    cleanupMatchQueue();
                    enterRoom(claimedCode, "guest");
                }
            });
            // 每 1.8 秒重掃一次排隊池，避免兩邊幾乎同時按下開始匹配而互相錯過
            clearInterval(matchingRescanTimer);
            matchingRescanTimer = setInterval(() => {
                if (!isMatching) return;
                tryRealPlayerMatch(diff, true);
            }, 1800);
        }).catch(() => {
            // 靜默等待自然補位
        });
    }

    function pickOpponentTargetWpm(mySkill) {
        const roll = Math.random();
        let factor;
        if (roll < 0.70) {
            // 70%：實力相近（勢均力敵）
            factor = 0.86 + Math.random() * 0.28;
        } else if (roll < 0.85) {
            // 15%：遇到超弱新手（輕鬆獲勝）
            factor = 0.45 + Math.random() * 0.27;
        } else {
            // 15%：遇到超強高手／魔王（高壓挑戰）
            factor = 1.28 + Math.random() * 0.37;
        }
        return Math.max(15, Math.min(180, Math.round(mySkill * factor)));
    }

    function launchLocalBotMatch(diff) {
        const mySkill = getPlayerSkillWpm(diff);
        const botName = pickBotNickname();
        const botId = "p_opp_" + Math.random().toString(36).slice(2, 8);
        const text = pickPassage(diff, "article");

        const targetWpm = pickOpponentTargetWpm(mySkill);

        isLocalBotMatch = true;
        localBotId = botId;
        myRole = "host";
        localBotConfig = {
            diff: diff,
            targetWpm: targetWpm,
            momentumPhase: Math.random() * Math.PI * 2,
            driftSpeed: 0.4 + Math.random() * 0.5,
            typoChance: 0.06 + Math.random() * 0.08
        };

        currentRoomData = {
            code: generateRoomCode(),
            hostId: myPlayerId,
            guestId: "MAX_2",
            difficulty: diff,
            type: "article",
            text: text,
            status: "countdown",
            startAt: getServerNow() + 3000,
            winnerId: null,
            players: {
                [myPlayerId]: Object.assign(createPlayerPayload("host"), { ready: true }),
                [botId]: {
                    name: botName,
                    role: "guest",
                    ready: true,
                    online: true,
                    progress: 0,
                    correctChars: 0,
                    typedChars: 0,
                    wpm: 0,
                    acc: 100,
                    finished: false,
                    finishTimeMs: null,
                    rematch: false
                }
            }
        };

        handleRoomSnapshot(currentRoomData);
    }

    function startBotTypingSimulation() {
        clearTimeout(botBurstTimer);
        if (!isLocalBotMatch || !currentRoomData || !localBotConfig) return;

        // 模擬真人起跑反應時間（0.35s ~ 0.95s 才開始打出第一組詞）
        const reactionDelay = 350 + Math.random() * 600;
        botBurstTimer = setTimeout(runBotBurstStep, reactionDelay);
    }

    function runBotBurstStep() {
        if (!isLocalBotMatch || !currentRoomData || matchFinished) return;
        const bot = currentRoomData.players && currentRoomData.players[localBotId];
        if (!bot) return;

        const targetLen = targetText.length;
        if (targetLen === 0) return;

        // 擬真注音組詞節奏：一次送出 1~4 個字（多數為 2~3 字詞）
        const r = Math.random();
        let burstSize = 2;
        if (r < 0.20) burstSize = 1;
        else if (r < 0.65) burstSize = 2;
        else if (r < 0.90) burstSize = 3;
        else burstSize = 4;

        const remaining = targetLen - (bot.correctChars || 0);
        burstSize = Math.min(burstSize, remaining);

        // 模擬偶爾按錯退格（小幅拉低正確率與微幅停頓）
        let extraTyped = 0;
        if (Math.random() < localBotConfig.typoChance) {
            extraTyped = 1;
        }

        bot.correctChars = (bot.correctChars || 0) + burstSize;
        bot.typedChars = (bot.typedChars || 0) + burstSize + extraTyped;

        const elapsedMs = Math.max(1000, Date.now() - matchStartLocalMs);
        bot.wpm = Math.min(299, Math.round(bot.correctChars / (elapsedMs / 60000)));
        bot.acc = bot.typedChars === 0 ? 100 : Math.max(85, Math.min(100, Math.round((bot.correctChars / bot.typedChars) * 100)));
        bot.progress = Math.min(100, Math.round((bot.correctChars / targetLen) * 100));

        renderCompactRaceBoard(getAllPlayers(currentRoomData));

        if (bot.correctChars >= targetLen) {
            bot.progress = 100;
            bot.finished = true;
            bot.finishTimeMs = elapsedMs;
            if (!currentRoomData.winnerId) {
                currentRoomData.winnerId = localBotId;
            }
            currentRoomData.status = "finished";
            handleRoomSnapshot(currentRoomData);
            return;
        }

        // 動態速度浮動（緩慢波浪起伏 + 單次節奏隨機抖動 + 偶發選字/標點思考停頓）
        const elapsedSec = elapsedMs / 1000;
        const waveFactor = 1 + Math.sin(elapsedSec * localBotConfig.driftSpeed + localBotConfig.momentumPhase) * 0.12;
        const jitterFactor = 0.72 + Math.random() * 0.56;
        const effectiveWpm = Math.max(18, localBotConfig.targetWpm * waveFactor);

        let nextDelayMs = ((burstSize / effectiveWpm) * 60000) * jitterFactor;

        // 若剛打到標點符號附近，或隨機 12% 機率出現短暫選字／換氣停頓
        const lastChar = targetText[bot.correctChars - 1] || "";
        if (/[，。、；！？：]/.test(lastChar) && Math.random() < 0.55) {
            nextDelayMs += 260 + Math.random() * 480;
        } else if (Math.random() < 0.12) {
            nextDelayMs += 400 + Math.random() * 750;
        }

        botBurstTimer = setTimeout(runBotBurstStep, Math.max(220, nextDelayMs));
    }

    function restartLocalBotRematch() {
        if (!isLocalBotMatch || !currentRoomData || !localBotConfig) return;
        const diff = localBotConfig.diff;
        const newText = pickPassage(diff, "article");

        // 下一局同一個對手小幅浮動狀態（維持人設一致，不會上一場魔王下一場變菜鳥）
        const prevWpm = localBotConfig.targetWpm || getPlayerSkillWpm(diff);
        localBotConfig.targetWpm = Math.max(15, Math.min(180, Math.round(prevWpm * (0.90 + Math.random() * 0.20))));
        localBotConfig.momentumPhase = Math.random() * Math.PI * 2;

        const botName = currentRoomData.players[localBotId].name;
        matchStarted = false;
        matchFinished = false;
        targetText = "";
        arenaSetupForRoomText = "";
        charSpans = [];
        latestStatsPayload = null;

        currentRoomData = {
            code: currentRoomData.code,
            hostId: myPlayerId,
            guestId: "MAX_2",
            difficulty: diff,
            type: "article",
            text: newText,
            status: "countdown",
            startAt: getServerNow() + 3000,
            winnerId: null,
            players: {
                [myPlayerId]: Object.assign(createPlayerPayload("host"), { ready: true }),
                [localBotId]: {
                    name: botName,
                    role: "guest",
                    ready: true,
                    online: true,
                    progress: 0,
                    correctChars: 0,
                    typedChars: 0,
                    wpm: 0,
                    acc: 100,
                    finished: false,
                    finishTimeMs: null,
                    rematch: false
                }
            }
        };

        handleRoomSnapshot(currentRoomData);
    }

    window.addEventListener("beforeunload", () => {
        if (matchQueueRef) {
            matchQueueRef.remove();
        }
        if (!currentRoomRef || !currentRoomData) return;
        if (myRole === "host" && currentRoomData.status === "waiting") {
            currentRoomRef.remove();
        } else if (currentRoomData.status === "playing" || currentRoomData.status === "countdown") {
            currentRoomRef.child(`players/${myPlayerId}/online`).set(false);
        }
    });

    function launchFriendGhostChallenge(data) {
        const diff = (data.d === "medium" || data.d === "hard") ? data.d : "easy";
        const ghostName = `${String(data.n || "好友").slice(0, 12)}（紀錄）`;
        const ghostWpm = Math.max(15, Math.min(200, Math.round(Number(data.w) || 45)));
        const text = (data.txt && String(data.txt).trim().length >= 8)
            ? String(data.txt).trim()
            : pickPassage(diff, "article");
        const botId = "p_ghost_" + Math.random().toString(36).slice(2, 8);

        isLocalBotMatch = true;
        localBotId = botId;
        myRole = "host";
        localBotConfig = {
            diff: diff,
            targetWpm: ghostWpm,
            momentumPhase: Math.random() * Math.PI * 2,
            driftSpeed: 0.35,
            typoChance: Math.max(0.01, Math.min(0.15, (100 - (Number(data.a) || 96)) / 100))
        };

        currentRoomData = {
            code: generateRoomCode(),
            hostId: myPlayerId,
            guestId: "MAX_2",
            difficulty: diff,
            type: "article",
            text: text,
            status: "countdown",
            startAt: getServerNow() + 3000,
            winnerId: null,
            players: {
                [myPlayerId]: Object.assign(createPlayerPayload("host"), { ready: true }),
                [botId]: {
                    name: ghostName,
                    role: "guest",
                    ready: true,
                    online: true,
                    progress: 0,
                    correctChars: 0,
                    typedChars: 0,
                    wpm: 0,
                    acc: 100,
                    finished: false,
                    finishTimeMs: null,
                    rematch: false
                }
            }
        };

        handleRoomSnapshot(currentRoomData);
    }

    function maybeRenderFriendChallengeBanner() {
        const params = new URLSearchParams(location.search);
        const resParam = params.get("res");
        if (!resParam || !viewLobby) return;
        try {
            const padLen = (4 - (resParam.length % 4)) % 4;
            const b64 = resParam.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat(padLen);
            const bin = atob(b64);
            const bytes = new Uint8Array(bin.length);
            for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
            const data = JSON.parse(new TextDecoder().decode(bytes));
            if (!data || typeof data.w !== "number") return;

            const safeName = escapeHtml(String(data.n || "好友").slice(0, 16));
            const safeWpm = Math.max(0, Math.min(299, Math.round(data.w)));
            const safeAcc = Math.max(0, Math.min(100, Math.round(Number(data.a) || 100)));
            const safeRank = Math.max(1, Math.round(Number(data.r) || 1));
            const safeTotal = Math.max(2, Math.round(Number(data.t) || 2));
            const hasSameText = Boolean(data.txt && String(data.txt).trim().length >= 8);
            const oppText = data.o ? `（對手：${escapeHtml(String(data.o).slice(0, 16))} ${Math.round(Number(data.ow) || 0)} 字/分）` : "";

            const banner = document.createElement("div");
            banner.id = "friend_challenge_banner";
            banner.style.cssText = "background:var(--bg-surface,#FFFFFF); border:1.5px solid var(--accent-gold,#A9832E); border-radius:18px; padding:22px 24px; margin-bottom:20px; display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:16px; box-shadow:0 14px 36px rgba(20,20,20,0.08);";
            banner.innerHTML = `
                <div style="min-width:220px; flex:1;">
                    <div style="font-size:0.74rem; font-weight:700; letter-spacing:0.12em; color:var(--accent-gold,#A9832E); margin-bottom:4px;">好友戰績挑戰帖</div>
                    <div style="font-size:1.15rem; font-weight:700; color:var(--ink-primary,#141414); margin-bottom:4px;">「${safeName}」打出 <span style="color:var(--accent-gold,#A9832E);">${safeWpm} 字/分</span> · 正確率 ${safeAcc}%</div>
                    <div style="font-size:0.84rem; color:var(--ink-secondary,#57534E);">取得第 ${safeRank} / ${safeTotal} 名${oppText} — ${hasSameText ? "點擊下方即可打同一篇文章跟他的紀錄即時競速！" : "敢不敢馬上開一局破紀錄？"}</div>
                </div>
                <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
                    <button type="button" id="btn_accept_friend_challenge" class="battle_primary_btn">${hasSameText ? "同題挑戰他的紀錄" : "立即 1v1 挑戰"}</button>
                    <button type="button" id="btn_dismiss_friend_challenge" class="battle_ghost_btn">收起</button>
                </div>
            `;
            viewLobby.insertBefore(banner, viewLobby.firstChild);

            const acceptBtn = document.getElementById("btn_accept_friend_challenge");
            const dismissBtn = document.getElementById("btn_dismiss_friend_challenge");
            if (acceptBtn) {
                acceptBtn.addEventListener("click", () => {
                    banner.remove();
                    if (hasSameText) {
                        launchFriendGhostChallenge(data);
                    } else if (btnQuickMatch) {
                        btnQuickMatch.click();
                    }
                });
            }
            if (dismissBtn) {
                dismissBtn.addEventListener("click", () => banner.remove());
            }
        } catch (e) {
            console.warn("[battle] 無法解析好友挑戰連結：", e);
        }
    }

    // =========================================================================
    // 幽靈挑戰（免同時在線 · 1v1 非同步競速 + 移動幽靈游標 + 互相嗆聲）
    // =========================================================================
    const GHOST_TAUNT_LINES = [
        "這手速你追得上嗎？",
        "我只用了三成力你不會輸吧？",
        "這成績我閉著眼隨便按的，你行嗎？",
        "就這？我還以為多強",
        "打贏我再來說話！",
        "沒繃住，這都打不贏",
        "雜魚。",
        "這篇我閉著眼睛打的。"
    ];
    const GHOST_REPLY_LINES = [
        "就這？我還以為多強！",
        "成功超車，謝謝惠顧！",
        "手速不錯，但還差我一點。",
        "險勝！下次你再來！",
        "可惡差一點點，再來一局！"
    ];

    const btnStartGhostCreate = $("btn_start_ghost_create");
    const ghostRaceBanner = $("ghost_race_banner");
    const ghostLaneMeFill = $("ghost_lane_me_fill");
    const ghostLaneMePct = $("ghost_lane_me_pct");
    const ghostLaneOppName = $("ghost_lane_opp_name");
    const ghostLaneOppLabel = $("ghost_lane_opp_label");
    const ghostCaretOverlay = $("ghost_caret_overlay");
    const GHOST_SVG_INLINE = `<svg class="ghost_svg_icon" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2a8 8 0 0 0-8 8v10.5c0 .7.8 1.1 1.3.7l2.4-1.8a1 1 0 0 1 1.2 0l2.5 1.8a1 1 0 0 0 1.2 0l2.5-1.8a1 1 0 0 1 1.2 0l2.4 1.8c.5.4 1.3 0 1.3-.7V10a8 8 0 0 0-8-8Z"/><circle cx="9.2" cy="10.2" r="1.4" fill="var(--bg-surface,#fff)"/><circle cx="14.8" cy="10.2" r="1.4" fill="var(--bg-surface,#fff)"/></svg>`;
    const ghostLaneOppFill = $("ghost_lane_opp_fill");
    const ghostLaneOppPct = $("ghost_lane_opp_pct");
    const ghostDiffBadge = $("ghost_diff_badge");

    const ghostResultPanel = $("ghost_result_panel");
    const ghostCreatorTauntBox = $("ghost_creator_taunt_box");
    const ghostCreatorTauntLabel = $("ghost_creator_taunt_label");
    const ghostCreatorTauntText = $("ghost_creator_taunt_text");
    const ghostResultPanelTitle = $("ghost_result_panel_title");
    const ghostTauntInput = $("ghost_taunt_input");
    const btnGhostRandomTaunt = $("btn_ghost_random_taunt");
    const btnGhostSubmitTaunt = $("btn_ghost_submit_taunt");
    const ghostShareBox = $("ghost_share_box");
    const ghostShareUrlInput = $("ghost_share_url_input");
    const btnGhostCopyUrl = $("btn_ghost_copy_url");
    const ghostRepliesBox = $("ghost_replies_box");
    const ghostRepliesList = $("ghost_replies_list");

    const btnGhostSetupBack = $("btn_ghost_setup_back");
    const ghostSetupPreviewBox = $("ghost_setup_preview_box");
    const ghostSetupPreviewText = $("ghost_setup_preview_text");
    const ghostSetupCharCount = $("ghost_setup_char_count");
    const btnGhostReroll = $("btn_ghost_reroll");
    const ghostSetupCustomBox = $("ghost_setup_custom_box");
    const ghostSetupCustomInput = $("ghost_setup_custom_input");
    const ghostSetupCustomHint = $("ghost_setup_custom_hint");
    const ghostSetupTauntInput = $("ghost_setup_taunt_input");
    const btnGhostSetupRandomTaunt = $("btn_ghost_setup_random_taunt");
    const btnGhostSetupStart = $("btn_ghost_setup_start");

    let selectedGhostDiff = "easy";
    let selectedGhostType = "article"; // "article" | "word" | "custom"
    let ghostDraftText = "";
    let ghostDraftTaunt = "";
    let ghostMode = null; // null | "create" | "race"
    let activeGhostRecord = null;
    let ghostRecordedSamples = [];
    let ghostSampleTimerId = null;
    let ghostReplayTimerId = null;
    let ghostCurrentChars = 0;
    let lastGhostCursorIdx = -1;

    function refreshGhostSetupPreview(forceReroll) {
        const isCustom = selectedGhostType === "custom";
        if (ghostSetupPreviewBox) ghostSetupPreviewBox.classList.toggle("is_hidden", isCustom);
        if (ghostSetupCustomBox) ghostSetupCustomBox.classList.toggle("is_hidden", !isCustom);
        if (isCustom) {
            updateGhostCustomHint();
            return;
        }
        if (forceReroll || !ghostDraftText) {
            ghostDraftText = pickPassage(selectedGhostDiff, selectedGhostType);
        }
        if (ghostSetupPreviewText) ghostSetupPreviewText.textContent = ghostDraftText;
        if (ghostSetupCharCount) ghostSetupCharCount.textContent = `${ghostDraftText.length} 字`;
    }

    function updateGhostCustomHint() {
        if (!ghostSetupCustomInput || !ghostSetupCustomHint) return;
        const raw = ghostSetupCustomInput.value || "";
        const cleaned = sanitizeCustomChineseText(raw);
        const hadInvalid = raw.replace(/\s+/g, "").length > cleaned.length;
        ghostSetupCustomHint.textContent = hadInvalid
            ? `過濾後 ${cleaned.length} 字（已自動剔除英數或特殊符號，需 20～300 字）`
            : `${cleaned.length} 字（需 20～300 字）`;
    }

    function openGhostSetupScreen() {
        if (!screenGhostSetup) {
            startGhostCreateMatch(selectedGhostDiff);
            return;
        }
        refreshGhostSetupPreview(!ghostDraftText);
        if (ghostSetupTauntInput) ghostSetupTauntInput.value = ghostDraftTaunt;
        showScreen(screenGhostSetup);
    }

    document.querySelectorAll("#ghost_setup_diff_pills .battle_pill").forEach((btn) => {
        btn.addEventListener("click", () => {
            document.querySelectorAll("#ghost_setup_diff_pills .battle_pill").forEach((b) => b.classList.remove("active"));
            btn.classList.add("active");
            selectedGhostDiff = btn.dataset.diff || "easy";
            if (selectedGhostType !== "custom") {
                refreshGhostSetupPreview(true);
            }
        });
    });

    document.querySelectorAll("#ghost_setup_type_pills .battle_pill").forEach((btn) => {
        btn.addEventListener("click", () => {
            document.querySelectorAll("#ghost_setup_type_pills .battle_pill").forEach((b) => b.classList.remove("active"));
            btn.classList.add("active");
            selectedGhostType = btn.dataset.type || "article";
            refreshGhostSetupPreview(selectedGhostType !== "custom");
        });
    });

    if (btnGhostReroll) {
        btnGhostReroll.addEventListener("click", () => refreshGhostSetupPreview(true));
    }

    if (ghostSetupCustomInput) {
        ghostSetupCustomInput.addEventListener("input", updateGhostCustomHint);
    }

    if (btnGhostSetupRandomTaunt && ghostSetupTauntInput) {
        btnGhostSetupRandomTaunt.addEventListener("click", () => {
            ghostSetupTauntInput.value = GHOST_TAUNT_LINES[Math.floor(Math.random() * GHOST_TAUNT_LINES.length)];
            ghostSetupTauntInput.focus();
        });
    }

    if (btnGhostSetupBack) {
        btnGhostSetupBack.addEventListener("click", () => {
            showScreen(screenLobby);
            renderMyGhostChallengesList(false);
        });
    }

    if (btnGhostSetupStart) {
        btnGhostSetupStart.addEventListener("click", () => {
            let finalText = ghostDraftText;
            if (selectedGhostType === "custom") {
                finalText = sanitizeCustomChineseText(ghostSetupCustomInput ? ghostSetupCustomInput.value : "");
                if (finalText.length < 20) {
                    showToast("自訂題目有效繁體中文字數不足 20 字！");
                    if (ghostSetupCustomInput) ghostSetupCustomInput.focus();
                    return;
                }
            }
            if (!finalText || finalText.length < 5) {
                finalText = pickPassage(selectedGhostDiff, "article");
            }
            ghostDraftText = finalText;
            ghostDraftTaunt = ghostSetupTauntInput ? ghostSetupTauntInput.value.trim().slice(0, 40) : "";
            startGhostCreateMatch(selectedGhostDiff, finalText, selectedGhostType === "word" ? "word" : "article");
        });
    }

    if (btnStartGhostCreate) {
        btnStartGhostCreate.addEventListener("click", () => {
            openGhostSetupScreen();
        });
    }

    if (btnGhostRandomTaunt && ghostTauntInput) {
        btnGhostRandomTaunt.addEventListener("click", () => {
            const pool = ghostMode === "race" ? GHOST_REPLY_LINES : GHOST_TAUNT_LINES;
            ghostTauntInput.value = pool[Math.floor(Math.random() * pool.length)];
            ghostTauntInput.focus();
        });
    }

    if (btnGhostCopyUrl && ghostShareUrlInput) {
        btnGhostCopyUrl.addEventListener("click", () => {
            const url = ghostShareUrlInput.value;
            if (!url) return;
            if (navigator.clipboard && navigator.clipboard.writeText) {
                navigator.clipboard.writeText(url).then(() => showToast("已複製幽靈挑戰連結！"));
            } else {
                ghostShareUrlInput.select();
                document.execCommand("copy");
                showToast("已複製幽靈挑戰連結！");
            }
        });
    }

    function stopGhostTimers() {
        clearInterval(ghostSampleTimerId);
        clearInterval(ghostReplayTimerId);
        ghostSampleTimerId = null;
        ghostReplayTimerId = null;
        if (ghostCaretOverlay) ghostCaretOverlay.classList.add("is_hidden");
        if (lastGhostCursorIdx >= 0 && charSpans[lastGhostCursorIdx]) {
            charSpans[lastGhostCursorIdx].classList.remove("is_ghost_cursor");
        }
        lastGhostCursorIdx = -1;
    }

    function positionGhostCaret(span) {
        if (!ghostCaretOverlay || !span || !arenaTextStage) return;
        const stageRect = arenaTextStage.getBoundingClientRect();
        const spanRect = span.getBoundingClientRect();
        const left = spanRect.left - stageRect.left + arenaTextStage.scrollLeft;
        const top = spanRect.top - stageRect.top + arenaTextStage.scrollTop;
        const lineH = Math.max(20, spanRect.height);
        ghostCaretOverlay.style.transform = `translate3d(${left.toFixed(1)}px, ${top.toFixed(1)}px, 0)`;
        ghostCaretOverlay.style.height = `${lineH.toFixed(1)}px`;
        ghostCaretOverlay.classList.remove("is_hidden");
    }

    function updateGhostRaceVisuals(myChars, ghostChars) {
        const total = Math.max(1, targetText.length);
        const myPct = Math.min(100, Math.round((myChars / total) * 100));
        const gCharsClamped = Math.max(0, Math.min(total, Math.round(ghostChars)));
        const gPct = Math.min(100, Math.round((gCharsClamped / total) * 100));

        if (ghostLaneMeFill) ghostLaneMeFill.style.width = `${myPct}%`;
        if (ghostLaneMePct) ghostLaneMePct.textContent = `${myPct}%`;
        if (ghostLaneOppFill) ghostLaneOppFill.style.width = `${gPct}%`;
        if (ghostLaneOppPct) ghostLaneOppPct.textContent = `${gPct}%`;

        if (ghostDiffBadge) {
            const diff = myChars - gCharsClamped;
            ghostDiffBadge.classList.remove("is_lead", "is_behind", "is_even");
            if (diff > 0) {
                ghostDiffBadge.classList.add("is_lead");
                ghostDiffBadge.textContent = `領先 +${diff} 字`;
            } else if (diff < 0) {
                ghostDiffBadge.classList.add("is_behind");
                ghostDiffBadge.textContent = `落後 ${diff} 字`;
            } else {
                ghostDiffBadge.classList.add("is_even");
                ghostDiffBadge.textContent = "並駕齊驅";
            }
        }

        // 平滑滑動的幽靈游標覆蓋層 + 穩定的字元底色高亮（不再被重繪清掉閃爍）
        const cursorIdx = Math.min(total - 1, gCharsClamped);
        if (cursorIdx !== lastGhostCursorIdx) {
            if (lastGhostCursorIdx >= 0 && charSpans[lastGhostCursorIdx]) {
                charSpans[lastGhostCursorIdx].classList.remove("is_ghost_cursor");
            }
            lastGhostCursorIdx = cursorIdx;
        }
        const activeGhostSpan = charSpans[cursorIdx];
        if (activeGhostSpan) {
            if (!activeGhostSpan.classList.contains("is_ghost_cursor")) {
                activeGhostSpan.classList.add("is_ghost_cursor");
            }
            positionGhostCaret(activeGhostSpan);
        }
    }

    function startGhostReplayLoop() {
        stopGhostTimers();
        if (!activeGhostRecord || !currentRoomData) return;

        const bot = currentRoomData.players && currentRoomData.players[localBotId];
        const total = Math.max(1, targetText.length);
        const samples = Array.isArray(activeGhostRecord.samples) ? activeGhostRecord.samples : [];
        const fallbackWpm = Math.max(15, Number(activeGhostRecord.wpm) || 45);
        const startMs = Date.now();
        ghostCurrentChars = 0;

        if (ghostRaceBanner) ghostRaceBanner.classList.remove("is_hidden");
        const oppShortName = String(activeGhostRecord.name || "好友").slice(0, 8);
        if (ghostLaneOppLabel) {
            ghostLaneOppLabel.textContent = oppShortName;
        } else if (ghostLaneOppName) {
            ghostLaneOppName.innerHTML = `${GHOST_SVG_INLINE}<span>${escapeHtml(oppShortName)}</span>`;
        }
        updateGhostRaceVisuals(0, 0);

        ghostReplayTimerId = setInterval(() => {
            if (matchFinished || !bot) {
                clearInterval(ghostReplayTimerId);
                return;
            }
            const elapsedMs = Date.now() - startMs;
            let gChars = 0;
            if (samples.length >= 2) {
                const pos = elapsedMs / 500;
                const lo = Math.floor(pos);
                const hi = Math.min(samples.length - 1, lo + 1);
                const frac = pos - lo;
                if (lo >= samples.length - 1) {
                    gChars = samples[samples.length - 1];
                } else {
                    gChars = samples[lo] + (samples[hi] - samples[lo]) * frac;
                }
            } else {
                gChars = (fallbackWpm / 60000) * elapsedMs;
            }

            gChars = Math.min(total, Math.round(gChars));
            ghostCurrentChars = gChars;

            const pct = Math.min(100, Math.round((gChars / total) * 100));
            const gWpm = Math.min(299, Math.round((gChars / Math.max(1000, elapsedMs)) * 60000));
            bot.correctChars = gChars;
            bot.typedChars = gChars;
            bot.progress = pct;
            bot.wpm = gWpm;
            bot.acc = Number(activeGhostRecord.acc) || 96;

            const myCorrectNow = (latestStatsPayload && Number(latestStatsPayload.correctChars)) || 0;
            updateGhostRaceVisuals(myCorrectNow, gChars);

            const recordedDurationMs = Number(activeGhostRecord.durationMs) || 0;
            const ghostReachedEnd = activeGhostRecord.finished && (
                gChars >= total || (recordedDurationMs > 0 && elapsedMs >= recordedDurationMs)
            );
            if (ghostReachedEnd && !bot.finished) {
                bot.correctChars = total;
                bot.typedChars = total;
                bot.progress = 100;
                bot.wpm = Number(activeGhostRecord.wpm) || gWpm;
                bot.finished = true;
                bot.finishTimeMs = recordedDurationMs || elapsedMs;
                if (latestStatsPayload && currentRoomData.players[myPlayerId]) {
                    Object.assign(currentRoomData.players[myPlayerId], latestStatsPayload);
                }
                currentRoomData.winnerId = localBotId;
                currentRoomData.status = "finished";
                clearInterval(ghostReplayTimerId);
                ghostReplayTimerId = null;
                handleRoomSnapshot(currentRoomData);
            }
        }, 120);
    }

    function startGhostCreateMatch(diff, customText, modeType) {
        stopGhostTimers();
        clearInterval(countdownTimerId);
        clearInterval(elapsedTimerId);
        countdownTimerId = null;
        currentRoomRef = null;
        matchStarted = false;
        matchFinished = false;
        targetText = "";
        arenaSetupForRoomText = "";
        charSpans = [];
        ghostMode = "create";
        activeGhostRecord = null;
        ghostRecordedSamples = [];
        isLocalBotMatch = true;
        localBotId = null;
        myRole = "host";

        if (ghostRaceBanner) ghostRaceBanner.classList.add("is_hidden");
        const safeType = modeType === "word" ? "word" : "article";
        const text = (customText && customText.length >= 5) ? customText : pickPassage(diff, safeType);
        currentRoomData = {
            code: generateRoomCode(),
            hostId: myPlayerId,
            guestId: "MAX_2",
            difficulty: diff,
            type: safeType,
            text: text,
            status: "countdown",
            startAt: getServerNow() + 3000,
            winnerId: null,
            players: {
                [myPlayerId]: Object.assign(createPlayerPayload("host"), { ready: true })
            }
        };
        handleRoomSnapshot(currentRoomData);
    }

    function startGhostRaceMatch(record) {
        stopGhostTimers();
        clearInterval(countdownTimerId);
        clearInterval(elapsedTimerId);
        countdownTimerId = null;
        currentRoomRef = null;
        matchStarted = false;
        matchFinished = false;
        targetText = "";
        arenaSetupForRoomText = "";
        charSpans = [];
        ghostMode = "race";
        activeGhostRecord = record;
        const diff = (record.difficulty === "medium" || record.difficulty === "hard") ? record.difficulty : "easy";
        const botId = "p_ghost_" + Math.random().toString(36).slice(2, 8);
        isLocalBotMatch = true;
        localBotId = botId;
        myRole = "host";

        currentRoomData = {
            code: record.id || generateRoomCode(),
            hostId: myPlayerId,
            guestId: "MAX_2",
            difficulty: diff,
            type: "article",
            text: record.text || pickPassage(diff, "article"),
            status: "countdown",
            startAt: getServerNow() + 3000,
            winnerId: null,
            players: {
                [myPlayerId]: Object.assign(createPlayerPayload("host"), { ready: true }),
                [botId]: {
                    id: botId,
                    name: `${String(record.name || "好友").slice(0, 12)}（幽靈）`,
                    role: "guest",
                    ready: true,
                    online: true,
                    progress: 0,
                    correctChars: 0,
                    typedChars: 0,
                    wpm: 0,
                    acc: Number(record.acc) || 96,
                    finished: false,
                    finishTimeMs: null,
                    rematch: false
                }
            }
        };
        handleRoomSnapshot(currentRoomData);
    }

    const MY_GHOSTS_STORAGE_KEY = "tctc_my_ghost_ids";
    const MY_GHOSTS_CACHE_KEY = "tctc_my_ghost_cache_v1";
    const MY_GHOSTS_CACHE_TTL_MS = 60000; // 60 秒內不重複打 Firebase，節省免費版流量
    const MY_GHOSTS_REFRESH_COOLDOWN_MS = 15000;
    let lastMyGhostsManualRefreshMs = 0;
    const GHOST_RTDB_BASE = "https://tctc-official-default-rtdb.asia-southeast1.firebasedatabase.app";
    const ghostMyListWrap = $("ghost_my_list_wrap");

    function getMyGhostEntries() {
        try {
            const raw = JSON.parse(localStorage.getItem(MY_GHOSTS_STORAGE_KEY) || "[]");
            if (!Array.isArray(raw)) return [];
            return raw
                .map((item) => {
                    if (typeof item === "string") return { id: item.toUpperCase(), seenCount: 0 };
                    if (item && typeof item.id === "string") {
                        return { id: item.id.toUpperCase(), seenCount: Math.max(0, Number(item.seenCount) || 0) };
                    }
                    return null;
                })
                .filter((x) => x && /^[A-Z0-9]{4,12}$/.test(x.id))
                .slice(0, 5);
        } catch (e) {
            return [];
        }
    }

    function setMyGhostEntries(entries) {
        try {
            localStorage.setItem(MY_GHOSTS_STORAGE_KEY, JSON.stringify(entries.slice(0, 5)));
        } catch (e) {}
    }

    function saveMyGhostId(id) {
        const cleanId = String(id || "").trim().toUpperCase();
        if (!/^[A-Z0-9]{4,12}$/.test(cleanId)) return;
        const list = getMyGhostEntries().filter((e) => e.id !== cleanId);
        list.unshift({ id: cleanId, seenCount: 0 });
        setMyGhostEntries(list);
    }

    function markMyGhostSeen(id, count) {
        const cleanId = String(id || "").trim().toUpperCase();
        const list = getMyGhostEntries();
        let changed = false;
        list.forEach((e) => {
            if (e.id === cleanId && count > e.seenCount) {
                e.seenCount = count;
                changed = true;
            }
        });
        if (changed) setMyGhostEntries(list);
    }

    function removeMyGhostId(id) {
        const cleanId = String(id || "").trim().toUpperCase();
        const list = getMyGhostEntries().filter((e) => e.id !== cleanId);
        setMyGhostEntries(list);
        renderMyGhostChallengesList();
    }

    function copyTextToClipboard(text, fallbackInput, toastMsg) {
        if (!text) return;
        if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(text)
                .then(() => { if (toastMsg) showToast(toastMsg); })
                .catch(() => {
                    if (fallbackInput) {
                        fallbackInput.select();
                        try { document.execCommand("copy"); } catch (e) {}
                    }
                    if (toastMsg) showToast(toastMsg);
                });
        } else {
            if (fallbackInput) {
                fallbackInput.select();
                try { document.execCommand("copy"); } catch (e) {}
            }
            if (toastMsg) showToast(toastMsg);
        }
    }

    function buildRepliesItemsHtml(replies, limit) {
        const arr = Array.isArray(replies) ? replies : [];
        if (arr.length === 0) return "";
        return arr.slice().reverse().slice(0, limit || 10).map((r) => {
            const safeN = escapeHtml(String(r.name || "訪客").slice(0, 16));
            const safeMsg = escapeHtml(String(r.message || "").slice(0, 40));
            const badge = r.didWin ? `<span class="ghost_reply_win">勝</span>` : `<span class="ghost_reply_lose">敗</span>`;
            return `
                <div class="ghost_reply_item">
                    <div class="ghost_reply_meta">
                        ${badge}
                        <strong>${safeN}</strong>
                        <span>${Math.round(Number(r.wpm) || 0)} WPM · ${Math.round(Number(r.acc) || 0)}%</span>
                    </div>
                    <p class="ghost_reply_text">「${safeMsg}」</p>
                </div>
            `;
        }).join("");
    }

    function invalidateMyGhostsCache() {
        try { sessionStorage.removeItem(MY_GHOSTS_CACHE_KEY); } catch (e) {}
    }

    function renderMyGhostItemsDom(valid) {
        if (!ghostMyListWrap) return;
        if (!valid || valid.length === 0) {
            ghostMyListWrap.classList.add("is_hidden");
            ghostMyListWrap.innerHTML = "";
            return;
        }

        let html = `
            <div class="ghost_my_header">
                <span class="ghost_my_heading">${GHOST_SVG_INLINE}我發起的幽靈戰帖</span>
                <button type="button" class="battle_mini_btn" id="btn_refresh_my_ghosts">重新整理</button>
            </div>
            <div class="ghost_my_items">
        `;

        valid.forEach(({ entry, record }) => {
            const replies = Array.isArray(record.replies) ? record.replies : [];
            const winCount = replies.filter((r) => r.didWin).length;
            const loseCount = replies.length - winCount;
            const safeDiff = DIFF_LABELS[record.difficulty] || "初級";
            const safeTaunt = escapeHtml(String(record.taunt || "").slice(0, 40));
            const summaryText = replies.length > 0
                ? `已有 ${replies.length} 人挑戰（${winCount} 贏 / ${loseCount} 輸）`
                : "尚無朋友挑戰";

            html += `
                <div class="ghost_my_item" data-ghost-id="${entry.id}">
                    <div class="ghost_my_item_head">
                        <div class="ghost_my_item_info">
                            <span class="ghost_my_id">#${entry.id}</span>
                            <span class="ghost_my_meta">${safeDiff} · <strong>${Math.round(Number(record.wpm) || 0)} WPM</strong></span>
                        </div>
                        <div class="ghost_my_actions">
                            <button type="button" class="battle_mini_btn btn_ghost_copy_item" data-id="${entry.id}">複製連結</button>
                            <button type="button" class="battle_mini_btn btn_ghost_remove_item" data-id="${entry.id}">移除</button>
                        </div>
                    </div>
                    <div class="ghost_my_subrow">
                        ${safeTaunt ? `<span class="ghost_my_taunt">原話：「${safeTaunt}」</span>` : ""}
                        <span class="ghost_my_summary">${summaryText}</span>
                    </div>
                    ${replies.length > 0 ? `<div class="ghost_my_replies">${buildRepliesItemsHtml(replies, 5)}</div>` : ""}
                </div>
            `;
        });

        html += `</div>`;
        ghostMyListWrap.innerHTML = html;
        ghostMyListWrap.classList.remove("is_hidden");

        const refreshBtn = document.getElementById("btn_refresh_my_ghosts");
        if (refreshBtn) {
            refreshBtn.addEventListener("click", () => {
                const now = Date.now();
                const remainSec = Math.ceil((MY_GHOSTS_REFRESH_COOLDOWN_MS - (now - lastMyGhostsManualRefreshMs)) / 1000);
                if (remainSec > 0) {
                    showToast(`請 ${remainSec} 秒後再重新整理`);
                    return;
                }
                lastMyGhostsManualRefreshMs = now;
                renderMyGhostChallengesList(true);
                showToast("已更新戰帖最新戰況");
            });
        }
        ghostMyListWrap.querySelectorAll(".btn_ghost_copy_item").forEach((btn) => {
            btn.addEventListener("click", () => {
                const id = btn.dataset.id;
                copyTextToClipboard(buildGhostShareUrl(id), null, "已複製幽靈戰帖連結！");
            });
        });
        ghostMyListWrap.querySelectorAll(".btn_ghost_remove_item").forEach((btn) => {
            btn.addEventListener("click", () => {
                invalidateMyGhostsCache();
                removeMyGhostId(btn.dataset.id);
                showToast("已從本機清單移除此戰帖");
            });
        });
    }

    function renderMyGhostChallengesList(forceRefresh) {
        if (!ghostMyListWrap) return;
        const entries = getMyGhostEntries();
        if (entries.length === 0) {
            ghostMyListWrap.classList.add("is_hidden");
            ghostMyListWrap.innerHTML = "";
            return;
        }

        if (!forceRefresh) {
            try {
                const cached = JSON.parse(sessionStorage.getItem(MY_GHOSTS_CACHE_KEY) || "null");
                const idsKey = entries.map((e) => e.id).join(",");
                if (cached && cached.idsKey === idsKey && (Date.now() - cached.ts) < MY_GHOSTS_CACHE_TTL_MS && Array.isArray(cached.items)) {
                    renderMyGhostItemsDom(cached.items);
                    return;
                }
            } catch (e) {}
        }

        Promise.all(
            entries.map((entry) =>
                fetch(`${GHOST_RTDB_BASE}/ghost_challenges/${entry.id}.json`)
                    .then((r) => (r.ok ? r.json() : null))
                    .then((rec) => (rec && rec.text ? { entry, record: rec } : null))
                    .catch(() => null)
            )
        ).then((results) => {
            const valid = results.filter(Boolean);
            try {
                sessionStorage.setItem(MY_GHOSTS_CACHE_KEY, JSON.stringify({
                    idsKey: entries.map((e) => e.id).join(","),
                    ts: Date.now(),
                    items: valid
                }));
            } catch (e) {}
            renderMyGhostItemsDom(valid);
        });
    }

    function renderGhostRepliesList(replies) {
        if (!ghostRepliesBox || !ghostRepliesList) return;
        const arr = Array.isArray(replies) ? replies : [];
        if (arr.length === 0) {
            ghostRepliesBox.classList.add("is_hidden");
            return;
        }
        ghostRepliesBox.classList.remove("is_hidden");
        ghostRepliesList.innerHTML = buildRepliesItemsHtml(arr, 15);
    }

    function buildGhostShareUrl(ghostId) {
        const u = new URL(location.href);
        u.search = "";
        u.hash = "";
        u.searchParams.set("ghost", ghostId);
        return u.toString();
    }

    function renderGhostResultPanel(room, me, iWon) {
        if (!ghostResultPanel) return;
        ghostResultPanel.classList.remove("is_hidden");
        if (ghostShareBox) ghostShareBox.classList.add("is_hidden");
        if (ghostTauntInput) ghostTauntInput.value = "";

        const myWpm = Math.min(299, Math.round(Number(me && me.wpm) || 0));
        const myAcc = Math.min(100, Math.round(Number(me && me.acc) || 100));
        const myName = getMyNickname();

        if (ghostMode === "create") {
            if (ghostCreatorTauntBox) ghostCreatorTauntBox.classList.add("is_hidden");
            if (ghostTauntInput) ghostTauntInput.value = ghostDraftTaunt || "";
            if (ghostResultPanelTitle) ghostResultPanelTitle.textContent = "幽靈紀錄已就緒！確認嗆聲並產生連結";
            if (btnGhostSubmitTaunt) {
                btnGhostSubmitTaunt.textContent = "產生挑戰連結";
                btnGhostSubmitTaunt.disabled = false;
                btnGhostSubmitTaunt.onclick = () => {
                    const taunt = (ghostTauntInput && ghostTauntInput.value.trim()) || "敢不敢來贏我？";
                    btnGhostSubmitTaunt.disabled = true;
                    btnGhostSubmitTaunt.textContent = "建立中...";

                    const payload = {
                        action: "create",
                        difficulty: room.difficulty || "easy",
                        text: room.text || "",
                        name: myName,
                        taunt: taunt,
                        wpm: myWpm,
                        acc: myAcc,
                        durationMs: (me && me.finishTimeMs) ? Math.round(me.finishTimeMs) : (matchTimeLimitSec * 1000),
                        finished: Boolean(me && me.finished),
                        samples: ghostRecordedSamples.concat([Number(me && me.correctChars) || 0])
                    };

                    const handleCreated = (gid) => {
                        saveMyGhostId(gid);
                        invalidateMyGhostsCache();
                        const url = buildGhostShareUrl(gid);
                        if (ghostShareUrlInput) ghostShareUrlInput.value = url;
                        if (ghostShareBox) ghostShareBox.classList.remove("is_hidden");
                        btnGhostSubmitTaunt.textContent = "已產生連結";
                        copyTextToClipboard(url, ghostShareUrlInput, "幽靈挑戰連結已產生並複製！");
                    };

                    if (typeof _Call_TCTC_Server_Api === "function") {
                        _Call_TCTC_Server_Api("/api/ghost-challenge", payload).then((res) => {
                            if (res && res.ok && res.data && res.data.id) {
                                handleCreated(res.data.id);
                                return;
                            }
                            btnGhostSubmitTaunt.disabled = false;
                            btnGhostSubmitTaunt.textContent = "產生挑戰連結";
                            showToast(res && res.fallback ? "請於正式站測試建立幽靈連結" : "建立失敗，請稍後再試");
                        });
                    }
                };
            }
            if (ghostRepliesBox) ghostRepliesBox.classList.add("is_hidden");
            return;
        }

        // ghostMode === "race"
        // 發起人的嗆聲只在挑戰者「輸掉」時才揭曉，贏了就不顯示
        if (ghostCreatorTauntBox && ghostCreatorTauntLabel && ghostCreatorTauntText && activeGhostRecord) {
            const creatorName = String(activeGhostRecord.name || "好友").slice(0, 16);
            const creatorTaunt = String(activeGhostRecord.taunt || "").trim();
            if (!iWon && creatorTaunt) {
                ghostCreatorTauntBox.classList.remove("is_hidden", "is_victory");
                ghostCreatorTauntBox.classList.add("is_defeat");
                ghostCreatorTauntLabel.innerHTML = `${GHOST_SVG_INLINE}「${escapeHtml(creatorName)}」給你的嗆聲`;
                ghostCreatorTauntText.textContent = `「${creatorTaunt}」`;
            } else {
                ghostCreatorTauntBox.classList.add("is_hidden");
            }
        }
        if (ghostResultPanelTitle) {
            ghostResultPanelTitle.textContent = iWon
                ? "你贏了！留句話回去嗆他"
                : "輸掉了…留句話或按下方再來一次復仇";
        }
        renderGhostRepliesList(activeGhostRecord && activeGhostRecord.replies);
        if (ghostShareUrlInput && activeGhostRecord && activeGhostRecord.id) {
            ghostShareUrlInput.value = buildGhostShareUrl(activeGhostRecord.id);
            if (ghostShareBox) ghostShareBox.classList.remove("is_hidden");
        }
        if (btnGhostSubmitTaunt && activeGhostRecord && activeGhostRecord.id) {
            btnGhostSubmitTaunt.textContent = "送出並複製反嗆戰報";
            btnGhostSubmitTaunt.disabled = false;
            btnGhostSubmitTaunt.onclick = () => {
                const msg = (ghostTauntInput && ghostTauntInput.value.trim()) || "";
                if (!msg) {
                    showToast("請先輸入一句留言");
                    return;
                }
                btnGhostSubmitTaunt.disabled = true;
                btnGhostSubmitTaunt.textContent = "送出中...";
                if (typeof _Call_TCTC_Server_Api === "function") {
                    _Call_TCTC_Server_Api("/api/ghost-challenge", {
                        action: "reply",
                        ghostId: activeGhostRecord.id,
                        name: myName,
                        wpm: myWpm,
                        acc: myAcc,
                        didWin: Boolean(iWon),
                        message: msg
                    }).then((res) => {
                        if (res && res.ok && res.data && Array.isArray(res.data.replies)) {
                            activeGhostRecord.replies = res.data.replies;
                            renderGhostRepliesList(res.data.replies);
                            if (ghostTauntInput) ghostTauntInput.value = "";
                            btnGhostSubmitTaunt.textContent = "已送出並複製戰報";

                            const shareUrl = buildGhostShareUrl(activeGhostRecord.id);
                            const reportText = iWon
                                ? `我剛在 TCTC 以 ${myWpm} 字/分（正確率 ${myAcc}%）贏過你的幽靈了！「${msg}」\n${shareUrl}`
                                : `我剛挑戰你的 TCTC 幽靈打了 ${myWpm} 字/分（正確率 ${myAcc}%），「${msg}」\n${shareUrl}`;
                            copyTextToClipboard(reportText, null, "嗆聲已送出並複製戰報，快貼回給朋友！");
                            return;
                        }
                        btnGhostSubmitTaunt.disabled = false;
                        btnGhostSubmitTaunt.textContent = "送出並複製反嗆戰報";
                        showToast(res && res.fallback ? "請於正式站送出留言" : "送出失敗，請稍後再試");
                    });
                }
            };
        }
    }

    function maybeLoadGhostChallengeBanner() {
        const params = new URLSearchParams(location.search);
        const ghostId = (params.get("ghost") || "").trim().toUpperCase();
        if (!ghostId || !/^[A-Z0-9]{4,12}$/.test(ghostId) || !screenLobby) return;

        fetch(`${GHOST_RTDB_BASE}/ghost_challenges/${ghostId}.json`)
            .then((r) => (r.ok ? r.json() : null))
            .then((record) => {
                if (!record || !record.text) {
                    showToast("找不到這份幽靈挑戰或連結已失效");
                    return;
                }
                const old = document.getElementById("ghost_invite_banner");
                if (old) old.remove();

                const safeName = escapeHtml(String(record.name || "好友").slice(0, 16));
                const safeTaunt = escapeHtml(String(record.taunt || "敢不敢來贏我？").slice(0, 40));
                const safeDiff = DIFF_LABELS[record.difficulty] || "初級";
                const replies = Array.isArray(record.replies) ? record.replies : [];
                const winCount = replies.filter((r) => r.didWin).length;
                const loseCount = replies.length - winCount;
                const myAnonId = (typeof Get_Anon_Id === "function") ? Get_Anon_Id() : "";
                const isCreator = Boolean(myAnonId && record.creatorId && record.creatorId === myAnonId);

                if (isCreator) {
                    saveMyGhostId(record.id || ghostId);
                    markMyGhostSeen(record.id || ghostId, replies.length);
                    renderMyGhostChallengesList();
                }

                const repliesBlockHtml = replies.length > 0
                    ? `
                        <div class="ghost_invite_replies_wrap">
                            <div class="ghost_invite_replies_label">最新交手戰況（${replies.length} 人挑戰 · ${winCount} 贏 / ${loseCount} 輸）</div>
                            <div class="ghost_invite_replies_list">${buildRepliesItemsHtml(replies, 5)}</div>
                        </div>
                    `
                    : "";

                const banner = document.createElement("div");
                banner.id = "ghost_invite_banner";
                banner.className = "ghost_invite_banner";
                banner.innerHTML = isCreator
                    ? `
                        <div class="ghost_invite_main">
                            <div class="ghost_invite_eyebrow">${GHOST_SVG_INLINE}這是你發起的幽靈戰帖 · ${safeDiff} · #${escapeHtml(record.id || ghostId)}</div>
                            <div class="ghost_invite_title">你的紀錄 <strong>${Math.round(Number(record.wpm) || 0)} WPM</strong>（正確率 ${Math.round(Number(record.acc) || 0)}%）</div>
                            <div class="ghost_invite_taunt">原話：「${safeTaunt}」</div>
                            ${repliesBlockHtml}
                        </div>
                        <div class="ghost_invite_actions">
                            <button type="button" class="battle_primary_btn ghost_cta_btn" id="btn_copy_own_ghost_invite">複製戰帖連結</button>
                            <button type="button" class="battle_secondary_btn" id="btn_accept_ghost_invite">自己再打一次</button>
                            <button type="button" class="battle_ghost_btn" id="btn_dismiss_ghost_invite">收起</button>
                        </div>
                    `
                    : `
                        <div class="ghost_invite_main">
                            <div class="ghost_invite_eyebrow">${GHOST_SVG_INLINE}幽靈挑戰戰帖 · ${safeDiff}</div>
                            <div class="ghost_invite_title">「${safeName}」打出 <strong>${Math.round(Number(record.wpm) || 0)} WPM</strong>（正確率 ${Math.round(Number(record.acc) || 0)}%）</div>
                            ${repliesBlockHtml}
                        </div>
                        <div class="ghost_invite_actions">
                            <button type="button" class="battle_primary_btn ghost_cta_btn" id="btn_accept_ghost_invite">接受幽靈挑戰</button>
                            <button type="button" class="battle_ghost_btn" id="btn_dismiss_ghost_invite">收起</button>
                        </div>
                    `;
                screenLobby.insertBefore(banner, screenLobby.firstChild);

                const copyOwnBtn = document.getElementById("btn_copy_own_ghost_invite");
                const acceptBtn = document.getElementById("btn_accept_ghost_invite");
                const dismissBtn = document.getElementById("btn_dismiss_ghost_invite");
                if (copyOwnBtn) {
                    copyOwnBtn.addEventListener("click", () => {
                        copyTextToClipboard(buildGhostShareUrl(record.id || ghostId), null, "已複製幽靈戰帖連結！");
                    });
                }
                if (acceptBtn) {
                    acceptBtn.addEventListener("click", () => {
                        banner.remove();
                        startGhostRaceMatch(record);
                    });
                }
                if (dismissBtn) {
                    dismissBtn.addEventListener("click", () => banner.remove());
                }
            })
            .catch(() => {});
    }

    initPage();
})();
