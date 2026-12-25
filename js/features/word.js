/*
 * word.js — 單字跟讀與單字選擇（延遲載入）
 * 入口：startWordChallenge。共用翻譯小工具 getWordTranslation 在 core/02-utils.js。
 */

        function toggleWordPronunciationMode() {
            currentWordPronMode = (currentWordPronMode === 'kr_pron') ? 'romanization' : 'kr_pron';
            const lbl = byId('lbl-toggle-word-pron-text');
            if (lbl) lbl.innerText = (currentWordPronMode === 'kr_pron') ? '切換 羅馬拼音' : '切換 音標';
            closeGearDropdowns();
            renderWordShadowSubtext();
        }

        function renderWordShadowSubtext() {
            if (!wordQuestions.length) return;
            const item = wordQuestions[wordIndex];
            const subElem = byId('lbl-word-shadow-subtext');
            if (!subElem) return;

            const is0ALevel = (normalizeLevelStr(currentConfig.level) === '0A');
            const isHard = (activeChallengeType === 'timed' || (activeChallengeType === 'entry' && !is0ALevel));
            const ladderStage1 = ladderSession.active && ladderSession.current && ladderSession.current.stage === 1;
            if (isHard || ladderStage1) {   // 單字跟讀第一階段不顯示音標（羅馬/韓文音標）
                subElem.innerText = "音標佔位";
                subElem.style.visibility = "hidden";
                return;
            }

            let pronStr = "";
            if (currentWordPronMode === 'kr_pron') {
                if (item.kr_pron) pronStr = `[${item.kr_pron}]`;
                else if (item.romanization) pronStr = `[${item.romanization}]`;
            } else {
                if (item.romanization) pronStr = `[${item.romanization}]`;
                else if (item.kr_pron) pronStr = `[${item.kr_pron}]`;
            }
            subElem.innerText = pronStr;
            subElem.style.visibility = pronStr ? "visible" : "hidden";
        }

        function startWordChallenge(wordMode) {
            stopSpeechRecognition();
            stopChallengeTimer();
            resetSpeechEvalButtons();
            const targetLevelNormalized = normalizeLevelStr(currentConfig.level);
            const is0ALevel = (targetLevelNormalized === '0A');

            const filteredWords = getIndexedItems('word', targetLevelNormalized, currentConfig.unit_id, currentConfig.lesson);

            if (filteredWords.length === 0) return alert("此關卡尚無單字題目資料！");

            wordQuestions = shuffleArray(filteredWords);
            wordIndex = 0;
            totalChallengeQuestions = wordQuestions.length;
            pointsPerQuestion = 100 / totalChallengeQuestions;
            currentWordPronMode = 'kr_pron';

            const isHard = (activeChallengeType === 'timed' || (activeChallengeType === 'entry' && !is0ALevel));
            const btnTogglePron = byId('btn-toggle-word-pron');
            if (btnTogglePron) btnTogglePron.style.display = isHard ? 'none' : 'flex';

            const lbl = byId('lbl-toggle-word-pron-text');
            if (lbl) lbl.innerText = '切換 羅馬拼音';

            const tag = getModeTagText();
            if (wordMode === 'word_shadow') {
                const titleElem = byId('lbl-word-shadow-title');
                if (titleElem) titleElem.innerText = `單字跟讀 ${tag}`;
                goToStep('step-quiz-word-shadow');
                if (activeChallengeType === 'timed') startChallengeTimer('word-shadow');
            } else {
                const titleElem = byId('lbl-word-choice-title');
                if (titleElem) titleElem.innerText = `單字選擇 ${tag}`;
                goToStep('step-quiz-word-choice');
                if (activeChallengeType === 'timed') startChallengeTimer('word-choice');
            }
            if (ladderSession.active) { ladderBegin(); return; }   // 階梯式：由引擎接手出題
            displayWordQuestion();
        }

        function playWordAudio(kind) {
            if (ladderSession.active && !ladderAuthorizeAudio(kind)) return;
            const item = wordQuestions[wordIndex];
            if (!item) return;
            playAudioOrTTS(item.audio_url, item.text, 0.85);
        }

        function displayWordQuestion() {
            onActiveQuestionChanged();
            stopSpeechRecognition();
            resetSpeechEvalButtons();
            restoreRecordingControls();
            isCurrentQuestionAnswered = false;
            if (!wordQuestions.length) return;

            const item = wordQuestions[wordIndex];
            const is0ALevel = (normalizeLevelStr(currentConfig.level) === '0A');

            if (currentConfig.mode === 'word_shadow') {
                byId('lbl-word-shadow-progress').innerText = `${wordIndex + 1} / ${wordQuestions.length}`;
                const targetTextElem = byId('lbl-word-shadow-target-text');
                const transElem = byId('lbl-word-shadow-translation');
                const playAudioBtn = byId('btn-word-shadow-play-audio');
                const recordBtn = byId('btn-word-shadow-start-record');
                const nextBtn = byId('btn-word-shadow-next');

                if (nextBtn) nextBtn.style.display = 'none';
                if (recordBtn) recordBtn.disabled = false;

                const trans = getWordTranslation(item);
                transElem.innerText = trans ? `${trans}` : "";
                transElem.style.display = 'block';

                if (activeChallengeType === 'timed') {
                    targetTextElem.innerText = item.text || "";
                    targetTextElem.style.visibility = "hidden";
                    if (playAudioBtn) playAudioBtn.style.display = 'none';
                } else if (activeChallengeType === 'entry' && !is0ALevel) {
                    targetTextElem.innerText = item.text || "";
                    targetTextElem.style.visibility = "hidden";
                    if (playAudioBtn) playAudioBtn.style.display = 'flex';
                } else {
                    targetTextElem.innerText = item.text || "";
                    targetTextElem.style.visibility = "visible";
                    if (playAudioBtn) playAudioBtn.style.display = 'flex';
                }

                renderWordShadowSubtext();
                byId('lbl-word-shadow-recognized-text').innerText = "-";
                byId('lbl-word-shadow-score').innerText = "判定結果：--";
                byId('lbl-word-shadow-score').style.color = "#58cc02";
                playWordAudio('auto');

            } else {
                byId('lbl-word-choice-progress').innerText = `${wordIndex + 1} / ${wordQuestions.length}`;
                const targetTextElem = byId('lbl-word-choice-text');
                const choiceSubElem = byId('lbl-word-choice-sub');
                const choicesContainer = byId('container-word-choices');
                const typeArea = byId('area-word-choice-type');
                const typeInput = byId('input-word-choice-typed');
                const typeSubmitBtn = byId('btn-submit-word-choice-typed');
                const nextBtn = byId('btn-word-choice-next');
                const audioPlayerBtn = byId('btn-word-choice-play');
                const isHard = (activeChallengeType === 'timed' || (activeChallengeType === 'entry' && !is0ALevel));

                if (nextBtn) nextBtn.style.display = 'none';
                if (audioPlayerBtn) {
                    audioPlayerBtn.style.visibility = 'visible';
                    audioPlayerBtn.style.pointerEvents = 'auto';
                }
                
                const wcPage = byId('step-quiz-word-choice');
                if (wcPage) wcPage.classList.toggle('wc-typed', activeChallengeType === 'timed');   // 挑戰模式用打字作答版面

                if (activeChallengeType === 'timed') {
                    if (choicesContainer) choicesContainer.style.display = 'none';
                    if (typeArea) typeArea.style.display = 'block';
                    if (typeInput) {
                        typeInput.value = "";
                        typeInput.disabled = false;
                        typeInput.onkeydown = (e) => {
                            if (e.key === 'Enter') {
                                e.preventDefault();
                                submitWordChoiceTypedAnswer();
                            }
                        };
                        setTimeout(() => typeInput.focus(), 80);
                    }
                    if (typeSubmitBtn) { typeSubmitBtn.disabled = false; typeSubmitBtn.style.display = 'flex'; }
                    byId('lbl-word-choice-instruction').innerText = "輸入答案後，按「檢查答案」";
                    byId('lbl-word-choice-score').innerText = "判定結果：--";
                } else {
                    if (choicesContainer) choicesContainer.style.display = 'flex';
                    if (typeArea) typeArea.style.display = 'none';
                    if (typeSubmitBtn) typeSubmitBtn.style.display = 'none';
                    byId('lbl-word-choice-instruction').innerText = "";
                    byId('lbl-word-choice-score').innerText = "判定結果：--";
                }

                choicesContainer.innerHTML = "";
                byId('lbl-word-choice-score').style.color = "#58cc02";

                let pool = [];
                let correctOpt = "";

                /* ===== 單字選擇選項生成核心修改：優先從 choice 抓取，沒有才抓其他欄位 ===== */
                if (is0ALevel) {
                    targetTextElem.innerText = "";
                    targetTextElem.style.visibility = "hidden";
                    choiceSubElem.innerText = "";
                    choiceSubElem.style.visibility = "hidden";

                    correctOpt = (item.text || '').trim();

                    // 1. 優先判斷並解析 choice 欄位
                    let parsedChoices = [];
                    const rawChoice = item.choice || item.choices || '';
                    if (rawChoice && typeof rawChoice === 'string') {
                        parsedChoices = rawChoice.split(/[\/,，]/).map(s => s.trim()).filter(Boolean);
                    } else if (Array.isArray(rawChoice)) {
                        parsedChoices = rawChoice.map(s => String(s).trim()).filter(Boolean);
                    }

                    if (parsedChoices.length > 0) {
                        let finalOpts = [...new Set(parsedChoices)];
                        if (!finalOpts.includes(correctOpt)) {
                            finalOpts.unshift(correctOpt);
                        }
                        pool = shuffleArray(finalOpts).slice(0, 4);
                    } else {
                        // 2. choice 沒有，再從同關卡其他單字的 kr_pron（若無則 text）中隨機抓 3 個干擾項
                        const unitSameWords = getIndexedItems('word', '0A', getItemField(item, 'unit_id'), getItemField(item, 'lesson'));
                        const wrongValues = unitSameWords.length >= 4
                            ? unitSameWords.map(v => (v.kr_pron || v.text || '').trim())
                            : ensureDataIndexes().wordChoiceValues.pron;
                        pool = shuffleArray([correctOpt, ...sampleUnique(wrongValues, 3, correctOpt)]);
                    }
                } else {
                    // 1A 之後的程度
                    const userLang = currentConfig.lang;
                    const correctMeaning = (userLang === 'en') ? (item.en || item.zh_tw || item.zh || '').trim() :
                                           (userLang === 'ja') ? (item.ja || item.jp || item.zh_tw || item.zh || '').trim() :
                                           (item.zh_tw || item.zh || '').trim();

                    correctOpt = correctMeaning;
                    targetTextElem.innerText = item.text || "";
                    targetTextElem.style.visibility = isHard ? "hidden" : "visible";

                    choiceSubElem.innerText = "";
                    choiceSubElem.style.visibility = "hidden";

                    // 1. 優先判斷並解析 choice 欄位
                    let parsedChoices = [];
                    const rawChoice = item.choice || item.choices || '';
                    if (rawChoice && typeof rawChoice === 'string') {
                        parsedChoices = rawChoice.split(/[\/,，]/).map(s => s.trim()).filter(Boolean);
                    } else if (Array.isArray(rawChoice)) {
                        parsedChoices = rawChoice.map(s => String(s).trim()).filter(Boolean);
                    }

                    if (parsedChoices.length > 0) {
                        let finalOpts = [...new Set(parsedChoices)];
                        if (!finalOpts.includes(correctMeaning)) {
                            finalOpts.unshift(correctMeaning);
                        }
                        pool = shuffleArray(finalOpts).slice(0, 4);
                    } else {
                        // 2. choice 沒有，再從 zh_tw（或當前對應語言）抓取干擾選項
                        const unitSameWords = getIndexedItems('word', currentConfig.level, getItemField(item, 'unit_id'), getItemField(item, 'lesson'));
                        const valueOf = v => (userLang === 'en') ? (v.en || v.zh_tw || v.zh || '').trim() :
                                      (userLang === 'ja') ? (v.ja || v.jp || v.zh_tw || v.zh || '').trim() :
                                      (v.zh_tw || v.zh || '').trim();
                        const wrongValues = unitSameWords.length >= 4
                            ? unitSameWords.map(valueOf)
                            : ensureDataIndexes().wordChoiceValues[userLang === 'en' ? 'en' : (userLang === 'ja' ? 'ja' : 'zh')];
                        pool = shuffleArray([correctMeaning, ...sampleUnique(wrongValues, 3, correctMeaning)]);
                    }
                }

                if (activeChallengeType !== 'timed') {
                    const fragment = document.createDocumentFragment();
                    pool.forEach(optVal => {
                        const btn = document.createElement('button');
                        btn.className = 'btn-vocab-choice';
                        btn.innerText = optVal;
                        btn.onclick = () => checkWordChoiceAnswer(optVal);
                        fragment.appendChild(btn);
                    });
                    choicesContainer.replaceChildren(fragment);
                }

                playWordAudio('auto');
            }
        }

        function submitWordChoiceTypedAnswer() {
            if (typeof keepTypingFocus === 'function') keepTypingFocus();
            if (isCurrentQuestionAnswered) return;
            const inputElem = byId('input-word-choice-typed');
            const val = inputElem ? inputElem.value.trim() : "";
            if (!val) {
                showCoinToast("請先輸入答案");
                if (inputElem) inputElem.focus();
                return;
            }
            if (inputElem) { inputElem.disabled = true; inputElem.blur(); }
            if (inputElem) { inputElem.disabled = false; if (typeof lockTypingAfterAnswer === 'function') lockTypingAfterAnswer(); if (typeof keepTypingFocus === 'function') keepTypingFocus(); }
            const typeSubmitBtn = byId('btn-submit-word-choice-typed');
            if (typeSubmitBtn) typeSubmitBtn.disabled = true;

            checkWordChoiceAnswer(val);
        }

        function checkWordChoiceAnswer(selectedText) {
            if (typeof ladderStopFluencyOnSubmit === 'function') ladderStopFluencyOnSubmit();
            if (isCurrentQuestionAnswered) return;
            const choiceBtns = document.querySelectorAll('.btn-vocab-choice');
            choiceBtns.forEach(btn => btn.disabled = true);

            const item = wordQuestions[wordIndex];
            const is0ALevel = (normalizeLevelStr(currentConfig.level) === '0A');
            const scoreBadge = byId('lbl-word-choice-score');
            const targetTextElem = byId('lbl-word-choice-text');
            const choiceSubElem = byId('lbl-word-choice-sub');
            const audioPlayerBtn = byId('btn-word-choice-play');
            if (audioPlayerBtn) { audioPlayerBtn.style.visibility = 'visible'; audioPlayerBtn.style.pointerEvents = 'auto'; }

            const cleanInput = cleanStringForCompare(selectedText);

            if (is0ALevel) {
                const correctKorean = (item.text || '').trim();
                const cleanCorrect = cleanStringForCompare(correctKorean);

                if (cleanInput === cleanCorrect) {
                    scoreBadge.innerText = getRandomPassPraise();
                    scoreBadge.style.color = "#58cc02";
                    targetTextElem.innerText = correctKorean;
                    targetTextElem.style.visibility = "visible";

                    const nativeTrans = getWordTranslation(item);
                    choiceSubElem.innerText = nativeTrans ? `${nativeTrans}` : "";
                    choiceSubElem.style.visibility = nativeTrans ? "visible" : "hidden";

                    playWordAudio();
                    markQuestionAnswered(wordIndex);
                } else {
                    scoreBadge.innerHTML = getRandomFailNotice();   // 回饋框只留鼓勵字樣，不顯示答案
                    scoreBadge.style.color = "#ff4b4b";
                    targetTextElem.innerText = correctKorean;   // 答案顯示在題目框（與答對時一樣）
                    targetTextElem.style.visibility = "visible";
                    const nativeTransW = getWordTranslation(item);
                    choiceSubElem.innerText = nativeTransW ? `${nativeTransW}` : "";
                    choiceSubElem.style.visibility = nativeTransW ? "visible" : "hidden";
                    choiceBtns.forEach(btn => {
                        if (btn.innerText.trim() === String(selectedText).trim()) {
                            btn.style.border = '3px solid #ff4b4b';
                            btn.style.backgroundColor = '#fee2e2';
                            btn.style.color = '#b91c1c';
                        }
                    });

                    playWordAudio();
                    isCurrentQuestionAnswered = true;
                    if (wordIndex < totalChallengeQuestions - 1) {
                        const nextBtn = byId('btn-word-choice-next');
                        if (nextBtn) nextBtn.style.display = 'inline-block';
                    } else {
                        byId('btn-finish-word-choice').style.display = 'block';
                    }
                }
            } else {
                const userLang = currentConfig.lang;
                const correctMeaning = (userLang === 'en') ? (item.en || item.zh_tw || item.zh || '').trim() :
                                       (userLang === 'ja') ? (item.ja || item.jp || item.zh_tw || item.zh || '').trim() :
                                       (item.zh_tw || item.zh || '').trim();

                const cleanMeaning = cleanStringForCompare(correctMeaning);
                const cleanWordText = cleanStringForCompare(item.text);

                const isCorrect = (cleanInput === cleanMeaning) || (activeChallengeType === 'timed' && cleanInput === cleanWordText);

                if (isCorrect) {
                    scoreBadge.innerText = getRandomPassPraise();
                    scoreBadge.style.color = "#58cc02";
                    targetTextElem.innerText = item.text || "";
                    targetTextElem.style.visibility = "visible";

                    choiceSubElem.innerText = correctMeaning ? `${correctMeaning}` : "";
                    choiceSubElem.style.visibility = correctMeaning ? "visible" : "hidden";

                    playWordAudio();
                    markQuestionAnswered(wordIndex);
                } else {
                    scoreBadge.innerHTML = getRandomFailNotice();   // 回饋框只留鼓勵字樣，不顯示答案
                    scoreBadge.style.color = "#ff4b4b";
                    targetTextElem.innerText = item.text || "";   // 答案顯示在題目框（與答對時一樣）
                    targetTextElem.style.visibility = "visible";
                    choiceSubElem.innerText = correctMeaning ? `${correctMeaning}` : "";
                    choiceSubElem.style.visibility = correctMeaning ? "visible" : "hidden";
                    choiceBtns.forEach(btn => {
                        if (btn.innerText.trim() === String(selectedText).trim()) {
                            btn.style.border = '3px solid #ff4b4b';
                            btn.style.backgroundColor = '#fee2e2';
                            btn.style.color = '#b91c1c';
                        }
                    });

                    playWordAudio();
                    isCurrentQuestionAnswered = true;
                    if (wordIndex < totalChallengeQuestions - 1) {
                        const nextBtn = byId('btn-word-choice-next');
                        if (nextBtn) nextBtn.style.display = 'inline-block';
                    } else {
                        byId('btn-finish-word-choice').style.display = 'block';
                    }
                }
            }
        }

        function nextWordQuestion() { 
            if (typeof prepareTypingBoxForNext === 'function') prepareTypingBoxForNext();
            else if (typeof keepTypingFocus === 'function') keepTypingFocus();
            if (typeof isSettlementOpen === 'function' && isSettlementOpen()) return;
            if (ladderSession.active) return ladderAdvance();
            if (typeof lockNextButtonsForAdvance === 'function' && !lockNextButtonsForAdvance()) return;
            const go = () => {
                if (typeof unlockNextButtonsAfterAdvance === 'function') unlockNextButtonsAfterAdvance();
                if (typeof isSettlementOpen === 'function' && isSettlementOpen()) return;
                if (wordIndex < wordQuestions.length - 1) { 
                    wordIndex++; 
                    displayWordQuestion();
                    if (typeof clearTypingInputKeepFocus === 'function') clearTypingInputKeepFocus();
                }
            };
            if (typeof waitForAnswerSfx === 'function') waitForAnswerSfx(1500).then(go);
            else go();
        }
