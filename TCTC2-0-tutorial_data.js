// TCTC2-0-tutorial_data.js — 教學關卡「拆頁」內容資料
// 只放內容（每一關拆成精簡互動畫面），不放任何顯示邏輯——
// 畫面切換、上一頁/下一頁按鈕、互動練習卡關、OS 切換與手指探索器皆由 TCTC2-0-tutorial_engine.js 負責。
// 這支檔案要在 tutorial_engine.js 之前載入。

const TUTORIAL_DATA = {

    // ============================================================
    // 1-0-1：認識鍵盤佈局（基準鍵 Home Row）— 精簡 2 頁
    // ============================================================
    "1-0-1": {
        count_stage_completion: false,
        screens: [
            {
                auto_highlight: { keys: ["f", "j"], sequential: false },
                html: `
                    <h2 class="tut_title">盲打的第一步：摸到那兩條凸起橫線</h2>
                    <p class="tut_lead">
                        不看鍵盤也能打準的秘密，在於雙手食指隨時靠在<strong>基準鍵（Home Row）</strong>上：
                    </p>
                    <div class="tut_keycap_pair">
                        <div class="tut_keycap_card">
                            <span class="tut_keycap_hand">左手食指</span>
                            <div class="tut_keycap_box has_bump">
                                <span class="tut_keycap_zhuyin">ㄑ</span>
                                <span class="tut_keycap_en">F</span>
                            </div>
                        </div>
                        <div class="tut_keycap_card">
                            <span class="tut_keycap_hand">右手食指</span>
                            <div class="tut_keycap_box has_bump">
                                <span class="tut_keycap_zhuyin">ㄨ</span>
                                <span class="tut_keycap_en">J</span>
                            </div>
                        </div>
                    </div>
                    <p class="tut_note">
                        摸摸看鍵盤上的 <strong>F</strong> 與 <strong>J</strong>，底部都有一條微凸的定位橫線。無論手指移去按哪個鍵，按完都要立刻彈回這兩點。
                    </p>
                `
            },
            {
                html: `
                    <h2 class="tut_title">實際定位：敲下基準鍵</h2>
                    <p class="tut_lead">請先切換成英文輸入法，依照指示用雙手食指依序按下 <strong>ㄑ（F）</strong> 與 <strong>ㄨ（J）</strong>。</p>
                    <div id="tut101_practice"></div>
                `,
                interactive: {
                    type: "inline_key_practice",
                    container_id: "tut101_practice",
                    keys: ["ㄑ", "ㄨ"],
                    title: "基準鍵定位",
                    auto_finish: true,
                    done_text: "定位完成！以後每次打字都先摸到這兩個凸點再出發。"
                }
            }
        ]
    },

    // ============================================================
    // 1-0-2：認識繁體中文鍵盤（大千式排列）— 3 頁自動亮鍵＋實作
    // ============================================================
    "1-0-2": {
        count_stage_completion: false,
        screens: [
            {
                auto_highlight: { keys: ["1", "q", "a", "z", "2", "w", "s", "x"], sequential: true },
                html: `
                    <h2 class="tut_title">大千式規則 1：聲母在左，由上往下排</h2>
                    <p class="tut_lead">
                        台灣 99% 的繁中鍵盤都採「大千式排列」。看下方鍵盤亮起的順序：最左直列 <kbd class="tut_kbd">1</kbd> <kbd class="tut_kbd">Q</kbd> <kbd class="tut_kbd">A</kbd> <kbd class="tut_kbd">Z</kbd> 就是 <strong>ㄅ ㄆ ㄇ ㄈ</strong>，往右一列就是 <strong>ㄉ ㄊ ㄋ ㄌ</strong>。
                    </p>
                    <div class="tut_action_row">
                        <button type="button" class="tut_demo_pill" onclick="Highlight_Keys_Temporarily(['1','q','a','z','2','w','s','x'], true)">重播鍵盤掃描</button>
                    </div>
                `
            },
            {
                prev_label: "← 回規則 1",
                auto_highlight: { keys: ["u", "i", "o", "p", "j", "k", "l", ";", "m", ",", ".", "/", "7", "6", "3", "4"], sequential: false },
                html: `
                    <h2 class="tut_title">大千式規則 2：韻母在右，聲調在上排</h2>
                    <p class="tut_lead">
                        介音（ㄧ ㄨ ㄩ）與韻母（ㄚ ㄛ ㄜ ㄝ…）全集中在<strong>右手區</strong>；而輕聲、二聲、三聲、四聲（˙ ˊ ˇ ˋ）整齊排在上方數字鍵 <kbd class="tut_kbd">7</kbd> <kbd class="tut_kbd">6</kbd> <kbd class="tut_kbd">3</kbd> <kbd class="tut_kbd">4</kbd>。
                    </p>
                    <div class="tut_action_row">
                        <button type="button" class="tut_demo_pill" onclick="Highlight_Keys_Temporarily(['u','i','o','p','j','k','l',';','m',',','.','/'], false)">只看右區韻母</button>
                        <button type="button" class="tut_demo_pill" onclick="Highlight_Keys_Temporarily(['7','6','3','4'], false)">只看上排聲調</button>
                    </div>
                `
            },
            {
                html: `
                    <h2 class="tut_title">體驗「左 → 右 → 上」的流暢節奏</h2>
                    <p class="tut_lead">
                        因為拼一個字總是「聲母 → 韻母 → 聲調」，大千式排列讓雙手自然左右交替。現在試著敲出「好」的注音：<strong>ㄏ → ㄠ → ˇ</strong>！
                    </p>
                    <div id="tut102_practice"></div>
                `,
                interactive: {
                    type: "inline_key_practice",
                    container_id: "tut102_practice",
                    keys: ["ㄏ", "ㄠ", "ˇ"],
                    title: "大千式節奏體驗",
                    auto_finish: true,
                    done_text: "很順對吧！掌握左右交替後，速度就會越打越快。"
                }
            }
        ]
    },

    // ============================================================
    // 1-0-3：打字指法（十指守備範圍）— 精簡互動探索＋小測驗
    // ============================================================
    "1-0-3": {
        count_stage_completion: true,
        screens: [
            {
                html: `
                    <h2 class="tut_title">十指守備範圍</h2>
                    <p class="tut_lead">點擊任一手指，下方鍵盤會亮起該指管轄的傾斜縱列（再點一次可取消）：</p>
                    <div class="tut_finger_explorer">
                        <div class="tut_finger_row">
                            <button type="button" class="tut_finger_btn" data-label="左手小指" data-desc="ㄅ ㄆ ㄇ ㄈ" data-keys="1,q,a,z">左小指</button>
                            <button type="button" class="tut_finger_btn" data-label="左手無名指" data-desc="ㄉ ㄊ ㄋ" data-keys="2,w,s">左無名</button>
                            <button type="button" class="tut_finger_btn" data-label="左手中指" data-desc="ˇ ㄍ ㄎ ㄌ" data-keys="3,e,d,x">左中指</button>
                            <button type="button" class="tut_finger_btn" data-label="左手食指" data-desc="ˋ ㄐ ㄑ ㄏ ㄓ ㄔ ㄕ ㄒ ˊ" data-keys="4,r,f,c,5,t,g,v,6">左食指</button>
                            <button type="button" class="tut_finger_btn" data-label="雙手大拇指" data-desc="空白鍵（一聲）" data-keys=" ">大拇指</button>
                            <button type="button" class="tut_finger_btn" data-label="右手食指" data-desc="˙ ㄗ ㄘ ㄖ ㄧ ㄨ ㄙ ㄩ" data-keys="7,y,h,b,u,j,n,m">右食指</button>
                            <button type="button" class="tut_finger_btn" data-label="右手中指" data-desc="ㄚ ㄛ ㄜ ㄝ" data-keys="8,i,k,,">右中指</button>
                            <button type="button" class="tut_finger_btn" data-label="右手無名指" data-desc="ㄞ ㄟ ㄠ ㄡ" data-keys="9,o,l,.,0">右無名</button>
                            <button type="button" class="tut_finger_btn" data-label="右手小指" data-desc="ㄦ ㄣ ㄤ ㄥ 與右側標點" data-keys="-,p,;,/,[,],Backspace,Enter">右小指</button>
                        </div>
                        <div class="tut_finger_detail">點擊上方任一手指查看對應鍵位</div>
                    </div>
                `
            },
            {
                html: `
                    <h2 class="tut_title">指法小測驗</h2>
                    <p class="tut_lead">依畫面提示敲下對應鍵，測驗完即可完成本關。</p>
                    <div id="tut103_quiz"></div>
                `,
                interactive: {
                    type: "finger_quiz",
                    container_id: "tut103_quiz",
                    num_rounds: 5,
                    auto_finish: true
                }
            }
        ]
    },

    // ============================================================
    // 1-8-1：注音輸入選字教學 — OS 自動偵測切換＋精簡卡片＋選字模擬器
    // ============================================================
    "1-8-1": {
        count_stage_completion: true,
        screens: [
            {
                html: `
                    <div class="tut_head_with_os">
                        <h2 class="tut_title">注音選字訣竅</h2>
                        <div class="tut_os_tabs" role="tablist" aria-label="作業系統切換">
                            <button type="button" class="tut_os_tab_btn" data-os="win">Windows</button>
                            <button type="button" class="tut_os_tab_btn" data-os="mac">Mac</button>
                        </div>
                    </div>

                    <div class="tut_tip_grid">
                        <div class="tut_tip_card">
                            <div class="tut_tip_head">1. 鍵盤選字</div>
                            <div class="tut_os_pane" data-os="win">
                                <p>按 <kbd class="tut_kbd">↓</kbd> 或 <kbd class="tut_kbd">Space</kbd> 展開清單，直接按 <kbd class="tut_kbd">數字鍵</kbd> 選字。</p>
                            </div>
                            <div class="tut_os_pane is_hidden" data-os="mac">
                                <p>按 <kbd class="tut_kbd">Space</kbd> 展開清單，用 <kbd class="tut_kbd">數字鍵</kbd> 選字，手不離鍵盤。</p>
                            </div>
                        </div>

                        <div class="tut_tip_card">
                            <div class="tut_tip_head">2. 局部改字</div>
                            <p>未按 <kbd class="tut_kbd">Enter</kbd> 前，用 <kbd class="tut_kbd">←</kbd> <kbd class="tut_kbd">→</kbd> 移到錯字旁再按 <kbd class="tut_kbd">↓</kbd> 重選。</p>
                        </div>

                        <div class="tut_tip_card">
                            <div class="tut_tip_head">3. 雙手並按</div>
                            <p>「強（ㄑㄧㄤˊ）」可不限順序同時敲 <strong>ㄑ ㄧ ㄤ</strong> 再補聲調，輸入法會自動重排。</p>
                        </div>
                    </div>
                `
            },
            {
                prev_label: "← 回看選字訣竅",
                html: `
                    <h2 class="tut_title">選字實戰模擬</h2>
                    <div id="tut191_sim"></div>
                `,
                interactive: {
                    type: "ime_sim",
                    container_id: "tut191_sim",
                    done_text: "完成模擬！點擊下方按鈕領取經驗。"
                }
            }
        ]
    },

    // ============================================================
    // 2-1-0：鍵位教學－標點符號 — 2 頁（OS 速查網格 → 立即實打）
    // ============================================================
    "2-1-0": {
        count_stage_completion: true,
        screens: [
            {
                html: `
                    <div class="tut_head_with_os">
                        <h2 class="tut_title">常用全形標點速查</h2>
                        <div class="tut_os_tabs" role="tablist" aria-label="作業系統切換">
                            <button type="button" class="tut_os_tab_btn" data-os="win">Windows</button>
                            <button type="button" class="tut_os_tab_btn" data-os="mac">Mac</button>
                        </div>
                    </div>
                    <p class="tut_lead">已自動對應你的系統快捷鍵（可隨時切換），看過一遍後下一頁馬上實打一次：</p>

                    <div class="tut_os_pane" data-os="win">
                        <div class="tut_punct_grid">
                            <div class="tut_punct_card"><span class="tut_punct_char">，</span><span class="tut_punct_combo"><kbd class="tut_kbd">Ctrl</kbd> + <kbd class="tut_kbd">,</kbd></span></div>
                            <div class="tut_punct_card"><span class="tut_punct_char">。</span><span class="tut_punct_combo"><kbd class="tut_kbd">Ctrl</kbd> + <kbd class="tut_kbd">.</kbd></span></div>
                            <div class="tut_punct_card"><span class="tut_punct_char">、</span><span class="tut_punct_combo"><kbd class="tut_kbd">Ctrl</kbd> + <kbd class="tut_kbd">'</kbd></span></div>
                            <div class="tut_punct_card"><span class="tut_punct_char">「」</span><span class="tut_punct_combo"><kbd class="tut_kbd">Ctrl</kbd> + <kbd class="tut_kbd">[</kbd> + <kbd class="tut_kbd">↓</kbd></span></div>
                            <div class="tut_punct_card"><span class="tut_punct_char">：</span><span class="tut_punct_combo"><kbd class="tut_kbd">Ctrl</kbd> + <kbd class="tut_kbd">Shift</kbd> + <kbd class="tut_kbd">;</kbd></span></div>
                            <div class="tut_punct_card"><span class="tut_punct_char">？</span><span class="tut_punct_combo"><kbd class="tut_kbd">Ctrl</kbd> + <kbd class="tut_kbd">Shift</kbd> + <kbd class="tut_kbd">/</kbd></span></div>
                            <div class="tut_punct_card"><span class="tut_punct_char">！</span><span class="tut_punct_combo"><kbd class="tut_kbd">Ctrl</kbd> + <kbd class="tut_kbd">Shift</kbd> + <kbd class="tut_kbd">1</kbd></span></div>
                        </div>
                    </div>

                    <div class="tut_os_pane is_hidden" data-os="mac">
                        <div class="tut_punct_grid">
                            <div class="tut_punct_card"><span class="tut_punct_char">，</span><span class="tut_punct_combo"><kbd class="tut_kbd">Shift</kbd> + <kbd class="tut_kbd">,</kbd></span></div>
                            <div class="tut_punct_card"><span class="tut_punct_char">。</span><span class="tut_punct_combo"><kbd class="tut_kbd">Shift</kbd> + <kbd class="tut_kbd">.</kbd></span></div>
                            <div class="tut_punct_card"><span class="tut_punct_char">、</span><span class="tut_punct_combo"><kbd class="tut_kbd">'</kbd></span></div>
                            <div class="tut_punct_card"><span class="tut_punct_char">「」</span><span class="tut_punct_combo"><kbd class="tut_kbd">[</kbd> / <kbd class="tut_kbd">]</kbd></span></div>
                            <div class="tut_punct_card"><span class="tut_punct_char">：</span><span class="tut_punct_combo"><kbd class="tut_kbd">Shift</kbd> + <kbd class="tut_kbd">;</kbd></span></div>
                            <div class="tut_punct_card"><span class="tut_punct_char">？</span><span class="tut_punct_combo"><kbd class="tut_kbd">Shift</kbd> + <kbd class="tut_kbd">/</kbd></span></div>
                            <div class="tut_punct_card"><span class="tut_punct_char">！</span><span class="tut_punct_combo"><kbd class="tut_kbd">Shift</kbd> + <kbd class="tut_kbd">1</kbd></span></div>
                        </div>
                    </div>
                `
            },
            {
                prev_label: "← 回標點速查表",
                html: `
                    <h2 class="tut_title">標點符號實打練習</h2>
                    <p class="tut_lead">跟著鍵盤上的金框與輔助鍵提示，依序把常用標點各按過一次。</p>
                    <div id="tut210_practice"></div>
                `,
                interactive: {
                    type: "inline_key_practice",
                    container_id: "tut210_practice",
                    keys: ["「", "」", "、", "：", "？", "！", "，", "。"],
                    title: "標點符號練習",
                    auto_finish: true,
                    done_text: "太棒了！常用標點組合鍵都親手按過一遍了。"
                }
            }
        ]
    }
}
