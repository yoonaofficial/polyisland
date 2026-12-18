/* ================= 音效、TTS 朗讀與麥克風語音辨識模組 ================= */
let cachedVoices = [];
if ('speechSynthesis' in window) {
    const refreshVoices = () => {
        try { cachedVoices = window.speechSynthesis.getVoices() || []; } catch (e) {}
    };
    refreshVoices();
    try {
        window.speechSynthesis.addEventListener('voiceschanged', refreshVoices);
    } catch (e) {
        window.speechSynthesis.onvoiceschanged = refreshVoices;
    }
}

let micGraceUntil = 0;
let lastTTSCancelAt = 0;
let audioUnlocked = false;
let recordingStartTimeout = null;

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
    document.addEventListener(ev, unlockAudioOnce, { passive: true, capture: true });
});

function getSpeechLocale() {
    const langMap = { 'korean': 'ko-KR', 'japanese': 'ja-JP', 'english': 'en-US' };
    return langMap[currentConfig.category] || 'ko-KR';
}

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
        a._sfxToken = (a._sfxToken || 0) + 1;
        a.muted = false;
        a.volume = SFX_VOLUME;
        a.currentTime = 0;
        const pr = a.play();
        if (pr && typeof pr.catch === 'function') pr.catch(() => {});
    } catch (e) {}
}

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
    if (currentAudioInstance) {
        try {
            currentAudioInstance.onended = null;
            currentAudioInstance.onerror = null;
            currentAudioInstance.pause();
            currentAudioInstance.currentTime = 0;
        } catch (e) {}
        currentAudioInstance = null;
    }

    if ('speechSynthesis' in window) {
        try {
            activeSpeechUtterance = null;
            window.speechSynthesis.cancel();
            lastTTSCancelAt = Date.now();
        } catch (e) {}
    }
}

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
            const audio = new Audio();
            audio.preload = 'auto';
            audio.playsInline = true;
            audio.src = cleanUrl;
            currentAudioInstance = audio;

            let fallbackTriggered = false;
            const triggerFallback = () => {
                if (fallbackTriggered) return;
                fallbackTriggered = true;
                if (currentAudioInstance === audio) currentAudioInstance = null;
                speakTTS(fallbackText, rate);
            };

            audio.onended = () => { if (currentAudioInstance === audio) currentAudioInstance = null; };
            audio.onerror = triggerFallback;

            let audioStarted = false;
            const stallTimer = setTimeout(() => {
                if (!audioStarted && currentAudioInstance === audio) {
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
            speakTTS(fallbackText, rate);
        }
    } else {
        speakTTS(fallbackText, rate);
    }
}

function speakTTS(text, rate = 0.85) {
    const cleanText = (text || '').trim();
    if (!cleanText) return;
    stopSpeechRecognition();
    if (!('speechSynthesis' in window) || typeof SpeechSynthesisUtterance === 'undefined') return;

    if (currentAudioInstance) {
        try { currentAudioInstance.pause(); currentAudioInstance.currentTime = 0; } catch (e) {}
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
        const voices = (cachedVoices && cachedVoices.length) ? cachedVoices : (synth.getVoices ? synth.getVoices() : []);
        if (voices && voices.length) {
            const matchedVoice = voices.find(v => v.lang && v.lang.toLowerCase() === targetLang.toLowerCase()) ||
                                 voices.find(v => v.lang && v.lang.toLowerCase().startsWith(targetLang.slice(0, 2).toLowerCase()));
            if (matchedVoice) utterance.voice = matchedVoice;
        }
    } catch (e) {}

    activeSpeechUtterance = utterance;
    utterance.onend = () => { if (activeSpeechUtterance === utterance) activeSpeechUtterance = null; };
    utterance.onerror = () => { if (activeSpeechUtterance === utterance) activeSpeechUtterance = null; };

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

    const doSpeak = (u) => {
        try {
            if (synth.paused) synth.resume();
            synth.speak(u);
        } catch (e) {}
    };

    if (waitMs > 0) setTimeout(() => { if (activeSpeechUtterance === utterance) doSpeak(utterance); }, waitMs);
    else doSpeak(utterance);
}

function revokeUserAudioUrl() {
    if (userRecordedAudioUrl) {
        try { URL.revokeObjectURL(userRecordedAudioUrl); } catch (e) {}
        userRecordedAudioUrl = null;
    }
}

function stopMediaRecording() {
    if (mediaRecorder) {
        if (mediaRecorder.state && mediaRecorder.state !== 'inactive') {
            try { mediaRecorder.stop(); } catch (e) {}
        }
        if (mediaRecorder.stream) {
            try {
                mediaRecorder.stream.getTracks().forEach(track => { track.stop(); track.enabled = false; });
            } catch (e) {}
        }
    }
}

function stopSpeechRecognition() {
    isStartingRecording = false;
    if (recordingStartTimeout) {
        clearTimeout(recordingStartTimeout);
        recordingStartTimeout = null;
    }
    if (recognition) {
        try {
            recognition.onstart = null;
            recognition.onend = null;
            recognition.onerror = null;
            recognition.onresult = null;
            recognition.abort();
        } catch (e) {}
        recognition = null;
    }
    stopMediaRecording();
    isRecording = false;
    isToggling = false;
    document.querySelectorAll('.btn-record').forEach(b => b.classList.remove('recording'));
}

function forceResetMicrophoneSession() {
    stopSpeechRecognition();
    revokeUserAudioUrl();
    resetSpeechEvalButtons();
    const lbl = getActiveRecognizedLbl();
    if (lbl) lbl.innerText = "麥克風已完全釋放，請點擊錄音";
    const scoreLbl = getActiveScoreLbl();
    if (scoreLbl) {
        scoreLbl.innerText = "判定結果：--";
        scoreLbl.style.color = "var(--duo-blue)";
    }
}

function initSpeechRecognition() {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    const lbl = getActiveRecognizedLbl();
    const sc = getActiveScoreLbl();

    if (!SpeechRecognition) {
        isRecording = false; isStartingRecording = false; isToggling = false;
        document.querySelectorAll('.btn-record').forEach(b => b.classList.remove('recording'));
        const isInAppBrowser = /(Line\/|FBAN|FBAV|Instagram|MicroMessenger|Messenger)/i.test(navigator.userAgent);
        if (lbl) lbl.innerText = isInAppBrowser
            ? "目前的內建瀏覽器不支援語音辨識，請改用 Chrome 或 Safari 開啟，或點「改用打字作答」"
            : "此瀏覽器不支援語音辨識，請改用 Chrome 或 Safari，或點「改用打字作答」";
        if (sc) { sc.innerText = "判定結果：此裝置不支援語音辨識"; sc.style.color = "#ff4b4b"; }
        return false;
    }

    if (window.isSecureContext === false && location.hostname !== 'localhost' && location.hostname !== '127.0.0.1') {
        isRecording = false; isStartingRecording = false; isToggling = false;
        document.querySelectorAll('.btn-record').forEach(b => b.classList.remove('recording'));
        if (lbl) lbl.innerText = "需在 HTTPS 安全連線下才能使用麥克風";
        return false;
    }

    stopSpeechRecognition();
    stopAllAudioPlayback();

    const rec = new SpeechRecognition();
    recognition = rec;
    rec.continuous = false;
    rec.interimResults = true;
    rec.maxAlternatives = 3;
    rec.lang = getSpeechLocale();

    rec.onstart = () => {
        if (recordingStartTimeout) { clearTimeout(recordingStartTimeout); recordingStartTimeout = null; }
        isStartingRecording = false;
        isToggling = false;
        isRecording = true;
        document.querySelectorAll('.btn-record').forEach(b => b.classList.add('recording'));
        const activeLbl = getActiveRecognizedLbl();
        if (activeLbl) activeLbl.innerText = "聆聽中，請開始發音...";
    };

    rec.onresult = (event) => {
        if (!event.results) return;
        let finalTranscript = "", interimTranscript = "";
        // 從 0 開始累加，避免部分行動裝置遺漏前段語音
        for (let i = 0; i < event.results.length; i++) {
            const res = event.results[i];
            const alt = (res && res[0] && res[0].transcript) ? res[0].transcript : "";
            if (res.isFinal) finalTranscript += alt;
            else interimTranscript += alt;
        }
        const combined = (finalTranscript || interimTranscript).trim();
        if (combined) processRecognizedSpeechText(combined);
    };

    rec.onerror = (e) => {
        const errCode = (e && e.error) ? e.error : 'unknown';
        console.warn("語音辨識出錯:", errCode);
        if (recordingStartTimeout) { clearTimeout(recordingStartTimeout); recordingStartTimeout = null; }
        isStartingRecording = false;
        isToggling = false;
        isRecording = false;
        document.querySelectorAll('.btn-record').forEach(b => b.classList.remove('recording'));
        stopMediaRecording();

        let errMsg = "語音辨識發生錯誤，請再試一次";
        if (errCode === 'service-not-allowed') {
            errMsg = "此裝置的語音辨識服務未開啟（iPhone 請到 設定 → 一般 → 鍵盤，開啟「啟用聽寫」）";
        } else if (errCode === 'not-allowed') {
            errMsg = "麥克風權限未開啟，請點網址列左側鎖頭 → 允許麥克風後重新整理頁面";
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
        if (activeLbl && !lastRecognizedSpeechText) {
            activeLbl.innerText = errMsg;
        }
    };

    rec.onend = () => {
        const wasRecording = isRecording;
        if (recordingStartTimeout) { clearTimeout(recordingStartTimeout); recordingStartTimeout = null; }
        isStartingRecording = false;
        isToggling = false;
        isRecording = false;
        document.querySelectorAll('.btn-record').forEach(b => b.classList.remove('recording'));
        stopMediaRecording();

        const activeLbl = getActiveRecognizedLbl();
        if (wasRecording && !lastRecognizedSpeechText && activeLbl && activeLbl.innerText === "聆聽中，請開始發音...") {
            activeLbl.innerText = "未辨識到內容，請再錄音一次";
        }
    };
    return true;
}

async function toggleRecording() {
    if (isToggling || isStartingRecording) return;
    isToggling = true;
    try {
        if (isRecording) {
            stopSpeechRecognition();
        } else {
            isStartingRecording = true;
            micGraceUntil = Date.now() + 10000;
            lastRecognizedSpeechText = "";
            revokeUserAudioUrl();
            resetSpeechEvalButtons();

            // 【關鍵修正】initSpeechRecognition() 內部會呼叫 stopSpeechRecognition() 並將 isStartingRecording 設為 false，
            // 因此必須在 initSpeechRecognition() 之後再重新設定 isStartingRecording = true 並啟動逾時保險。
            const ok = initSpeechRecognition();
            if (ok && recognition) {
                isStartingRecording = true;
                isRecording = true;
                document.querySelectorAll('.btn-record').forEach(b => b.classList.add('recording'));
                const activeLbl = getActiveRecognizedLbl();
                if (activeLbl) activeLbl.innerText = "正在啟動麥克風...";
                recognition.start();

                const startedRec = recognition;
                recordingStartTimeout = setTimeout(() => {
                    if (recognition === startedRec && isStartingRecording) {
                        stopSpeechRecognition();
                        const l = getActiveRecognizedLbl();
                        if (l) l.innerText = "麥克風啟動逾時，請確認已允許麥克風權限後再試一次";
                    }
                }, 15000);
            } else {
                isStartingRecording = false;
            }
        }
    } catch (err) {
        console.warn("切換錄音異常:", err);
        stopSpeechRecognition();
        const activeLbl = getActiveRecognizedLbl();
        if (activeLbl) activeLbl.innerText = "無法啟動麥克風，請點擊右側重置鍵後再試";
    } finally {
        setTimeout(() => { isToggling = false; }, 300);
    }
}
