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
    let selectedType = "article";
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
    const BATTLE_HISTORY_KEY = "tctc2.0-battle_history";
    const BATTLE_CHART_POINTS = 40;
    let cachedPlayerDisplayName = (localStorage.getItem("username") || "").trim();
    let roomSessionWins = {};
    let winRecordedForCurrentRound = false;

    // 對戰進行中狀態
    let targetText = "";
    let charSpans = [];
    let isComposing = false;
    let compUpdateSteps = 0;
    let compSawKeystrokeChars = false;
    let lastCompEndAt = 0;
    let recentKeydownTimes = [];
    let voiceSuspicionChars = 0;
    let lastVerifiedKeystrokeValue = "";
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
        [screenLobby, screenMatching, screenWaiting, screenArena, screenResult].forEach((el) => {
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
            const m = room.guestId.match(/^MAX_(\d+)$/);
            if (m) {
                const n = Number(m[1]);
                if (n >= 2 && n <= 6) return n;
            }
        }
        return 2;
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
        const src = enabled ? "medium-volume.png" : "mute.png";
        if (arenaSoundIcon) arenaSoundIcon.src = src;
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
        if (window.visualViewport && battlePageEl) {
            window.visualViewport.addEventListener("resize", () => {
                const kbOpen = window.visualViewport.height < window.innerHeight * 0.78;
                battlePageEl.classList.toggle("is_kb_open", kbOpen);
            });
        }
        arenaInput.addEventListener("focus", () => {
            setTimeout(() => {
                const topbar = document.querySelector(".arena_topbar");
                if (topbar && typeof topbar.scrollIntoView === "function") {
                    topbar.scrollIntoView({ behavior: "smooth", block: "start" });
                }
            }, 260);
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

    document.querySelectorAll("#create_players_pills .battle_pill").forEach((btn) => {
        btn.addEventListener("click", () => {
            document.querySelectorAll("#create_players_pills .battle_pill").forEach((b) => b.classList.remove("active"));
            btn.classList.add("active");
            selectedMaxPlayers = Number(btn.dataset.max) || 2;
        });
    });

    document.querySelectorAll("#create_diff_pills .battle_pill").forEach((btn) => {
        btn.addEventListener("click", () => {
            document.querySelectorAll("#create_diff_pills .battle_pill").forEach((b) => b.classList.remove("active"));
            btn.classList.add("active");
            selectedDiff = btn.dataset.diff;
        });
    });

    document.querySelectorAll("#create_type_pills .battle_pill").forEach((btn) => {
        btn.addEventListener("click", () => {
            document.querySelectorAll("#create_type_pills .battle_pill").forEach((b) => b.classList.remove("active"));
            btn.classList.add("active");
            selectedType = btn.dataset.type;
        });
    });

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
        hideAlert();
        btnCreateRoom.disabled = true;
        btnCreateRoom.textContent = "建立中...";

        const code = generateRoomCode();
        const text = pickPassage(selectedDiff, selectedType);
        const roomRef = tctc_db.ref(`battle_rooms/${code}`);

        const roomPayload = {
            code: code,
            hostId: myPlayerId,
            guestId: `MAX_${selectedMaxPlayers}`,
            difficulty: selectedDiff,
            type: selectedType,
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
        hasRecordedThisMatch = false;
        hasRecordedBattleHistoryThisMatch = false;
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
            if (targetText !== room.text || charSpans.length === 0) {
                setupArenaForNewMatch(room);
            }
            renderCompactRaceBoard(allPlayers);

            // 若其他所有對手皆已離線，只剩自己 1 位在線，直接判勝！
            const iAmOnline = !!(me && me.isOnline);
            if (iAmOnline && onlinePlayers.length <= 1 && !room.winnerId && !matchFinished) {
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

            if (isLocalBotMatch && !botPostMatchScheduled) {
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
        const limitSec = DIFF_TIME_LIMITS[room.difficulty] || 60;
        waitingRoomCode.textContent = room.code;
        waitingCapacityBadge.textContent = `${onlinePlayers.length} / ${maxPlayers} 人`;
        waitingModeBadge.textContent = `${DIFF_LABELS[room.difficulty] || "初級"} · ${TYPE_LABELS[room.type] || "精選短文"} · 限時 ${limitSec} 秒`;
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

    btnCopyCode.addEventListener("click", () => {
        if (!currentRoomCode) return;
        navigator.clipboard.writeText(currentRoomCode).then(() => {
            showToast(`已複製房號：${currentRoomCode}`);
        }).catch(() => {
            showToast(`房號：${currentRoomCode}`);
        });
    });

    btnCopyLink.addEventListener("click", () => {
        if (!currentRoomCode) return;
        const url = new URL(window.location.href);
        url.searchParams.set("room", currentRoomCode);
        navigator.clipboard.writeText(url.toString()).then(() => {
            showToast("已複製邀請連結！直接傳給好友即可進房");
        }).catch(() => {
            showToast("複製失敗，請直接複製網址列");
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
    function setupArenaForNewMatch(room) {
        targetText = room.text || "";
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

        arenaInput.value = "";
        arenaInput.disabled = true;
        prevTypedLen = 0;
        lastValidInputValue = "";
        lastVerifiedKeystrokeValue = "";
        voiceSuspicionChars = 0;
        recentKeydownTimes = [];
        lastCompEndAt = 0;
        isComposing = false;
        matchTimeLimitSec = DIFF_TIME_LIMITS[room.difficulty] || 60;
        lastEndTickSec = null;
        arenaTimer.textContent = formatTimer(matchTimeLimitSec);
        arenaTimer.classList.remove("is_warn");
        arenaCharProgress.textContent = `0 / ${targetText.length}`;
        arenaMeWpm.textContent = "0";
        arenaMeAcc.textContent = "100%";
        lastCountdownNum = null;
        hasRecordedThisMatch = false;
        hasRecordedBattleHistoryThisMatch = false;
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
        matchFinished = false;
        matchStartLocalMs = Date.now();
        matchTimeLimitSec = DIFF_TIME_LIMITS[(room && room.difficulty) || "easy"] || 60;
        const startAnchorServer = (room && room.startAt) ? room.startAt : getServerNow();
        matchDeadlineServerMs = startAnchorServer + matchTimeLimitSec * 1000;
        lastEndTickSec = null;

        countdownOverlay.classList.add("is_hidden");
        arenaInput.disabled = false;
        arenaInput.focus();

        if (isLocalBotMatch) {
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
        const blockedTypes = ["insertFromPaste", "insertFromDrop", "insertFromYank", "insertReplacementText"];
        if (e.inputType && blockedTypes.includes(e.inputType)) {
            e.preventDefault();
            showToast("對戰中禁止貼上或拖曳輸入喔！");
        }
    });

    function checkStreamingVoiceCheat(addedText, sawCompKeystrokes) {
        if (!IS_MOBILE_DEVICE || !addedText) return false;
        const hanCount = (addedText.match(/[\u4E00-\u9FFF]/g) || []).length;
        if (hanCount <= 0) return false;

        const now = Date.now();
        recentKeydownTimes = recentKeydownTimes.filter((t) => now - t <= 1200);

        // 有實際鍵盤按鍵或注音/字母組字過程 → 屬於正常打字，清零懷疑值
        if (sawCompKeystrokes || recentKeydownTimes.length > 0) {
            voiceSuspicionChars = 0;
            lastVerifiedKeystrokeValue = arenaInput.value;
            return false;
        }

        // 無按鍵紀錄且無注音組字卻連續冒出中文字（含分段串流式語音輸入）
        voiceSuspicionChars += hanCount;
        if (voiceSuspicionChars >= 3) {
            arenaInput.value = lastVerifiedKeystrokeValue;
            lastValidInputValue = lastVerifiedKeystrokeValue;
            voiceSuspicionChars = 0;
            showToast("偵測到語音輸入，已攔截！");
            updateTypingMetrics(false);
            return true;
        }
        return false;
    }

    arenaInput.addEventListener("compositionstart", () => {
        isComposing = true;
        compUpdateSteps = 0;
        compSawKeystrokeChars = false;
    });

    arenaInput.addEventListener("compositionupdate", (e) => {
        compUpdateSteps++;
        if (e.data && /[\u3105-\u312F\u02D9\u02CA\u02C7\u02CBa-zA-Z0-9]/.test(e.data)) {
            compSawKeystrokeChars = true;
            voiceSuspicionChars = 0;
            lastVerifiedKeystrokeValue = lastValidInputValue;
        }
    });

    arenaInput.addEventListener("compositionend", () => {
        isComposing = false;
        const addedText = arenaInput.value.slice(lastValidInputValue.length);
        if (checkStreamingVoiceCheat(addedText, compSawKeystrokeChars)) {
            return;
        }
        lastCompEndAt = Date.now();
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
        const now = Date.now();
        recentKeydownTimes.push(now);
        recentKeydownTimes = recentKeydownTimes.filter((t) => now - t <= 1200);
        voiceSuspicionChars = 0;
        lastVerifiedKeystrokeValue = arenaInput.value;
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

    arenaInput.addEventListener("input", (e) => {
        const now = Date.now();
        const justFinishedComp = (now - lastCompEndAt) < 120;
        const addedText = arenaInput.value.slice(lastValidInputValue.length);
        const addedLen = addedText.length;

        // 桌機仍擋單次大量貼上/腳本灌字；手機改走累計無鍵盤語音串流偵測
        if (!IS_MOBILE_DEVICE) {
            if (!isComposing && addedLen >= 12) {
                arenaInput.value = lastValidInputValue;
                showToast("偵測到異常批次輸入，已攔截！");
                return;
            }
            updateTypingMetrics(!isComposing);
            return;
        }

        if (!isComposing && !justFinishedComp && checkStreamingVoiceCheat(addedText, false)) {
            return;
        }
        if (isComposing && addedLen > 0) {
            // 部分手機語音輸入會卡在 isComposing=true 狀態下連續串流吐漢字（不含任何注音符號）
            if (!compSawKeystrokeChars && checkStreamingVoiceCheat(addedText, false)) {
                isComposing = false;
                return;
            }
        }
        updateTypingMetrics(!isComposing);
    });

    function updateTypingMetrics(shouldPlaySoundAndCheckFinish) {
        if (!matchStarted || matchFinished) return;

        const typed = arenaInput.value;
        let correctCount = 0;
        const targetLen = targetText.length;

        for (let i = 0; i < targetLen; i++) {
            const span = charSpans[i];
            if (i < typed.length) {
                if (typed[i] === targetText[i]) {
                    span.className = "b_char is_correct";
                    correctCount++;
                } else {
                    span.className = "b_char is_wrong";
                }
            } else if (i === typed.length) {
                span.className = "b_char is_current";
            } else {
                span.className = "b_char";
            }
        }

        const activeSpan = charSpans[Math.min(typed.length, targetLen - 1)];
        if (activeSpan) {
            const topOffset = activeSpan.offsetTop - arenaTextStage.offsetTop;
            if (topOffset > arenaTextStage.scrollTop + arenaTextStage.clientHeight - 70 || topOffset < arenaTextStage.scrollTop) {
                arenaTextStage.scrollTop = Math.max(0, topOffset - 60);
            }
        }

        if (shouldPlaySoundAndCheckFinish && typed.length > prevTypedLen) {
            const lastIdx = typed.length - 1;
            if (lastIdx < targetLen && typed[lastIdx] !== targetText[lastIdx]) {
                if (typeof Play_Wrong_Sound === "function") {
                    Play_Wrong_Sound();
                }
            }
        }
        if (shouldPlaySoundAndCheckFinish) {
            prevTypedLen = typed.length;
            lastValidInputValue = typed;
        }

        const elapsedMs = Math.max(1000, Date.now() - matchStartLocalMs);
        const elapsedMin = elapsedMs / 60000;
        const wpm = Math.min(299, Math.round(correctCount / elapsedMin));
        const acc = typed.length === 0 ? 100 : Math.round((correctCount / typed.length) * 100);
        const progress = targetLen === 0 ? 0 : Math.min(100, Math.round((correctCount / targetLen) * 100));

        arenaCharProgress.textContent = `${correctCount} / ${targetLen}`;
        arenaMeWpm.textContent = String(wpm);
        arenaMeAcc.textContent = `${acc}%`;

        latestStatsPayload = {
            progress: progress,
            correctChars: correctCount,
            typedChars: typed.length,
            wpm: wpm,
            acc: acc
        };

        // 即時更新自己那條進度條（不用等 Firebase 回傳）
        const myRow = raceBoard.querySelector(`.race_row[data-pid="${myPlayerId}"]`);
        if (myRow) {
            const fill = myRow.querySelector(".race_fill_slim");
            const meta = myRow.querySelector(".race_row_meta");
            if (fill) fill.style.width = `${progress}%`;
            if (meta) meta.textContent = `${progress}% · ${wpm}字/分`;
        }

        if (shouldPlaySoundAndCheckFinish && typed.length >= targetLen) {
            if (correctCount === targetLen) {
                completeMatchAsFinisher(elapsedMs);
                return;
            } else {
                showToast("已打到最後一字，請修正紅色錯字即可衝線！");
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
            renderCompactRaceBoard(getAllPlayers(currentRoomData));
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

        const finalPayload = Object.assign({}, latestStatsPayload, {
            progress: 100,
            finished: true,
            finishTimeMs: finishTimeMs
        });

        if (finalPayload.wpm > 0) {
            recordBattleMatchWpm(finalPayload.wpm, finalPayload.typedChars);
        }

        if (isLocalBotMatch && currentRoomData) {
            Object.assign(currentRoomData.players[myPlayerId], finalPayload);
            if (!currentRoomData.winnerId) {
                currentRoomData.winnerId = myPlayerId;
            }
            currentRoomData.status = "finished";
            handleRoomSnapshot(currentRoomData);
            return;
        }

        currentRoomRef.child(`players/${myPlayerId}`).update(finalPayload).then(() => {
            return currentRoomRef.child("winnerId").transaction((current) => {
                return current || myPlayerId;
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

        // 依名次排序所有玩家
        const ranked = allPlayers.slice().sort((a, b) => {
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

        if (!hasRecordedBattleHistoryThisMatch && me && (Number(me.typedChars) || 0) >= 5 && (Number(me.wpm) || 0) > 0) {
            hasRecordedBattleHistoryThisMatch = true;
            appendBattleHistory({
                wpm: Math.min(299, Math.round(Number(me.wpm) || 0)),
                acc: me.acc !== undefined ? Math.round(Number(me.acc)) : 100,
                win: Boolean(iWon),
                diff: room.difficulty || "easy",
                date: Date.now()
            });
        }

        if (resultTrophyIcon) {
            resultTrophyIcon.classList.toggle("is_hidden", !iWon);
        }

        if (iWon && otherOnlineCount === 0 && !anyoneFinished) {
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

        let html = "";
        ranked.forEach((p, idx) => {
            const isMe = p.id === myPlayerId;
            const rankBadge = `NO.${idx + 1}`;
            const timeOrPct = (p.finished && p.finishTimeMs)
                ? `${(p.finishTimeMs / 1000).toFixed(1)}s`
                : `${p.progress || 0}%`;

            html += `
                <div class="result_rank_row ${isMe ? "is_me" : ""} ${idx === 0 && !isDraw ? "is_first" : ""}">
                    <div class="result_rank_badge">${rankBadge}</div>
                    <div class="result_row_player">
                        <span>${escapeHtml(p.name || "玩家")}</span>
                        ${isMe ? '<span class="result_me_pill">你</span>' : ""}
                        ${!p.isOnline ? '<span class="result_dc_pill">離線</span>' : ""}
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
                        <span class="result_metric_lbl">${p.finished ? "完賽耗時" : "完成進度"}</span>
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

        // 準備成績分享卡資料（給「分享成績卡」按鈕使用）
        const myTimeDisplay = (me && me.finished && me.finishTimeMs)
            ? `${(me.finishTimeMs / 1000).toFixed(1)} 秒`
            : `${(me && me.progress) || 0}%`;
        lastShareCardPayload = {
            wpm: (me && me.wpm) || 0,
            acc: (me && me.acc !== undefined) ? me.acc : 100,
            label: isDraw ? "多人對戰 · 平手" : `多人對戰 · 第 ${myRank} 名`,
            sub_label: `${DIFF_LABELS[room.difficulty] || "初級"} · ${TYPE_LABELS[room.type] || "精選短文"}`,
            details: [
                { label: "名次", value: `第 ${myRank} / ${ranked.length} 名` },
                { label: "同場人數", value: `${ranked.length} 人` },
                { label: "完成進度", value: `${(me && me.progress) || 0}%` },
                { label: "正確字數", value: `${(me && me.correctChars) || 0} 字` },
                { label: me && me.finished ? "完賽耗時" : "最終進度", value: myTimeDisplay }
            ]
        };

        if (otherOnlineCount === 0) {
            btnRematch.textContent = "無其他在線玩家";
            btnRematch.disabled = true;
            rematchHintText.textContent = "其他玩家已離開房間，請返回對戰大廳重新開房。";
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
        charSpans = [];
        latestStatsPayload = null;
        winRecordedForCurrentRound = false;
        currentRoomRef.update(updates).catch((err) => handleFirebaseError(err, "重置房間"));
    }

    btnRematch.addEventListener("click", () => {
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

    btnBackToLobby.addEventListener("click", () => {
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

        const svgW = 480;
        const svgH = 96;
        const padX = 14;
        const padY = 14;
        const wpms = history.map((r) => Number(r.wpm) || 0);
        const maxWpm = Math.max.apply(null, wpms);
        const minWpm = Math.min.apply(null, wpms);
        const range = Math.max(maxWpm - minWpm, 1);
        const avgWpm = Math.round(wpms.reduce((a, b) => a + b, 0) / wpms.length);
        const winCount = history.filter((r) => r.win).length;
        const winRate = Math.round((winCount / history.length) * 100);

        const coords = history.map((r, i) => {
            const x = padX + (i / (history.length - 1)) * (svgW - padX * 2);
            const y = svgH - padY - (((Number(r.wpm) || 0) - minWpm) / range) * (svgH - padY * 2);
            return { x, y, r };
        });

        const points = coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(" ");
        const dots = coords.map((c) => {
            const d = c.r.date
                ? new Date(c.r.date).toLocaleDateString("zh-TW", { month: "numeric", day: "numeric" })
                : "—";
            const outcome = c.r.win ? "勝利" : "落敗";
            const tip = `${d}｜${c.r.wpm} WPM｜正確率 ${c.r.acc}%｜${outcome}`;
            return `
                <circle cx="${c.x.toFixed(1)}" cy="${c.y.toFixed(1)}" r="4.5" fill="var(--accent-gold, #A9832E)" pointer-events="none" />
                <circle cx="${c.x.toFixed(1)}" cy="${c.y.toFixed(1)}" r="10" fill="transparent" style="cursor:pointer;">
                    <title>${tip}</title>
                </circle>
            `;
        }).join("");

        chartEl.innerHTML = `
            <div class="battle_chart_head">
                <h3 class="battle_chart_title">對戰表現趨勢（最近 ${history.length} 場）</h3>
                <span class="battle_chart_summary">最高 ${maxWpm} WPM · 平均 ${avgWpm} WPM · 勝率 ${winRate}%</span>
            </div>
            <svg class="battle_chart_svg" viewBox="0 0 ${svgW} ${svgH}" preserveAspectRatio="none">
                <polyline
                    points="${points}"
                    fill="none"
                    stroke="var(--accent-gold, #A9832E)"
                    stroke-width="2.5"
                    stroke-linejoin="round"
                    stroke-linecap="round"
                />
                ${dots}
            </svg>
            <p class="battle_chart_meta">將滑鼠停留在圓點上可查看該場詳細成績</p>
        `;
    }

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

        // 2. 同步到後台 Firebase player_stats/{anon_id}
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
        }).catch(() => {
            // 若 Firebase Rules 尚未加入 battle_wpm_* 欄位，本機紀錄仍正常運作
        });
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
                }
            }, delayMs);
        } else if (roll < 0.80) {
            botPostMatchIntent = "wait";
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

    initPage();
})();
