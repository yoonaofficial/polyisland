/*
 * bootstrap-idle.js — 程式啟動、閒置偵測與離開畫面處理（首屏載入）
 * 登入狀態監聽在 services/auth-account.js；這裡只處理啟動與閒置生命週期。
 */

        function resetIdleTimer() {
            if (isIdlePaused) return;
            if (idleTimer) clearTimeout(idleTimer);
            if (challengeSessionStartTime) {
                idleTimer = setTimeout(() => {
                    idleTimer = null;
                    // 錄音中或語音播放中，視為有在使用，不算閒置
                    const busy = isRecording || isStartingRecording ||
                        (currentAudioInstance && !currentAudioInstance.paused) ||
                        ('speechSynthesis' in window && window.speechSynthesis.speaking);
                    if (busy) { resetIdleTimer(); return; }
                    handleIdleTimeout(false);
                }, IDLE_LIMIT_MS);
            }
        }

        // 任何操作（點擊、觸控、滑動、鍵盤、輸入）都會重新計算閒置時間
        // 只延後「已啟動」的計時器，不會自行啟動，所以離開關卡後不會誤觸發
        let lastIdleActivityAt = 0;
        function handleUserActivity() {
            if (!idleTimer || isIdlePaused) return;
            const now = Date.now();
            if (now - lastIdleActivityAt < 1000) return;
            lastIdleActivityAt = now;
            resetIdleTimer();
        }
        ['pointerdown', 'pointermove', 'touchstart', 'keydown', 'wheel', 'input', 'click'].forEach(ev => {
            document.addEventListener(ev, handleUserActivity, { passive: true });
        });

        function clearIdleTimer() {
            if (idleTimer) { clearTimeout(idleTimer); idleTimer = null; }
        }

        async function handleIdleTimeout(isFromPageHidden = false) {
            isIdlePaused = true;
            clearIdleTimer();
            stopSpeechRecognition();
            stopActiveTimeTracking();   // 只暫停；未到結算前不寫入學習時間

            if (challengeTimerInterval) {
                clearInterval(challengeTimerInterval);
                challengeTimerInterval = null;
            }

            const titleElem = byId('lbl-idle-modal-title');
            const descElem = byId('lbl-idle-modal-desc');

            if (isFromPageHidden) {
                if (titleElem) titleElem.innerText = "學習已暫停";
                if (descElem) descElem.innerText = "休息好了就繼續吧！";
            } else {
                if (titleElem) titleElem.innerText = "閒置過久囉！";
                if (descElem) descElem.innerText = "準備好就點擊繼續！";
            }
            openModal('modal-idle-timeout');
        }

        function resumeFromIdle() {
            closeModal('modal-idle-timeout');
            isIdlePaused = false;
            challengeSessionStartTime = Date.now();
            activeLastTickAt = Date.now();
            markMeaningfulAction();
            ensureActiveTimeTracking();

            if (activeChallengeType === 'timed' && !ladderSession.active) {
                const targetKey = (currentConfig.mode === 'word_shadow') ? 'word-shadow' :
                                  (currentConfig.mode === 'word_choice') ? 'word-choice' :
                                  (currentConfig.mode === 'sentence_chat') ? 'chat' :
                                  (currentConfig.mode === 'blocks') ? 'blocks' : 'shadow';
                resumeChallengeTimer(targetKey);
            }
            resetIdleTimer();
        }

        async function exitFromIdle() {
            closeModal('modal-idle-timeout');
            isIdlePaused = false;
            clearIdleTimer();
            stopChallengeTimer();
            if (ladderSession.active && typeof ladderAbort === 'function') ladderAbort();
            discardSessionFocusTime();
            goToStep('step-lesson');
        }

        function resumeChallengeTimer(targetModeKey) {
            const badgeElem = byId(`lbl-timer-${targetModeKey}`);
            const barElem = byId(`bar-progress-${targetModeKey}`);

            function updateDisplay() {
                const mins = Math.floor(challengeTimeRemaining / 60);
                const secs = challengeTimeRemaining % 60;
                setText(badgeElem, `⏱ ${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`);
                const pct = (challengeTimeRemaining / 300) * 100;
                if (barElem) barElem.style.width = `${pct}%`;
            }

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

        function handleAppVisibilityLoss() {
            // 麥克風授權視窗彈出時，部分裝置會誤觸發 hidden / pagehide，此時不中斷錄音也不跳視窗
            if (Date.now() < micGraceUntil) return;
            stopSpeechRecognition();
            if (challengeSessionStartTime && !isIdlePaused) {
                handleIdleTimeout(true);
            }
        }

        document.addEventListener('visibilitychange', () => {
            if (document.hidden) handleAppVisibilityLoss();
        });
        window.addEventListener('pagehide', () => {
            handleAppVisibilityLoss();
        });

        function handleLogout() {
            if (confirm("確定要登出系統嗎？")) {
                clearIdleTimer();
                discardSessionFocusTime();
                auth.signOut();
                closeProfileView();
                goToStep('step-welcome');
            }
        }

        // 使用者手指/滑鼠一碰到關卡或底部入口，就先預載該功能；真正點擊時通常已載入完成。
        document.addEventListener('pointerdown', event => {
            const preloadTarget = event.target.closest?.('[data-preload-feature]');
            if (preloadTarget) preloadFeature(preloadTarget.dataset.preloadFeature);
            const node = event.target.closest?.('.candy-node-btn[data-mode]');
            if (node) preloadFeatureForMode(node.dataset.mode);
        }, { passive: true });

        window.addEventListener('DOMContentLoaded', () => {
            const savedLang = localStorage.getItem('preferred_user_lang') || 'zh';
            setUserLang(savedLang);
            const savedCat = localStorage.getItem('preferred_learn_category') || 'korean';
            setLearnCategory(savedCat);
            updateUserFlagIcon();
        });
