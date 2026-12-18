/*
 * audio.js — 語音播放、TTS 與音效（延遲載入）
 * 入口：playAudioOrTTS、speakTTS、playSfx、stopAllAudioPlayback。
 * 由 01-performance.js 的 FEATURE_MODULES 載入，不要再加回 index.html 首屏。
 */

            if ('speechSynthesis' in window) {
                const refreshVoices = () => {
                    try { cachedVoices = window.speechSynthesis.getVoices() || []; } catch (e) {}
                    __voiceByLocale.clear();
                };
                refreshVoices(); // Safari / 部分 Android 不一定會觸發 voiceschanged，先主動讀取一次
                try {
                    window.speechSynthesis.addEventListener('voiceschanged', refreshVoices);
                } catch (e) {
                    window.speechSynthesis.onvoiceschanged = refreshVoices;
                }
            }

            // 記錄最近一次 speechSynthesis.cancel() 的時間：cancel 後立刻 speak，部分瀏覽器會把語音吞掉
            let lastTTSCancelAt = 0;
            const __voiceByLocale = new Map();
            let __questionAudioPlayer = null;
            let __questionAudioToken = 0;

            // 手機瀏覽器規定：第一次使用者操作時先「解鎖」音訊，之後自動播放才不會被擋
            let audioUnlocked = false;
            function unlockAudioOnce() {
                if (audioUnlocked) return;
                audioUnlocked = true;
                unlockSfxPlayers();
                try {
                    if ('speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined') {
                        const u = new SpeechSynthesisUtterance(' ');
                        u.volume = 0;
                        window.speechSynthesis.speak(u);
                    }
                } catch (e) {}
                try {
                    const a = new Audio('data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEARKwAAIhYAQACABAAZGF0YQAAAAA=');
                    a.volume = 0;
                    const pr = a.play();
                    if (pr && typeof pr.catch === 'function') pr.catch(() => {});
                } catch (e) {}
            }
            ['pointerdown', 'touchend', 'click', 'keydown'].forEach(ev => {
                document.addEventListener(ev, unlockAudioOnce, { passive: true, capture: true, once: true });
            });

            function getSpeechLocale() {
                const langMap = { 'korean': 'ko-KR', 'japanese': 'ja-JP', 'english': 'en-US' };
                return langMap[currentConfig.category] || 'ko-KR';
            }

            /* ===== 音效：答對 / 答錯 / 過關 / 沒過關 =====
               音檔已統一響度並內嵌在這裡（不需另外上傳）。
               播放音量刻意比題目語音小，避免蓋過語音；想調整大小只要改 SFX_VOLUME（0 ~ 1）。 */
            const SFX_VOLUME = 0.45;
            const SFX_DATA = {
                correct: 'audio/correct.mp3',
                warning: 'audio/warning.mp3',
                win:     'audio/win.mp3',
                lost:    'audio/lost.mp3'
            };
            const sfxPlayers = {};

            function getSfxPlayer(name) {
                if (!SFX_DATA[name]) return null;
                if (!sfxPlayers[name]) {
                    const a = new Audio(SFX_DATA[name]);
                    a.preload = 'auto';
                    a.volume = SFX_VOLUME;
                    sfxPlayers[name] = a;
                }
                return sfxPlayers[name];
            }

            function playSfx(name) {
                try {
                    const a = getSfxPlayer(name);
                    if (!a) return;
                    a._sfxToken = (a._sfxToken || 0) + 1;   // 若正在做「解鎖」，取消它，避免把真正的音效暫停
                    a.muted = false;
                    a.volume = SFX_VOLUME;
                    a.currentTime = 0;
                    const pr = a.play();
                    if (pr && typeof pr.catch === 'function') pr.catch(() => {});
                } catch (e) {}
            }

            // 手機瀏覽器：第一次使用者操作時，先靜音播放一下音效檔來「解鎖」，之後在任何時間點都能播放
            function unlockSfxPlayers() {
                Object.keys(SFX_DATA).forEach(name => {
                    try {
                        const a = getSfxPlayer(name);
                        if (!a) return;
                        const token = (a._sfxToken = (a._sfxToken || 0) + 1);
                        a.muted = true;
                        const finish = () => {
                            if (a._sfxToken !== token) return;
                            try { a.pause(); a.currentTime = 0; } catch (e) {}
                            a.muted = false;
                        };
                        const pr = a.play();
                        if (pr && typeof pr.then === 'function') {
                            pr.then(finish).catch(() => { if (a._sfxToken === token) a.muted = false; });
                        } else {
                            finish();
                        }
                    } catch (e) {}
                });
            }

            function stopAllAudioPlayback() {
                __questionAudioToken++;
                if (currentAudioInstance) {
                    try {
                        currentAudioInstance.onended = null;
                        currentAudioInstance.onerror = null;
                        currentAudioInstance.pause();
                        currentAudioInstance.currentTime = 0;
                    } catch (e) {}
                    currentAudioInstance = null;
                }

                if ('speechSynthesis' in window && (window.speechSynthesis.speaking || window.speechSynthesis.pending)) {
                    try {
                        activeSpeechUtterance = null;
                        window.speechSynthesis.cancel();
                        lastTTSCancelAt = Date.now();
                    } catch (e) {}
                }
            }

            /**
             * 關鍵核心音訊播放函式 playAudioOrTTS
             * 優先播放音訊檔案 (音訊 URL)，若網址無效、空值或播放失敗則自動降級為標準 TTS 語音朗讀
             */
            function playAudioOrTTS(audioUrl, fallbackText, rate = 0.85) {
                stopSpeechRecognition();
                stopAllAudioPlayback();

                const cleanUrl = (audioUrl || '').trim();
                const isValidAudioUrl = cleanUrl && (
                    cleanUrl.startsWith('http://') ||
                    cleanUrl.startsWith('https://') ||
                    cleanUrl.startsWith('data:audio') ||
                    cleanUrl.startsWith('blob:')
                );

                if (isValidAudioUrl) {
                    try {
                        if (!__questionAudioPlayer) {
                            __questionAudioPlayer = new Audio();
                            __questionAudioPlayer.preload = 'auto';
                            __questionAudioPlayer.playsInline = true;
                        }
                        const audio = __questionAudioPlayer;
                        const token = ++__questionAudioToken;
                        audio.onended = null;
                        audio.onerror = null;
                        audio.src = cleanUrl;
                        currentAudioInstance = audio;

                        let fallbackTriggered = false;
                        const triggerFallback = () => {
                            if (fallbackTriggered || token !== __questionAudioToken) return;
                            fallbackTriggered = true;
                            if (currentAudioInstance === audio) currentAudioInstance = null;
                            speakTTS(fallbackText, rate);
                        };

                        audio.onended = () => {
                            if (token === __questionAudioToken && currentAudioInstance === audio) {
                                currentAudioInstance = null;
                            }
                        };
                        audio.onerror = triggerFallback;

                        // 音檔載入卡住（網路慢）4 秒內未開始播放，就改用 TTS 朗讀
                        let audioStarted = false;
                        const stallTimer = setTimeout(() => {
                            if (!audioStarted && token === __questionAudioToken && currentAudioInstance === audio) {
                                try { audio.pause(); } catch (e) {}
                                triggerFallback();
                            }
                        }, 4000);
                        audio.addEventListener('playing', () => {
                            audioStarted = true;
                            clearTimeout(stallTimer);
                        }, { once: true });

                        const playPromise = audio.play();
                        if (playPromise !== undefined && typeof playPromise.catch === 'function') {
                            playPromise.catch((err) => {
                                console.warn("音訊檔案播放受阻或載入失敗，自動切換至 TTS 語音朗讀:", err);
                                triggerFallback();
                            });
                        }
                    } catch (e) {
                        console.warn("建立 Audio 物件失敗，降級 TTS:", e);
                        speakTTS(fallbackText, rate);
                    }
                } else {
                    speakTTS(fallbackText, rate);
                }
            }

            function playSpeakerAAudio(event) {
                if (event) event.stopPropagation();
                const curRound = chatRounds[chatRoundIndex];
                if (!curRound) return;
                playAudioOrTTS(curRound.aAudio, curRound.aText, 0.85);
            }

            function playSpeakerBAudio(event) {
                if (event) event.stopPropagation();
                const curRound = chatRounds[chatRoundIndex];
                if (!curRound) return;
                playAudioOrTTS(curRound.bAudio, curRound.bText, 0.85);
            }

        function speakTTS(text, rate = 0.85) {
            const cleanText = (text || '').trim();
            if (!cleanText) return;
            stopSpeechRecognition();
            if (!('speechSynthesis' in window) || typeof SpeechSynthesisUtterance === 'undefined') return;

            if (currentAudioInstance) {
                try {
                    currentAudioInstance.pause();
                    currentAudioInstance.currentTime = 0;
                } catch (e) {}
                currentAudioInstance = null;
            }

            const synth = window.speechSynthesis;
            const targetLang = getSpeechLocale();
            const utterance = new SpeechSynthesisUtterance(cleanText);
            utterance.lang = targetLang;
            utterance.rate = rate;
            utterance.pitch = 1;
            utterance.volume = 1;

            try {
                let matchedVoice = __voiceByLocale.get(targetLang);
                if (!matchedVoice) {
                    const voices = (cachedVoices && cachedVoices.length) ? cachedVoices : (synth.getVoices ? synth.getVoices() : []);
                    if (voices && voices.length) {
                        matchedVoice = voices.find(v => v.lang && v.lang.toLowerCase() === targetLang.toLowerCase()) ||
                                       voices.find(v => v.lang && v.lang.toLowerCase().startsWith(targetLang.slice(0, 2).toLowerCase()));
                        if (matchedVoice) __voiceByLocale.set(targetLang, matchedVoice);
                    }
                }
                if (matchedVoice) utterance.voice = matchedVoice;
            } catch (e) {}

            activeSpeechUtterance = utterance;
            utterance.onend = () => {
                if (activeSpeechUtterance === utterance) activeSpeechUtterance = null;
            };
            utterance.onerror = (ev) => {
                const code = ev && ev.error;
                if (activeSpeechUtterance === utterance) activeSpeechUtterance = null;
                // 指定的語音在此裝置不可用時，改用系統預設語音重試一次
                if (code === 'voice-unavailable' || code === 'language-unavailable' || code === 'synthesis-failed') {
                    try {
                        const retry = new SpeechSynthesisUtterance(cleanText);
                        retry.lang = targetLang;
                        retry.rate = rate;
                        activeSpeechUtterance = retry;
                        retry.onend = retry.onerror = () => {
                            if (activeSpeechUtterance === retry) activeSpeechUtterance = null;
                        };
                        synth.speak(retry);
                    } catch (e) {}
                }
            };

            let ttsStarted = false;
            utterance.onstart = () => { ttsStarted = true; };

            const doSpeak = (u) => {
                try {
                    if (synth.paused) synth.resume();
                    synth.speak(u);
                } catch (e) {
                    console.warn("TTS 朗讀失敗:", e);
                }
            };

            // 決定要等多久再朗讀：剛 cancel 過（或現在正在朗讀）就先等一下，避免語音被吞掉
            let waitMs = 0;
            try {
                if (synth.speaking || synth.pending) {
                    synth.cancel();
                    lastTTSCancelAt = Date.now();
                    waitMs = 150;
                } else {
                    const sinceCancel = Date.now() - lastTTSCancelAt;
                    if (sinceCancel < 150) waitMs = 150 - sinceCancel;
                }
            } catch (e) {}

            const startSpeaking = () => {
                if (activeSpeechUtterance !== utterance) return;
                doSpeak(utterance);

                // 保險：1.5 秒內仍沒開始朗讀（指定語音失效等），改用系統預設語音再試一次
                setTimeout(() => {
                    if (ttsStarted || activeSpeechUtterance !== utterance) return;
                    try { synth.cancel(); lastTTSCancelAt = Date.now(); } catch (e) {}
                    const retry = new SpeechSynthesisUtterance(cleanText);
                    retry.lang = targetLang;
                    retry.rate = rate;
                    activeSpeechUtterance = retry;
                    retry.onend = retry.onerror = () => {
                        if (activeSpeechUtterance === retry) activeSpeechUtterance = null;
                    };
                    setTimeout(() => {
                        if (activeSpeechUtterance === retry) doSpeak(retry);
                    }, 150);
                }, 1500);
            };

            if (waitMs > 0) {
                setTimeout(startSpeaking, waitMs);
            } else {
                startSpeaking();
            }
        }
