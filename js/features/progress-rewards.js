/*
 * progress-rewards.js — 有效學習時間、成績、XP/金幣、每日任務（首屏載入）
 * 調整獎勵數字先找 XP_、COIN_、DAILY_ 常數；不要把玩法渲染寫進這裡。
 */

            /* ===== 有效學習時間計時 =====
               規則：只在關卡學習畫面、頁面前景、未閒置暫停，且最近 15 秒內有操作才累計；
               超過 15 秒沒動作就停止，恢復操作後不補算。時間先留在本次挑戰，
               只有看到結算畫面才寫入總學習時間；中途退出整場不保留。 */
            const ACTIVE_WINDOW_MS = 15 * 1000;
            const LEARNING_STEP_IDS = new Set(['step-grammar','step-quiz-blocks','step-quiz-ld-card','step-quiz-sentence-chat','step-quiz-shadow','step-quiz-trace','step-quiz-word-choice','step-quiz-word-shadow']);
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
                // 新規則：未到結算的時間不保留，舊版遺留的待寫入秒數直接清除。
                pendingFocusSeconds = 0;
                pendingFocusOwnerUid = currentUser ? currentUser.uid : null;
                recoveredFocusUid = currentUser ? currentUser.uid : null;
                if (currentUser) {
                    try { localStorage.removeItem(FOCUS_PENDING_KEY_PREFIX + currentUser.uid); } catch (e) {}
                }
            }
            function isLearningScreenActive() {
                const active = document.querySelector('.step-page.active');
                return !!active && LEARNING_STEP_IDS.has(active.id) &&
                    !(document.getElementById('profile-view') && !document.getElementById('profile-view').classList.contains('hidden'));
            }

            function creditActiveSeconds(sec) {
                questionCreditSeconds += sec;
                activeSecondsThisChallenge += sec;
            }

            function activeTimeTick() {
                const now = Date.now();
                const delta = Math.min(2, Math.max(0, (now - activeLastTickAt) / 1000));   // 以實際經過時間計算，避免計時器誤差
                activeLastTickAt = now;

                if (!challengeSessionStartTime || isIdlePaused || document.hidden || !isLearningScreenActive()) return;
                const busyLearning = isRecording || isStartingRecording ||
                    (typeof currentAudioInstance !== 'undefined' && currentAudioInstance && !currentAudioInstance.paused) ||
                    ('speechSynthesis' in window && window.speechSynthesis.speaking);
                if (busyLearning) lastMeaningfulActionAt = now;
                if (now - lastMeaningfulActionAt > ACTIVE_WINDOW_MS) return;

                const room = ACTIVE_PER_QUESTION_CAP_SEC - questionCreditSeconds;
                if (room <= 0) return;
                creditActiveSeconds(Math.min(delta, room));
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
            }

            ['pointerdown', 'keydown', 'input'].forEach(ev => {
                document.addEventListener(ev, markMeaningfulAction, { passive: true, capture: true });
            });
            // 不在首屏常駐 setInterval；進入關卡時才由 ensureActiveTimeTracking() 啟動。

            // 把待寫入的有效秒數寫入使用者的學習總時數（整數秒寫入，小數秒留待下次）
            async function flushFocusSeconds(amountOverride) {
                if (!currentUser || !window.currentUserData) return;
                const amount = Math.floor(amountOverride === undefined ? pendingFocusSeconds : amountOverride);
                if (amount <= 0) return;
                if (amountOverride === undefined) pendingFocusSeconds -= amount;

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
                    if (ud.dailyTasks) ud.dailyTasks.focusSeconds = Math.max(0, (ud.dailyTasks.focusSeconds || 0) - amount);
                    ud.focusSeconds = currentTotal;
                    ud.focusHours = Number((currentTotal / 3600).toFixed(4));
                }
            }

            // 結算目前這段學習：寫入有效時間，回傳「本次挑戰累計有效秒數」（含閒置暫停前的各段）
            async function recordSessionFocusTime(commit = true) {
                challengeSessionStartTime = null;
                stopActiveTimeTracking();
                const total = Math.round(activeSecondsThisChallenge);
                activeSecondsThisChallenge = 0;
                questionCreditSeconds = 0;
                if (commit && total > 0) await flushFocusSeconds(total);
                return commit ? total : 0;
            }
            function discardSessionFocusTime() {
                challengeSessionStartTime = null;
                stopActiveTimeTracking();
                activeSecondsThisChallenge = 0;
                questionCreditSeconds = 0;
                pendingFocusSeconds = 0;
                persistPendingFocusLocal();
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
        const COIN_REWARD_BY_STARS = { practice: [0, 20, 30, 50], entry: [0, 30, 50, 80], timed: [0, 50, 80, 120], ladder: [0, 50, 80, 120], ladderd: [0, 80, 120, 180] };
        // 金幣：每次進入模式的花費
        const COIN_ENTRY_COST   = { practice: 0, entry: 0, timed: 0, ladder: 0, ladderd: 0 }; // 學習永遠免費，取消入場費
        // 尚未有金幣紀錄的帳號起始金幣：0（需先完成「關卡任務」賺取金幣，才能進入有入場費的模式）
        const STARTING_COINS = 100; // 無入場費、5 愛心、每場 3 免費提示，起始不用給太多
        // 完成「關卡任務」（語法介紹 + 隨堂測驗全對）首次通關可獲得的金幣
        const GRAMMAR_TASK_COIN_REWARD = 50;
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

        function calcPassCoins(type, stars, priorPassCount) {
            if (stars < 1) return 0;
            if (priorPassCount > 0) return 10; // 重玩通關固定 10，每日上限 100
            const arr = COIN_REWARD_BY_STARS[type] || COIN_REWARD_BY_STARS.practice;
            return arr[Math.max(0, Math.min(3, stars))] || 0;
        }
        // 既有玩家餘額 ×10 一次（新經濟數字放大），以旗標防止重複
        async function ensureCoinEconomyMigration() {
            const ud = window.currentUserData;
            if (!ud) return;
            if (!ud.skillV2) {
                ud.skillV2 = 1;
                if (typeof ud.skillScore === 'number' && ud.skillScore >= 1000) ud.skillScore -= 900;
                if (typeof ud.skillScore !== 'number') {
                    // 舊玩家回溯：依已完成關卡與熟練摘要估算實力分，不讓老玩家從零開始
                    ud.skillByLesson = ud.skillByLesson || {};
                    let backfill = 0;
                    const summaries = ud.lessonSummary || {};
                    Object.keys(summaries).forEach(key => {
                        const sm = summaries[key] || {};
                        const ratio = sm.total ? Math.min(1, (sm.mastered || 0) / sm.total) : 0;
                        const gain = Math.round(ratio * 30);
                        if (gain > 0) { ud.skillByLesson[key] = gain; backfill += gain; }
                    });
                    (ud.completedLessons || []).forEach(key => {
                        if (!summaries[key] && !ud.skillByLesson[key]) { ud.skillByLesson[key] = 20; backfill += 20; }
                    });
                    ud.skillScore = 100 + backfill;
                }
                ud.badgeLevel = computeBadgeLevel(ud);
                if (currentUser) { try { await db.collection('users').doc(currentUser.uid).set({ skillScore: getSkillScore(ud), skillV2: 1, skillByLesson: ud.skillByLesson || {}, badgeLevel: ud.badgeLevel }, { merge: true }); } catch (e) {} }
            }
            if (ud.coinEconomyV2) return;
            ud.coinEconomyV2 = 1;
            if (typeof ud.coins === 'number' && isFinite(ud.coins)) ud.coins = ud.coins * 10;
            else ud.coins = STARTING_COINS;
            updateCoinDisplay();
            if (currentUser) { try { await db.collection('users').doc(currentUser.uid).set({ coins: ud.coins, coinEconomyV2: 1 }, { merge: true }); } catch (e) { console.warn('金幣遷移同步失敗', e); } }
        }
        /* ===== 實力分與徽章等級 ===== */
        function getSkillScore(data) { const v = data && data.skillScore; return (typeof v === 'number' && isFinite(v)) ? Math.round(v) : 100; }
        function computeBadgeLevel(data) {
            const level = (data && (data.level || (data.unlockedLevels && data.unlockedLevels[0]))) || '1A';
            const score = getSkillScore(data);
            const started = data && ((data.skillByLesson && Object.keys(data.skillByLesson).length) || (data.completedLessons && data.completedLessons.length));
            const step = !started ? 0 : Math.max(1, Math.min(10, 1 + Math.floor(Math.max(0, score - 100) / 400)));
            return `${level}-${step}`;
        }
        async function applySkillScore(delta) {
            const ud = window.currentUserData;
            if (!ud || !delta) return getSkillScore(ud);
            ud.skillScore = Math.max(0, getSkillScore(ud) + Math.round(delta));
            const badge = computeBadgeLevel(ud);
            if (badge) ud.badgeLevel = badge;
            if (currentUser) { try { await db.collection('users').doc(currentUser.uid).set({ skillScore: ud.skillScore, badgeLevel: ud.badgeLevel || null }, { merge: true }); } catch (e) { console.warn('實力分同步失敗', e); } }
            return ud.skillScore;
        }

        function getUserCoins() {
            const c = window.currentUserData ? window.currentUserData.coins : undefined;
            return (typeof c === 'number' && isFinite(c)) ? c : STARTING_COINS;
        }

        function updateCoinDisplay() {
            const coinText = window.currentUserData ? getUserCoins() : 0;
            setText(byId('lbl-coins'), coinText);
            setText(byId('myaccount-coins'), coinText);
            if (typeof updateHeartDisplay === 'function') updateHeartDisplay();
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


        /* ===== 愛心：上限 5、每 1 小時恢復 1 顆、朋友送為主要解法 ===== */
        const HEART_MAX = 5;
        const HEART_REGEN_MS = 60 * 60 * 1000;
        const HEART_PRICE = 1200;
        const HEART_FULL_PRICE = 4500;
        function getHearts() {
            const ud = window.currentUserData;
            if (!ud) return HEART_MAX;
            if (typeof ud.hearts !== 'number') { ud.hearts = HEART_MAX; ud.heartUpdatedAt = Date.now(); }
            if (ud.hearts < HEART_MAX && ud.heartUpdatedAt) {
                const gained = Math.floor((Date.now() - ud.heartUpdatedAt) / HEART_REGEN_MS);
                if (gained > 0) {
                    ud.hearts = Math.min(HEART_MAX, ud.hearts + gained);
                    ud.heartUpdatedAt = ud.hearts >= HEART_MAX ? Date.now() : ud.heartUpdatedAt + gained * HEART_REGEN_MS;
                    persistHearts();
                }
            }
            return Math.max(0, Math.min(HEART_MAX, ud.hearts));
        }
        function updateHeartDisplay() { setText(byId('lbl-hearts'), getHearts()); setText(byId('heart-help-count'), getHearts()); }
        async function persistHearts() {
            if (!currentUser || !window.currentUserData) return;
            try { await db.collection('users').doc(currentUser.uid).set({ hearts: getHearts(), heartUpdatedAt: window.currentUserData.heartUpdatedAt || Date.now() }, { merge: true }); } catch (e) { console.error('愛心同步失敗', e); }
        }
        async function setHearts(n) {
            if (!window.currentUserData) return;
            window.currentUserData.hearts = Math.max(0, Math.min(HEART_MAX, n));
            window.currentUserData.heartUpdatedAt = Date.now();
            updateHeartDisplay();
            await persistHearts();
        }
        async function consumeHeartForDirectFail() {
            const h = getHearts();
            if (h > 0) await setHearts(h - 1);
            return getHearts();
        }
        async function buyHeartWithCoins() {
            if (!confirm('用 1,200 金幣補 1 顆愛心？')) return;
            if (getHearts() >= HEART_MAX) { showCoinToast('愛心已滿'); return; }
            if (getUserCoins() < HEART_PRICE) { showCoinToast('金幣不足，向朋友求助更快'); return; }
            await addCoins(-HEART_PRICE);
            await setHearts(getHearts() + 1);
            openHeartHelpModal();
        }
        async function buyHeartsFullWithCoins() {
            if (!confirm('用 4,500 金幣補滿愛心？')) return;
            if (getHearts() >= HEART_MAX) { showCoinToast('愛心已滿'); return; }
            if (getUserCoins() < HEART_FULL_PRICE) { showCoinToast('金幣不足，向朋友求助更快'); return; }
            await addCoins(-HEART_FULL_PRICE);
            await setHearts(HEART_MAX);
            openHeartHelpModal();
        }
        function getShields() { return (window.currentUserData && window.currentUserData.shields) || 0; }
        function getStarBadges() { return (window.currentUserData && window.currentUserData.starBadges) || 0; }
        async function persistEconomyExtras() {
            const ud = window.currentUserData; if (!ud) return;
            const sc = byId('shield-count'); if (sc) sc.innerText = getShields();
            const bc = byId('star-badge-count'); if (bc) bc.innerText = getStarBadges();
            if (currentUser) { try { await db.collection('users').doc(currentUser.uid).set({ shields: getShields(), starBadges: getStarBadges() }, { merge: true }); } catch (e) { console.warn('護盾/星徽同步失敗', e); } }
        }
        async function buyShieldWithCoins() {
            if (!confirm('用 300 金幣買 1 個容錯護盾？')) return;
            if (getUserCoins() < 300) { showCoinToast('金幣不足，護盾需要 300 金幣'); return; }
            await addCoins(-300);
            window.currentUserData.shields = getShields() + 1;
            await persistEconomyExtras();
            showCoinToast('🛡️ 已購買容錯護盾');
        }
        function toggleStarBadgeExchange() {
            const box = byId('star-badge-exchange');
            if (box) box.style.display = box.style.display === 'none' ? 'flex' : 'none';
        }
        async function exchangeStarBadges(kind) {
            const badges = getStarBadges();
            if (kind === 'heart' && badges >= 3 && confirm('用 3 枚星徽換 1 顆愛心？')) {
                window.currentUserData.starBadges = badges - 3;
                await setHearts(Math.min(HEART_MAX, getHearts() + 1));
            } else if (kind === 'shield' && badges >= 1 && confirm('用 1 枚星徽換 1 個容錯護盾？')) {
                window.currentUserData.starBadges = badges - 1;
                window.currentUserData.shields = getShields() + 1;
            } else { showCoinToast('星徽不足：直接挑戰 3 星或 Boss 全流利可獲得'); return; }
            await persistEconomyExtras();
            showCoinToast('⭐ 兌換完成');
        }
        async function awardStarBadge(reason) {
            if (!window.currentUserData) return;
            window.currentUserData.starBadges = getStarBadges() + 1;
            await persistEconomyExtras();
            showCoinToast(`⭐ 獲得星徽（${reason}）`);
        }

        async function openHeartHelpModal() {
            updateHeartDisplay();
            const list = byId('heart-friend-list');
            const friends = (window.currentUserData && window.currentUserData.friends) || [];
            if (!friends.length) {
                list.innerHTML = '<div style="text-align:center;color:#94a3b8;font-weight:800;padding:10px;line-height:1.7;">還沒有好友<br>加好友就能互送愛心</div>';
            } else {
                list.innerHTML = friends.map(email => `<button class="btn-3d btn-3d-primary" style="padding:11px;" onclick="requestHeartFromFriend('${String(email).replace(/'/g, "\\'")}')"><i class="fa-solid fa-heart"></i> 向 ${email} 求助</button>`).join('');
            }
            openModal('modal-heart-help');
            checkHeartRequests();
        }
        async function requestHeartFromFriend(email) {
            if (!currentUser || !window.currentUserData) return;
            try {
                const snap = await db.collection('users').where('email', '==', email).limit(1).get();
                if (snap.empty) { showCoinToast('找不到這位好友'); return; }
                const toUid = snap.docs[0].id;
                const today = new Date().toISOString().slice(0, 10);
                await db.collection('heartRequests').doc(`${currentUser.uid}_${toUid}_${today}`).set({
                    fromUid: currentUser.uid, fromEmail: currentUser.email,
                    fromName: window.currentUserData.displayName || '一位學生',
                    toUid: toUid, toEmail: email, status: 'pending', date: today, createdAt: Date.now()
                }, { merge: true });
                showCoinToast('已送出愛心請求');
            } catch (e) { console.error(e); showCoinToast('送出失敗，請確認網路與資料庫權限'); }
        }
        async function checkHeartRequests() {
            if (!currentUser) return;
            try {
                const snap = await db.collection('heartRequests').where('toUid', '==', currentUser.uid).where('status', '==', 'pending').get();
                if (snap.empty) return;
                const doc = snap.docs[0];
                const req = doc.data();
                if (confirm(`${req.fromName || '朋友'} 需要 1 顆愛心，要送出嗎？送出可得 +50 金幣`)) {
                    await doc.ref.set({ status: 'sent', sentAt: Date.now() }, { merge: true });
                    await addCoins(50);
                    showCoinToast('愛心已送出，+50 金幣');
                } else {
                    await doc.ref.set({ status: 'declined', declinedAt: Date.now() }, { merge: true });
                }
            } catch (e) { console.warn('檢查愛心請求失敗', e); }
            // 領取朋友送給我的愛心
            try {
                const mine = await db.collection('heartRequests').where('fromUid', '==', currentUser.uid).where('status', '==', 'sent').get();
                let gained = 0;
                for (const d of mine.docs) { gained++; await d.ref.set({ status: 'claimed', claimedAt: Date.now() }, { merge: true }); }
                if (gained) { await setHearts(Math.min(HEART_MAX, getHearts() + gained)); showCoinToast(`收到 ${gained} 顆愛心`); }
            } catch (e) { console.warn('領取愛心失敗', e); }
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
        const DAILY_CLEAR_COIN_CAP = 100;       // 每日「過關金幣」上限（超過後過關不再給金幣，入場費照扣）
        const DAILY_CHEST_COINS = 60;          // 完成全部每日任務的寶箱獎勵
        const STREAK_MILESTONES = [            // 連續學習天數達標加碼
            { days: 3, coins: 150 }, { days: 7, coins: 300 }, { days: 14, coins: 500 }, { days: 30, coins: 1000 }
        ];
        const DAILY_TASKS = [
            { id: 'runs',  field: 'runs',         icon: 'fa-flag-checkered', color: 'var(--duo-blue)',   title: '勤練習：完成 2 次關卡', hint: '不論幾顆星，完成就算！', target: 2,   reward: 30, kind: 'count' },
            { id: 'focus', field: 'focusSeconds', icon: 'fa-stopwatch',      color: 'var(--duo-purple)', title: '專注學習 10 分鐘',      hint: '認真作答才會計時喔',     target: 600, reward: 30, kind: 'minutes' },
            { id: 'star',  field: 'starRuns',     icon: 'fa-star',           color: 'var(--duo-gold)',   title: '小小成就：拿到 1 顆星以上', hint: '答題率超過 50% 就有星星', target: 1, reward: 30, kind: 'count' }
        ];

        function getStreakMilestoneCoins(streak) {
            const m = STREAK_MILESTONES.find(x => x.days === streak);
            if (m) return m.coins;
            if (streak > 30 && streak % 30 === 0) return 1000;
            return 0;
        }

        function getNextStreakMilestone(streak) {
            const m = STREAK_MILESTONES.find(x => x.days > streak);
            if (m) return m;
            return { days: (Math.floor(streak / 30) + 1) * 30, coins: 1000 };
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
            // 還沒登入完成（登入視窗還開著）不跳獎勵視窗，等登入流程結束再領
            const loginModal = byId('login-modal');
            if (loginModal && loginModal.classList.contains('show')) {
                setTimeout(() => claimDailyLoginBonus(), 1200);
                return;
            }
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
