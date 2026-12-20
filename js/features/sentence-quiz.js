/*
 * sentence-quiz.js — 句子跟讀與字塊重組（延遲載入）
 * 入口：startMainQuiz。語音評分在 services/speech-recognition.js。
 */

        function startMainQuiz() {
            stopSpeechRecognition();
            stopChallengeTimer();
            resetSpeechEvalButtons();
            const targetLevelNormalized = normalizeLevelStr(currentConfig.level);
            const is0ALevel = (targetLevelNormalized === '0A');
            const tag = getModeTagText();

            if (currentConfig.mode === 'shadow') {
                const titleElem = byId('lbl-shadow-mode-title');
                if (titleElem) titleElem.innerText = `句子跟讀 ${tag}`;
                goToStep('step-quiz-shadow');

                isSentenceKeywordMode = (activeChallengeType === 'entry' && !is0ALevel);
                isSentenceChallengeMode = (activeChallengeType === 'timed');

                const rawList = getIndexedItems('shadow', targetLevelNormalized, currentConfig.unit_id, currentConfig.lesson).map((i, idx) => {
                    let trans = '';
                    if (Array.isArray(i)) {
                        const langMap = { 'zh': 5, 'en': 6, 'ja': 7 };
                        trans = i[langMap[currentConfig.lang] || 5] || '';
                    } else {
                        trans = (currentConfig.lang === 'en') ? (i.en || i.zh_tw || '') :
                                (currentConfig.lang === 'ja') ? (i.ja || i.kr || i.zh_tw || '') : (i.zh_tw || i.zh || '');
                    }
                    return {
                        id: getItemField(i, 'id') || idx + 1,
                        text: Array.isArray(i) ? i[4] : (i.text || ''),
                        zh_tw: Array.isArray(i) ? i[5] : (i.zh_tw || i.zh || ''),
                        translation: trans,
                        audioUrl: Array.isArray(i) ? i[8] : (i.audiourl || i.audio_url || ''),
                        hint: Array.isArray(i) ? i[9] : (i.hint || '')
                    };
                });

                questions = shuffleArray(rawList);
                totalChallengeQuestions = questions.length;
                pointsPerQuestion = totalChallengeQuestions > 0 ? (100 / totalChallengeQuestions) : 10;
                if (activeChallengeType === 'timed') startChallengeTimer('shadow');

            } else {
                const blocksTitleElem = byId('lbl-blocks-mode-title');
                if (blocksTitleElem) {
                    blocksTitleElem.innerText = `字塊重組 ${tag}`;
                }
                goToStep('step-quiz-blocks');

                const rawList = getIndexedItems('blocks', targetLevelNormalized, currentConfig.unit_id, currentConfig.lesson).map((i, idx) => {
                    let trans = '';
                    if (Array.isArray(i)) {
                        const bLangMap = { 'zh': 6, 'en': 7, 'ja': 8 };
                        trans = i[bLangMap[currentConfig.lang] || 6] || '';
                    } else {
                        trans = (currentConfig.lang === 'en') ? (i.en || i.zh_tw || '') :
                                (currentConfig.lang === 'ja') ? (i.ja || i.kr || i.zh_tw || '') : (i.zh_tw || i.zh || '');
                    }
                    const optRaw = Array.isArray(i) ? i[5] : (i.optionsjson || i.options || '');
                    const opts = typeof optRaw === 'string' ? optRaw.split(',').map(s => s.trim()).filter(Boolean) : (Array.isArray(optRaw) ? optRaw : []);

                    return {
                        id: getItemField(i, 'id') || idx + 1,
                        fullText: Array.isArray(i) ? i[4] : (i.fulltext || i.text || ''),
                        voice: Array.isArray(i) ? (i[10] || '') : (i.voice || ''),
                        options: shuffleArray(opts),
                        translation: trans,
                        audioUrl: Array.isArray(i) ? i[9] : (i.audiourl || i.audio_url || '')
                    };
                });

                questions = shuffleArray(rawList);
                totalChallengeQuestions = questions.length;
                pointsPerQuestion = totalChallengeQuestions > 0 ? (100 / totalChallengeQuestions) : 10;
                if (activeChallengeType === 'timed') startChallengeTimer('blocks');
            }

            if (ladderSession.active) { ladderBegin(); return; }   // 階梯式：由引擎接手出題
            currentIndex = 0;
            if (questions.length > 0) displayQuestion(); else alert("該關卡尚無練習題目！");
        }

        function toggleBlockInputMode() {
            if (activeChallengeType === 'timed') return;
            const newMode = (blockInputMode === 'click') ? 'type' : 'click';
            switchBlockInputMode(newMode);
        }

        function switchBlockInputMode(mode) {
            blockInputMode = mode;
            const toggleIcon = byId('icon-block-mode');
            const areaClick = byId('area-block-click-mode');
            const areaType = byId('area-block-type-mode');
            const typedInput = byId('input-block-typed');
            const zoneTypeHint = byId('zone-options-type-hint');

            selectedBlockIndices = [];
            renderBlocks();
            if (typedInput) {
                typedInput.value = "";
            }

            if (mode === 'click') {
                if (toggleIcon) toggleIcon.className = "fa-solid fa-keyboard";
                if (areaClick) areaClick.style.display = 'block';
                if (areaType) areaType.style.display = 'none';
            } else {
                if (toggleIcon) toggleIcon.className = "fa-solid fa-cubes";
                if (areaClick) areaClick.style.display = 'none';
                if (areaType) areaType.style.display = 'block';
                
                if (zoneTypeHint) zoneTypeHint.style.display = 'none';

                if (typedInput) {
                    setTimeout(() => typedInput.focus(), 80);
                }
            }
        }
function displayQuestion() {
            onActiveQuestionChanged();
            stopSpeechRecognition();
            resetSpeechEvalButtons();
            restoreRecordingControls();
            isCurrentQuestionAnswered = false;
            if (!questions.length) return;
            const q = questions[currentIndex];
            const is0ALevel = (normalizeLevelStr(currentConfig.level) === '0A');

            const nextBtnShadow = byId('btn-next');
            const nextBtnBlock = byId('btn-block-next');
            if (nextBtnShadow) nextBtnShadow.style.display = 'none';
            if (nextBtnBlock) nextBtnBlock.style.display = 'none';

            if (currentConfig.mode === 'shadow') {
                const progElem = byId('lbl-shadow-progress');
                if (progElem) progElem.innerText = `${currentIndex + 1} / ${questions.length}`;

                const targetTextElem = byId('lbl-target-text');
                const transElem = byId('lbl-translation');
                const hintElem = byId('lbl-hint');
                const playAudioBtn = byId('btn-play-audio');
                const recordBtn = byId('btn-start-record');
                const revealAnswerBtn = byId('btn-reveal-shadow-answer');

                if (recordBtn) recordBtn.disabled = false;
                if (revealAnswerBtn) revealAnswerBtn.style.display = 'none';

                if (isSentenceChallengeMode) {
                    targetTextElem.innerText = q.text || "題目";
                    targetTextElem.style.visibility = "hidden";
                    transElem.innerText = "";
                    transElem.style.display = 'block';
                    if (playAudioBtn) playAudioBtn.style.display = "none";
                    // 第三階段隱藏關鍵字；標準路線點題目卡右邊燈泡才顯示（answer-layout refreshPeekCards）
                    hintElem.innerText = q.hint ? `提示：${q.hint.trim()}` : '';
                    hintElem.style.display = "none";
                } else if (isSentenceKeywordMode) {
                    targetTextElem.innerText = q.text || "題目";
                    targetTextElem.style.visibility = "hidden";
                    transElem.innerText = q.translation || "";   // 中文答案：按放大鏡才顯示
                    transElem.style.display = 'block';
                    if (playAudioBtn) playAudioBtn.style.display = "inline-flex";
                    hintElem.innerText = q.hint ? `提示：${q.hint.trim()}` : '';
                    hintElem.style.display = q.hint ? "inline-block" : "none";
                } else {
                    targetTextElem.innerText = q.text || "";
                    targetTextElem.style.visibility = "visible";
                    transElem.innerText = q.translation || "";
                    transElem.style.display = 'block';
                    if (playAudioBtn) playAudioBtn.style.display = "inline-flex";
                    hintElem.style.display = "none";
                }

                byId('lbl-recognized-text').innerText = "-";
                byId('lbl-score').innerText = "判定結果：--";
                byId('lbl-score').style.color = "#58cc02";
                setTimeout(() => playAudio('auto'), 250);

            } else {
                const progElem = byId('lbl-blocks-progress');
                if (progElem) progElem.innerText = `${currentIndex + 1} / ${questions.length}`;

                const transElem = byId('lbl-block-translation');
                const playAudioBtn = byId('btn-play-block-audio');
                const checkBlockBtn = byId('btn-check-block');
                const modeToggleBtn = byId('btn-block-mode-toggle');

                if (checkBlockBtn) checkBlockBtn.disabled = false;

                const typedInput = byId('input-block-typed');
                if (typedInput) {
                    typedInput.value = "";
                    typedInput.disabled = false;
                    typedInput.onkeydown = (e) => {
                        if (e.key === 'Enter') {
                            e.preventDefault();
                            checkBlockAnswer();
                        }
                    };
                }

                const blocksInstrTitle = byId('lbl-blocks-instruction-title');
                if (blocksInstrTitle) {
                    blocksInstrTitle.classList.remove('is-answer');
                    if (is0ALevel) {
                        if (activeChallengeType === 'entry') {
                            blocksInstrTitle.innerText = "請將聽到的字母依序找出來";
                            blocksInstrTitle.style.display = 'inline-block';
                        } else if (activeChallengeType === 'timed') {
                            blocksInstrTitle.innerText = "完成單字";
                            blocksInstrTitle.style.display = 'inline-block';
                        } else {
                            blocksInstrTitle.style.display = 'none';
                        }
                    } else {
                        if (activeChallengeType === 'practice' || activeChallengeType === 'entry') {
                            blocksInstrTitle.innerText = "";
                            blocksInstrTitle.style.display = 'none';
                        } else if (activeChallengeType === 'timed') {
                            blocksInstrTitle.innerText = "完成句子";
                            blocksInstrTitle.style.display = 'inline-block';
                        } else {
                            blocksInstrTitle.style.display = 'none';
                        }
                    }
                }

                if (activeChallengeType === 'practice' || activeChallengeType === 'entry') {
                    transElem.innerText = q.translation || "";   // 中文答案：按放大鏡才顯示
                } else {
                    transElem.innerText = "";
                }
                if (playAudioBtn) playAudioBtn.style.display = 'inline-flex';

                byId('lbl-block-score').innerText = "判定結果：--";
                byId('lbl-block-score').style.color = "#58cc02";

                if (activeChallengeType === 'timed') {
                    blockInputMode = 'type';
                    if (modeToggleBtn) modeToggleBtn.style.display = 'none';
                } else {
                    if (modeToggleBtn) modeToggleBtn.style.display = 'inline-flex';
                }

                const blkStage = byId('blk-stage');
                if (blkStage) blkStage.classList.toggle('compact', activeChallengeType === 'timed');   // 挑戰模式只用鍵盤輸入，不需要字塊池

                selectedBlockIndices = [];
                renderBlocks();
                switchBlockInputMode(blockInputMode);
                
                playBlockAudio('auto');
            }
        }

        function renderBlocks() {
            const q = questions[currentIndex];
            const zoneOptions = byId('zone-options');
            const zoneAnswer = byId('zone-answer');
            const zoneTypeHint = byId('zone-options-type-hint');
            
            if (zoneOptions) zoneOptions.innerHTML = "";
            if (zoneAnswer) zoneAnswer.innerHTML = "";
            if (zoneTypeHint) {
                zoneTypeHint.innerHTML = "";
                zoneTypeHint.style.display = 'none';
            }

            if (!q || !q.options) return;

            const optionsFragment = document.createDocumentFragment();
            const answerFragment = document.createDocumentFragment();
            q.options.forEach((optText, optIdx) => {
                if (selectedBlockIndices.includes(optIdx)) return;   // 已選字塊移到答題框，不留在原位變暗
                const btn = document.createElement('div');
                btn.className = 'block-chip draggable-chip' + (isCurrentQuestionAnswered ? ' locked-chip' : '');
                btn.innerText = optText;
                btn.setAttribute('draggable', isCurrentQuestionAnswered ? 'false' : 'true');
                const syncTyped = () => { const t = byId('input-block-typed'); if (t) t.value = selectedBlockIndices.map(i => q.options[i]).join(''); };
                btn.onclick = () => {
                    if (isCurrentQuestionAnswered || btn.dataset.wasDragged === 'true') { btn.dataset.wasDragged = 'false'; return; }
                    selectedBlockIndices.push(optIdx);
                    renderBlocks(); syncTyped();
                };
                btn.ondragstart = (e) => { if (isCurrentQuestionAnswered) return; draggedBlockOrderIndex = null; btn.dataset.poolIndex = optIdx; e.dataTransfer.setData('text/plain', 'pool:' + optIdx); e.dataTransfer.effectAllowed = 'move'; btn.dataset.wasDragged = 'true'; };
                btn.ondragend = () => setTimeout(() => { btn.dataset.wasDragged = 'false'; }, 100);
                btn.ontouchstart = () => { if (!isCurrentQuestionAnswered) btn.dataset.touchMoved = 'false'; };
                btn.ontouchmove = () => { btn.dataset.touchMoved = 'true'; };
                btn.ontouchend = (e) => {
                    if (isCurrentQuestionAnswered || btn.dataset.touchMoved !== 'true') return;
                    const t = e.changedTouches[0];
                    const el = document.elementFromPoint(t.clientX, t.clientY);
                    if (el && el.closest('#zone-answer')) { selectedBlockIndices.push(optIdx); renderBlocks(); syncTyped(); }
                };
                optionsFragment.appendChild(btn);
            });
            // 答題框/字塊池拖放目標（自由拖移：池→答題框、答題框→池）
            const syncTypedAll = () => { const t = byId('input-block-typed'); if (t) t.value = selectedBlockIndices.map(i => q.options[i]).join(''); };
            if (zoneAnswer) {
                zoneAnswer.ondragover = (e) => e.preventDefault();
                zoneAnswer.ondrop = (e) => {
                    e.preventDefault();
                    const data = e.dataTransfer.getData('text/plain') || '';
                    if (data.startsWith('pool:')) { const oi = parseInt(data.slice(5), 10); if (!selectedBlockIndices.includes(oi)) selectedBlockIndices.push(oi); renderBlocks(); syncTypedAll(); }
                };
            }
            if (zoneOptions) {
                zoneOptions.ondragover = (e) => e.preventDefault();
                zoneOptions.ondrop = (e) => {
                    e.preventDefault();
                    if (draggedBlockOrderIndex !== null && draggedBlockOrderIndex !== undefined) {
                        selectedBlockIndices.splice(draggedBlockOrderIndex, 1);
                        draggedBlockOrderIndex = null;
                        renderBlocks(); syncTypedAll();
                    }
                };
            }

            selectedBlockIndices.forEach((optIdx, orderIdx) => {
                const btn = document.createElement('div');
                btn.className = 'block-chip draggable-chip' + (isCurrentQuestionAnswered ? ' locked-chip' : '');
                btn.innerText = q.options[optIdx];
                btn.setAttribute('draggable', isCurrentQuestionAnswered ? 'false' : 'true');
                btn.dataset.orderIndex = orderIdx;

                btn.onclick = (e) => {
                    if (isCurrentQuestionAnswered || btn.dataset.wasDragged === 'true') {
                        btn.dataset.wasDragged = 'false';
                        return;
                    }
                    selectedBlockIndices.splice(orderIdx, 1);
                    renderBlocks();
                    
                    const typedInput = byId('input-block-typed');
                    if (typedInput) {
                        typedInput.value = selectedBlockIndices.map(i => q.options[i]).join('');
                    }
                };

                btn.ondragstart = (e) => {
                    if (isCurrentQuestionAnswered) return;
                    draggedBlockOrderIndex = orderIdx;
                    btn.classList.add('dragging');
                    e.dataTransfer.effectAllowed = 'move';
                    btn.dataset.wasDragged = 'true';
                };

                btn.ondragover = (e) => {
                    e.preventDefault();
                    e.dataTransfer.dropEffect = 'move';
                    btn.classList.add('drag-over');
                };

                btn.ondragleave = () => {
                    btn.classList.remove('drag-over');
                };

                btn.ondrop = (e) => {
                    e.preventDefault();
                    btn.classList.remove('drag-over');
                    if (draggedBlockOrderIndex === null || draggedBlockOrderIndex === orderIdx) return;
                    
                    const movedItem = selectedBlockIndices.splice(draggedBlockOrderIndex, 1)[0];
                    selectedBlockIndices.splice(orderIdx, 0, movedItem);
                    draggedBlockOrderIndex = null;
                    renderBlocks();

                    const typedInput = byId('input-block-typed');
                    if (typedInput) {
                        typedInput.value = selectedBlockIndices.map(i => q.options[i]).join('');
                    }
                };

                btn.ondragend = () => {
                    btn.classList.remove('dragging');
                    if (btn.__dragOverTarget) setClass(btn.__dragOverTarget, 'drag-over', false);
                    btn.__dragOverTarget = null;
                    setTimeout(() => { btn.dataset.wasDragged = 'false'; }, 100);
                };

                btn.ontouchstart = (e) => {
                    if (isCurrentQuestionAnswered) return;
                    draggedBlockOrderIndex = orderIdx;
                    btn.dataset.touchMoved = 'false';
                };

                btn.ontouchmove = (e) => {
                    if (isCurrentQuestionAnswered || draggedBlockOrderIndex === null) return;
                    btn.dataset.touchMoved = 'true';
                    const touch = e.touches[0];
                    const clientX = touch.clientX;
                    const clientY = touch.clientY;
                    scheduleFrame(btn, () => {
                        const targetElem = document.elementFromPoint(clientX, clientY);
                        const dropTarget = targetElem ? targetElem.closest('#zone-answer .block-chip') : null;
                        if (btn.__dragOverTarget === dropTarget) return;
                        if (btn.__dragOverTarget) setClass(btn.__dragOverTarget, 'drag-over', false);
                        btn.__dragOverTarget = dropTarget;
                        if (dropTarget) setClass(dropTarget, 'drag-over', true);
                    });
                };

                btn.ontouchend = (e) => {
                    if (isCurrentQuestionAnswered || draggedBlockOrderIndex === null) return;
                    if (btn.__dragOverTarget) setClass(btn.__dragOverTarget, 'drag-over', false);
                    btn.__dragOverTarget = null;

                    if (btn.dataset.touchMoved === 'true') {
                        const touch = e.changedTouches[0];
                        const targetElem = document.elementFromPoint(touch.clientX, touch.clientY);
                        if (targetElem) {
                            const dropTarget = targetElem.closest('#zone-answer .block-chip');
                            if (dropTarget && dropTarget.dataset.orderIndex !== undefined) {
                                const targetIdx = parseInt(dropTarget.dataset.orderIndex, 10);
                                if (targetIdx !== draggedBlockOrderIndex) {
                                    const movedItem = selectedBlockIndices.splice(draggedBlockOrderIndex, 1)[0];
                                    selectedBlockIndices.splice(targetIdx, 0, movedItem);
                                    renderBlocks();

                                    const typedInput = byId('input-block-typed');
                                    if (typedInput) {
                                        typedInput.value = selectedBlockIndices.map(i => q.options[i]).join('');
                                    }
                                }
                            }
                        }
                    }
                    draggedBlockOrderIndex = null;
                };

                answerFragment.appendChild(btn);
            });
            if (zoneOptions) zoneOptions.replaceChildren(optionsFragment);
            if (zoneAnswer) zoneAnswer.replaceChildren(answerFragment);
        }

        function checkBlockAnswer() {
            if (isCurrentQuestionAnswered) return;
            const q = questions[currentIndex];
            if (!q) return;

            const checkBlockBtn = byId('btn-check-block');
            if (checkBlockBtn) checkBlockBtn.disabled = true;

            const typedInput = byId('input-block-typed');
            if (typedInput) typedInput.disabled = true;

            const typedVal = typedInput ? typedInput.value.trim() : "";
            let userSentence = "";
            if (blockInputMode === 'type' && typedVal) {
                userSentence = typedVal;
            } else {
                userSentence = selectedBlockIndices.map(i => q.options[i]).join('');
                if (!userSentence && typedVal) userSentence = typedVal;
            }

            if (!userSentence) {
                alert("請點選字塊或於輸入框內鍵入句子！");
                if (checkBlockBtn) checkBlockBtn.disabled = false;
                if (typedInput) typedInput.disabled = false;
                return;
            }

            if (ladderSession.active && ladderSession.current && ladderSession.current.stage === 3 && typeof ladderStopFluency === 'function') ladderStopFluency(false);   // 第三階段送出後停止倒數
            const scoreBadge = byId('lbl-block-score');

            const transElem = byId('lbl-block-translation');
            if (transElem) {
                transElem.innerText = q.translation || "";
            }

            // 作答後題目卡顯示正確的韓文句子（全階段一致，答案不進回饋框）
            if (true) {
                const instrElem = byId('lbl-blocks-instruction-title');
                if (instrElem && q.fullText) {
                    instrElem.innerText = q.fullText;
                    instrElem.classList.add('is-answer');
                    instrElem.style.display = 'inline-block';
                }
            }

            const playAudioBtn = byId('btn-play-block-audio');
            if (playAudioBtn) playAudioBtn.style.display = 'inline-flex';
            playBlockAudio();

            const cleanUser = cleanStringForCompare(userSentence);
            const cleanFull = cleanStringForCompare(q.fullText);
            const cleanVoice = q.voice ? cleanStringForCompare(q.voice) : "";

            const typedSimilarity = (typeof computeSpeechDiffAndScore === 'function')
                ? computeSpeechDiffAndScore(q.fullText, userSentence).similarity : 0;
            const isMatchFull = (cleanUser === cleanFull) ||
                (blockInputMode === 'type' && typedSimilarity >= 0.85);
            const isMatchVoice = Boolean(cleanVoice && (cleanUser === cleanVoice));

            if (isMatchFull || isMatchVoice) {
                scoreBadge.innerText = getRandomPassPraise();
                scoreBadge.style.color = "#58cc02";
                markQuestionAnswered(currentIndex);
            } else {
                scoreBadge.innerHTML = getRandomFailNotice();   // 回饋框只留鼓勵字樣，不顯示答案
                scoreBadge.style.color = "#ff4b4b";

                isCurrentQuestionAnswered = true;
                if (currentIndex < totalChallengeQuestions - 1) {
                    const nextBtn = byId('btn-block-next');
                    if (nextBtn) nextBtn.style.display = 'inline-block';
                } else {
                    byId('btn-finish-blocks').style.display = 'block';
                }
            }
            renderBlocks();
        }

        function playBlockAudio(kind) {
            if (ladderSession.active && !ladderAuthorizeAudio(kind)) return;
            const q = questions[currentIndex];
            if (!q) return;
            const textToSpeak = (q.voice && q.voice.trim()) ? q.voice : q.fullText;
            playAudioOrTTS(q.audioUrl, textToSpeak, (normalizeLevelStr(currentConfig.level) === '0A') ? 1.0 : 0.85);
        }

        function playAudio(kind) {
            if (ladderSession.active && !ladderAuthorizeAudio(kind)) return;
            const q = questions[currentIndex];
            if (q) playAudioOrTTS(q.audioUrl, q.text, 0.85);
        }

        function nextQuestion() { 
            if (ladderSession.active) return ladderAdvance();
            if (currentIndex < questions.length - 1) { 
                currentIndex++; 
                displayQuestion(); 
            } 
        }
