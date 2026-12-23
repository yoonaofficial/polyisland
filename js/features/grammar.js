/*
 * grammar.js — 語法教室、打字機對話與語法測驗（延遲載入）
 * 入口：startGrammarChallenge。完成後的獎勵結算在 app/challenge-flow.js。
 */

        function startGrammarChallenge(grammarGroup) {
            stopSpeechRecognition();
            stopChallengeTimer();
            revokeUserAudioUrl();
            currentGrammarItem = grammarGroup;
            currentDialogIndex = 0;
            grammarQuizIndex = 0;
            isGrammarQuizSubmitted = false;
            grammarInputMode = 'click';
            
            byId('lbl-grammar-info').innerText = `關卡任務 | Level ${currentConfig.level} - Unit ${currentConfig.unit_id} - Lesson ${currentConfig.lesson}`;
            byId('area-grammar-quiz').style.display = 'none';

            let expandedQuizzes = [];
            (currentGrammarItem.quizzes || []).forEach(qObj => {
                const qList = (qObj.question || '').split('/').map(s => s.trim()).filter(Boolean);
                const aList = (qObj.answer || '').split('/').map(s => s.trim()).filter(Boolean);
                
                if (qList.length > 1) {
                    qList.forEach((qText, qIdx) => {
                        expandedQuizzes.push({
                            question: qText,
                            choice: qObj.choice || '',
                            answer: aList[qIdx] !== undefined ? aList[qIdx] : (aList[0] || ''),
                            correct: qObj.correct || "🎉 完全正確！",
                            incorrect: qObj.incorrect || "❌ 答案不太對喔，再試一次！"
                        });
                    });
                } else {
                    expandedQuizzes.push(qObj);
                }
            });
            currentGrammarItem.expandedQuizzes = expandedQuizzes;

            if (currentGrammarItem.dialogs && currentGrammarItem.dialogs.length > 0) {
                byId('area-grammar-dialog').style.display = 'flex';
                showCurrentGrammarDialog();
            } else if (currentGrammarItem.expandedQuizzes && currentGrammarItem.expandedQuizzes.length > 0) {
                showGrammarQuizArea();
            } else {
                alert("此關卡無可呈現的語法內容！");
                goToStep('step-lesson');
                return;
            }

            goToStep('step-grammar');
        }

        function showCurrentGrammarDialog() {
            onActiveQuestionChanged();
            if (!currentGrammarItem || !currentGrammarItem.dialogs) return;
            const total = currentGrammarItem.dialogs.length;
            const hasQuiz = (currentGrammarItem.expandedQuizzes && currentGrammarItem.expandedQuizzes.length > 0);

            const areaDialog = byId('area-grammar-dialog');
            if (areaDialog) areaDialog.style.display = 'flex';
            byId('area-grammar-quiz').style.display = 'none';

            byId('lbl-dialog-counter').innerText = `${currentDialogIndex + 1} / ${total}`;
            byId('btn-prev-dialog').disabled = currentDialogIndex === 0;

            const nextBtn = byId('btn-next-dialog');
            if (currentDialogIndex === total - 1) {
                nextBtn.innerHTML = hasQuiz ? `進入隨堂測驗 <i class="fa-solid fa-pen-to-square"></i>` : `🎉 完成任務 <i class="fa-solid fa-check"></i>`;
            } else {
                nextBtn.innerHTML = `下一步 <i class="fa-solid fa-arrow-right"></i>`;
            }

            const currentDialogObj = currentGrammarItem.dialogs[currentDialogIndex];
            currentFullDialogText = cleanInitialWhitespace(currentDialogObj.text || "");
            const mainDialogBox = byId('box-grammar-dialog-main');

            if (currentFullDialogText) {
                mainDialogBox.style.display = 'block';
                mainDialogBox.scrollTop = 0;
                startTypewriter(currentFullDialogText);
            } else {
                mainDialogBox.style.display = 'none';
                if (typewriterTimer) cancelAnimationFrame(typewriterTimer); typewriterTimer = null;
                isTypewriterTyping = false;
            }

            const rawExample = (currentDialogObj.example || "").trim();
            const boxExample = byId('box-grammar-example');
            const listExample = byId('container-grammar-example-list');
            listExample.innerHTML = "";

            if (rawExample) {
                const exArr = rawExample.split('/').map(s => s.trim()).filter(Boolean);
                if (exArr.length > 0) {
                    boxExample.style.display = 'block';
                    boxExample.scrollTop = 0;
                    const exampleFragment = document.createDocumentFragment();
                    exArr.forEach((singleEx, exIdx) => {
                        const itemDiv = document.createElement('div');
                        itemDiv.className = 'grammar-example-item';
                        const textSpan = document.createElement('div');
                        textSpan.className = 'grammar-example-item-text';
                        textSpan.innerText = `${exIdx + 1}. ${singleEx}`;
                        const playBtn = document.createElement('button');
                        playBtn.className = 'btn-example-item-audio';
                        playBtn.title = '播放此例句語音';
                        playBtn.innerHTML = '<i class="fa-solid fa-volume-high"></i>';
                        playBtn.onclick = (e) => { e.stopPropagation(); speakTTS(singleEx, 0.85); };
                        itemDiv.appendChild(textSpan);
                        itemDiv.appendChild(playBtn);
                        exampleFragment.appendChild(itemDiv);
                    });
                    listExample.replaceChildren(exampleFragment);
                } else {
                    boxExample.style.display = 'none';
                }
            } else {
                boxExample.style.display = 'none';
            }
        }

        function startTypewriter(text) {
            if (typewriterTimer) cancelAnimationFrame(typewriterTimer);
            const box = byId('lbl-grammar-dialog');
            const container = byId('box-grammar-dialog-main');
            const textNode = document.createTextNode('');
            box.replaceChildren(textNode);
            if (container) container.scrollTop = 0;
            isTypewriterTyping = true;

            let charIndex = 0;
            let lastFrameAt = performance.now();
            let carry = 0;
            const charsPerSecond = 1000 / 35; // 維持舊版約每 35ms 一字
            const tick = now => {
                if (!isTypewriterTyping) return;
                const elapsed = Math.min(100, now - lastFrameAt);
                lastFrameAt = now;
                carry += elapsed * charsPerSecond / 1000;
                const take = Math.floor(carry);
                if (take > 0) {
                    carry -= take;
                    const nextIndex = Math.min(text.length, charIndex + take);
                    textNode.appendData(text.slice(charIndex, nextIndex));
                    charIndex = nextIndex;
                    if (container) container.scrollTop = 1000000000;
                }
                if (charIndex < text.length) {
                    typewriterTimer = requestAnimationFrame(tick);
                } else {
                    typewriterTimer = null;
                    isTypewriterTyping = false;
                    if (container) container.scrollTop = 1000000000;
                }
            };
            typewriterTimer = requestAnimationFrame(tick);
        }

        function completeTypewriterImmediately() {
            if (!isTypewriterTyping) return;
            if (typewriterTimer) cancelAnimationFrame(typewriterTimer);
            typewriterTimer = null;
            const box = byId('lbl-grammar-dialog');
            const container = byId('box-grammar-dialog-main');
            setText(box, currentFullDialogText);
            isTypewriterTyping = false;
            if (container) scheduleFrame('grammar-dialog-scroll', () => { container.scrollTop = 1000000000; });
        }

        function nextGrammarDialog() {
            if (isTypewriterTyping) { completeTypewriterImmediately(); return; }
            if (!currentGrammarItem) return;
            if (currentGrammarItem.dialogs && currentDialogIndex < currentGrammarItem.dialogs.length - 1) {
                currentDialogIndex++;
                showCurrentGrammarDialog();
            } else {
                processAfterDialogs();
            }
        }

        function prevGrammarDialog() {
            if (isTypewriterTyping) completeTypewriterImmediately();
            if (currentDialogIndex > 0) {
                currentDialogIndex--;
                showCurrentGrammarDialog();
            }
        }

        function skipGrammarDialog() {
            if (typewriterTimer) cancelAnimationFrame(typewriterTimer); typewriterTimer = null;
            isTypewriterTyping = false;
            processAfterDialogs();
        }

        function processAfterDialogs() {
            if (currentGrammarItem.expandedQuizzes && currentGrammarItem.expandedQuizzes.length > 0) {
                showGrammarQuizArea();
            } else {
                finishGrammarTask();
            }
        }

        function extractPureAnswer(questionText, rawAnswerText) {
            if (!rawAnswerText) return "";
            let q = (questionText || "").replace(/_+/g, "___").trim();
            let a = String(rawAnswerText).trim();

            if (q.includes("___")) {
                const parts = q.split("___");
                const prefix = parts[0] ? parts[0].trim() : "";
                const suffix = parts[1] ? parts[1].trim() : "";

                if (prefix && a.startsWith(prefix)) {
                    a = a.substring(prefix.length).trim();
                }
                if (suffix && a.endsWith(suffix)) {
                    a = a.substring(0, a.length - suffix.length).trim();
                }
            }
            return a || rawAnswerText;
        }

        let __activeGrammarSlotEl = null;
        let __activeGrammarQuestionEl = null;
        function updateActiveGrammarSlotHighlight() {
            if (isGrammarQuizSubmitted) return;
            const currentSlot = byId(`blank-slot-${activeBlankIndex}`);
            const parentQ = currentSlot ? currentSlot.closest('.grammar-q-item') : null;
            if (__activeGrammarSlotEl && __activeGrammarSlotEl !== currentSlot) {
                setClass(__activeGrammarSlotEl, 'active-slot', false);
            }
            if (__activeGrammarQuestionEl && __activeGrammarQuestionEl !== parentQ) {
                setClass(__activeGrammarQuestionEl, 'focused-q', false);
            }
            setClass(currentSlot, 'active-slot', true);
            setClass(parentQ, 'focused-q', true);
            __activeGrammarSlotEl = currentSlot;
            __activeGrammarQuestionEl = parentQ;

            const typedInput = byId('input-grammar-typed');
            if (typedInput && grammarInputMode === 'type') {
                const value = userGrammarAnswers[activeBlankIndex] || '';
                if (typedInput.value !== value) typedInput.value = value;
                const placeholder = '請輸入答案';
                if (typedInput.placeholder !== placeholder) typedInput.placeholder = placeholder;
            }
        }

        function toggleGrammarInputMode() {
            grammarInputMode = (grammarInputMode === 'click') ? 'type' : 'click';
            switchGrammarInputMode(grammarInputMode);
        }

        function switchGrammarInputMode(mode) {
            grammarInputMode = mode;
            const choicesWrapper = byId('grammar-choices-wrapper');
            const typeWrapper = byId('grammar-type-wrapper');
            const typedInput = byId('input-grammar-typed');
            const toggleIcon = byId('icon-grammar-mode');

            if (mode === 'type') {
                if (choicesWrapper) choicesWrapper.style.display = 'none';
                if (typeWrapper) typeWrapper.style.display = 'block';
                if (toggleIcon) toggleIcon.className = "fa-solid fa-cubes";
                if (typedInput) {
                    typedInput.value = userGrammarAnswers[activeBlankIndex] || '';
                    typedInput.disabled = false;
                    setTimeout(() => typedInput.focus(), 80);
                }
            } else {
                if (choicesWrapper) choicesWrapper.style.display = 'block';
                if (typeWrapper) typeWrapper.style.display = 'none';
                if (toggleIcon) toggleIcon.className = "fa-solid fa-keyboard";
            }
            updateActiveGrammarSlotHighlight();
        }

        function showGrammarQuizArea() {
            grammarQuizIndex = 0;
            renderGrammarQuizQuestion();
        }

        function renderGrammarQuizQuestion() {
            onActiveQuestionChanged();
            isGrammarQuizSubmitted = false;
            const areaDialog = byId('area-grammar-dialog');
            if (areaDialog) areaDialog.style.display = 'none';
            byId('area-grammar-quiz').style.display = 'block';
            byId('box-grammar-result').style.display = 'none';
            const instrElem = byId('lbl-grammar-instruction');
            if (instrElem) { instrElem.style.display = 'none'; instrElem.innerText = ''; }
            const btnCheck = byId('btn-check-grammar');
            if (btnCheck) { btnCheck.style.display = 'block'; btnCheck.disabled = false; btnCheck.style.opacity = '1'; btnCheck.style.cursor = 'pointer'; btnCheck.innerHTML = '<i class="fa-solid fa-check"></i> 送出答案'; }
            const toggleModeBtn = byId('btn-grammar-mode-toggle');
            if (toggleModeBtn) { toggleModeBtn.style.display = 'inline-flex'; toggleModeBtn.style.opacity = '1'; toggleModeBtn.style.pointerEvents = 'auto'; }
            const grammarActionBtn = byId('btn-grammar-action');
            if (grammarActionBtn) grammarActionBtn.style.display = 'none';

            const quizList = currentGrammarItem.expandedQuizzes || [];
            if (!quizList.length) { finishGrammarTask(); return; }
            if (grammarQuizIndex >= quizList.length) grammarQuizIndex = quizList.length - 1;
            const qObj = quizList[grammarQuizIndex];

            const title = byId('area-grammar-quiz').querySelector('h3');
            if (title) title.innerHTML = `<i class="fa-solid fa-pen-to-square"></i> 小試身手 ${grammarQuizIndex + 1} / ${quizList.length}`;

            const matches = (qObj.question || '').match(/_+/g) || [];
            userGrammarAnswers = new Array(Math.max(matches.length, 1)).fill('');
            activeBlankIndex = 0;
            __activeGrammarSlotEl = null;
            __activeGrammarQuestionEl = null;
            let slotIdx = 0;
            const formattedHtml = (qObj.question || '').replace(/_+/g, () => {
                const currentId = slotIdx++;
                return `<span class="blank-slot" id="blank-slot-${currentId}" onclick="setActiveBlank(${currentId}, event)">___</span>`;
            });
            const qElem = document.createElement('div');
            qElem.className = 'grammar-q-item';
            qElem.id = `grammar-q-item-${grammarQuizIndex}`;
            qElem.innerHTML = `<span style="color:var(--duo-blue); font-weight:800; margin-right:4px;">${grammarQuizIndex + 1}.</span> <span class="q-body-content">${formattedHtml}</span>`;
            byId('container-grammar-questions').replaceChildren(qElem);

            const choices = [...new Set(String(qObj.choice || '').split(/[\/,]/).map(s => s.trim()).filter(Boolean))];
            const choiceFragment = document.createDocumentFragment();
            shuffleArray(choices).forEach(opt => {
                const btn = document.createElement('div');
                btn.className = 'block-chip';
                btn.innerText = opt;
                btn.onclick = () => { if (!isGrammarQuizSubmitted) fillGrammarAnswer(opt); };
                choiceFragment.appendChild(btn);
            });
            byId('container-grammar-choices').replaceChildren(choiceFragment);

            const typedInput = byId('input-grammar-typed');
            if (typedInput) {
                typedInput.value = '';
                typedInput.disabled = false;
                typedInput.onkeydown = (e) => {
                    if (e.key === 'Enter') {
                        e.preventDefault();
                        const val = typedInput.value.trim();
                        if (val) fillGrammarAnswer(val);
                        else if (!userGrammarAnswers.includes('')) checkGrammarQuiz();
                    }
                };
            }
            switchGrammarInputMode(grammarInputMode);
            scheduleFrame('grammar-highlight', updateActiveGrammarSlotHighlight);
        }

        function setActiveBlank(index, evt = null) { 
            if (isGrammarQuizSubmitted) return;
            if (evt) evt.stopPropagation();
            activeBlankIndex = index; 
            updateActiveGrammarSlotHighlight();
            if (grammarInputMode === 'type') {
                const typedInput = byId('input-grammar-typed');
                if (typedInput) {
                    typedInput.focus();
                    typedInput.select();
                }
            }
        }

        function fillGrammarAnswer(optionText) {
            if (isGrammarQuizSubmitted) return;
            userGrammarAnswers[activeBlankIndex] = optionText;
            const slot = byId(`blank-slot-${activeBlankIndex}`);
            if (slot) slot.innerText = optionText;
            
            const nextBlank = userGrammarAnswers.findIndex(a => a === '');
            if (nextBlank !== -1) {
                activeBlankIndex = nextBlank;
            } else if (activeBlankIndex < userGrammarAnswers.length - 1) {
                activeBlankIndex++;
            }
            updateActiveGrammarSlotHighlight();
        }

        function checkGrammarQuiz() {
            if (isGrammarQuizSubmitted) return;
            const quizList = currentGrammarItem.expandedQuizzes || [];
            if (!quizList.length) return;
            
            if (grammarInputMode === 'type') {
                const typedInput = byId('input-grammar-typed');
                if (typedInput && typedInput.value.trim()) {
                    userGrammarAnswers[activeBlankIndex] = typedInput.value.trim();
                    const slot = byId(`blank-slot-${activeBlankIndex}`);
                    if (slot) slot.innerText = typedInput.value.trim();
                }
            }

            if (userGrammarAnswers.includes('')) return alert('請填寫完所有空格後再送出答案！');

            isGrammarQuizSubmitted = true;

            // 答題後保留選項區字塊（圖2），只鎖定不可再點
            const choicesWrapper = byId('grammar-choices-wrapper');
            if (choicesWrapper && grammarInputMode !== 'type') choicesWrapper.style.display = 'block';
            const typeWrapper = byId('grammar-type-wrapper');
            if (typeWrapper && grammarInputMode === 'type') {
                typeWrapper.style.display = 'block';
                const ti = byId('input-grammar-typed'); if (ti) ti.disabled = true;
            }

            const toggleModeBtn = byId('btn-grammar-mode-toggle');
            if (toggleModeBtn) { toggleModeBtn.style.display = 'inline-flex'; toggleModeBtn.style.opacity = '.45'; toggleModeBtn.style.pointerEvents = 'none'; }

            const instrElem = byId('lbl-grammar-instruction');
            if (instrElem) instrElem.style.display = 'none';

            const btnCheck = byId('btn-check-grammar');
            if (btnCheck) btnCheck.style.display = 'none';

            setClass(__activeGrammarSlotEl, 'active-slot', false);
            setClass(__activeGrammarQuestionEl, 'focused-q', false);
            __activeGrammarSlotEl = null;
            __activeGrammarQuestionEl = null;

            let globalSlotIdx = 0;
            let isAllCorrect = true;

            [quizList[grammarQuizIndex]].forEach((qObj, idx0) => { const idx = grammarQuizIndex;
                const pureAnswer = extractPureAnswer(qObj.question, qObj.answer);
                const expectedAnswer = (qObj.answer || '').replace(/\s+/g, '');
                const expectedPure = (pureAnswer || '').replace(/\s+/g, '');
                const matches = (qObj.question || '').match(/_+/g) || [];
                
                let thisQuestionAnswers = [];
                for (let i = 0; i < matches.length; i++) {
                    thisQuestionAnswers.push(userGrammarAnswers[globalSlotIdx] || '');
                    globalSlotIdx++;
                }

                let subSlot = 0;
                const fullUserSentence = (qObj.question || '').replace(/_+/g, () => {
                    const ans = thisQuestionAnswers[subSlot] || '';
                    subSlot++;
                    return ans;
                }).replace(/\s+/g, '');

                const ansJoined = thisQuestionAnswers.join('').replace(/\s+/g, '');
                const ansSlash = thisQuestionAnswers.join('/').replace(/\s+/g, '');

                const isThisQCorrect = (fullUserSentence === expectedAnswer) || 
                                       (ansJoined === expectedAnswer) || 
                                       (ansSlash === expectedAnswer) ||
                                       (ansJoined === expectedPure) ||
                                       (ansSlash === expectedPure);

                const qElem = byId(`grammar-q-item-${idx}`);

                if (!isThisQCorrect) {
                    isAllCorrect = false;
                    if (qElem) {
                        qElem.style.color = '#dc2626';
                        qElem.style.background = '#fee2e2';
                        qElem.style.borderColor = '#ef4444';

                        const ansBadge = document.createElement('span');
                        ansBadge.style.cssText = "font-size: 0.95rem; color: #b91c1c; font-weight: 900; margin-left: 6px; white-space: nowrap; display: inline-block;";
                        ansBadge.innerHTML = `❌ 正確 ${pureAnswer}`;
                        qElem.appendChild(ansBadge);
                    }
                } else {
                    if (qElem) {
                        qElem.style.color = '#15803d';
                        qElem.style.background = '#f0fdf4';
                        qElem.style.borderColor = '#86efac';

                        const correctBadge = document.createElement('span');
                        correctBadge.style.cssText = "font-size: 0.95rem; color: #16a34a; font-weight: 900; margin-left: 6px;";
                        correctBadge.innerHTML = ` ✔`;
                        qElem.appendChild(correctBadge);
                    }
                }
            });

            const resultBox = byId('box-grammar-result');
            const resultText = byId('lbl-grammar-result-text');
            const actionBtn = byId('btn-grammar-action');
            resultBox.style.display = 'flex'; resultBox.style.visibility = 'visible';
            actionBtn.style.display = 'block';

            if (isAllCorrect) {
                playSfx('correct');
                const isLast = grammarQuizIndex >= quizList.length - 1;
                resultText.innerText = (quizList[grammarQuizIndex].correct) || "🎉 完全正確！太厲害了！";
                resultText.style.color = "#58cc02";
                actionBtn.innerHTML = isLast ? `<i class="fa-solid fa-flag-checkered"></i> 完成任務` : `下一題 <i class="fa-solid fa-arrow-right"></i>`;
                actionBtn.style.background = "#58cc02";
                actionBtn.onclick = () => { if (isLast) finishGrammarTask(); else { grammarQuizIndex++; renderGrammarQuizQuestion(); } };
            } else {
                playSfx('warning');
                resultText.innerText = "🎯 再接再厲！";
                resultText.style.color = "#ff4b4b";
                actionBtn.innerHTML = `<i class="fa-solid fa-rotate-right"></i> 再試一次`;
                actionBtn.style.background = "#ff4b4b";
                actionBtn.onclick = () => renderGrammarQuizQuestion();
            }
        }

        function promptGrammarRetryChoice() {
            openModal('modal-grammar-retry-choice');
        }

        function retryGrammarQuizOnly() {
            closeModal('modal-grammar-retry-choice');
            showGrammarQuizArea();
        }

        function restartGrammarLearningFromStart() {
            closeModal('modal-grammar-retry-choice');
            currentDialogIndex = 0;
            if (currentGrammarItem && currentGrammarItem.dialogs && currentGrammarItem.dialogs.length > 0) {
                showCurrentGrammarDialog();
            } else {
                showGrammarQuizArea();
            }
        }
