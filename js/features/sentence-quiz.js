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
                playAudio('auto');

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
                if (blocksInstrTitle) {   // 題目框不顯示「完成句子」等引導字樣，答題後才顯示正確句子
                    blocksInstrTitle.classList.remove('is-answer');
                    blocksInstrTitle.innerText = "";
                    blocksInstrTitle.style.display = 'none';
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
                blockChipMarks = null;
                renderBlocks();
                switchBlockInputMode(blockInputMode);
                
                playBlockAudio('auto');
            }
        }

        // 字塊拖移：跟著手指/滑鼠動，放手依位置決定進答題框或回選擇區原位
        function attachBlockPointerDrag(btn, optIdx, fromAnswer, orderIdx) {
            btn.addEventListener('pointerdown', (e) => {
                if (isCurrentQuestionAnswered) return;
                const startX = e.clientX, startY = e.clientY;
                let ghost = null;
                const move = (ev) => {
                    if (!ghost && Math.hypot(ev.clientX - startX, ev.clientY - startY) < 6) return;
                    if (!ghost) {
                        ghost = btn.cloneNode(true);
                        ghost.className = 'block-chip block-drag-ghost';
                        document.body.appendChild(ghost);
                        btn.dataset.wasDragged = 'true';
                    }
                    ghost.style.left = ev.clientX + 'px';
                    ghost.style.top = ev.clientY + 'px';
                    ev.preventDefault();
                };
                const up = (ev) => {
                    document.removeEventListener('pointermove', move);
                    document.removeEventListener('pointerup', up);
                    document.removeEventListener('pointercancel', up);
                    if (!ghost) return;
                    ghost.remove();
                    const el = document.elementFromPoint(ev.clientX, ev.clientY);
                    const za = byId('zone-answer'), zo = byId('zone-options');
                    const boundaryY = (za && zo) ? (za.getBoundingClientRect().bottom + zo.getBoundingClientRect().top) / 2 : null;
                    const toAnswer = boundaryY !== null ? ev.clientY <= boundaryY : (el && el.closest('#zone-answer'));
                    const q = questions[currentIndex];
                    const syncTyped = () => { const t = byId('input-block-typed'); if (t && q) t.value = selectedBlockIndices.map(i => q.options[i]).join(''); };
                    if (toAnswer) {
                        const targetChip = el.closest('#zone-answer .block-chip');
                        const targetIdx = targetChip && targetChip.dataset.orderIndex !== undefined ? parseInt(targetChip.dataset.orderIndex, 10) : null;
                        if (!fromAnswer) {
                            if (targetIdx !== null) selectedBlockIndices.splice(targetIdx, 0, optIdx);
                            else selectedBlockIndices.push(optIdx);
                        } else if (targetIdx !== null && targetIdx !== orderIdx) {
                            const moved = selectedBlockIndices.splice(orderIdx, 1)[0];
                            selectedBlockIndices.splice(targetIdx, 0, moved);
                        }
                        renderBlocks(); syncTyped();
                    } else if (!toAnswer && fromAnswer) {
                        selectedBlockIndices.splice(orderIdx, 1);   // 回選擇區原來的位置
                        renderBlocks(); syncTyped();
                    }
                    setTimeout(() => { btn.dataset.wasDragged = 'false'; }, 100);
                };
                document.addEventListener('pointermove', move, { passive: false });
                document.addEventListener('pointerup', up);
                document.addEventListener('pointercancel', up);
            });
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
                if (selectedBlockIndices.includes(optIdx)) {   // 字塊移到答題區，原位置留空白虛線框
                    const ph = document.createElement('div');
                    ph.className = 'block-chip block-chip-placeholder';
                    ph.innerText = optText;
                    ph.setAttribute('aria-hidden', 'true');
                    optionsFragment.appendChild(ph);
                    return;
                }
                const btn = document.createElement('div');
                btn.className = 'block-chip draggable-chip' + (isCurrentQuestionAnswered ? ' locked-chip' : '');
                btn.innerText = optText;
                btn.setAttribute('draggable', 'false');
                attachBlockPointerDrag(btn, optIdx, false, null);
                const syncTyped = () => { const t = byId('input-block-typed'); if (t) t.value = selectedBlockIndices.map(i => q.options[i]).join(''); };
                btn.onclick = () => {
                    if (isCurrentQuestionAnswered || btn.dataset.wasDragged === 'true') { btn.dataset.wasDragged = 'false'; return; }
                    selectedBlockIndices.push(optIdx);
                    renderBlocks(); syncTyped();
                };
                btn.ondragstart = (e) => { if (isCurrentQuestionAnswered) return; draggedBlockOrderIndex = null; btn.dataset.poolIndex = optIdx; e.dataTransfer.setData('text/plain', 'pool:' + optIdx); e.dataTransfer.effectAllowed = 'move'; btn.dataset.wasDragged = 'true'; };
                btn.ondragend = () => setTimeout(() => { btn.dataset.wasDragged = 'false'; }, 100);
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
                btn.className = 'block-chip draggable-chip' + (isCurrentQuestionAnswered ? ' locked-chip' : '')
                    + (isCurrentQuestionAnswered && blockChipMarks ? (blockChipMarks[orderIdx] ? ' chip-correct' : ' chip-wrong') : '');
                btn.innerText = q.options[optIdx];
                btn.setAttribute('draggable', 'false');
                btn.dataset.orderIndex = orderIdx;
                attachBlockPointerDrag(btn, optIdx, true, orderIdx);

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

                answerFragment.appendChild(btn);
            });
            if (zoneOptions) zoneOptions.replaceChildren(optionsFragment);
            if (zoneAnswer) zoneAnswer.replaceChildren(answerFragment);
        }

        function checkBlockAnswer() {
            if (typeof keepTypingFocus === 'function') keepTypingFocus();
            if (isCurrentQuestionAnswered) return;
            const q = questions[currentIndex];
            if (!q) return;

            const checkBlockBtn = byId('btn-check-block');
            if (checkBlockBtn) checkBlockBtn.disabled = true;

            const typedInput = byId('input-block-typed');
            if (typedInput) typedInput.disabled = true;
            if (typedInput && typeof blockInputMode !== 'undefined' && blockInputMode === 'type') {
                typedInput.disabled = false;
                if (typeof lockTypingAfterAnswer === 'function') lockTypingAfterAnswer();
                if (typeof keepTypingFocus === 'function') keepTypingFocus();
            }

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
            // 標記每個字塊對錯：依正確句子順序逐位比對，錯的字塊變紅（同單字選擇錯題）
            blockChipMarks = computeBlockChipMarks(q);
            renderBlocks();
        }

        function computeBlockChipMarks(q) {
            const clean = (t) => String(t || '').replace(/[\s.,!?~。？！、]/g, '');
            const full = clean(q.fullText);
            const expected = [];
            let pos = 0;
            const pool = (q.options || []).map(clean).filter(Boolean).sort((a, b) => b.length - a.length);
            while (pos < full.length) {
                const hit = pool.find(t => full.startsWith(t, pos));
                if (!hit) break;
                expected.push(hit); pos += hit.length;
            }
            return selectedBlockIndices.map((oi, i) => clean(q.options[oi]) === expected[i]);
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
            if (typeof prepareTypingBoxForNext === 'function') prepareTypingBoxForNext();
            else if (typeof keepTypingFocus === 'function') keepTypingFocus();
            if (typeof isSettlementOpen === 'function' && isSettlementOpen()) return;
            if (ladderSession.active) return ladderAdvance();
            if (typeof lockNextButtonsForAdvance === 'function' && !lockNextButtonsForAdvance()) return;
            const go = () => {
                if (typeof unlockNextButtonsAfterAdvance === 'function') unlockNextButtonsAfterAdvance();
                if (typeof isSettlementOpen === 'function' && isSettlementOpen()) return;
                if (currentIndex < questions.length - 1) { 
                    currentIndex++; 
                    displayQuestion();
                    if (typeof clearTypingInputKeepFocus === 'function') clearTypingInputKeepFocus();
                }
            };
            if (typeof waitForAnswerSfx === 'function') waitForAnswerSfx(1500).then(go);
            else go();
        }
