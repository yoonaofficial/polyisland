/*
 * challenge-flow.js — 關卡入口、模式選擇、計時器與完成結算流程（首屏載入）
 * 新增模式時：先在 core/01-performance.js 登記延遲模組，再在 selectLessonAndMode 接入口。
 */

        // 已移除 blur 時停止錄音：手機彈出授權視窗、鍵盤或系統提示都會觸發 blur，造成錄音被誤停
        // 真正切到背景的情況，已由上方 visibilitychange / pagehide 處理

        // 單字卡延遲載入入口：第一次點擊先載入 flashcard.js，載入後同名函式會覆蓋這個 wrapper。
        async function openFlashcardStagePicker() {
            try {
                await ensureFeature('flashcard');
                return window.openFlashcardStagePicker();
            } catch (error) {
                console.error(error);
                alert('單字卡載入失敗，請確認網路後再試一次。');
            }
        }

        function promptSelectModeType(unitId, lesson, mode, label) {
            preloadFeatureForMode(mode);
            currentConfig.unit_id = String(unitId);
            if (mode === 'grammar' || mode === 'trace') {
                activeChallengeType = 'practice';
                // 字母臨摹有星級獎勵，視為練習模式扣金幣；語法觀念沒有星級也不扣
                lastEntryCoinCost = 0;
                ensureFeature(featureForMode(mode)).then(() => {
                    if (mode === 'trace') {
                        requestEntryPayment('practice', () => selectLessonAndMode(lesson, mode));
                    } else {
                        selectLessonAndMode(lesson, mode);
                    }
                }).catch(error => {
                    console.error(error);
                    alert('關卡載入失敗，請確認網路後再試一次。');
                });
                return;
            }

            if (LADDER_ENABLED && LADDER_MODES.includes(mode)) {
                preloadFeatureForMode(mode);
                ensureFeature('ladder').then(() => {
                    if (!ladderHandleEntry(unitId, lesson, mode, label)) {
                        pendingLesson = lesson;
                        pendingMode = mode;
                        openOldModeTypeModal(unitId, lesson, mode, label);
                    }
                }).catch(error => {
                    console.error(error);
                    alert('關卡載入失敗，請確認網路後再試一次。');
                });
                return;
            }
            openOldModeTypeModal(unitId, lesson, mode, label);
        }

        function openOldModeTypeModal(unitId, lesson, mode, label) {
            pendingLesson = lesson;
            pendingMode = mode;
            byId('lbl-mode-dialog-title').innerText = `${label} - 模式選擇`;

            const btnPractice = byId('btn-mode-choice-practice');
            const btnEntry = byId('btn-mode-choice-entry');
            const is0ALevel = (normalizeLevelStr(currentConfig.level) === '0A');
            
            if (btnPractice) btnPractice.style.display = is0ALevel ? 'none' : 'flex';
            if (btnEntry) btnEntry.style.display = 'flex';

            ['practice', 'entry', 'timed'].forEach(t => {
                const tagElem = byId(`tag-star-${t}`);
                const timeElem = byId(`tag-time-${t}`);
                const record = getStoredBestRecord(lesson, mode, t, unitId);

                if (tagElem) {
                    if (record && record.stars > 0) {
                        tagElem.innerText = record.starLabel;
                        tagElem.style.color = '#fef08a';
                    } else {
                        tagElem.innerText = '未達成';
                        tagElem.style.color = '#94a3b8';
                    }
                }

                if (timeElem) {
                    if (record && record.bestTime && record.bestTime > 0) {
                        timeElem.innerHTML = `<i class="fa-solid fa-stopwatch"></i> ${formatDurationMMSS(record.bestTime)}`;
                        timeElem.style.opacity = '1';
                    } else {
                        timeElem.innerHTML = `<i class="fa-solid fa-stopwatch"></i> --:--`;
                        timeElem.style.opacity = '0.7';
                    }
                }
            });

            openModal('modal-select-mode-type');
        }

        async function confirmLaunchMode(type) {
            try {
                await ensureFeature(featureForMode(pendingMode));
            } catch (error) {
                console.error(error);
                alert('關卡載入失敗，請確認網路後再試一次。');
                return;
            }
            // 先跳出扣金幣確認視窗，玩家按「確定進入」後才正式扣款並進入
            requestEntryPayment(type, () => {
                closeModal('modal-select-mode-type');
                activeChallengeType = type;
                if (pendingLesson && pendingMode) {
                    selectLessonAndMode(pendingLesson, pendingMode);
                }
            });
        }
async function triggerBottomGrammarAction() {
            const matchGrammar = findGrammarItem(currentConfig.level, currentConfig.unit_id, currentConfig.lesson)
                || findGrammarItem(currentConfig.level);

            if (!matchGrammar) {
                alert(`Level ${currentConfig.level} 尚未設定語法說明喔！`);
                return;
            }
            try {
                await ensureFeature('grammar');
            } catch (error) {
                console.error(error);
                alert('關卡任務載入失敗，請確認網路後再試一次。');
                return;
            }
            currentConfig.mode = 'grammar';
            currentConfig.unit_id = getItemField(matchGrammar, 'unit_id') || currentConfig.unit_id;
            currentConfig.lesson = getItemField(matchGrammar, 'lesson') || currentConfig.lesson;
            // 底部入口也要建立學習 session，否則閒置/有效時間不會正確計算。
            challengeSessionStartTime = Date.now();
            startActiveTimeTracking();
            isIdlePaused = false;
            resetIdleTimer();
            if (currentUser) ProgressModel.updateUnitProgress(currentUser.uid, currentConfig.unit_id, currentConfig.lesson);
            startGrammarChallenge(matchGrammar);
        }

        async function handleStartGameClick() {
            if (currentUser) {
                showIslandLoading(`🏝️ 島嶼生成中，正在同步最新地圖...`, 40);
                try {
                    // 有快取時立即回傳並背景更新；無快取時才等待網路。
                    await autoLoadCategoryData(currentConfig.category, true);
                    updateIslandLoading("島嶼生成完畢，正在前往冒險地圖...", 90);
                    resumeLastPlayedProgress();
                    hideIslandLoading();
                } catch (e) {
                    hideIslandLoading();
                    alert("同步最新題目失敗，將使用快取題目進入。");
                    resumeLastPlayedProgress();
                }
            } else {
                authMode = 'login';
                tabLogin.classList.replace('btn-3d-secondary', 'btn-3d-primary');
                tabRegister.classList.replace('btn-3d-primary', 'btn-3d-secondary');
                btnAuthSubmit.innerText = '登入';
                openModal('login-modal');
            }
        }

        function resumeLastPlayedProgress() {
            const lastLevel = localStorage.getItem('last_played_level');
            let cachedUnlocked = [];
            try { cachedUnlocked = JSON.parse(localStorage.getItem('cached_unlocked_levels') || '[]'); } catch(e) {}
            const unlocked = ((window.currentUserData && window.currentUserData.unlockedLevels) 
                ? window.currentUserData.unlockedLevels 
                : (cachedUnlocked.length > 0 ? cachedUnlocked : ['0A'])).map(l => String(l).trim().toUpperCase());

            if (lastLevel && unlocked.includes(lastLevel.toUpperCase())) {
                currentConfig.level = lastLevel;
                setText(byId('lbl-user-level'), lastLevel);
                renderAllLessonsForLevel(lastLevel);
                goToStep('step-lesson');
            } else {
                goToStep('step-level');
            }
        }

        function promptQuitChallenge() {
            closeGearDropdowns();
            openModal('modal-quit-challenge');
        }

        async function confirmExitChallenge() {
            closeModal('modal-quit-challenge');
            clearIdleTimer();
            stopSpeechRecognition();
            stopChallengeTimer();
            if (ladderSession.active && typeof ladderAbort === 'function') ladderAbort();
            discardSessionFocusTime();
            goToStep('step-lesson');
        }

        function startChallengeTimer(targetModeKey) {
            stopChallengeTimer();
            challengeTimeRemaining = 300;

            const badgeElem = byId(`lbl-timer-${targetModeKey}`);
            const barWrapper = byId(`bar-wrapper-${targetModeKey}`);
            const barElem = byId(`bar-progress-${targetModeKey}`);

            if (!badgeElem || !barWrapper || !barElem) return;

            setDisplay(badgeElem, 'inline-block');
            setDisplay(barWrapper, 'block');
            barElem.style.width = '100%';
            barElem.dataset.zone = '';

            function updateDisplay() {
                const mins = Math.floor(challengeTimeRemaining / 60);
                const secs = challengeTimeRemaining % 60;
                setText(badgeElem, `⏱ ${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`);
                const pct = (challengeTimeRemaining / 300) * 100;
                barElem.style.width = `${pct}%`;
                const zone = challengeTimeRemaining <= 30 ? 'danger' : (challengeTimeRemaining <= 90 ? 'warn' : 'normal');
                if (barElem.dataset.zone !== zone) {
                    barElem.dataset.zone = zone;
                    barElem.style.background = zone === 'danger' ? 'var(--duo-fire-red)'
                        : zone === 'warn' ? 'var(--duo-gold)'
                        : 'linear-gradient(90deg, var(--duo-blue), var(--duo-green))';
                }
            }

            updateDisplay();
            challengeTimerInterval = setInterval(() => {
                challengeTimeRemaining--;
                if (challengeTimeRemaining <= 0) {
                    stopChallengeTimer();
                    updateDisplay();
                    discardSessionFocusTime();
                    alert("⏰ 時間到！300 秒挑戰已結束。再試一次吧！");
                    goToStep('step-lesson');
                } else {
                    updateDisplay();
                }
            }, 1000);
        }

        function stopChallengeTimer() {
            if (challengeTimerInterval) {
                clearInterval(challengeTimerInterval);
                challengeTimerInterval = null;
            }
            ['shadow', 'chat', 'blocks', 'word-shadow', 'word-choice'].forEach(k => {
                setDisplay(byId(`lbl-timer-${k}`), 'none');
                setDisplay(byId(`bar-wrapper-${k}`), 'none');
            });
        }

        let __finishButtons = null;
        let __nextButtons = null;
        function resetChallengeProgress() {
            passedSubQuestions.clear();
            currentChallengeScore = 0;
            if (!__finishButtons) __finishButtons = Array.from(document.querySelectorAll('.btn-finish-challenge'));
            if (!__nextButtons) __nextButtons = Array.from(document.querySelectorAll('.btn-nav-next'));
            __finishButtons.forEach(btn => setDisplay(btn, 'none'));
            __nextButtons.forEach(btn => setDisplay(btn, 'none'));
        }

        function markQuestionAnswered(qIndex) {
            if (ladderSession.active) ladderMarkPassed();
            isCurrentQuestionAnswered = true;
            if (!passedSubQuestions.has(qIndex)) {
                passedSubQuestions.add(qIndex);
                currentChallengeScore = Math.min(100, Math.round(passedSubQuestions.size * pointsPerQuestion));
            }

            if (qIndex >= totalChallengeQuestions - 1) {
                if (!__finishButtons) __finishButtons = Array.from(document.querySelectorAll('.btn-finish-challenge'));
                if (!__nextButtons) __nextButtons = Array.from(document.querySelectorAll('.btn-nav-next'));
                __finishButtons.forEach(btn => setDisplay(btn, 'block'));
                __nextButtons.forEach(btn => setDisplay(btn, 'none'));
            } else {
                const nextBtnId = (currentConfig.mode === 'shadow') ? 'btn-next' :
                                  (currentConfig.mode === 'blocks') ? 'btn-block-next' :
                                  (currentConfig.mode === 'sentence_chat') ? 'btn-chat-next' :
                                  (currentConfig.mode === 'trace') ? 'btn-trace-next' :
                                  (currentConfig.mode === 'word_shadow') ? 'btn-word-shadow-next' : 'btn-word-choice-next';
                const nextBtn = byId(nextBtnId);
                setDisplay(nextBtn, 'inline-block');
            }
        }

        async function finishCurrentChallenge() {
            clearIdleTimer();
            stopSpeechRecognition();
            stopChallengeTimer();

            const finalScore = ladderSession.active ? ladderFinalScore() : Math.min(100, Math.round(passedSubQuestions.size * pointsPerQuestion));
            const starInfo = calculateStars(finalScore);

            // 答題率 = 答對題數 ÷ 總題數
            const accuracyPercent = ladderSession.active ? ladderMasteryPercent() : (totalChallengeQuestions > 0)
                ? Math.round(Math.min(passedSubQuestions.size, totalChallengeQuestions) / totalChallengeQuestions * 100)
                : finalScore;

            // 有效學習時間一律結算（含未拿星星的嘗試）；通關時間僅在至少一顆星時才記錄
            let elapsedSeconds = await recordSessionFocusTime();
            const focusSecondsThisRun = elapsedSeconds;
            if (starInfo.stars < 1) elapsedSeconds = 0;
            // 平均每題不到 1 秒視為不合理，不採計為通關時間（避免異常紀錄洗榜）
            if (totalChallengeQuestions > 0 && elapsedSeconds < totalChallengeQuestions) elapsedSeconds = 0;

            const result = await saveChallengeScoreRecord(finalScore, elapsedSeconds);

            // 每日登入獎勵：看到結算且（通關或有效學習滿30秒）才算完成一個關卡
            if (currentUser && window.currentUserData && (starInfo.stars >= 1 || focusSecondsThisRun >= 30)) {
                await processDailyCheckIn(currentUser, window.currentUserData);
            }

            const lessonKey = `${currentConfig.category}_${currentConfig.level}_${currentConfig.unit_id}_${currentConfig.lesson}_${currentConfig.mode}`;
            let completedList = (window.currentUserData && Array.isArray(window.currentUserData.completedLessons)) ? window.currentUserData.completedLessons : [];

            const isPassedStar = result.starInfo && result.starInfo.stars >= 1;

            if (isPassedStar && !completedList.includes(lessonKey)) {
                completedList.push(lessonKey);
                window.currentUserData.completedLessons = completedList;
                if (currentUser) {
                    try {
                        await db.collection("users").doc(currentUser.uid).set({ completedLessons: completedList }, { merge: true });
                    } catch (err) {
                        console.error("儲存通關紀錄失敗:", err);
                    }
                }
            }

            // 依「挑戰模式」與「通關次數」發放經驗值，並依星數發放金幣
            let gainedXp = 0;
            let gainedCoins = 0;
            let coinCapNote = '';
            if (currentUser && window.currentUserData && (isPassedStar || ladderSession.active)) {
                gainedXp = isPassedStar ? calcPassXp(activeChallengeType, result.priorPassCount) : 0;
                if (ladderSession.active) gainedXp += ladderSession.sessionXp || 0;
                gainedXp = Math.max(0, gainedXp);
                const rawCoins = calcPassCoins(activeChallengeType, result.starInfo.stars, result.priorPassCount);

                // 每日過關金幣上限
                const dailyState = getDailyTasksState();
                const capLeft = Math.max(0, DAILY_CLEAR_COIN_CAP - (dailyState ? dailyState.clearCoins : 0));
                gainedCoins = Math.min(rawCoins, capLeft);
                if (rawCoins > gainedCoins) coinCapNote = '（今日過關金幣已達上限）';
                if (dailyState) dailyState.clearCoins += gainedCoins;

                if (gainedXp > 0) await addXP(gainedXp);
                if (gainedCoins > 0) await addCoins(gainedCoins);
            }

            // 每日任務進度（不論有沒有拿到星星，完成一次關卡就累計一次）
            if (currentUser && window.currentUserData) recordDailyProgressAfterRun(result.starInfo.stars);

            // 全站最快時間（成績已先寫入雲端，所以本次若破紀錄也會被查到）
            const globalBest = await fetchGlobalBestTime(getRecordKey(currentConfig.lesson, currentConfig.mode, activeChallengeType));

            let skillDelta = 0;
            if (ladderSession.active && currentUser && window.currentUserData) {
                const info = ladderSettlementInfo();
                const ratio = info.total ? info.mastered / info.total : 0;
                const repeatWeight = result.priorPassCount > 0 ? 0.2 : 1;
                if (ratio >= 0.6) {
                    const maxGain = info.route === 'direct' ? 40 : 30;
                    skillDelta = Math.round((10 + (ratio - 0.6) / 0.4 * (maxGain - 10) - (info.hints || 0) * 2) * repeatWeight);
                    skillDelta = Math.max(0, skillDelta);
                } else {
                    const maxLoss = info.route === 'direct' ? 20 : 10;
                    skillDelta = -Math.round((0.6 - ratio) / 0.6 * maxLoss * repeatWeight);
                }
                // 每關累計上限 +40，刷滿只給 XP/金幣
                const ud = window.currentUserData;
                ud.skillByLesson = ud.skillByLesson || {};
                const sKey = `${currentConfig.category}_${currentConfig.level}_${currentConfig.unit_id}_${currentConfig.lesson}_${currentConfig.mode}`;
                const already = ud.skillByLesson[sKey] || 0;
                if (skillDelta > 0) skillDelta = Math.max(0, Math.min(skillDelta, 40 - already));
                if (skillDelta) { ud.skillByLesson[sKey] = already + skillDelta; await applySkillScore(skillDelta); if (currentUser) { try { await db.collection('users').doc(currentUser.uid).set({ skillByLesson: ud.skillByLesson }, { merge: true }); } catch (e) {} } }
            }
            launchSettlementModal({
                finalScore: finalScore,
                starInfo: result.starInfo,
                elapsedSeconds: elapsedSeconds,
                bestTime: result.bestTime,
                accuracy: accuracyPercent,
                gainedXp: gainedXp,
                gainedCoins: gainedCoins,
                entryCost: lastEntryCoinCost,
                coinCapNote: coinCapNote,
                globalBest: globalBest,
                ladder: ladderSession.active ? ladderSettlementInfo() : null
            });
            if (ladderSession.active) ladderPostFinish();
        }

        async function finishGrammarTask() {
            clearIdleTimer();
            stopSpeechRecognition();
            stopChallengeTimer();
            await recordSessionFocusTime();

            if (currentUser && window.currentUserData) {
                await processDailyCheckIn(currentUser, window.currentUserData);
            }

            if (currentUser && window.currentUserData) recordDailyProgressAfterRun(0);   // 關卡任務完成也算一次（沒有星星）

            const lessonKey = `${currentConfig.category}_${currentConfig.level}_${currentConfig.unit_id}_${currentConfig.lesson}_grammar`;
            let completedList = (window.currentUserData && Array.isArray(window.currentUserData.completedLessons)) ? window.currentUserData.completedLessons : [];
            let grammarCoinGain = 0;

            if (!completedList.includes(lessonKey)) {
                completedList.push(lessonKey);
                window.currentUserData.completedLessons = completedList;
                await addXP(60);
                if (currentUser && window.currentUserData) {
                    grammarCoinGain = GRAMMAR_TASK_COIN_REWARD;
                    await addCoins(grammarCoinGain);
                }
                if (currentUser) {
                    try {
                        await db.collection("users").doc(currentUser.uid).set({ completedLessons: completedList }, { merge: true });
                    } catch (err) {
                        console.error("儲存通關紀錄失敗:", err);
                    }
                }
            }
            bumpRoadmapVersion();
            const grammarCoinElem = byId('lbl-grammar-coin-reward');
            if (grammarCoinElem) {
                grammarCoinElem.innerHTML = (grammarCoinGain > 0)
                    ? `<i class="fa-solid fa-circle-dollar-to-slot"></i> 獲得金幣 +${grammarCoinGain}`
                    : `此關卡任務的金幣已領取過`;
                grammarCoinElem.style.color = (grammarCoinGain > 0) ? 'var(--duo-gold)' : '#94a3b8';
            }
            playSfx('win');   // 完成關卡任務
            openModal('modal-grammar-complete');
        }

        async function selectLessonAndMode(lesson, mode) {
            let matchGrammar = null;
            if (mode === 'grammar') {
                matchGrammar = findGrammarItem(currentConfig.level, currentConfig.unit_id, lesson);
                if (!matchGrammar) {
                    alert("此關卡目前沒有設定獨立語法觀念喔！");
                    return;
                }
            }

            try {
                await ensureFeature(featureForMode(mode));
            } catch (error) {
                console.error(error);
                alert('關卡載入失敗，請確認網路後再試一次。');
                return;
            }

            stopSpeechRecognition();
            stopChallengeTimer();
            revokeUserAudioUrl();
            currentConfig.lesson = lesson;
            currentConfig.mode = mode;
            resetChallengeProgress();

            challengeSessionStartTime = Date.now();
            startActiveTimeTracking();
            isIdlePaused = false;
            resetIdleTimer();

            if (currentUser) ProgressModel.updateUnitProgress(currentUser.uid, currentConfig.unit_id, lesson);

            if (mode === 'grammar') {
                startGrammarChallenge(matchGrammar);
            } else if (mode === 'trace') {
                startTraceChallenge();
            } else if (mode === 'sentence_chat') {
                startSentenceChatChallenge();
            } else if (mode.startsWith('word_')) {
                startWordChallenge(mode);
            } else {
                startMainQuiz();
            }
        }
