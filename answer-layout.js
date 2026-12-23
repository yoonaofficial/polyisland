/*
 * answer-layout.js — 語音/打字作答版面、字體自動縮放與結果區同步（延遲載入）
 * 這裡的 MutationObserver/ResizeObserver 會合併到同一幀，避免連續強制重排。
 */

        /* ===== 作答方式：語音 / 打字（錄音關卡共用） ===== */
        let answerInputMode = 'voice';
        (function initAnswerInputMode() {
            let saved = null;
            try { saved = localStorage.getItem('preferred_answer_mode'); } catch (e) {}
            if (saved === 'type' || saved === 'voice') {
                answerInputMode = saved;
            } else if (!(window.SpeechRecognition || window.webkitSpeechRecognition)) {
                answerInputMode = 'type';   // 此裝置不支援語音辨識，預設直接用打字
            }
        })();

        /* 固定版面：文字放不下時自動縮小字體；沒內容的位置自動隱藏分隔線與結果區；重置鈕只在需要時出現 */
        const __slotMeta = new WeakMap();
        function __getSlotMeta(slot) {
            let meta = __slotMeta.get(slot);
            if (!meta) {
                meta = {
                    textEls: Array.from(slot.querySelectorAll('.target-text, .translation-text, .hint-text, #lbl-word-shadow-subtext, #lbl-word-choice-sub, #lbl-chat-bubble-a-text, #lbl-chat-bubble-b-text, #lbl-blocks-instruction-title')),
                    transEls: Array.from(slot.querySelectorAll('.translation-text, .hint-text')),
                    baseSizes: null,
                    width: 0,
                    observer: null
                };
                __slotMeta.set(slot, meta);
            }
            return meta;
        }

        function scheduleSlotFit(slot) {
            scheduleFrame(slot, () => {
                fitSlotText(slot);
                syncSlotEmpty(slot);
                const meta = __slotMeta.get(slot);
                if (meta && meta.observer) meta.observer.takeRecords();
            });
        }

        function fitSlotText(slot) {
            if (!slot || !slot.clientHeight) return;
            const meta = __getSlotMeta(slot);
            const textEls = meta.textEls.filter(el => el.isConnected);
            if (!textEls.length) return;

            const width = slot.clientWidth;
            if (!meta.baseSizes || Math.abs(width - meta.width) > 2) {
                textEls.forEach(el => { if (el.style.fontSize) el.style.fontSize = ''; });
                meta.baseSizes = textEls.map(el => parseFloat(getComputedStyle(el).fontSize) || 16);
                meta.width = width;
            }

            const clientHeight = slot.clientHeight;
            let scrollHeight = slot.scrollHeight;
            if (scrollHeight <= clientHeight + 1) {
                // 放得下時恢復原始字級；已經是原始字級就不寫 DOM。
                textEls.forEach(el => { if (el.style.fontSize) el.style.fontSize = ''; });
                return;
            }

            // 先用高度比例估算一次，通常一兩次就到位，避免舊版最多 14 次強制重排。
            let scale = Math.max(0.55, Math.min(1, clientHeight / Math.max(scrollHeight, 1)));
            for (let attempt = 0; attempt < 4; attempt++) {
                textEls.forEach((el, index) => {
                    const nextSize = Math.max(13, Math.floor(meta.baseSizes[index] * scale * 2) / 2);
                    const nextValue = `${nextSize}px`;
                    if (el.style.fontSize !== nextValue) el.style.fontSize = nextValue;
                });
                scrollHeight = slot.scrollHeight;
                if (scrollHeight <= clientHeight + 1) break;
                scale *= Math.max(0.82, Math.min(0.96, clientHeight / Math.max(scrollHeight, 1)));
            }
        }

        function syncSlotEmpty(slot) {
            if (!slot.classList.contains('sl-slot-trans')) return;
            const meta = __getSlotMeta(slot);
            const hasContent = meta.transEls.some(el => el.isConnected && el.style.display !== 'none' && el.textContent.trim());
            setClass(slot, 'is-empty', !hasContent);
        }

        // 中文答案：練習 / 入門模式預設隱藏，按放大鏡才顯示；每換一題重新隱藏
        let __peekCards = null;
        function refreshPeekCards() {
            let peekMode = (activeChallengeType === 'practice' || activeChallengeType === 'entry');
            if (ladderSession.active && ladderSession.current) peekMode = peekMode && ladderSupportNow().peek !== 'off';
            // 句子跟讀第三階段（標準路線）：右邊改燈泡，點了顯示關鍵字；直接挑戰不給
            const keywordBulb = ladderSession.active && ladderSession.mode === 'shadow' &&
                ladderSession.route === 'standard' && ladderSession.current && ladderSession.current.stage === 3;
            if (!__peekCards) __peekCards = Array.from(document.querySelectorAll('.sl-card[data-peek]'));
            __peekCards.forEach(card => {
                const isShadowCard = !!card.querySelector('#lbl-target-text');
                setClass(card, 'peek-mode', peekMode || (keywordBulb && isShadowCard));
                setClass(card, 'keyword-bulb', !!(keywordBulb && isShadowCard));
                setClass(card, 'peek-open', false);
                const btn = card.querySelector('.sl-peek-btn');
                if (btn) {
                    const icon = btn.querySelector('i');
                    if (icon) icon.className = (keywordBulb && isShadowCard) ? 'fa-solid fa-lightbulb' : 'fa-solid fa-magnifying-glass';
                    btn.title = (keywordBulb && isShadowCard) ? '看關鍵字' : '看中文';
                }
            });
        }
        function togglePeek(btn) {
            const card = btn ? btn.closest('.sl-card') : null;
            if (card) {
                if (card.classList.contains('keyword-bulb')) { card.classList.toggle('peek-open'); return; }
                if (ladderSession.active && !ladderAuthorizePeek(card)) return;
                card.classList.toggle('peek-open');
            }
        }

        // 結果區：答題前整塊隱藏；只顯示有內容的那一行；同時更新「答題框 / 按鈕列 / 題目卡」的狀態
        const __resultBoxMeta = new WeakMap();
        function __getResultBoxMeta(box) {
            let meta = __resultBoxMeta.get(box);
            if (!meta) {
                const root = box.closest('.shadow-layout') || document;
                meta = {
                    rec: box.querySelector('[id$="recognized-text"]'),
                    score: box.querySelector('.score-badge'),
                    label: box.querySelector('.rl-label'),
                    ansRow: root.querySelector('.ans-row'),
                    typingBox: root.querySelector('.answer-typing-box'),
                    wcArea: root.querySelector('.wc-area'),
                    actRow: root.querySelector('.act-row'),
                    card: root.querySelector('.sl-card')
                };
                __resultBoxMeta.set(box, meta);
            }
            return meta;
        }

        function syncResultBox(box) {
            if (!box) return;
            const meta = __getResultBoxMeta(box);
            const rec = meta.rec;
            const score = meta.score;
            const label = meta.label;
            const recText = rec ? rec.textContent.trim() : '';
            const scoreText = score ? score.textContent.trim() : '';
            const recEmpty = !rec || recText === '' || recText === '-';
            const scoreEmpty = !score || scoreText === '' || scoreText.indexOf('判定結果：--') === 0;
            const scoreIsStatus = scoreText.indexOf('判定結果：') === 0;
            const answered = !scoreEmpty && !scoreIsStatus;

            if (rec && rec.parentElement) setDisplay(rec.parentElement, recEmpty ? 'none' : '');
            if (score) setDisplay(score, scoreEmpty ? 'none' : '');
            if (label) setText(label, document.body.dataset.answerMode === 'type' ? '你的答案：' : '辨識結果：');
            const allEmpty = recEmpty && scoreEmpty;
            setClass(box, 'is-empty', allEmpty);
            if (meta.ansRow) {
                setClass(meta.ansRow, 'result-empty', allEmpty);
                setClass(meta.ansRow, 'is-answered', answered);
                if (rec) setClass(meta.ansRow, 'is-mic-trouble', /麥克風|語音辨識|權限|中斷|逾時/.test(recText));
            }
            if (meta.typingBox) {
                setDisplay(meta.typingBox, 'flex');
            }
            const micGroup = meta.ansRow ? meta.ansRow.querySelector('.ans-mic') : null;
            if (micGroup) {
                micGroup.style.display = (answered || document.body.dataset.answerMode === 'type') ? 'none' : 'flex';
            }
            // 單一答題區：完全隱藏辨識結果框，只留輸入框與判定結果
            setClass(box, 'is-empty', true);
            setClass(meta.wcArea, 'is-answered', answered);
            setClass(meta.actRow, 'is-answered', answered);
            setClass(meta.card, 'is-answered', answered);
            if (typeof syncSubmitButtonsState === 'function') syncSubmitButtonsState();
        }

        function scheduleSyncResultBox(box) {
            scheduleFrame(box, () => syncResultBox(box));
        }

        let __resultBoxes = null;
        function syncAllResultBoxes() {
            if (!__resultBoxes) __resultBoxes = Array.from(document.querySelectorAll('.shadow-layout .result-box'));
            __resultBoxes.forEach(syncResultBox);
        }

        const ANSWER_MIC_BTN_IDS = [
            'btn-start-record', 'btn-reset-shadow',
            'btn-chat-start-record', 'btn-reset-chat',
            'btn-word-shadow-start-record', 'btn-reset-word-shadow'
        ];

        function syncMicButtonsForAnswerMode() {
            const isType = (answerInputMode === 'type');
            const isAnswered = !!document.querySelector('.step-page.active .ans-row.is-answered');
            ANSWER_MIC_BTN_IDS.forEach(id => {
                const el = byId(id);
                if (!el) return;
                if (isType || isAnswered) {
                    el.style.display = 'none';
                } else {
                    el.style.display = 'inline-flex';
                }
            });
        }

        let __answerModeEls = null;
        function applyAnswerModeUI() {
            const isType = (answerInputMode === 'type');
            const mode = isType ? 'type' : 'voice';
            if (document.body.dataset.answerMode !== mode) document.body.dataset.answerMode = mode;
            if (!__answerModeEls) {
                __answerModeEls = {
                    boxes: Array.from(document.querySelectorAll('.answer-typing-box')),
                    toggles: Array.from(document.querySelectorAll('.btn-answer-mode-toggle')),
                    submits: Array.from(document.querySelectorAll('.answer-submit-btn'))
                };
            }
            __answerModeEls.boxes.forEach(box => {
                const answered = !!box.closest('.ans-row')?.classList.contains('is-answered');
                setDisplay(box, 'flex');
                const input = box.querySelector('.answer-typing-input');
                if (input && input.value) input.value = '';
            });
            __answerModeEls.toggles.forEach(btn => {
                const icon = btn.querySelector('i');
                // 錄音按鍵出現時（voice）顯示鍵盤符號；鍵盤出現時（type）顯示麥克風符號
                const iconClass = isType ? 'fa-solid fa-microphone' : 'fa-solid fa-keyboard';
                if (icon && icon.className !== iconClass) icon.className = iconClass;
                const title = isType ? '改用語音作答' : '改用打字作答';
                if (btn.title !== title) btn.title = title;
            });
            __answerModeEls.submits.forEach(btn => setDisplay(btn, 'flex'));
            syncAllResultBoxes();
            syncMicButtonsForAnswerMode();
            if (typeof syncSubmitButtonsState === 'function') syncSubmitButtonsState();
        }

        function getActiveTypedInput() {
            const key = (currentConfig.mode === 'word_shadow') ? 'word-shadow' :
                        (currentConfig.mode === 'sentence_chat') ? 'chat' : 'shadow';
            return byId('input-answer-typed-' + key);
        }

        function toggleAnswerMode() {
            stopSpeechRecognition();
            answerInputMode = (answerInputMode === 'type') ? 'voice' : 'type';
            try { localStorage.setItem('preferred_answer_mode', answerInputMode); } catch (e) {}

            // 清掉尚未比對的語音結果
            lastRecognizedSpeechText = "";
            ['btn-submit-speech-eval', 'btn-word-shadow-submit-speech-eval', 'btn-chat-submit-speech-eval'].forEach(id => {
                const el = byId(id);
                if (el) el.style.display = 'none';
            });
            ['lbl-recognized-text', 'lbl-word-shadow-recognized-text', 'lbl-chat-recognized-text'].forEach(id => {
                const el = byId(id);
                if (el) el.innerText = '-';
            });

            applyAnswerModeUI();
            if (answerInputMode === 'type') {
                const input = getActiveTypedInput();
                if (input) {
                    const langMap = { korean: 'ko', japanese: 'ja', english: 'en' };
                    const langCode = langMap[currentConfig.category] || 'ko';
                    input.setAttribute('lang', langCode);
                    // 關鍵：iOS Safari 必須在點擊手勢的同步流程內呼叫 focus() 才會彈出鍵盤
                    try { input.focus({ preventScroll: true }); } catch (e) { input.focus(); }
                }
            }
            if (typeof syncSubmitButtonsState === 'function') syncSubmitButtonsState();
        }

        function submitTypedAnswer() {
            const input = getActiveTypedInput();
            const typed = input ? input.value.trim() : '';
            if (!typed) {
                if (input) input.focus();
                return;
            }

            // 韓文關卡：純英文字母（沒有韓文）直接提示，與語音作答的規則一致
            if (currentConfig.category === 'korean' && /[a-zA-Z]/.test(typed) && !containsKorean(typed)) {
                showCoinToast("請用韓文作答喔");
                return;
            }

            if (typeof ladderNoteAnswerStarted === 'function') ladderNoteAnswerStarted('type');
            // 沿用語音作答的比對流程：把輸入文字當成辨識結果
            lastRecognizedSpeechText = typed;
            const lbl = getActiveRecognizedLbl();
            if (lbl) lbl.innerText = typed;

            evaluateUserSpeech();

            // 送出後輸入框由「辨識結果」取代（同一個位置）
            if (input) { input.blur(); }   // 答題後保留答題框與輸入內容
            syncMicButtonsForAnswerMode();
        }

        async function toggleRecording() {
            if (isToggling || isStartingRecording) return;
            isToggling = true;

            try {
                if (isRecording) {
                    stopSpeechRecognition();
                } else {
                    // Safari：停止後需冷卻，否則下一題／連點會無聲
                    if (typeof ensureMicReadyForRecording === 'function') {
                        await ensureMicReadyForRecording();
                    }

                    isStartingRecording = true;
                    micGraceUntil = Date.now() + 10000;
                    lastRecognizedSpeechText = "";
                    if (typeof revokeUserAudioUrl === 'function') revokeUserAudioUrl();
                    if (typeof resetSpeechEvalButtons === 'function') resetSpeechEvalButtons();
                    setMicTroubleState(false);

                    const activeLbl = getActiveRecognizedLbl();
                    if (activeLbl) activeLbl.innerText = "正在啟動麥克風...";

                    // 先確認 getUserMedia 硬體音訊軌道真正 live
                    if (navigator.mediaDevices && typeof navigator.mediaDevices.getUserMedia === 'function') {
                        try {
                            releaseActiveMicStream();
                            const stream = await navigator.mediaDevices.getUserMedia({
                                audio: {
                                    echoCancellation: true,
                                    noiseSuppression: true,
                                    autoGainControl: true
                                }
                            });
                            const audioTrack = stream.getAudioTracks()[0];
                            if (!audioTrack || audioTrack.readyState !== 'live') {
                                stream.getTracks().forEach(t => t.stop());
                                isStartingRecording = false;
                                setMicTroubleState(true);
                                if (activeLbl) activeLbl.innerText = "麥克風未能正常啟動，請點重置鍵重試或改用打字作答";
                                return;
                            }
                            micStreamActive = stream;
                            micTrackLive = !audioTrack.muted && audioTrack.readyState === 'live';
                            audioTrack.onmute = () => {
                                micTrackLive = false;
                                if (isRecording) setMicTroubleState(true);
                            };
                            audioTrack.onunmute = () => {
                                micTrackLive = audioTrack.readyState === 'live';
                                if (micTrackLive) setMicTroubleState(false);
                            };
                            audioTrack.onended = () => {
                                micTrackLive = false;
                                if (isRecording) {
                                    setMicTroubleState(true);
                                    stopSpeechRecognition();
                                }
                            };
                        } catch (permErr) {
                            console.warn("getUserMedia 取得麥克風失敗:", permErr);
                            isStartingRecording = false;
                            setMicTroubleState(true);
                            if (activeLbl) {
                                activeLbl.innerText = (permErr && permErr.name === 'NotAllowedError')
                                    ? "麥克風權限未開啟，請允許權限後點重置鍵重試或改用打字"
                                    : "無法開啟麥克風裝置，請點重置鍵重試或改用打字作答";
                            }
                            return;
                        }
                    }

                    const ok = initSpeechRecognition();
                    if (ok && recognition) {
                        if (micTrackLive) {
                            setRecordingVisualState(true);
                            if (activeLbl) activeLbl.innerText = "麥克風已啟動，請開始發音...";
                        } else {
                            setRecordingVisualState(true);
                            micTrackLive = true;
                            if (activeLbl) activeLbl.innerText = "麥克風已啟動，請開始發音...";
                        }
                        try {
                            recognition.start();
                        } catch (startErr) {
                            console.warn("recognition.start 失敗:", startErr);
                            setMicTroubleState(true);
                            stopSpeechRecognition();
                            if (activeLbl) activeLbl.innerText = "無法開始辨識，請稍候再點一次錄音";
                            return;
                        }

                        const startedRec = recognition;
                        const startTimeout = (typeof isSafariLike === 'function' && isSafariLike()) ? 10000 : 8000;
                        setTimeout(() => {
                            if (recognition === startedRec && isStartingRecording) {
                                setMicTroubleState(true);
                                stopSpeechRecognition();
                                const l = getActiveRecognizedLbl();
                                if (l) l.innerText = "麥克風啟動逾時，請確認已允許麥克風權限後再試一次";
                            }
                        }, startTimeout);
                    } else {
                        isStartingRecording = false;
                        releaseActiveMicStream();
                        setMicTroubleState(true);
                    }
                }
            } catch (err) {
                console.warn("切換錄音異常:", err);
                setMicTroubleState(true);
                stopSpeechRecognition();
                const activeLbl = getActiveRecognizedLbl();
                if (activeLbl) activeLbl.innerText = "無法啟動麥克風，請點擊右側重置鍵後再試";
            } finally {
                const unlockMs = (typeof isSafariLike === 'function' && isSafariLike()) ? 600 : 300;
                setTimeout(() => { isToggling = false; }, unlockMs);
            }
        }
        (function initShadowLayoutObservers() {
            document.querySelectorAll('.shadow-layout .sl-slot-target, .shadow-layout .sl-slot-trans, .shadow-layout .sl-slot-sub, .shadow-layout .chat-slot').forEach(slot => {
                const meta = __getSlotMeta(slot);
                try {
                    meta.observer = new MutationObserver(() => scheduleSlotFit(slot));
                    meta.observer.observe(slot, { childList: true, characterData: true, subtree: true, attributes: true, attributeFilter: ['style', 'class'] });
                } catch (error) {}
                try { new ResizeObserver(() => scheduleSlotFit(slot)).observe(slot); } catch (error) {}
                syncSlotEmpty(slot);
            });
            document.querySelectorAll('.shadow-layout .result-box').forEach(box => {
                try {
                    new MutationObserver(() => scheduleSyncResultBox(box))
                        .observe(box, { childList: true, characterData: true, subtree: true });
                } catch (error) {}
                syncResultBox(box);
            });
            document.querySelectorAll('.shadow-layout .btn-record').forEach(btn => {
                const dock = btn.closest('.ans-row');
                if (!dock) return;
                try {
                    new MutationObserver(() => setClass(dock, 'is-recording', btn.classList.contains('recording')))
                        .observe(btn, { attributes: true, attributeFilter: ['class'] });
                } catch (error) {}
            });
        })();

        document.addEventListener('input', (e) => {
            const el = e.target;
            if (!el || !el.matches) return;
            if (el.matches('.answer-typing-input, #input-block-typed, #input-word-choice-typed')) {
                if (typeof ladderNoteAnswerStarted === 'function') ladderNoteAnswerStarted('type');
            }
        }, { passive: true, capture: true });

        /* ===== 單一答題區整合：防搶焦點 + VisualViewport 鍵盤避讓 ===== */
        (function initUnifiedAnswerGuards() {
            document.addEventListener('pointerdown', (e) => {
                const micBtn = e.target && e.target.closest && e.target.closest('.btn-record');
                if (!micBtn) return;
                const activeEl = document.activeElement;
                if (activeEl && activeEl.matches && activeEl.matches('.answer-typing-input')) {
                    e.preventDefault();
                }
            }, { capture: true });

            const vv = window.visualViewport;
            if (!vv) return;
            let rafId = 0;
            const updateOffset = () => {
                rafId = 0;
                const activeEl = document.activeElement;
                const isTyping = !!(activeEl && activeEl.matches && activeEl.matches('input, textarea'));
                const rawOffset = Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop));
                const kbOffset = (isTyping && rawOffset > 60) ? rawOffset : 0;
                document.documentElement.style.setProperty('--kb-offset', kbOffset + 'px');
                document.documentElement.classList.toggle('is-keyboard-open', kbOffset > 0);
            };
            const scheduleUpdate = () => {
                if (rafId) return;
                rafId = requestAnimationFrame(updateOffset);
            };
            vv.addEventListener('resize', scheduleUpdate, { passive: true });
            vv.addEventListener('scroll', scheduleUpdate, { passive: true });
            document.addEventListener('focusin', scheduleUpdate, { passive: true });
            document.addEventListener('focusout', () => setTimeout(scheduleUpdate, 120), { passive: true });
        })();


        function syncSubmitButtonsState() {
            const activePage = document.querySelector('.step-page.active');
            if (!activePage) return;

            // 1. 句子跟讀 / 單字跟讀 / 對話挑戰：輸入框有字或已辨識出文字才啟用「送出答案」
            if (activePage.matches('.shadow-layout') && !activePage.matches('.wc-layout, .blk-layout')) {
                const typedInput = activePage.querySelector('.answer-typing-input');
                const hasTyped = !!(typedInput && typedInput.value.trim());
                const hasSpeech = !!(typeof lastRecognizedSpeechText === 'string' && lastRecognizedSpeechText.trim());
                const enable = hasTyped || hasSpeech;
                activePage.querySelectorAll('.answer-submit-btn').forEach(btn => {
                    btn.disabled = !enable;
                    btn.classList.toggle('is-disabled', !enable);
                });
            }

            // 2. 字塊重組：答題區有放入任一字塊，或打字框有輸入文字，就立刻啟用「檢查答案」
            if (activePage.id === 'step-quiz-blocks') {
                const zoneAnswer = byId('zone-answer');
                const hasChipInDom = !!(zoneAnswer && zoneAnswer.querySelector('.block-chip:not(.block-chip-placeholder)'));
                const hasSelectedIdx = (typeof selectedBlockIndices !== 'undefined' && Array.isArray(selectedBlockIndices) && selectedBlockIndices.length > 0);
                const blkInp = byId('input-block-typed');
                const hasBlk = hasChipInDom || hasSelectedIdx || !!(blkInp && blkInp.value.trim());
                const chkBtn = byId('btn-check-block');
                if (chkBtn && !isCurrentQuestionAnswered) {
                    chkBtn.disabled = !hasBlk;
                    chkBtn.classList.toggle('is-disabled', !hasBlk);
                }
            }

            // 3. 單字選擇（打字模式）：有輸入才啟用「檢查答案」
            if (activePage.id === 'step-quiz-word-choice' && activePage.classList.contains('wc-typed')) {
                const wcInp = byId('input-word-choice-typed');
                const hasWc = !!(wcInp && wcInp.value.trim());
                const wcBtn = byId('btn-submit-word-choice-typed');
                if (wcBtn && !isCurrentQuestionAnswered) {
                    wcBtn.disabled = !hasWc;
                    wcBtn.classList.toggle('is-disabled', !hasWc);
                }
            }
        }

        document.addEventListener('input', () => {
            if (typeof syncSubmitButtonsState === 'function') syncSubmitButtonsState();
        }, { passive: true, capture: true });


        /* 字塊重組答題區即時監聽：放入任一字塊立刻解鎖「檢查答案」 */
        (function initBlockAnswerZoneObserver() {
            const zoneAnswer = byId('zone-answer');
            if (!zoneAnswer) return;
            try {
                new MutationObserver(() => {
                    if (typeof syncSubmitButtonsState === 'function') syncSubmitButtonsState();
                }).observe(zoneAnswer, { childList: true, subtree: true });
            } catch (e) {}
            zoneAnswer.addEventListener('click', () => {
                setTimeout(() => { if (typeof syncSubmitButtonsState === 'function') syncSubmitButtonsState(); }, 0);
            });
            const zoneOptions = byId('zone-options');
            if (zoneOptions) {
                zoneOptions.addEventListener('click', () => {
                    setTimeout(() => { if (typeof syncSubmitButtonsState === 'function') syncSubmitButtonsState(); }, 0);
                });
            }
        })();
