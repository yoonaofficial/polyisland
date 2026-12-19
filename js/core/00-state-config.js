/*
 * 00-state-config.js — API 設定、全域狀態、玩法說明文字（首屏載入）
 * 改 API 網址、預設語言/程度、跨模式共用狀態時看這裡。
 * 單一模式的暫時狀態也集中在此，避免延遲載入前出現未定義變數。
 */

            const AUTH_WHITELIST_API = "https://script.google.com/macros/s/AKfycbw_M7IruZjeXV70lJb7CoaeRUYKsNus7-_ZsvjM_00I_ovqmo3SmJO6ZE5G54-OGP1H/exec";

            const API_URLS = {
                korean: "https://script.google.com/macros/s/AKfycbxNtJt1URgct9-T_yzXowKGvHeM5l17NiwviOs8ySwIbrdWD6zfctdCCx7YpMu3P7zG/exec",
                japanese: "https://script.google.com/macros/s/AKfycbxQirnmmcIOXE3aEGSUHlJ62jvB18rLx4N6QXgN8PO53DZJGwGe1lPnNXUjjYZj01gskg/exec",
                english: ""
            };

            let currentUser = null;
            window.currentUserData = null;

            let currentConfig = {
                mode: 'shadow',
                category: localStorage.getItem('preferred_learn_category') || 'korean',
                level: '1A',
                unit_id: '1',
                lesson: '1',
                lang: localStorage.getItem('preferred_user_lang') || 'zh'
            };

            let rawShadowData = [];  
            let rawBlocksData = [];  
            let globalGrammarData = []; 
            let rawDialogueData = []; 
            let rawWordData = [];

            // 3D 單字卡專屬變數
            let flashcardList = [];
            let flashcardIndex = 0;
            let flashcardPronMode = 'kr';

            let questions = [];
            let currentIndex = 0;
            let recognition = null;
            let isRecording = false;
            let isToggling = false; 
            let selectedBlockIndices = [];
            let blockInputMode = 'click';
            let draggedBlockOrderIndex = null;

            let isSentenceKeywordMode = false;
            let isSentenceChallengeMode = false;
            let challengeSessionStartTime = null;

            let mediaRecorder = null;
            let recordedAudioChunks = [];
            let userRecordedAudioUrl = null;
            let lastRecognizedSpeechText = "";

            // 對話挑戰變數
            let chatRounds = [];
            let chatRoundIndex = 0;
            let chatRole = 'A';
            let isChatChallengeMode = false;
            let chatRoundPassed = false;
            let isBubbleARevealed = false;
            let isBubbleBRevealed = false;

            let wordQuestions = [];
            let wordIndex = 0;
            let currentWordPronMode = 'kr_pron';

            // 字母臨摹專屬變數
            let traceQuestions = [];
            let traceIndex = 0;
            let currentTraceCanvas = null;
            let currentTraceCtx = null;
            let traceGuideCanvas = null;
            let traceGuideCtx = null;
            let traceStrokes = [];
            let isDrawingTrace = false;
            let currentTraceStrokeIndex = 0;

            let isCurrentQuestionAnswered = false;
            let currentChallengeScore = 0;
            let pointsPerQuestion = 10;
            let passedSubQuestions = new Set();
            let totalChallengeQuestions = 0;

            let activeChallengeType = 'practice';
            let challengeTimerInterval = null;
            let challengeTimeRemaining = 300;
            let pendingLesson = null;
            let pendingMode = null;

            let currentGrammarItem = null;
            let currentDialogIndex = 0;
            let userGrammarAnswers = [];
            let activeBlankIndex = 0;
            let typewriterTimer = null;
            let isTypewriterTyping = false;
            let currentFullDialogText = "";
            let grammarQuizIndex = 0;
            let isGrammarQuizSubmitted = false;
            let grammarInputMode = 'click';

            let currentRankSubTab = 'global';
            let fireworksAnimationId = null;

            let idleTimer = null;
            const IDLE_LIMIT_MS = 90 * 1000;
            let isIdlePaused = false;

            // 全局音訊播放實例，防止多重重疊並提供健全播放管理
            let currentAudioInstance = null;
            let activeSpeechUtterance = null;
            let isStartingRecording = false;
            let micGraceUntil = 0; // 麥克風授權視窗期間不判定離開畫面；audio.js 延遲載入，所以先宣告在這裡
            let cachedVoices = [];

            const GUIDE_DETAILS_MAP = {
                'grammar': {
                    title: '📘 關卡任務玩法說明',
                    content: `
                        <strong>1. 觀念導讀：</strong> 進入關卡後會先播放語法說明與對話情境，點擊對話框可立即完成文字打字機。<br>
                        <strong>2. 例句聆聽：</strong> 只要題目內有例句，下方即會自動生成語音播放按鈕，點擊可隨時聆聽標準示範。<br>
                        <strong>3. 進入測驗：</strong> 觀念讀完後點擊「進入隨堂測驗」展開「小試身手」實戰造句填空。<br>
                        <strong>4. 多元作答：</strong> 支援「點選字塊」或點擊右下方鍵盤圖示切換為「鍵盤打字輸入」，按 Enter 即可快速送出答案！<br>
                        <strong>5. 檢查訂正：</strong> 送出答案後，若答錯會在填空右側單行提示正確答案，並可隨時點擊「再來一次」。<br>
                        <strong>6. 自由重練：</strong> 點擊再來一次可自由選擇「再挑戰一次」重新做題，或「再學習一次」從頭複習觀念！
                    `
                },
                'trace': {
                    title: '✍️ 字母臨摹玩法說明',
                    content: `
                        <strong>1. 筆劃驗證：</strong> 畫面標示目前筆劃與總筆劃數，並以青色光圈指示該筆起點。<br>
                        <strong>2. 依序書寫：</strong> 必須依照標準筆順與方向落筆，劃一橫或亂劃將無法通過評判。<br>
                        <strong>3. 聆聽發音：</strong> 點擊喇叭按鈕可重複聆聽字母的標準發音。<br>
                        <strong>4. 筆劃修改：</strong> 寫錯時可點選「上一筆」復原，或點「重寫」清空畫布重新練習。<br>
                        <strong>5. 驗證完成：</strong> 每筆皆正確且完成全部筆劃後，系統將自動評判合格並推進下一題！
                    `
                },
                'word_shadow': {
                    title: '🎙️ 單字跟讀玩法說明',
                    content: `
                        <strong>1. 單字列表：</strong> 點單字跟讀先看本關單字列表，右邊播放鍵可聽發音，中文在按鍵下方。<br>
                        <strong>2. 三階模式：</strong> 標準路線先熱身，每題由第 1 階爬到第 3 階；直接挑戰跳過熱身，0 星扣 1 顆愛心。<br>
                        <strong>3. 聆聽示範：</strong> 點擊喇叭按鈕聆聽單字正確發音與音調。<br>
                        <strong>2. 開始錄音：</strong> 點擊紅色麥克風圖示後，對準手機清晰念出畫面中的單字。<br>
                        <strong>3. 停止辨識：</strong> 再次點擊麥克風完成錄音，系統將即時比對語音文字。<br>
                        <strong>4. 比對答案：</strong> 可自由重新錄音，滿意後點擊「比對答案」按鈕進行精準評分。<br>
                        <strong>5. 評分判定：</strong> 系統判定發音合格後將自動解鎖並點亮通關下一題。<br>
                        <strong>6. 挑戰結算：</strong> 全數單字完成後將統計耗時並結算星級榮譽！
                    `
                },
                'word_choice': {
                    title: '📝 單字選擇玩法說明',
                    content: `
                        <strong>1. 三階模式：</strong> 標準路線先熱身，每題由第 1 階爬到第 3 階；直接挑戰跳過熱身，0 星扣 1 顆愛心。<br>
                        <strong>2. 查看題目：</strong> 觀察畫面中央出現的單字題目與語音發音。<br>
                        <strong>2. 聽音辨義：</strong> 點擊喇叭按鈕多聽幾次外語標準聲調示範。<br>
                        <strong>3. 模式作答：</strong> 練習與入門模式下直接點選選項卡片；挑戰模式下則使用鍵盤敲入正確答案並按 Enter 送出！<br>
                        <strong>4. 即時反饋：</strong> 系統會立刻判定對錯，答對會出現鼓勵讚賞。<br>
                        <strong>5. 錯題標記：</strong> 若選錯或打錯系統會自動標註正確答案並播放發音示範。<br>
                        <strong>6. 累積分數：</strong> 連續答對題目即可提高本次挑戰總星級！
                    `
                },
                'shadow': {
                    title: '🎧 句子跟讀玩法說明',
                    content: `
                        <strong>1. 三階模式：</strong> 標準路線先熱身，每題由第 1 階爬到第 3 階；直接挑戰跳過熱身，0 星扣 1 顆愛心。<br>
                        <strong>2. 整句聆聽：</strong> 點擊藍色喇叭聆聽整句完整語調與斷句。<br>
                        <strong>2. 練習開口：</strong> 點擊紅色錄音按鈕，模仿母語人士的語速念出整句。<br>
                        <strong>3. 自由重錄：</strong> 錄音結束後會顯示辨識結果，未評分前可重複點擊麥克風重新錄音！<br>
                        <strong>4. 比對答案：</strong> 確定錄音無誤後點擊「比對答案」進行評分並標記錯字。<br>
                        <strong>5. 提示切換：</strong> 挑戰模式預設顯示提示，並隱藏播放按鈕與正確解答；點擊「顯示正確答案與翻譯」可自由展開查看！<br>
                        <strong>6. 星級通關：</strong> 完成全數句子後結算成績並獲取豐富經驗值 (XP)！
                    `
                },
                'blocks': {
                    title: '🧩 字塊重組玩法說明',
                    content: `
                        <strong>1. 三階模式：</strong> 標準路線先熱身，每題由第 1 階爬到第 3 階；直接挑戰跳過熱身，0 星扣 1 顆愛心。<br>
                        <strong>2. 標題引導：</strong> 0A 入門模式顯示「請將聽到的字母依序找出來」，挑戰模式顯示「完成單字」；其他程度入門與練習顯示「請將聽到的內容完成句子」，挑戰模式顯示「完成句子」！<br>
                        <strong>2. 聽音辨義：</strong> 挑戰模式與入門模式預設播放音檔，隱藏中文翻譯；回答完畢後將自動顯示完整翻譯與正解！<br>
                        <strong>3. 鍵盤輸入：</strong> 挑戰模式強制鎖定為鍵盤打字輸入作答，挑戰打字手速與拼寫精準度！<br>
                        <strong>4. 自由切換：</strong> 練習與入門模式可點選檢查答案旁的鍵盤/字塊圖標自由切換作答方式。<br>
                        <strong>5. 拖曳換位：</strong> 點選字塊後若順序有誤，可直接拖拉更換位置，點擊亦可退回。<br>
                        <strong>6. 檢查答案：</strong> 組出或打出完整句子後點擊綠色「檢查答案」按鈕！
                    `
                },
                'sentence_chat': {
                    title: '💬 對話挑戰玩法說明',
                    content: `
                        <strong>1. 雙向訓練：</strong> 挑戰全程一律先由【角色 A】開始（發起提問聆聽回覆），全部完成後自動進入【角色 B】（聽對方提問念出回答）。<br>
                        <strong>2. 氣泡對話：</strong> 畫面以生動的氣泡對話框呈現（上方天藍色為提問、下方米黃色為回答）。<br>
                        <strong>3. 重新錄音：</strong> 錄完音後可隨時再次點擊麥克風重錄，確認滿意後再點擊「比對答案」進行評分！<br>
                        <strong>4. 依序通關：</strong> 需連續完成角色 A 與角色 B 兩輪練習，才能完成整組對話挑戰！
                    `
                }
            };

            const PRAISE_PASS_MESSAGES = [
                "🏆 太棒了！",
                "做得好！",
                "✨ 不錯唷！"
            ];

            const RETRY_FAIL_MESSAGES = [
                "🎯 再接再勵！",
                "差一點點！"
            ];

