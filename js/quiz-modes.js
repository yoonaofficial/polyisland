/* ================= 語法教室、單字卡、單字測驗、句子跟讀、字塊重組、對話挑戰 ================= */
function shuffleArray(arr) {
    const array = [...arr];
    for (let i = array.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [array[i], array[j]] = [array[j], array[i]];
    }
    return array;
}

function cleanStringForCompare(str) {
    return (str || '').replace(/[.,?!~、。，？！\s\r\n\t]/g, '').toLowerCase();
}

function getWordTranslation(item) {
    if (!item) return "";
    return (currentConfig.lang === 'en') ? (item.en || item.zh_tw || "") :
           (currentConfig.lang === 'ja') ? (item.ja || item.zh_tw || "") : (item.zh_tw || "");
}

function toggleGearDropdown(dropdownId) {
    const dropdown = document.getElementById(dropdownId);
    document.querySelectorAll('.gear-dropdown').forEach(d => { if (d.id !== dropdownId) d.classList.remove('show'); });
    if (dropdown) dropdown.classList.toggle('show');
}

function getActiveRecognizedLbl() {
    const id = (currentConfig.mode === 'word_shadow') ? 'lbl-word-shadow-recognized-text' :
               (currentConfig.mode === 'sentence_chat') ? 'lbl-chat-recognized-text' : 'lbl-recognized-text';
    return document.getElementById(id);
}

function getActiveScoreLbl() {
    const id = (currentConfig.mode === 'word_shadow') ? 'lbl-word-shadow-score' :
               (currentConfig.mode === 'sentence_chat') ? 'lbl-chat-score' : 'lbl-score';
    return document.getElementById(id);
}

function getActiveEvalBtn() {
    return (currentConfig.mode === 'word_shadow') ? document.getElementById('btn-word-shadow-submit-speech-eval') :
           (currentConfig.mode === 'sentence_chat') ? document.getElementById('btn-chat-submit-speech-eval') :
           document.getElementById('btn-submit-speech-eval');
}

function resetSpeechEvalButtons() {
    lastRecognizedSpeechText = "";
    if (typeof revokeUserAudioUrl === 'function') revokeUserAudioUrl();
    ['btn-submit-speech-eval', 'btn-word-shadow-submit-speech-eval', 'btn-chat-submit-speech-eval', 'btn-reveal-shadow-answer'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.style.display = 'none';
    });
}

function processRecognizedSpeechText(rawSpeech) {
    const userSpeech = (rawSpeech || '').trim();
    if (!userSpeech) return;
    lastRecognizedSpeechText = userSpeech;
    const lbl = getActiveRecognizedLbl();
    if (lbl) lbl.innerText = userSpeech;
    const evalBtn = getActiveEvalBtn();
    if (evalBtn) evalBtn.style.display = 'block';
}

function playWordAudio() {
    const item = wordQuestions[wordIndex];
    if (item && typeof playAudioOrTTS === 'function') playAudioOrTTS(item.audio_url, item.text, 0.85);
}

function playAudio() {
    const q = questions[currentIndex];
    if (q && typeof playAudioOrTTS === 'function') playAudioOrTTS(q.audioUrl, q.text, 0.85);
}

function playBlockAudio() {
    const q = questions[currentIndex];
    if (!q || typeof playAudioOrTTS !== 'function') return;
    const textToSpeak = (q.voice && q.voice.trim()) ? q.voice : q.fullText;
    playAudioOrTTS(q.audioUrl, textToSpeak, (normalizeLevelStr(currentConfig.level) === '0A') ? 1.0 : 0.85);
}

function nextQuestion() {
    if (currentIndex < questions.length - 1) {
        currentIndex++;
        if (typeof displayQuestion === 'function') displayQuestion();
    }
}

function nextWordQuestion() {
    if (wordIndex < wordQuestions.length - 1) {
        wordIndex++;
        if (typeof displayWordQuestion === 'function') displayWordQuestion();
    }
}

function togglePeek(btn) {
    const card = btn ? btn.closest('.sl-card') : null;
    if (card) card.classList.toggle('peek-open');
}

function refreshPeekCards() {
    const peekMode = (activeChallengeType === 'practice' || activeChallengeType === 'entry');
    document.querySelectorAll('.sl-card[data-peek]').forEach(card => {
        card.classList.toggle('peek-mode', peekMode);
        card.classList.remove('peek-open');
    });
}

function onActiveQuestionChanged() {
    if (typeof questionCreditSeconds !== 'undefined') questionCreditSeconds = 0;
    if (typeof markMeaningfulAction === 'function') markMeaningfulAction();
    refreshPeekCards();
}
