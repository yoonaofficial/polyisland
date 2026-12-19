/*
 * progress-rewards.js — 有效學習時間、成績、XP/金幣、每日任務（首屏載入）
 * 調整獎勵數字先找 XP_、COIN_、DAILY_ 常數；不要把玩法渲染寫進這裡。
 */

            /* ===== 有效學習時間計時 =====
               規則：頁面在前景、未被閒置視窗暫停、且最近 ACTIVE_WINDOW_MS 內有點擊/按鍵/輸入，才每秒累計；
               單題最多計 ACTIVE_PER_QUESTION_CAP_SEC 秒。通關時間與學習總時數共用這份有效時間。 */
            const ACTIVE_WINDOW_MS = 30 * 1000;          // 最近 30 秒內有操作才計時
            const ACTIVE_PER_QUESTION_CAP_SEC = 60;      // 單題最多計 60 秒
            const FOCUS_PENDING_KEY_PREFIX = 'pending_focus_seconds_';

            let activeSecondsThisChallenge = 0;   // 本次挑戰累計的有效秒數（跨閒置暫停累加，即通關時間）
            let questionCreditSeconds = 0;        // 目前這一題已計入的秒數
            let lastMeaningfulActionAt = 0;
            let activeLastTickAt = 0;
            let activeLastCheckpointAt = 0;
            let pendingFocusSeconds = 0;          // 尚未寫入雲端的有效秒數
            let pendingFocusOwnerUid = null;
            let recoveredFocusUid = null;
            let activeTimeIntervalId = null;
            const __bestRecordCache = new Map();
            let __dailyTasksRenderSignature = '';

            function markMeaningfulAction() {
                lastMeaningfulActionAt = Date.now();
            }

            // 換題時呼叫：重置單題上限
            function onActiveQuestionChanged() {
                questionCreditSeconds = 0;
                markMeaningfulAction();
                refreshPeekCards();
            }

            function persistPendingFocusLocal() {
                if (!pendingFocusOwnerUid) return;
                try {
                    const key = FOCUS_PENDING_KEY_PREFIX + pendingFocusOwnerUid;
                    if (pendingFocusSeconds > 0) localStorage.setItem(key, String(pendingFocusSeconds));
                    else localStorage.removeItem(key);
                } catch (e) {}
            }

            function recoverPendingFocusLocal() {
                if (!currentUser) return;
                const uid = currentUser.uid;
                if (pendingFocusOwnerUid && pendingFocusOwnerUid !== uid) {
                    persistPendingFocusLocal();   // 換帳號：舊帳號的待寫入秒數先存回本機，不算給新帳號
                    pendingFocusSeconds = 0;
                    pendingFocusOwnerUid = null;
                }
                if (recoveredFocusUid === uid) return;
                recoveredFocusUid = uid;
                try {
                    const saved = Number(localStorage.getItem(FOCUS_PENDING_KEY_PREFIX + uid) || 0);
                    if (saved > 0) {
                        pendingFocusOwnerUid = uid;
                        pendingFocusSeconds += saved;   // 補寫上次中途離開、尚未送出的時間
                    }
                } catch (e) {}
            }

            function creditActiveSeconds(sec) {
                questionCreditSeconds += sec;
                activeSecondsThisChallenge += sec;
                if (!currentUser) return;
                if (pendingFocusOwnerUid && pendingFocusOwnerUid !== currentUser.uid) {
                    persistPendingFocusLocal();
                    pendingFocusSeconds = 0;
                }
                pendingFocusOwnerUid = currentUser.uid;
                pendingFocusSeconds += sec;
            }

            function activeTimeTick() {
                const now = Date.now();
                const delta = Math.min(2, Math.max(0, (now - activeLastTickAt) / 1000));   // 以實際經過時間計算，避免計時器誤差
                activeLastTickAt = now;

                if (!challengeSessionStartTime || isIdlePaused || document.hidden) return;
                if (now - lastMeaningfulActionAt > ACTIVE_WINDOW_MS) return;

                const room = ACTIVE_PER_QUESTION_CAP_SEC - questionCreditSeconds;
                if (room <= 0) return;
                creditActiveSeconds(Math.min(delta, room));

                // 每 15 秒把待寫入的時間存到本機，避免中途關閉瀏覽器遺失
                if (now - activeLastCheckpointAt >= 15000) {
                    activeLastCheckpointAt = now;
                    persistPendingFocusLocal();
                }
            }

            function ensureActiveTimeTracking() {
                if (activeTimeIntervalId) return;
                activeLastTickAt = Date.now();
                activeTimeIntervalId = setInterval(activeTimeTick, 1000);
            }

            function stopActiveTimeTracking() {
                if (!activeTimeIntervalId) return;
                clearInterval(activeTimeIntervalId);
                activeTimeIntervalId = null;
            }

            function startActiveTimeTracking() {
                activeSecondsThisChallenge = 0;
                questionCreditSeconds = 0;
                lastMeaningfulActionAt = Date.now();
                activeLastTickAt = Date.now();
                activeLastCheckpointAt = Date.now();
                recoverPendingFocusLocal();
                ensureActiveTimeTracking();
                flushFocusSeconds();   // 補寫上次遺留的時間（不等待）
            }

            ['pointerdown', 'keydown', 'input'].forEach(ev => {
                document.addEventListener(ev, markMeaningfulAction, { passive: true, capture: true });
            });
            // 不在首屏常駐 setInterval；進入關卡時才由 ensureActiveTimeTracking() 啟動。

            // 把待寫入的有效秒數寫入使用者的學習總時數（整數秒寫入，小數秒留待下次）
            async function flushFocusSeconds() {
                if (!currentUser || !window.currentUserData || pendingFocusOwnerUid !== currentUser.uid) {
                    persistPendingFocusLocal();
                    return;
                }
                const amount = Math.floor(pendingFocusSeconds);
                if (amount <= 0) return;
                pendingFocusSeconds -= amount;

                const ud = window.currentUserData;
                const currentTotal = Number(ud.focusSeconds || (ud.focusHours ? ud.focusHours * 3600 : 0));
                const updatedTotal = currentTotal + amount;
                ud.focusSeconds = updatedTotal;
                ud.focusHours = Number((updatedTotal / 3600).toFixed(4));
                addDailyFocusProgress(amount);

                const formattedText = formatFocusDurationText(updatedTotal);
                const dashFocus = byId('dash-focus-hours');
                const myAccountFocus = byId('myaccount-focus-text');
                setText(dashFocus, formattedText);
                setText(myAccountFocus, formattedText);
                persistPendingFocusLocal();

                try {
                    await db.collection("users").doc(currentUser.uid).set({
                        focusSeconds: firebase.firestore.FieldValue.increment(amount),
                        focusHours: Number((updatedTotal / 3600).toFixed(4)),
                        dailyTasks: ud.dailyTasks
                    }, { merge: true });
                } catch (e) {
                    console.error("更新專注秒數至雲端失敗:", e);
                    // 寫入失敗：退回待寫入並還原畫面，下次再補寫
                    pendingFocusSeconds += amount;
                    if (ud.dailyTasks) ud.dailyTasks.focusSeconds = Math.max(0, (ud.dailyTasks.focusSeconds || 0) - amount);
                    ud.focusSeconds = currentTotal;
                    ud.focusHours = Number((currentTotal / 3600).toFixed(4));
                    persistPendingFocusLocal();
                }
            }

            // 結算目前這段學習：寫入有效時間，回傳「本次挑戰累計有效秒數」（含閒置暫停前的各段）
            async function recordSessionFocusTime() {
                challengeSessionStartTime = null;
                stopActiveTimeTracking();
                const total = Math.round(activeSecondsThisChallenge);
                await flushFocusSeconds();
                return total;
            }

            function getModeTagText() {
                if (activeChallengeType === 'entry') return '(入門)';
                if (activeChallengeType === 'timed') return '(挑戰)';
                return '(練習)';
            }

            function getLocalDateString(d = new Date()) {
                const year = d.getFullYear();
                const month = String(d.getMonth() + 1).padStart(2, '0');
                const day = String(d.getDate()).padStart(2, '0');
                return `${year}-${month}-${day}`;
            }

            async function processDailyCheckIn(user, userData) {
                const todayStr = getLocalDateString();
                let history = Array.isArray(userData.checkInHistory) ? [...userData.checkInHistory] : [];
                let lastDateStr = userData.lastCheckInDate || null;
                let streak = userData.streakDays || 0;

                if (lastDateStr === todayStr) {
                    return { streakDays: streak, checkInHistory: history };
                }

                if (!lastDateStr) {
                    streak = 1;
                } else {
                    const lastDate = new Date(lastDateStr + "T00:00:00");
                    const todayDate = new Date(todayStr + "T00:00:00");
                    const diffDays = Math.round((todayDate - lastDate) / (1000 * 60 * 60 * 24));

                    if (diffDays === 1) streak += 1;
                    else if (diffDays > 1) streak = 1;
                }

                if (!history.includes(todayStr)) history.push(todayStr);

                userData.streakDays = streak;
                userData.lastCheckInDate = todayStr;
                userData.checkInHistory = history;
                userData.xp = (userData.xp || 0) + 20;

                try {
                    await db.collection("users").doc(user.uid).set({
                        streakDays: streak,
                        lastCheckInDate: todayStr,
                        checkInHistory: history,
                        xp: firebase.firestore.FieldValue.increment(20)
                    }, { merge: true });
                } catch (e) {
                    console.error("更新簽到紀錄失敗:", e);
                }

                // 連續學習天數達標加碼金幣
                const milestoneCoins = getStreakMilestoneCoins(streak);
                if (milestoneCoins > 0) {
                    await addCoins(milestoneCoins);
                    showCoinToast(`🔥 連續學習 ${streak} 天！獎勵 +${milestoneCoins} 金幣`);
                }

                return { streakDays: streak, checkInHistory: history };
            }

            const ProgressModel = {
                loadProgress: async (uid) => {
                    try {
                        const doc = await db.collection("users").doc(uid).get();
                        return doc.exists ? doc.data() : null;
                    } catch (error) {
                        console.error("載入進度失敗:", error);
                        return null;
                    }
                },
                saveProgress: async (uid, data) => {
                    try { await db.collection("users").doc(uid).set(data, { merge: true }); }
                    catch (e) { console.error("儲存失敗:", e); }
                },
                updateUnitProgress: async (uid, unit, lesson) => {
                    try {
                        if (!window.currentUserData.unitProgress) window.currentUserData.unitProgress = {};
                        window.currentUserData.unitProgress[`unit_${unit}`] = {
                            maxLesson: lesson,
                            maxStage: lesson,
                            updatedAt: firebase.firestore.FieldValue.serverTimestamp()
                        };
                        await db.collection("users").doc(uid).set({ "unitProgress": window.currentUserData.unitProgress }, { merge: true });
                    } catch (e) {
                        console.error("更新進度失敗:", e);
                    }
                }
            };

            function getRecordKey(lesson, mode, chalType, unitId = null) {
                const actualUnit = unitId || currentConfig.unit_id;
                return `${currentConfig.category}_${currentConfig.level}_${actualUnit}_${lesson}_${mode}_${chalType}`;
            }

            function getStoredBestRecord(lesson, mode, chalType, unitId = null) {
                const key = getRecordKey(lesson, mode, chalType, unitId);
                const cacheKey = `${currentUser ? currentUser.uid : 'guest'}|${key}`;
                if (__bestRecordCache.has(cacheKey)) return __bestRecordCache.get(cacheKey);
                const userScores = (window.currentUserData && window.currentUserData.modeScores) || {};
                let record = userScores[key] || null;
                if (!record) {
                    try {
                        record = JSON.parse(localStorage.getItem(`score_${key}`) || 'null');
                    } catch (e) {
                        record = null;
                    }
                }
                __bestRecordCache.set(cacheKey, record);
                return record;
            }

        async function saveChallengeScoreRecord(finalScore, elapsedSeconds = null) {
            const starInfo = calculateStars(finalScore);
            const key = getRecordKey(currentConfig.lesson, currentConfig.mode, activeChallengeType);
            const existingRecord = getStoredBestRecord(currentConfig.lesson, currentConfig.mode, activeChallengeType);
            const bestScore = existingRecord ? Math.max(existingRecord.score, finalScore) : finalScore;
            const bestStars = existingRecord ? Math.max(existingRecord.stars, starInfo.stars) : starInfo.stars;
            const bestStarLabel = calculateStars(bestScore).label;

            // 通關次數（獲得至少一顆星才算）：舊資料若已有星級，視為已通關 1 次
            let priorPassCount = 0;
            if (existingRecord) {
                priorPassCount = Number.isFinite(existingRecord.passCount)
                    ? existingRecord.passCount
                    : ((existingRecord.stars >= 1) ? 1 : 0);
            }

            let bestTime = existingRecord ? (existingRecord.bestTime || null) : null;
            if (starInfo.stars >= 1 && elapsedSeconds !== null && elapsedSeconds > 0) {
                if (bestTime === null || elapsedSeconds < bestTime) bestTime = elapsedSeconds;
            }

            const recordData = {
                score: bestScore,
                stars: bestStars,
                starLabel: bestStarLabel,
                lastScore: finalScore,
                bestTime: bestTime,
                lastTime: (starInfo.stars >= 1) ? elapsedSeconds : null,
                passCount: priorPassCount + (starInfo.stars >= 1 ? 1 : 0),
                updatedAt: Date.now()
            };

            localStorage.setItem(`score_${key}`, JSON.stringify(recordData));
            __bestRecordCache.set(`${currentUser ? currentUser.uid : 'guest'}|${key}`, recordData);
            bumpRoadmapVersion();

            if (!window.currentUserData.modeScores) window.currentUserData.modeScores = {};
            window.currentUserData.modeScores[key] = recordData;

            if (currentUser) {
                try {
                    await db.collection("users").doc(currentUser.uid).set({
                        modeScores: { [key]: recordData }
                    }, { merge: true });
                } catch (e) {
                    console.error("儲存成績至雲端失敗:", e);
                }
            }

            return { finalScore, starInfo, bestScore, bestStarLabel, bestTime, elapsedSeconds, priorPassCount };
        }

        // 查詢「所有人」在此關卡的最快通關時間（讀取各使用者已記錄的 modeScores.<key>.bestTime）
        async function fetchGlobalBestTime(recordKey) {
            try {
                const fp = new firebase.firestore.FieldPath('modeScores', recordKey, 'bestTime');
                const queryPromise = db.collection('users').where(fp, '>', 0).orderBy(fp, 'asc').limit(1).get();
                const timeoutPromise = new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 4000));
                const snap = await Promise.race([queryPromise, timeoutPromise]);
                if (!snap || snap.empty) return null;
                const doc = snap.docs[0];
                const time = Number(doc.get(fp));
                if (!(time > 0)) return null;
                return {
                    time: time,
                    name: doc.get('displayName') || '學生',
                    isMine: !!(currentUser && doc.id === currentUser.uid)
                };
            } catch (e) {
                console.warn("取得全站最快時間失敗:", e);
                return null;
            }
        }

        /* ===== 經驗值 / 金幣規則（想調整數字，只要改這裡） ===== */
        // 經驗值：第一次通過 / 重複刷題（第 1~3 次）/ 重複刷題超過 3 次（第 4 次起）
        const XP_FIRST_PASS     = { practice: 15, entry: 30, timed: 55, ladder: 40, ladderd: 40 };
        const XP_REPEAT         = { practice: 5,  entry: 10, timed: 15, ladder: 10, ladderd: 10 };
        const XP_REPEAT_OVER_3  = { practice: 1,  entry: 2,  timed: 5, ladder: 3, ladderd: 3 };
        // 金幣：過關一 / 二 / 三顆星的獎勵（索引 = 星數）
        const COIN_REWARD_BY_STARS = { practice: [0, 5, 5, 10], entry: [0, 10, 10, 15], timed: [0, 15, 15, 20], ladder: [0, 10, 15, 20], ladderd: [0, 15, 20, 25] };
        // 金幣：每次進入模式的花費
        const COIN_ENTRY_COST   = { practice: 5, entry: 10, timed: 15, ladder: 10, ladderd: 10 };
        // 尚未有金幣紀錄的帳號起始金幣：0（需先完成「關卡任務」賺取金幣，才能進入有入場費的模式）
        const STARTING_COINS = 0;
        // 完成「關卡任務」（語法介紹 + 隨堂測驗全對）首次通關可獲得的金幣
        const GRAMMAR_TASK_COIN_REWARD = 5;
        let lastEntryCoinCost = 0;   // 最近一次進入模式實際扣的金幣（結算視窗顯示用）

        function showCoinToast(message) {
            let el = byId('coin-toast');
            if (!el) {
                el = document.createElement('div');
                el.id = 'coin-toast';
                el.className = 'coin-toast';
                document.body.appendChild(el);
            }
            setText(el, message);
            setClass(el, 'show', true);
            clearTimeout(showCoinToast._t);
            showCoinToast._t = setTimeout(() => setClass(el, 'show', false), 2400);
        }

        function calcPassXp(type, priorPassCount) {
            const t = (XP_FIRST_PASS[type] !== undefined) ? type : 'practice';
            if (priorPassCount <= 0) return XP_FIRST_PASS[t];
            if (priorPassCount <= 3) return XP_REPEAT[t];
            return XP_REPEAT_OVER_3[t];
        }

        function calcPassCoins(type, stars) {
            const arr = COIN_REWARD_BY_STARS[type] || COIN_REWARD_BY_STARS.practice;
            return arr[Math.max(0, Math.min(3, stars))] || 0;
        }

        function getUserCoins() {
            const c = window.currentUserData ? window.currentUserData.coins : undefined;
            return (typeof c === 'number' && isFinite(c)) ? c : STARTING_COINS;
        }

        function updateCoinDisplay() {
            const coinText = window.currentUserData ? getUserCoins() : 0;
            setText(byId('lbl-coins'), coinText);
            setText(byId('myaccount-coins'), coinText);
        }

        async function persistCoins() {
            if (!currentUser || !window.currentUserData) return;
            try {
                await db.collection('users').doc(currentUser.uid).set({ coins: getUserCoins() }, { merge: true });
            } catch (e) {
                console.error("更新金幣失敗:", e);
                showCoinToast("⚠️ 金幣同步雲端失敗，請檢查網路或資料庫權限");
            }
        }

        async function addCoins(amount) {
            if (!currentUser || !window.currentUserData) return;
            window.currentUserData.coins = Math.max(0, getUserCoins() + amount);
            updateCoinDisplay();
            await persistCoins();
        }

        // 進入模式前先跳出確認視窗：玩家按「確定進入」才扣金幣並正式進入
        let pendingEntryPayment = null;
        const ENTRY_MODE_NAMES = { practice: '練習模式', entry: '入門模式', timed: '挑戰模式', ladder: '關卡挑戰', ladderd: '關卡挑戰' };

        function requestEntryPayment(type, onProceed) {
            if (!currentUser || !window.currentUserData) { onProceed(); return; }
            const cost = COIN_ENTRY_COST[type] || 0;
            if (cost <= 0) { onProceed(); return; }

            const have = getUserCoins();
            const enough = have >= cost;
            pendingEntryPayment = { type: type, onProceed: onProceed };

            byId('lbl-coin-confirm-title').innerText = `進入${ENTRY_MODE_NAMES[type] || '關卡'}`;
            byId('lbl-coin-confirm-cost').innerText = `-${cost} 金幣`;
            byId('lbl-coin-confirm-detail').innerText = enough
                ? `目前持有 ${have} 金幣，進入後剩餘 ${have - cost} 金幣`
                : `目前只有 ${have} 金幣，還差 ${cost - have} 金幣\n完成每日任務或關卡任務就能賺金幣！`;
            byId('lbl-coin-confirm-detail').style.whiteSpace = 'pre-line';
            byId('btn-coin-confirm-ok').style.display = enough ? 'block' : 'none';
            byId('btn-coin-confirm-tasks').style.display = enough ? 'none' : 'block';
            openModal('modal-coin-confirm');
        }

        function confirmEntryPayment() {
            const pend = pendingEntryPayment;
            if (!pend) return;
            pendingEntryPayment = null;   // 先清掉，避免連點重複扣款
            closeModal('modal-coin-confirm');
            if (!chargeEntryCoins(pend.type)) return;   // 再確認一次餘額並正式扣款
            pend.onProceed();
        }

        function cancelEntryPayment() {
            pendingEntryPayment = null;
            closeModal('modal-coin-confirm');
        }

        function openTasksFromCoinConfirm() {
            cancelEntryPayment();
            openDailyTasksModal();
        }

        // 進入模式時扣金幣；金幣不足回傳 false（不進入）
        function chargeEntryCoins(type) {
            if (!currentUser || !window.currentUserData) return true;
            const cost = COIN_ENTRY_COST[type] || 0;
            const have = getUserCoins();
            if (have < cost) {
                handleInsufficientCoins(cost, have);
                return false;
            }
            window.currentUserData.coins = have - cost;
            lastEntryCoinCost = cost;
            updateCoinDisplay();
            persistCoins();   // 不等待雲端寫入，避免延遲進入關卡
            return true;
        }

        /* ===== 每日經濟：登入獎勵 / 每日任務 / 過關金幣上限（想調整數字，只要改這裡） ===== */
        const DAILY_LOGIN_COINS = 100;          // 每日登入獎勵
        const DAILY_CLEAR_COIN_CAP = 40;       // 每日「過關金幣」上限（超過後過關不再給金幣，入場費照扣）
        const DAILY_CHEST_COINS = 10;          // 完成全部每日任務的寶箱獎勵
        const STREAK_MILESTONES = [            // 連續學習天數達標加碼
            { days: 3, coins: 15 }, { days: 7, coins: 30 }, { days: 14, coins: 50 }, { days: 30, coins: 100 }
        ];
        const DAILY_TASKS = [
            { id: 'runs',  field: 'runs',         icon: 'fa-flag-checkered', color: 'var(--duo-blue)',   title: '勤練習：完成 2 次關卡', hint: '不論幾顆星，完成就算！', target: 2,   reward: 10, kind: 'count' },
            { id: 'focus', field: 'focusSeconds', icon: 'fa-stopwatch',      color: 'var(--duo-purple)', title: '專注學習 10 分鐘',      hint: '認真作答才會計時喔',     target: 600, reward: 10, kind: 'minutes' },
            { id: 'star',  field: 'starRuns',     icon: 'fa-star',           color: 'var(--duo-gold)',   title: '小小成就：拿到 1 顆星以上', hint: '答題率超過 50% 就有星星', target: 1, reward: 10, kind: 'count' }
        ];

        function getStreakMilestoneCoins(streak) {
            const m = STREAK_MILESTONES.find(x => x.days === streak);
            if (m) return m.coins;
            if (streak > 30 && streak % 30 === 0) return 100;
            return 0;
        }

        function getNextStreakMilestone(streak) {
            const m = STREAK_MILESTONES.find(x => x.days > streak);
            if (m) return m;
            return { days: (Math.floor(streak / 30) + 1) * 30, coins: 100 };
        }

        // 每日重置時間：凌晨 4 點（凌晨 0~4 點仍算「前一天」）
        const DAILY_RESET_HOUR = 4;
        function getDailyResetDateString() {
            return getLocalDateString(new Date(Date.now() - DAILY_RESET_HOUR * 60 * 60 * 1000));
        }

        // 取得今天的每日狀態；跨過凌晨 4 點會自動重置
        function getDailyTasksState() {
            const ud = window.currentUserData;
            if (!ud) return null;
            const today = getDailyResetDateString();
            if (!ud.dailyTasks || ud.dailyTasks.date !== today) {
                ud.dailyTasks = {
                    date: today, loginClaimed: false, clearCoins: 0,
                    runs: 0, focusSeconds: 0, starRuns: 0,
                    claimed: { runs: false, focus: false, star: false, chest: false }
                };
            }
            if (!ud.dailyTasks.claimed) ud.dailyTasks.claimed = { runs: false, focus: false, star: false, chest: false };
            return ud.dailyTasks;
        }

        function isDailyTaskDone(st, t) {
            return (Number(st[t.field]) || 0) >= t.target;
        }

        async function persistDailyTasks() {
            if (!currentUser || !window.currentUserData || !window.currentUserData.dailyTasks) return;
            try {
                await db.collection('users').doc(currentUser.uid).set({ dailyTasks: window.currentUserData.dailyTasks }, { merge: true });
            } catch (e) { console.error("更新每日任務失敗:", e); }
        }

        function updateDailyTaskBadge() {
            const dot = byId('daily-task-dot');
            if (!dot) return;
            let show = false;
            const st = getDailyTasksState();
            if (st) {
                const taskClaimable = DAILY_TASKS.some(t => isDailyTaskDone(st, t) && !st.claimed[t.id]);
                const chestReady = DAILY_TASKS.every(t => isDailyTaskDone(st, t)) && !st.claimed.chest;
                show = taskClaimable || chestReady;
            }
            setDisplay(dot, show ? 'block' : 'none');
        }

        function notifyDailyTaskDone(t) {
            showCoinToast(`✅ 每日任務完成：${t.title}！回地圖點 🎁 領獎勵`);
        }

        // 每完成一次關卡呼叫（stars = 本次星數，0 代表沒拿到星星也算完成一次）
        function recordDailyProgressAfterRun(stars) {
            const st = getDailyTasksState();
            if (!st) return;
            const before = DAILY_TASKS.map(t => isDailyTaskDone(st, t));
            st.runs += 1;
            if (stars >= 1) st.starRuns += 1;
            DAILY_TASKS.forEach((t, i) => {
                if (!before[i] && isDailyTaskDone(st, t)) notifyDailyTaskDone(t);
            });
            updateDailyTaskBadge();
            persistDailyTasks();
        }

        // 有效學習秒數寫入時同步累計（由 flushFocusSeconds 呼叫）
        function addDailyFocusProgress(sec) {
            const st = getDailyTasksState();
            if (!st) return;
            const t = DAILY_TASKS.find(x => x.id === 'focus');
            const wasDone = isDailyTaskDone(st, t);
            st.focusSeconds += sec;
            if (!wasDone && isDailyTaskDone(st, t)) notifyDailyTaskDone(t);
            updateDailyTaskBadge();
        }

        async function claimDailyLoginBonus() {
            if (!currentUser || !window.currentUserData) return;
            const st = getDailyTasksState();
            if (st.loginClaimed) { updateDailyTaskBadge(); return; }
            st.loginClaimed = true;
            await addCoins(DAILY_LOGIN_COINS);
            await persistDailyTasks();

            const streak = Number(window.currentUserData.streakDays) || 0;
            const next = getNextStreakMilestone(streak);
            byId('lbl-daily-login-coins').innerText = `+${DAILY_LOGIN_COINS} 金幣`;
            byId('lbl-daily-login-streak').innerText =
                `連續學習 ${streak} 天｜再學 ${Math.max(1, next.days - streak)} 天，額外獎勵 +${next.coins} 金幣`;
            openModal('modal-daily-login');
            updateDailyTaskBadge();
        }

        async function claimDailyTask(id) {
            const st = getDailyTasksState();
            if (!st || st.claimed[id]) return;
            let reward = 0;
            if (id === 'chest') {
                if (!DAILY_TASKS.every(t => isDailyTaskDone(st, t))) return;
                reward = DAILY_CHEST_COINS;
            } else {
                const t = DAILY_TASKS.find(x => x.id === id);
                if (!t || !isDailyTaskDone(st, t)) return;
                reward = t.reward;
            }
            st.claimed[id] = true;   // 先標記，避免連點重複領取
            await addCoins(reward);
            await persistDailyTasks();
            showCoinToast(`🎉 領取成功 +${reward} 金幣`);
            renderDailyTasksModal();
            updateDailyTaskBadge();
        }

        function renderDailyTasksModal() {
            const st = getDailyTasksState();
            const list = byId('daily-task-list');
            const footer = byId('daily-task-footer');
            if (!st || !list) return;
            const signature = JSON.stringify([
                st.date, st.runs, st.focusSeconds, st.starRuns, st.clearCoins, st.claimed,
                window.currentUserData.streakDays || 0
            ]);
            if (__dailyTasksRenderSignature === signature && list.childElementCount > 0) return;
            __dailyTasksRenderSignature = signature;

            const rowHtml = (icon, color, title, hint, pct, progressLabel, done, claimed, claimId, reward) => {
                let right;
                if (claimed) right = `<span style="color:#16a34a; font-weight:900; font-size:0.85rem; white-space:nowrap;">✔ 已領取</span>`;
                else if (done) right = `<button class="btn-3d btn-3d-primary" onclick="claimDailyTask('${claimId}')" style="padding:8px 12px; font-size:0.85rem; white-space:nowrap;">領取 +${reward}</button>`;
                else right = `<span style="color:var(--duo-gold); font-weight:900; font-size:0.85rem; white-space:nowrap;"><i class="fa-solid fa-circle-dollar-to-slot"></i> +${reward}</span>`;
                return `<div style="display:flex; align-items:center; gap:10px; padding:12px; border:2px solid ${done ? '#bbf7d0' : '#e2e8f0'}; background:${done ? '#f0fdf4' : '#fff'}; border-radius:14px; text-align:left;">
                    <div style="width:38px; height:38px; border-radius:50%; background:#f1f5f9; display:flex; align-items:center; justify-content:center; flex-shrink:0;"><i class="fa-solid ${icon}" style="color:${color};"></i></div>
                    <div style="flex:1; min-width:0;">
                        <div style="font-weight:900; color:#1e293b; font-size:0.95rem;">${title}</div>
                        <div style="font-size:0.75rem; color:#94a3b8; font-weight:700; margin-bottom:5px;">${hint}</div>
                        <div style="height:8px; background:#e2e8f0; border-radius:99px; overflow:hidden;"><div style="width:${pct}%; height:100%; background:var(--duo-green);"></div></div>
                        <div style="font-size:0.72rem; color:#64748b; font-weight:800; margin-top:3px;">${progressLabel}</div>
                    </div>
                    ${right}
                </div>`;
            };

            let html = '';
            DAILY_TASKS.forEach(t => {
                const cur = Number(st[t.field]) || 0;
                const done = cur >= t.target;
                const pct = Math.min(100, Math.round(cur / t.target * 100));
                const label = (t.kind === 'minutes')
                    ? `${Math.min(Math.floor(cur / 60), t.target / 60)} / ${t.target / 60} 分鐘`
                    : `${Math.min(cur, t.target)} / ${t.target}`;
                html += rowHtml(t.icon, t.color, t.title, t.hint, pct, label, done, !!st.claimed[t.id], t.id, t.reward);
            });

            const doneCount = DAILY_TASKS.filter(t => isDailyTaskDone(st, t)).length;
            const allDone = doneCount === DAILY_TASKS.length;
            html += rowHtml('fa-gift', 'var(--duo-green)', '🎁 每日寶箱', '完成以上全部任務就能開啟',
                Math.round(doneCount / DAILY_TASKS.length * 100), `${doneCount} / ${DAILY_TASKS.length} 個任務`,
                allDone, !!st.claimed.chest, 'chest', DAILY_CHEST_COINS);
            list.innerHTML = html;

            const streak = Number(window.currentUserData.streakDays) || 0;
            const next = getNextStreakMilestone(streak);
            footer.innerHTML =
                `<div><i class="fa-solid fa-circle-dollar-to-slot" style="color:var(--duo-gold);"></i> 今日過關金幣：${Math.min(st.clearCoins, DAILY_CLEAR_COIN_CAP)} / ${DAILY_CLEAR_COIN_CAP}（明天重新計算）</div>` +
                `<div><i class="fa-solid fa-fire" style="color:var(--duo-red);"></i> 連續學習 ${streak} 天，第 ${next.days} 天可得 +${next.coins} 金幣</div>`;
        }

        function openDailyTasksModal() {
            if (!window.currentUserData) return;
            renderDailyTasksModal();
            openModal('modal-daily-tasks');
        }

        // 金幣不足：引導玩家去賺金幣（日後的「購買金幣」入口也放在這裡）
        function handleInsufficientCoins(cost, have) {
            const goTasks = confirm(
                `金幣不足！進入此模式需要 ${cost} 枚金幣，你目前有 ${have} 枚。\n\n` +
                `💡 賺金幣小撇步：\n・完成「每日任務」領金幣\n・完成「關卡任務」（語法測驗全對）\n・明天登入再領每日獎勵\n\n要現在查看每日任務嗎？`
            );
            if (goTasks) openDailyTasksModal();
        }

        async function addXP(amount) {
            if (!currentUser || !window.currentUserData) return;
            window.currentUserData.xp = (window.currentUserData.xp || 0) + amount;
            renderUserInfo();
            try {
                await db.collection('users').doc(currentUser.uid).set({ xp: firebase.firestore.FieldValue.increment(amount) }, { merge: true });
            } catch (e) { console.error("更新 XP 失敗:", e); }
        }
