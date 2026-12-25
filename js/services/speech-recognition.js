/*
 * speech-recognition.js — 語音辨識、錄音備份與作答評分（延遲載入）
 * 入口：toggleRecording、evaluateUserSpeech、stopSpeechRecognition。
 * 作答版面/打字模式在 features/answer-layout.js。
 */

        let speechSessionActive = false;
        let speechManualStop = true;
        let speechCommittedTranscript = '';
        let speechCurrentFinalTranscript = '';
        let speechStartedAt = 0;
        let speechMaxDurationMs = 30000;
        let speechRestartTimer = null;
        let speechSoundWatchdog = null;
        let speechHeardSound = false;
        let micStreamActive = null;
        let micTrackLive = false;
        let speechEngineStarted = false;
        let speechStartRetryUsed = false;
        let speechStartWatch = null;
        let speechRecovering = false;

        function clearSpeechStartWatch() {
            if (speechStartWatch) {
                clearTimeout(speechStartWatch);
                speechStartWatch = null;
            }
        }

        function switchToTypingAfterSpeechFailure() {
            if (typeof switchAnswerModeToTyping === 'function') switchAnswerModeToTyping();
            showMicUserMessage('語音辨識無法啟動，已改用打字作答');
        }

        function recoverSpeechRecognitionOnce() {
            if (speechRecovering) return;
            if (speechStartRetryUsed) {
                clearSpeechStartWatch();
                try { stopSpeechRecognition(); } catch (e) {}
                switchToTypingAfterSpeechFailure();
                return;
            }
            speechStartRetryUsed = true;
            speechRecovering = true;
            clearSpeechStartWatch();
            try { stopSpeechRecognition({ soft: true }); } catch (e) {}
            speechRecovering = false;
            const ok = initSpeechRecognition();
            if (!ok || !recognition) {
                switchToTypingAfterSpeechFailure();
                return;
            }
            try {
                recognition.start();
                armSpeechStartWatch(recognition);
            } catch (e) {
                switchToTypingAfterSpeechFailure();
            }
        }

        function armSpeechStartWatch(rec) {
            clearSpeechStartWatch();
            speechStartWatch = setTimeout(function () {
                speechStartWatch = null;
                if (speechEngineStarted || recognition !== rec || speechManualStop) return;
                recoverSpeechRecognitionOnce();
            }, 1000);
        }


        /* ========== 統一麥克風狀態機（三模式共用） ==========
         * idle → starting → recording → stopping → cooldown → idle
         * 播放音檔時 audioPlaybackBusy=true，禁止開始錄音，避免搶麥
         */
        var MIC_IDLE = 'idle';
        var MIC_STARTING = 'starting';
        var MIC_RECORDING = 'recording';
        var MIC_STOPPING = 'stopping';
        var MIC_COOLDOWN = 'cooldown';
        var micState = MIC_IDLE;
        var audioPlaybackBusy = false;
        var __micCooldownTimer = null;
        var __speechStopping = false;
        var MIC_COOLDOWN_MS = 350;

        function setAudioPlaybackBusy(busy) {
            audioPlaybackBusy = !!busy;
            syncRecordButtonsLock();
        }

        function syncRecordButtonsLock() {
            try {
                var blockStart = audioPlaybackBusy || micState === MIC_STARTING || micState === MIC_STOPPING || micState === MIC_COOLDOWN;
                document.querySelectorAll('.btn-record').forEach(function (b) {
                    if (micState === MIC_RECORDING) {
                        // 錄音中允許再點一次以停止
                        b.disabled = false;
                    } else {
                        b.disabled = !!blockStart;
                    }
                });
            } catch (e) {}
        }

        function setMicState(next) {
            micState = next;
            if (next === MIC_RECORDING) {
                isRecording = true;
            } else if (next === MIC_IDLE || next === MIC_COOLDOWN || next === MIC_STOPPING) {
                if (next !== MIC_STOPPING) {
                    // stopping 過程中先保持視覺，結束再清
                }
                if (next === MIC_IDLE || next === MIC_COOLDOWN) {
                    isRecording = false;
                }
            } else if (next === MIC_STARTING) {
                isRecording = false;
            }
            syncRecordButtonsLock();
        }

        function enterMicCooldown() {
            setMicState(MIC_COOLDOWN);
            if (__micCooldownTimer) {
                clearTimeout(__micCooldownTimer);
                __micCooldownTimer = null;
            }
            __micCooldownTimer = setTimeout(function () {
                __micCooldownTimer = null;
                if (micState === MIC_COOLDOWN) {
                    setMicState(MIC_IDLE);
                    isToggling = false;
                    isStartingRecording = false;
                    syncRecordButtonsLock();
                }
            }, MIC_COOLDOWN_MS);
        }

        function getMicBlockReason() {
            if (audioPlaybackBusy) return '請等題目音播放完畢再錄音';
            if (typeof answerSfxPlaying !== 'undefined' && answerSfxPlaying) return '請等題目音播放完畢再錄音';
            if (micState === MIC_STARTING) return '麥克風啟動中，請稍候';
            if (micState === MIC_STOPPING) return '正在關閉麥克風，請稍候';
            if (micState === MIC_COOLDOWN) return '請稍候再錄';
            if (typeof isCurrentQuestionAnswered !== 'undefined' && isCurrentQuestionAnswered) return '本題已作答';
            return '';
        }


        function setMicTroubleState(enabled) {
            const mode = currentConfig.mode;
            const rowId = (mode === 'word_shadow') ? 'ans-row-word-shadow' :
                          (mode === 'sentence_chat') ? 'ans-row-chat' : 'ans-row-shadow';
            const row = document.getElementById(rowId);
            if (row) row.classList.toggle('is-mic-trouble', !!enabled);
        }

        function setRecordingVisualState(active) {
            const on = !!active;
            isRecording = on;
            document.querySelectorAll('.btn-record').forEach(b => b.classList.toggle('recording', on));
            const mode = currentConfig.mode;
            const rowId = (mode === 'word_shadow') ? 'ans-row-word-shadow' :
                          (mode === 'sentence_chat') ? 'ans-row-chat' : 'ans-row-shadow';
            const row = document.getElementById(rowId);
            if (row) row.classList.toggle('is-recording', on);
            if (on && (micState === MIC_STARTING || micState === MIC_IDLE)) {
                micState = MIC_RECORDING;
            }
            syncRecordButtonsLock();
        }

        function releaseActiveMicStream() {
            if (micStreamActive) {
                try {
                    micStreamActive.getTracks().forEach(track => {
                        track.onended = null;
                        track.onmute = null;
                        track.onunmute = null;
                        track.stop();
                        track.enabled = false;
                    });
                } catch (e) {}
                micStreamActive = null;
            }
            micTrackLive = false;
        }

            function hideRecordingControls() {
                const activeMode = currentConfig.mode;
                if (activeMode === 'sentence_chat') {
                    const recBtn = document.getElementById('btn-chat-start-record');
                    const resetBtn = document.getElementById('btn-reset-chat');
                    if (recBtn) recBtn.style.display = 'none';
                    if (resetBtn) resetBtn.style.display = 'none';
                } else if (activeMode === 'word_shadow') {
                    const recBtn = document.getElementById('btn-word-shadow-start-record');
                    const resetBtn = document.getElementById('btn-reset-word-shadow');
                    // 錄音鍵消失時，左邊橘色重置鍵一起消失（與其他關卡一致）
                    if (recBtn) recBtn.style.display = 'none';
                    if (resetBtn) resetBtn.style.display = 'none';
                } else if (activeMode === 'shadow') {
                    const recBtn = document.getElementById('btn-start-record');
                    const resetBtn = document.getElementById('btn-reset-shadow');
                    if (recBtn) recBtn.style.display = 'none';
                    if (resetBtn) resetBtn.style.display = 'none';
                }
                const pageId = (activeMode === 'word_shadow') ? 'step-quiz-word-shadow' :
                               (activeMode === 'sentence_chat') ? 'step-quiz-sentence-chat' : 'step-quiz-shadow';
                const micWrap = document.querySelector('#' + pageId + ' .ans-mic');
                if (micWrap) micWrap.style.display = 'none';
            }

            function restoreRecordingControls() {
                const recBtnShadow = document.getElementById('btn-start-record');
                const resetBtnShadow = document.getElementById('btn-reset-shadow');
                if (recBtnShadow) { recBtnShadow.style.display = 'inline-flex'; recBtnShadow.disabled = false; }
                if (resetBtnShadow) resetBtnShadow.style.display = 'inline-flex';

                const recBtnChat = document.getElementById('btn-chat-start-record');
                const resetBtnChat = document.getElementById('btn-reset-chat');
                if (recBtnChat) { recBtnChat.style.display = 'inline-flex'; recBtnChat.disabled = false; }
                if (resetBtnChat) resetBtnChat.style.display = 'inline-flex';

                const recBtnWord = document.getElementById('btn-word-shadow-start-record');
                const resetBtnWord = document.getElementById('btn-reset-word-shadow');
                if (recBtnWord) { recBtnWord.style.display = 'inline-flex'; recBtnWord.disabled = false; }
                if (resetBtnWord) resetBtnWord.style.display = 'inline-flex';

                document.querySelectorAll('#step-quiz-shadow .ans-mic, #step-quiz-word-shadow .ans-mic, #step-quiz-sentence-chat .ans-mic').forEach(micWrap => {
                    micWrap.style.display = '';
                });

                // 依目前作答方式（語音 / 打字）調整畫面
                applyAnswerModeUI();
            }

            function showMicUserMessage(message) {
                const text = String(message || '').trim();
                if (!text) return;
                const lbl = (typeof getActiveRecognizedLbl === 'function') ? getActiveRecognizedLbl() : null;
                if (lbl) lbl.innerText = text;
                if (typeof showCoinToast === 'function') showCoinToast(text);
            }

            function forceResetMicrophoneSession() {
                isToggling = false;
                isStartingRecording = false;
                speechSessionActive = false;
                speechManualStop = true;
                if (__micCooldownTimer) { clearTimeout(__micCooldownTimer); __micCooldownTimer = null; }
                audioPlaybackBusy = false;
                micState = MIC_IDLE;
                releaseActiveMicStream();
                stopSpeechRecognition();
                micState = MIC_IDLE;
                revokeUserAudioUrl();
                resetSpeechEvalButtons();
                setMicTroubleState(false);
                setRecordingVisualState(false);
                if (typeof restoreRecordingControls === 'function') restoreRecordingControls();

                const targetLblId = (currentConfig.mode === 'word_shadow') ? 'lbl-word-shadow-recognized-text' :
                                    (currentConfig.mode === 'sentence_chat') ? 'lbl-chat-recognized-text' : 'lbl-recognized-text';
                const lbl = document.getElementById(targetLblId);
                if (lbl) lbl.innerText = "麥克風已完全釋放，請點擊錄音";

                const scoreLblId = (currentConfig.mode === 'word_shadow') ? 'lbl-word-shadow-score' :
                                   (currentConfig.mode === 'sentence_chat') ? 'lbl-chat-score' : 'lbl-score';
                const scoreLbl = document.getElementById(scoreLblId);
                if (scoreLbl) {
                    scoreLbl.innerText = "判定結果：--";
                    scoreLbl.style.color = "var(--duo-blue)";
                }

                const chatEvalBtn = document.getElementById('btn-chat-submit-speech-eval');
                if (chatEvalBtn) chatEvalBtn.style.display = 'none';
                const shadowEvalBtn = document.getElementById('btn-submit-speech-eval');
                if (shadowEvalBtn) shadowEvalBtn.style.display = 'none';
                const wordEvalBtn = document.getElementById('btn-word-shadow-submit-speech-eval');
                if (wordEvalBtn) wordEvalBtn.style.display = 'none';
                const revealShadowBtn = document.getElementById('btn-reveal-shadow-answer');
                if (revealShadowBtn) revealShadowBtn.style.display = 'none';
            }

            function revokeUserAudioUrl() {
                if (userRecordedAudioUrl) {
                    try {
                        URL.revokeObjectURL(userRecordedAudioUrl);
                    } catch (e) {
                        console.warn("釋放音訊記憶體失敗:", e);
                    }
                    userRecordedAudioUrl = null;
                }
            }

        /**
         * 回放使用者剛錄的音（iPhone 必須先 load 再 play）
         */
        function playUserRecordedAudio() {
            if (!userRecordedAudioUrl) {
                console.warn('尚無可播放的錄音');
                return;
            }
            try {
                if (typeof stopAllAudioPlayback === 'function') stopAllAudioPlayback();
            } catch (e) {}

            const audio = new Audio();
            audio.preload = 'auto';
            // iOS 需要 playsInline 才不易被系統攔截
            try { audio.setAttribute('playsinline', 'true'); audio.playsInline = true; } catch (e) {}
            audio.src = userRecordedAudioUrl;

            // iPhone Safari：先 load 再 play，避免卡住無聲
            try { audio.load(); } catch (e) {}

            const tryPlay = function () {
                const p = audio.play();
                if (p && typeof p.catch === 'function') {
                    p.catch(function (err) {
                        console.warn('回放錄音失敗:', err);
                    });
                }
            };

            // 部分 iOS 需等 canplay
            audio.oncanplaythrough = function () {
                audio.oncanplaythrough = null;
                tryPlay();
            };
            // 後備：短延遲後仍嘗試播放
            setTimeout(function () {
                if (audio.paused) tryPlay();
            }, 120);
        }


        /**
         * 停止 MediaRecorder 並釋放麥克風 track（第二次錄音能否成功的關鍵）
         */
        function stopMediaRecording() {
            if (mediaRecorder) {
                const rec = mediaRecorder;
                try {
                    if (rec.state && rec.state !== 'inactive') {
                        try { rec.stop(); } catch (e) {}
                    } else {
                        // 已 inactive 時仍要釋放 track
                        try {
                            if (rec.stream) {
                                rec.stream.getTracks().forEach(function (track) {
                                    try { track.stop(); track.enabled = false; } catch (e2) {}
                                });
                            }
                        } catch (e) {}
                        mediaRecorder = null;
                    }
                } catch (e) {
                    mediaRecorder = null;
                }
            }
            // 雙重保險：釋放共用 micStreamActive 上的所有 track
            if (typeof releaseActiveMicStream === 'function') {
                // 若 onstop 會處理與 micStreamActive 相同的 stream，避免重入問題由 release 再清一次
            }
        }


        function stopSpeechRecognition(opts) {
            // opts.soft：僅清辨識物件（給 initSpeechRecognition 重開用），不釋放 mic stream、不進冷卻
            opts = opts || {};
            var soft = !!opts.soft;
            if (__speechStopping) return;
            __speechStopping = true;
            try {
                if (!soft && (micState === MIC_RECORDING || micState === MIC_STARTING)) {
                    setMicState(MIC_STOPPING);
                }
                speechManualStop = true;
                speechSessionActive = false;
                if (speechRestartTimer) { clearTimeout(speechRestartTimer); speechRestartTimer = null; }
                clearSpeechStartWatch();
                if (speechSoundWatchdog) { clearTimeout(speechSoundWatchdog); speechSoundWatchdog = null; }
                if (!soft) isStartingRecording = false;
                if (recognition) {
                    try {
                        recognition.onstart = null;
                        recognition.onend = null;
                        recognition.onerror = null;
                        recognition.onresult = null;
                        recognition.onaudiostart = null;
                        recognition.onsoundstart = null;
                        recognition.onspeechstart = null;
                        try { recognition.stop(); } catch (eStop) {}
                        recognition.abort();
                    } catch (e) {}
                    recognition = null;
                }
                if (!soft) {
                    try {
                        if (mediaRecorder && mediaRecorder.stream) {
                            mediaRecorder.stream.getTracks().forEach(function (track) {
                                try { track.stop(); track.enabled = false; } catch (eTrack) {}
                            });
                        }
                    } catch (e) {}
                    try { releaseActiveMicStream(); } catch (e) {}
                    if (typeof noteMicReleased === 'function') noteMicReleased();
                }
                // 停止 MediaRecorder（onstop 會組 Blob 並 stop tracks）
                stopMediaRecording();
                if (!soft) {
                    isToggling = false;
                    setRecordingVisualState(false);
                    // 硬停止：強制釋放麥克風硬體（解決第二次無法錄音）
                    // 稍延遲以等待 MediaRecorder.onstop 先寫入 Blob
                    setTimeout(function () {
                        try {
                            if (mediaRecorder && mediaRecorder.stream) {
                                mediaRecorder.stream.getTracks().forEach(function (track) {
                                    try { track.stop(); } catch (e) {}
                                });
                                mediaRecorder = null;
                            }
                        } catch (e) {}
                        try { releaseActiveMicStream(); } catch (e) {}
                    }, 80);
                    if (typeof enterMicCooldown === 'function') enterMicCooldown();
                    else {
                        isToggling = false;
                        isStartingRecording = false;
                    }
                }
            } finally {
                __speechStopping = false;
            }
        }

        function revealShadowAnswer() {
            const q = questions[currentIndex];
            if (!q) return;

            const targetTextElem = document.getElementById('lbl-target-text');
            const transElem = document.getElementById('lbl-translation');
            const playAudioBtn = document.getElementById('btn-play-audio');
            const revealBtn = document.getElementById('btn-reveal-shadow-answer');

            if (targetTextElem) {
                targetTextElem.innerText = q.text || "";
                targetTextElem.style.visibility = "visible";
            }
            if (transElem) {
                transElem.innerText = q.translation || "";
            }
            if (playAudioBtn) {
                playAudioBtn.style.display = 'inline-flex';
            }
            if (revealBtn) {
                revealBtn.style.display = 'none';
            }
        }

        function parseKoreanNumberExpression(expr) {
            const s = String(expr || '').trim();
            if (!s) return null;
            if (/^\d[\d,]*$/.test(s)) return parseInt(s.replace(/,/g, ''), 10);
            const chineseDigits = { '零':0,'〇':0,'一':1,'二':2,'兩':2,'两':2,'三':3,'四':4,'五':5,'六':6,'七':7,'八':8,'九':9 };
            if (/^[零〇一二兩两三四五六七八九十百千萬万]+$/.test(s)) {
                let total = 0, section = 0, digit = 0;
                const units = { '十':10,'百':100,'千':1000,'萬':10000,'万':10000 };
                for (const ch of s) {
                    if (ch in chineseDigits) digit = chineseDigits[ch];
                    else if (units[ch] >= 10000) { section = (section + digit) * units[ch]; total += section; section = 0; digit = 0; }
                    else { section += (digit || 1) * units[ch]; digit = 0; }
                }
                return total + section + digit;
            }
            const native = { '하나':1,'둘':2,'셋':3,'넷':4,'다섯':5,'여섯':6,'일곱':7,'여덟':8,'아홉':9,
                '한':1,'두':2,'세':3,'네':4,'열':10,'스물':20,'스무':20,'서른':30,'마흔':40,'쉰':50,'예순':60,'일흔':70,'여든':80,'아흔':90 };
            if (s in native) return native[s];
            for (const ten of ['스물','서른','마흔','쉰','예순','일흔','여든','아흔','열']) {
                if (s.startsWith(ten) && s.length > ten.length) {
                    const rest = native[s.slice(ten.length)];
                    if (rest && rest < 10) return native[ten] + rest;
                }
            }
            if (/^[영공일이삼사오육륙칠팔구십백천만억조]+$/.test(s)) {
                const digits = { '영':0,'공':0,'일':1,'이':2,'삼':3,'사':4,'오':5,'육':6,'륙':6,'칠':7,'팔':8,'구':9 };
                const units = { '십':10,'백':100,'천':1000,'만':10000,'억':100000000,'조':1000000000000 };
                let total = 0, section = 0, digit = 0, seen = false;
                for (const ch of s) {
                    if (ch in digits) { digit = digits[ch]; seen = true; }
                    else if (units[ch] >= 10000) { section = (section + digit) * units[ch]; total += section; section = 0; digit = 0; seen = true; }
                    else if (units[ch]) { section += (digit || 1) * units[ch]; digit = 0; seen = true; }
                    else return null;
                }
                return seen ? total + section + digit : null;
            }
            return null;
        }

        function normalizeKoreanNumbers(str) {
            const counters = ['시간','마리','개','명','분','시','원','살','번','층','권','잔','병','월','일','년','주','초','미터','킬로','퍼센트'];
            const chineseCounter = { '個':'개','个':'개','名':'명','分':'분','時':'시','时':'시','元':'원','歲':'살','岁':'살','次':'번','層':'층','层':'층','杯':'잔','瓶':'병','隻':'마리','只':'마리','月':'월','日':'일','年':'년','週':'주','周':'주','秒':'초' };
            return String(str || '').split(/(\s+)/).map(token => {
                if (!token.trim()) return token;
                const m = token.match(/^([^0-9A-Za-z\u3400-\u9fff\uac00-\ud7a3]*)(.+?)([^0-9A-Za-z\u3400-\u9fff\uac00-\ud7a3]*)$/);
                if (!m) return token;
                let core = m[2];
                for (const counter of counters) {
                    if (core.length > counter.length && core.endsWith(counter)) {
                        const value = parseKoreanNumberExpression(core.slice(0, -counter.length));
                        if (value !== null) return `${m[1]}#${value}#${counter}${m[3]}`;
                    }
                }
                for (const [zh, ko] of Object.entries(chineseCounter)) {
                    if (core.length > zh.length && core.endsWith(zh)) {
                        const value = parseKoreanNumberExpression(core.slice(0, -zh.length));
                        if (value !== null) return `${m[1]}#${value}#${ko}${m[3]}`;
                    }
                }
                const value = parseKoreanNumberExpression(core);
                return value !== null ? `${m[1]}#${value}#${m[3]}` : token;
            }).join('');
        }

        function cleanStringForCompare(str) {
            let clean = String(str || '');
            if (currentConfig.category === 'korean') clean = normalizeKoreanNumbers(clean);
            return clean.replace(/[.,?!~、。，？！\s\r\n\t]/g, '').toLowerCase();
        }

        function computeSpeechDiffAndScore(target, spoken) {
            if (!target) return { pass: false, similarity: 0, html: spoken || "" };
            if (!spoken) return { pass: false, similarity: 0, html: "<span class='err-char-highlight'>(未檢測到發音)</span>" };

            const tClean = cleanStringForCompare(target);
            const sClean = cleanStringForCompare(spoken);

            if (!sClean) {
                return { pass: false, similarity: 0, html: `<span class='err-char-highlight'>${spoken}</span>` };
            }

            const m = sClean.length;
            const n = tClean.length;
            const dp = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));

            for (let i = 0; i <= m; i++) dp[i][0] = i;
            for (let j = 0; j <= n; j++) dp[0][j] = j;

            for (let i = 1; i <= m; i++) {
                for (let j = 1; j <= n; j++) {
                    if (sClean[i - 1] === tClean[j - 1]) {
                        dp[i][j] = dp[i - 1][j - 1];
                    } else {
                        dp[i][j] = Math.min(
                            dp[i - 1][j] + 1,
                            dp[i][j - 1] + 1,
                            dp[i - 1][j - 1] + 1
                        );
                    }
                }
            }

            const editDistance = dp[m][n];
            const maxLen = Math.max(m, n, 1);
            const similarity = Math.max(0, 1 - (editDistance / maxLen));

            let i = m, j = n;
            const isSpokenErr = new Array(m).fill(false);

            while (i > 0 && j > 0) {
                if (sClean[i - 1] === tClean[j - 1]) {
                    i--;
                    j--;
                } else if (dp[i][j] === dp[i - 1][j - 1] + 1) {
                    isSpokenErr[i - 1] = true;
                    i--;
                    j--;
                } else if (dp[i][j] === dp[i - 1][j] + 1) {
                    isSpokenErr[i - 1] = true;
                    i--;
                } else {
                    j--;
                }
            }
            while (i > 0) {
                isSpokenErr[i - 1] = true;
                i--;
            }

            let cleanIdx = 0;
            let resultHtml = "";
            for (let k = 0; k < spoken.length; k++) {
                const char = spoken[k];
                if (/[.,?!~、。，？！\s\r\n\t]/.test(char)) {
                    resultHtml += char;
                } else {
                    const isErr = isSpokenErr[cleanIdx] || false;
                    if (isErr) {
                        resultHtml += `<span class="err-char-highlight">${char}</span>`;
                    } else {
                        resultHtml += `<span class="ok-char-text">${char}</span>`;
                    }
                    cleanIdx++;
                }
            }

            const targetNumbers = [...tClean.matchAll(/#(\d+)#/g)].map(m => m[1]);
            const spokenNumbers = [...sClean.matchAll(/#(\d+)#/g)].map(m => m[1]);
            const numberMismatch = targetNumbers.length > 0 && targetNumbers.join(',') !== spokenNumbers.join(',');
            const pass = !numberMismatch && ((similarity >= 0.80) || (sClean === tClean) || (sClean.includes(tClean) && sClean.length <= tClean.length * 1.25));

            return {
                pass: pass,
                similarity: numberMismatch ? Math.min(similarity, 0.79) : similarity,
                html: resultHtml
            };
        }

        function isSpeechPass(target, spoken, currentItem = null) {
            if (!target || !spoken) return { pass: false, similarity: 0, html: spoken || "" };

            if (currentConfig.category === 'japanese') {
                const candidates = buildJapaneseMatchCandidates(target, currentItem);
                let bestRes = { pass: false, similarity: 0, html: spoken };

                for (const cand of candidates) {
                    const res = computeSpeechDiffAndScore(cand, spoken);
                    if (res.similarity > bestRes.similarity) bestRes = res;
                    if (res.pass) return res;
                }
                return bestRes;
            }

            const rawTargets = String(target).split('/').map(s => s.trim()).filter(Boolean);
            let bestRes = { pass: false, similarity: 0, html: spoken };

            for (const cand of rawTargets) {
                const res = computeSpeechDiffAndScore(cand, spoken);
                if (res.similarity > bestRes.similarity) bestRes = res;
                if (res.pass) return res;
            }
            return bestRes;
        }

        /**
         * 取得瀏覽器支援的 MediaRecorder MIME（iPhone 優先 mp4）
         * 依序檢查，回傳第一個支援的格式；建立 Recorder 與 Blob 必須用同一個值
         */
        function isIOSSafariBrowser() {
            const ua = String((typeof navigator !== 'undefined' && navigator.userAgent) || '');
            const iOS = /iP(hone|ad|od)/i.test(ua) || (typeof navigator !== 'undefined' && navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
            const safari = /Safari/i.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS|Chrome|Android/i.test(ua);
            return !!(iOS && safari);
        }

        function getSupportedMimeType() {
            if (!window.MediaRecorder || typeof MediaRecorder.isTypeSupported !== 'function') {
                return '';
            }
            // 依需求順序：mp4 → webm+opus → webm（再保留常見後備）
            const types = [
                'audio/mp4',
                'audio/webm;codecs=opus',
                'audio/webm',
                'audio/aac',
                'audio/ogg;codecs=opus',
                'audio/ogg'
            ];
            for (let i = 0; i < types.length; i++) {
                try {
                    if (MediaRecorder.isTypeSupported(types[i])) return types[i];
                } catch (e) {}
            }
            return '';
        }


        /**
         * 開始 MediaRecorder 備份錄音（與語音辨識並行）
         * - 每次開始前清空 chunks、釋放舊 audioUrl
         * - MIME 與 Blob 使用同一 getSupportedMimeType() 結果
         * - 可重用 micStreamActive，避免二次 getUserMedia 衝突
         */
        async function startMediaRecording() {
            // 1) 清空上一輪資料
            recordedAudioChunks = [];
            revokeUserAudioUrl();

            if (!window.MediaRecorder) {
                console.warn('此瀏覽器不支援 MediaRecorder');
                return;
            }
            if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
                return;
            }

            // 若上一輪 recorder 還在，先完整停掉並釋放 track
            if (mediaRecorder) {
                try {
                    if (mediaRecorder.state && mediaRecorder.state !== 'inactive') {
                        mediaRecorder.onstop = null;
                        mediaRecorder.stop();
                    }
                } catch (e) {}
                try {
                    if (mediaRecorder.stream) {
                        mediaRecorder.stream.getTracks().forEach(function (track) {
                            try { track.stop(); } catch (e2) {}
                        });
                    }
                } catch (e) {}
                mediaRecorder = null;
            }

            const mimeType = getSupportedMimeType();
            const options = mimeType ? { mimeType: mimeType } : {};

            try {
                let stream = null;
                let ownStream = false;

                // 優先重用已取得的 live stream
                if (micStreamActive) {
                    const live = micStreamActive.getAudioTracks().some(function (t) {
                        return t.readyState === 'live';
                    });
                    if (live) stream = micStreamActive;
                }

                if (!stream) {
                    stream = await navigator.mediaDevices.getUserMedia({
                        audio: {
                            echoCancellation: true,
                            noiseSuppression: true,
                            autoGainControl: true
                        }
                    });
                    ownStream = true;
                    // 若沒有共用 micStreamActive，記下來以便停止時釋放
                    if (!micStreamActive) {
                        micStreamActive = stream;
                        micTrackLive = true;
                    }
                }

                // 若此時已不在錄音狀態（使用者快速取消），立即釋放
                if (!isRecording && micState !== 'recording' && micState !== 'starting') {
                    if (ownStream) {
                        stream.getTracks().forEach(function (track) { try { track.stop(); } catch (e) {} });
                    }
                    return;
                }

                let recorder;
                try {
                    recorder = new MediaRecorder(stream, options);
                } catch (e) {
                    // 某些裝置傳入 mimeType 會丟例外，改用預設再試一次
                    console.warn('MediaRecorder 指定 MIME 失敗，改用預設:', mimeType, e);
                    recorder = new MediaRecorder(stream);
                }

                // 實際採用的 MIME（以 recorder 回報為準，建立 Blob 必須一致）
                const activeMime = recorder.mimeType || mimeType || 'audio/mp4';
                recorder.__activeMime = activeMime;
                recorder.__ownsStream = ownStream;

                recorder.ondataavailable = function (e) {
                    if (e.data && e.data.size > 0) {
                        recordedAudioChunks.push(e.data);
                    }
                };

                recorder.onerror = function (e) {
                    console.warn('MediaRecorder 錯誤:', e);
                };

                recorder.onstop = function () {
                    try {
                        const chunks = recordedAudioChunks.slice();
                        const mime = (recorder && recorder.__activeMime) || activeMime || 'audio/mp4';
                        if (chunks.length > 0) {
                            const audioBlob = new Blob(chunks, { type: mime });
                            revokeUserAudioUrl();
                            userRecordedAudioUrl = URL.createObjectURL(audioBlob);
                            // 顯示評分按鈕（若已有辨識文字）
                            try {
                                if (typeof getActiveEvalBtn === 'function') {
                                    const evalBtn = getActiveEvalBtn();
                                    if (evalBtn && lastRecognizedSpeechText) evalBtn.style.display = 'block';
                                }
                            } catch (e) {}
                        }
                    } catch (e) {
                        console.warn('建立錄音 Blob 失敗:', e);
                    }

                    // 停止時必須釋放此 recorder 使用的 track（硬體佔用）
                    try {
                        if (recorder && recorder.stream) {
                            recorder.stream.getTracks().forEach(function (track) {
                                try {
                                    track.onended = null;
                                    track.onmute = null;
                                    track.onunmute = null;
                                    track.stop();
                                    track.enabled = false;
                                } catch (e2) {}
                            });
                        }
                    } catch (e) {}

                    // 若 stream 就是 micStreamActive，一併清空，讓第二次可重新 getUserMedia
                    if (micStreamActive && recorder && recorder.stream === micStreamActive) {
                        micStreamActive = null;
                        micTrackLive = false;
                    }

                    if (mediaRecorder === recorder) mediaRecorder = null;
                };

                mediaRecorder = recorder;
                // timeslice 讓 dataavailable 定期觸發（iOS 較穩）
                try {
                    recorder.start(250);
                } catch (e) {
                    try { recorder.start(); } catch (e2) {
                        console.warn('MediaRecorder.start 失敗:', e2);
                    }
                }
            } catch (err) {
                console.warn('無法取得麥克風進行錄音備份:', err);
            }
        }


        function resetSpeechEvalButtons() {
            lastRecognizedSpeechText = "";
            revokeUserAudioUrl();
            ['btn-submit-speech-eval', 'btn-word-shadow-submit-speech-eval', 'btn-chat-submit-speech-eval', 'btn-reveal-shadow-answer'].forEach(id => {
                const el = document.getElementById(id);
                if (el) el.style.display = 'none';
            });
        }

        /* ===== 比對語音結果函式：點擊比對答案後，入門與挑戰模式隱藏提示，且句子跟讀入門模式顯示翻譯 ===== */
        function evaluateUserSpeech() {
            if (typeof ladderStopFluencyOnSubmit === 'function') ladderStopFluencyOnSubmit();
            if (!lastRecognizedSpeechText) return alert("尚未取得辨識結果，請重新錄音！");

            try { stopSpeechRecognition(); } catch (e) {}
            hideRecordingControls();

            // 若處於入門或挑戰模式，點擊比對答案後隱藏提示
            if (activeChallengeType === 'entry' || activeChallengeType === 'timed') {
                // 對話挑戰提示氣泡隱藏
                const hintBubble = document.getElementById('chat-a-hint-bubble');
                if (hintBubble) hintBubble.style.display = 'none';

                // 句子跟讀提示文字隱藏
                const sentenceHint = document.getElementById('lbl-hint');
                if (sentenceHint) sentenceHint.style.display = 'none';

                // 單字跟讀中文翻譯隱藏（入門模式的中文由放大鏡控制，不在這裡隱藏）
                const wordTrans = document.getElementById('lbl-word-shadow-translation');
                if (wordTrans && activeChallengeType === 'timed') wordTrans.style.display = 'none';

                const wordSub = document.getElementById('lbl-word-shadow-subtext');
                if (wordSub) {
                    wordSub.innerText = "";
                    wordSub.style.visibility = "hidden";
                }
            }

            if (currentConfig.mode === 'sentence_chat') {
                const curRound = chatRounds[chatRoundIndex];
                if (!curRound) return;
                const expectedText = (chatRole === 'A') ? curRound.aText : curRound.bText;

                const evalResult = isSpeechPass(expectedText, lastRecognizedSpeechText, curRound);
                const recognizedElem = document.getElementById('lbl-chat-recognized-text');
                if (recognizedElem) recognizedElem.innerHTML = evalResult.html;

                if (evalResult.pass) {
                    handleChatSpeechSuccess(lastRecognizedSpeechText);
                } else {
                    document.getElementById('lbl-chat-score').innerHTML = getRandomFailNotice();
                    document.getElementById('lbl-chat-score').style.color = "#ff4b4b";

                    isCurrentQuestionAnswered = true;

                    if (chatRole === 'A') {
                        const lblBubbleAText = document.getElementById('lbl-chat-bubble-a-text');
                        const lblBubbleBText = document.getElementById('lbl-chat-bubble-b-text');
                        const rowBubbleB = document.getElementById('row-chat-bubble-b');
                        const btnPlayB = document.getElementById('btn-bubble-play-b');

                        lblBubbleAText.innerText = expectedText;
                        rowBubbleB.style.display = 'flex';
                        isBubbleBRevealed = false;
                        renderSpeakerBBubbleContent();
                        if (btnPlayB) btnPlayB.style.display = 'inline-flex';
                    } else {
                        renderSpeakerABubbleContent();
                        renderSpeakerBBubbleContent();
                    }

                    const globalIndex = (chatRole === 'A') ? chatRoundIndex : (chatRounds.length + chatRoundIndex);
                    if (globalIndex < totalChallengeQuestions - 1) {
                        const nextBtn = document.getElementById('btn-chat-next');
                        if (nextBtn) nextBtn.style.display = 'inline-block';
                    } else {
                        document.getElementById('btn-finish-chat').style.display = 'block';
                    }
                }

                const evalBtn = document.getElementById('btn-chat-submit-speech-eval');
                if (evalBtn) evalBtn.style.display = 'none';
                return;
            }

            const isWord = (currentConfig.mode === 'word_shadow');
            const currentQ = isWord ? wordQuestions[wordIndex] : questions[currentIndex];
            const targetText = currentQ ? (currentQ.text || "") : "";
            const scoreBadge = isWord ? document.getElementById('lbl-word-shadow-score') : document.getElementById('lbl-score');

            const evalResult = isSpeechPass(targetText, lastRecognizedSpeechText, currentQ);
            const recognizedElem = isWord ? document.getElementById('lbl-word-shadow-recognized-text') : document.getElementById('lbl-recognized-text');
            if (recognizedElem) recognizedElem.innerHTML = evalResult.html;

            if (evalResult.pass) {
                scoreBadge.innerText = getRandomPassPraise();
                scoreBadge.style.color = "#58cc02";

                if (isWord) {
                    const targetTextElem = document.getElementById('lbl-word-shadow-target-text');
                    targetTextElem.innerText = currentQ.text || "";
                    targetTextElem.style.visibility = "visible";

                    if (activeChallengeType === 'timed') {
                        const playAudioBtn = document.getElementById('btn-word-shadow-play-audio');
                        if (playAudioBtn) playAudioBtn.style.display = 'inline-flex';
                        playWordAudio();
                    }
                    markQuestionAnswered(wordIndex);
                } else {
                    if (isSentenceChallengeMode) {
                        revealShadowAnswer();   // 作答後自動顯示正確答案與翻譯
                    } else {
                        // 句子跟讀入門與練習模式：比對通過後仍顯示中文翻譯
                        const targetTextElem = document.getElementById('lbl-target-text');
                        targetTextElem.innerText = currentQ.text || "";
                        targetTextElem.style.visibility = "visible";

                        const transElem = document.getElementById('lbl-translation');
                        if (transElem) {
                            transElem.innerText = currentQ.translation || "";
                            transElem.style.display = 'block';
                        }
                    }
                    markQuestionAnswered(currentIndex);
                }
            } else {
                scoreBadge.innerHTML = getRandomFailNotice();
                scoreBadge.style.color = "#ff4b4b";

                if (isWord) {
                    const targetTextElem = document.getElementById('lbl-word-shadow-target-text');
                    targetTextElem.innerText = currentQ.text || "";
                    targetTextElem.style.visibility = "visible";
                } else {
                    if (isSentenceChallengeMode) {
                        revealShadowAnswer();   // 作答後自動顯示正確答案與翻譯
                    } else {
                        // 句子跟讀入門與練習模式：比對未通過時仍顯示正解與翻譯供訂正
                        const targetTextElem = document.getElementById('lbl-target-text');
                        targetTextElem.innerText = currentQ.text || "";
                        targetTextElem.style.visibility = "visible";

                        const transElem = document.getElementById('lbl-translation');
                        if (transElem) {
                            transElem.innerText = currentQ.translation || "";
                            transElem.style.display = 'block';
                        }
                    }
                }

                isCurrentQuestionAnswered = true;
                if (isWord) {
                    if (wordIndex < totalChallengeQuestions - 1) {
                        const nextBtn = document.getElementById('btn-word-shadow-next');
                        if (nextBtn) nextBtn.style.display = 'inline-block';
                    } else {
                        const finishBtn = document.getElementById('btn-finish-word-shadow');
                        if (finishBtn) finishBtn.style.display = 'block';
                    }
                } else {
                    if (currentIndex < totalChallengeQuestions - 1) {
                        const nextBtn = document.getElementById('btn-next');
                        if (nextBtn) nextBtn.style.display = 'inline-block';
                    } else {
                        const finishBtn = document.getElementById('btn-finish-shadow');
                        if (finishBtn) finishBtn.style.display = 'block';
                    }
                }
            }

            const evalBtnId = isWord ? 'btn-word-shadow-submit-speech-eval' : 'btn-submit-speech-eval';
            const evalBtn = document.getElementById(evalBtnId);
            if (evalBtn) evalBtn.style.display = 'none';
        }

        function getActiveRecognizedLbl() {
            const targetLblId = (currentConfig.mode === 'word_shadow') ? 'lbl-word-shadow-recognized-text' :
                                (currentConfig.mode === 'sentence_chat') ? 'lbl-chat-recognized-text' : 'lbl-recognized-text';
            return document.getElementById(targetLblId);
        }

        function getActiveScoreLbl() {
            const scoreLblId = (currentConfig.mode === 'word_shadow') ? 'lbl-word-shadow-score' :
                               (currentConfig.mode === 'sentence_chat') ? 'lbl-chat-score' : 'lbl-score';
            return document.getElementById(scoreLblId);
        }

        function getActiveEvalBtn() {
            const isWord = (currentConfig.mode === 'word_shadow');
            return isWord ? document.getElementById('btn-word-shadow-submit-speech-eval') :
                   (currentConfig.mode === 'sentence_chat') ? document.getElementById('btn-chat-submit-speech-eval') :
                   document.getElementById('btn-submit-speech-eval');
        }

        function getCurrentSpeechTargetText() {
            if (currentConfig.mode === 'sentence_chat') {
                const r = chatRounds[chatRoundIndex];
                return r ? (chatRole === 'A' ? r.aText : r.bText) : '';
            }
            if (currentConfig.mode === 'word_shadow') {
                const q = wordQuestions[wordIndex];
                return q ? (q.text || '') : '';
            }
            const q = questions[currentIndex];
            return q ? (q.text || q.fullText || '') : '';
        }

        function getRecognitionLocaleForTarget() {
            const target = getCurrentSpeechTargetText();
            if (/[\uac00-\ud7a3]/.test(target)) return 'ko-KR';
            if (/[\u3040-\u30ff]/.test(target)) return 'ja-JP';
            return getSpeechLocale();
        }

        function chooseBestSpeechAlternative(alternatives) {
            const list = (alternatives || []).map(s => String(s || '').trim()).filter(Boolean);
            if (list.length <= 1) return list[0] || '';
            const target = getCurrentSpeechTargetText();
            let best = list[0], bestScore = -Infinity;
            list.forEach(text => {
                let score = target ? computeSpeechDiffAndScore(target, text).similarity : 0;
                if (/[\uac00-\ud7a3]/.test(target) && /[\uac00-\ud7a3]/.test(text)) score += 0.25;
                if (/[\u3040-\u30ff]/.test(target) && /[\u3040-\u30ff]/.test(text)) score += 0.25;
                if (/[\u3400-\u9fff]/.test(text) && !/[\u3400-\u9fff]/.test(target)) score -= 0.15;
                if (score > bestScore) { bestScore = score; best = text; }
            });
            return best;
        }

        function processRecognizedSpeechText(rawSpeech) {
            let userSpeech = (rawSpeech || '').trim();
            if (!userSpeech) return;

            if (currentConfig.category === 'korean') {
                const correctedKo = correctKoreanEnglishMishear(userSpeech);
                if (correctedKo !== userSpeech) {
                    userSpeech = correctedKo;
                } else {
                    const hasKorean = containsKorean(userSpeech);
                    const isPureEnglish = /^[a-zA-Z][a-zA-Z0-9\s.,?!']*$/.test(userSpeech);
                    if (!hasKorean && isPureEnglish) {
                        const el = getActiveRecognizedLbl();
                        if (el) el.innerHTML = `<span class='err-char-highlight'>${userSpeech}</span>`;
                        const sc = getActiveScoreLbl();
                        if (sc) {
                            sc.innerHTML = "判定結果：<span style='color:#ef4444;'>請用韓文發音作答</span>";
                        }
                        return;
                    }
                }
            }

            lastRecognizedSpeechText = userSpeech;
            const lbl = getActiveRecognizedLbl();
            if (lbl) lbl.innerText = userSpeech;
            if (typeof getActiveTypedInput === 'function') {
                const activeInput = getActiveTypedInput();
                if (activeInput && !isCurrentQuestionAnswered) {
                    activeInput.value = userSpeech;
                    const box = activeInput.closest('.answer-typing-box');
                    if (box) box.style.display = 'flex';
                }
            }

            const evalBtn = getActiveEvalBtn();
            if (evalBtn) evalBtn.style.display = 'block';
            if (typeof syncSubmitButtonsState === 'function') syncSubmitButtonsState();
        }

        function initSpeechRecognition() {
            const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
            const lbl = getActiveRecognizedLbl();
            const sc = getActiveScoreLbl();

            if (!SpeechRecognition) {
                isRecording = false;
                isStartingRecording = false;
                isToggling = false;
                document.querySelectorAll('.btn-record').forEach(b => b.classList.remove('recording'));
                const isInAppBrowser = /(Line\/|FBAN|FBAV|Instagram|MicroMessenger|Messenger)/i.test(navigator.userAgent);
                const unsupportedMsg = isInAppBrowser
                    ? "目前的內建瀏覽器不支援語音辨識，請點右上角選單「以瀏覽器開啟」改用 Chrome 或 Safari，或點左下角改用打字作答"
                    : "此瀏覽器不支援語音辨識，請改用 Chrome 或 Safari，或點左下角改用打字作答";
                showMicUserMessage(unsupportedMsg);
                if (sc) {
                    sc.innerText = "判定結果：此裝置不支援語音辨識";
                    sc.style.color = "#ff4b4b";
                }
                return false;
            }

            if (window.isSecureContext === false && location.hostname !== 'localhost' && location.hostname !== '127.0.0.1') {
                isRecording = false;
                isStartingRecording = false;
                isToggling = false;
                document.querySelectorAll('.btn-record').forEach(b => b.classList.remove('recording'));
                showMicUserMessage("需在 HTTPS 安全連線下才能使用麥克風");
                return false;
            }

            stopSpeechRecognition({ soft: true });
            if (typeof stopAllAudioPlayback === 'function') stopAllAudioPlayback();
            speechEngineStarted = false;
            speechSessionActive = true;
            speechManualStop = false;
            speechCommittedTranscript = '';
            speechCurrentFinalTranscript = '';
            speechStartedAt = Date.now();
            speechHeardSound = false;
            const targetText = getCurrentSpeechTargetText();
            speechMaxDurationMs = Math.min(45000, Math.max(15000, 8000 + targetText.replace(/\s/g, '').length * 700));

            const rec = new SpeechRecognition();
            recognition = rec;
            rec.continuous = true;
            rec.interimResults = true;
            rec.maxAlternatives = 5;
            rec.lang = getRecognitionLocaleForTarget();

            const markSpeechHeard = () => {
                speechHeardSound = true;
                setMicTroubleState(false);
                setRecordingVisualState(true);
                if (speechSoundWatchdog) { clearTimeout(speechSoundWatchdog); speechSoundWatchdog = null; }
                const activeLbl = getActiveRecognizedLbl();
                if (typeof ladderNoteAnswerStarted === 'function') ladderNoteAnswerStarted('voice');
                if (activeLbl && !lastRecognizedSpeechText) {
                    activeLbl.innerText = micTrackLive ? "已收到聲音，辨識中..." : "辨識中（若上方無橘點請點重置鍵）...";
                }
            };
            rec.onaudiostart = () => { speechEngineStarted = true; clearSpeechStartWatch(); markSpeechHeard(); };
            rec.onsoundstart = markSpeechHeard;
            rec.onspeechstart = markSpeechHeard;
            rec.onstart = () => {
                speechEngineStarted = true;
                clearSpeechStartWatch();
                isStartingRecording = false;
                isToggling = false;
                // 若硬體音訊軌道已確認 live，才維持錄音紅燈；否則等 onaudiostart 才亮
                if (micTrackLive) {
                    setRecordingVisualState(true);
                }
                const activeLbl = getActiveRecognizedLbl();
                if (activeLbl && !lastRecognizedSpeechText) activeLbl.innerText = micTrackLive ? "麥克風已啟動，請開始發音..." : "正在確認收音訊號...";
                if (speechSoundWatchdog) clearTimeout(speechSoundWatchdog);
                speechSoundWatchdog = setTimeout(() => {
                    speechSoundWatchdog = null;
                    if (!speechSessionActive || speechManualStop || recognition !== rec || speechHeardSound || lastRecognizedSpeechText) return;
                    if (typeof ladderNoteDeviceIssue === 'function') ladderNoteDeviceIssue();
                    setMicTroubleState(true);
                    stopSpeechRecognition();
                    const lbl2 = getActiveRecognizedLbl();
                    if (lbl2) lbl2.innerText = "沒有收到聲音，可能是麥克風或瀏覽器未真正啟動。這次不算答錯，可點右側重置鍵重試或改用打字作答。";
                }, 4000);
            };

            rec.onresult = (event) => {
                markSpeechHeard();
                if (!event.results) return;
                let finalTranscript = "";
                let interimTranscript = "";
                for (let i = 0; i < event.results.length; i++) {
                    const res = event.results[i];
                    const alternatives = [];
                    for (let j = 0; j < res.length; j++) alternatives.push(res[j] && res[j].transcript);
                    const alt = chooseBestSpeechAlternative(alternatives);
                    if (res.isFinal) finalTranscript += (finalTranscript && alt ? ' ' : '') + alt;
                    else interimTranscript += (interimTranscript && alt ? ' ' : '') + alt;
                }
                speechCurrentFinalTranscript = finalTranscript.trim();
                const combined = [speechCommittedTranscript, speechCurrentFinalTranscript, interimTranscript.trim()].filter(Boolean).join(' ').trim();
                if (combined) processRecognizedSpeechText(combined);
            };

            rec.onerror = (e) => {
                const errCode = (e && e.error) ? e.error : 'unknown';
                console.warn("語音辨識出錯:", errCode);
                if ((errCode === 'audio-capture' || errCode === 'aborted') && !speechManualStop && !speechRecovering) {
                    recoverSpeechRecognitionOnce();
                    return;
                }
                if (typeof ladderNoteDeviceIssue === 'function') ladderNoteDeviceIssue();
                window.__speechFailureCount = (window.__speechFailureCount || 0) + 1;
                const transient = ['no-speech','aborted','network'].includes(errCode);
                if (transient && speechSessionActive && !speechManualStop && Date.now() - speechStartedAt < speechMaxDurationMs) {
                    return;   // onend 會自動續錄，避免句子還沒念完就中斷
                }
                speechSessionActive = false;
                isStartingRecording = false;
                isToggling = false;
                setRecordingVisualState(false);
                setMicTroubleState(true);
                stopMediaRecording();

                let errMsg = "語音辨識發生錯誤，請再試一次";
                if (errCode === 'service-not-allowed') {
                    errMsg = "此裝置的語音辨識服務未開啟（iPhone 請到 設定 › 一般 › 鍵盤，開啟「啟用聽寫」與 Siri）";
                } else if (errCode === 'not-allowed') {
                    errMsg = "麥克風權限未開啟，請點網址列左側鎖頭 › 網站設定，允許麥克風後重新整理頁面";
                } else if (errCode === 'audio-capture') {
                    errMsg = "找不到可用的麥克風裝置，可改用「打字作答」";
                } else if (errCode === 'no-speech') {
                    errMsg = "未偵測到語音，請靠近麥克風再念一次";
                } else if (errCode === 'network') {
                    errMsg = "語音辨識網路連線異常，請確認網路狀態";
                } else if (errCode === 'aborted') {
                    errMsg = "錄音被系統中斷，請再點一次麥克風";
                }

                const activeLbl = getActiveRecognizedLbl();
                if (!lastRecognizedSpeechText) {
                    showMicUserMessage(errMsg + (window.__speechFailureCount >= 2 ? '。裝置辨識不穩時可改用打字，流利時間會自動放寬，不會因裝置問題扣分。' : ''));
                } else if (activeLbl && !lastRecognizedSpeechText) {
                    activeLbl.innerText = errMsg;
                }
            };

            rec.onend = () => {
                if (speechSessionActive && !speechManualStop && recognition === rec && Date.now() - speechStartedAt < speechMaxDurationMs) {
                    if (speechCurrentFinalTranscript) {
                        speechCommittedTranscript = [speechCommittedTranscript, speechCurrentFinalTranscript].filter(Boolean).join(' ').trim();
                        speechCurrentFinalTranscript = '';
                    }
                    if (micTrackLive) {
                        setRecordingVisualState(true);
                    }
                    speechRestartTimer = setTimeout(() => {
                        speechRestartTimer = null;
                        if (!speechSessionActive || speechManualStop || recognition !== rec || !micTrackLive) return;
                        try { rec.start(); } catch (e) {
                            speechSessionActive = false;
                            setRecordingVisualState(false);
                            setMicTroubleState(true);
                            stopMediaRecording();
                        }
                    }, 250);
                    return;
                }
                speechSessionActive = false;
                const wasRecording = isRecording;
                isStartingRecording = false;
                isToggling = false;
                setRecordingVisualState(false);
                stopMediaRecording();
                const activeLbl = getActiveRecognizedLbl();
                if (wasRecording && !lastRecognizedSpeechText && activeLbl && activeLbl.innerText === "聆聽中，請開始發音...") {
                    activeLbl.innerText = "未辨識到內容，請再錄音一次";
                }
            };

            return true;
        }


        /**
         * 三模式統一入口：單字跟讀 / 句子跟讀 / 對話 都呼叫此函式
         * 狀態機防呆：播放中、啟動中、停止中、冷卻中不可開始錄音
         */
        async function requestToggleRecording() {
            // 停止中不接受操作
            if (micState === MIC_STOPPING) return;

            // 已在錄音 → 停止
            if (micState === MIC_RECORDING || isRecording) {
                stopSpeechRecognition();
                return;
            }

            // 防呆：播放音檔時不可錄音
            var block = getMicBlockReason();
            if (block) {
                showMicUserMessage(block);
                return;
            }

            if (isToggling || micState === MIC_STARTING) return;
            isToggling = true;
            speechStartRetryUsed = false;
            speechEngineStarted = false;
            setMicState(MIC_STARTING);

            try {
                isStartingRecording = true;
                micGraceUntil = Date.now() + 10000;
                lastRecognizedSpeechText = "";
                if (typeof revokeUserAudioUrl === 'function') revokeUserAudioUrl();
                if (typeof resetSpeechEvalButtons === 'function') resetSpeechEvalButtons();
                setMicTroubleState(false);

                var activeLbl = getActiveRecognizedLbl();
                if (activeLbl) activeLbl.innerText = "正在啟動麥克風...";

                if (navigator.mediaDevices && typeof navigator.mediaDevices.getUserMedia === 'function') {
                    try {
                        releaseActiveMicStream();
                        var stream = await navigator.mediaDevices.getUserMedia({
                            audio: {
                                echoCancellation: true,
                                noiseSuppression: true,
                                autoGainControl: true
                            }
                        });
                        var audioTrack = stream.getAudioTracks()[0];
                        if (!audioTrack || audioTrack.readyState !== 'live') {
                            stream.getTracks().forEach(function (t) { t.stop(); });
                            isStartingRecording = false;
                            setMicTroubleState(true);
                            showMicUserMessage("麥克風未能正常啟動，請點重置鍵重試或改用打字作答");
                            enterMicCooldown();
                            return;
                        }
                        micStreamActive = stream;
                        micTrackLive = !audioTrack.muted && audioTrack.readyState === 'live';
                        audioTrack.onmute = function () {
                            micTrackLive = false;
                            if (isRecording) setMicTroubleState(true);
                        };
                        audioTrack.onunmute = function () {
                            micTrackLive = audioTrack.readyState === 'live';
                            if (micTrackLive) setMicTroubleState(false);
                        };
                        audioTrack.onended = function () {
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
                        showMicUserMessage((permErr && (permErr.name === 'NotAllowedError' || permErr.name === 'PermissionDeniedError'))
                            ? "麥克風權限未開啟，請允許權限後點重置鍵重試或改用打字"
                            : "無法開啟麥克風裝置，請點重置鍵重試或改用打字作答");
                        enterMicCooldown();
                        return;
                    }
                }

                // 播放中又被插隊：放棄啟動
                if (audioPlaybackBusy) {
                    releaseActiveMicStream();
                    showMicUserMessage("請等題目音播放完畢再錄音");
                    enterMicCooldown();
                    return;
                }

                var ok = initSpeechRecognition();
                if (ok && recognition) {
                    setRecordingVisualState(true);
                    micTrackLive = true;
                    setMicState(MIC_RECORDING);
                    if (activeLbl) activeLbl.innerText = "麥克風已啟動，請開始發音...";
                    try {
                        recognition.start();
                        armSpeechStartWatch(recognition);
                    } catch (startErr) {
                        console.warn("recognition.start 失敗:", startErr);
                        setMicTroubleState(true);
                        stopSpeechRecognition();
                        showMicUserMessage("無法開始辨識，請稍候再點一次錄音");
                        return;
                    }
                    // 並行啟動 MediaRecorder 備份（iPhone 可回放）
                    // iOS Safari 與語音辨識共用音訊階段，備份錄音會讓後續辨識失效，所以只在其他平台啟動。
                    if (!isIOSSafariBrowser()) {
                        try { startMediaRecording(); } catch (e) { console.warn(e); }
                    }

                    var startedRec = recognition;
                    setTimeout(function () {
                        if (recognition === startedRec && isStartingRecording) {
                            setMicTroubleState(true);
                            stopSpeechRecognition();
                            var l = getActiveRecognizedLbl();
                            showMicUserMessage("麥克風啟動逾時，請確認已允許麥克風權限後再試一次");
                        }
                    }, 8000);
                } else {
                    isStartingRecording = false;
                    releaseActiveMicStream();
                    setMicTroubleState(true);
                    enterMicCooldown();
                }
            } catch (err) {
                console.warn("切換錄音異常:", err);
                setMicTroubleState(true);
                stopSpeechRecognition();
                showMicUserMessage("無法啟動麥克風，請點擊右側重置鍵後再試");
            } finally {
                setTimeout(function () { isToggling = false; }, 400);
            }
        }

