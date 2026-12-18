/*
 * flashcard.js — 3D 單字卡（延遲載入）
 * 入口由 app/challenge-flow.js 的 openFlashcardStagePicker wrapper 載入後呼叫。
 */

            function openFlashcardStagePicker() {
                const units = getWordUnits(currentConfig.level);
                if (!units.length) {
                    alert(`Level ${currentConfig.level} 目前尚無單字資料！`);
                    return;
                }
                const unitSelect = byId('select-flashcard-unit');
                const fragment = document.createDocumentFragment();
                units.forEach(u => {
                    const opt = document.createElement('option');
                    opt.value = u;
                    opt.innerText = `第 ${u} 階段`;
                    if (String(u) === String(currentConfig.unit_id)) opt.selected = true;
                    fragment.appendChild(opt);
                });
                unitSelect.replaceChildren(fragment);

                renderFlashcardLessonOptions();
                openModal('modal-select-flashcard-stage');
            }

            function renderFlashcardLessonOptions() {
                const selectedUnit = byId('select-flashcard-unit').value;
                const lessons = getWordLessons(currentConfig.level, selectedUnit);
                const lessonSelect = byId('select-flashcard-lesson');
                const fragment = document.createDocumentFragment();
                lessons.forEach(l => {
                    const opt = document.createElement('option');
                    opt.value = l;
                    opt.innerText = `第 ${l} 關單字`;
                    if (String(l) === String(currentConfig.lesson)) opt.selected = true;
                    fragment.appendChild(opt);
                });
                lessonSelect.replaceChildren(fragment);
            }

            function confirmLaunchFlashcardStage() {
                const selectedUnit = byId('select-flashcard-unit').value;
                const selectedLesson = byId('select-flashcard-lesson').value;
                closeModal('modal-select-flashcard-stage');
                launchFlashcardForStage(selectedUnit, selectedLesson);
            }

            function launchFlashcardForStage(unitId, lessonId) {
                flashcardList = getIndexedItems('word', currentConfig.level, unitId, lessonId);

                if (!flashcardList.length) {
                    alert(`第 ${unitId} 階段 - 第 ${lessonId} 關暫無單字卡資料！`);
                    return;
                }

                flashcardIndex = 0;
                flashcardPronMode = 'kr';
                byId('stage-vocab-flashcard').classList.add('active');
                renderFlashcardContent();
            }

            function closeFlashcardStage() {
                byId('stage-vocab-flashcard').classList.remove('active');
            }

            function toggleFlashcardFlip() {
                const card = byId('flip-flashcard');
                if (card) card.classList.toggle('flipped');
            }

            function setFlashcardPronMode(mode) {
                flashcardPronMode = mode;
                byId('btn-flashcard-pron-kr').classList.toggle('active', mode === 'kr');
                byId('btn-flashcard-pron-roman').classList.toggle('active', mode === 'roman');
                renderFlashcardPron();
            }

            function renderFlashcardPron() {
                if (!flashcardList.length) return;
                const item = flashcardList[flashcardIndex];
                const pronElem = byId('flashcard-front-pron');
                if (!pronElem) return;
                if (flashcardPronMode === 'kr') {
                    pronElem.innerText = item.kr_pron ? `[${item.kr_pron}]` : (item.romanization ? `[${item.romanization}]` : '');
                } else {
                    pronElem.innerText = item.romanization ? `[${item.romanization}]` : (item.kr_pron ? `[${item.kr_pron}]` : '');
                }
            }

            function renderFlashcardContent() {
                if (!flashcardList.length) return;
                const item = flashcardList[flashcardIndex];
                const card = byId('flip-flashcard');
                if (card) card.classList.remove('flipped');

                byId('lbl-flashcard-counter').innerText = `${flashcardIndex + 1} / ${flashcardList.length}`;
                byId('flashcard-front-pos').innerText = item.pos || '單字';
                byId('flashcard-front-word').innerText = item.text || '';
                renderFlashcardPron();

                byId('flashcard-back-pos').innerText = item.pos || '單字';
                byId('flashcard-back-word').innerText = item.text || '';
                
                const trans = getWordTranslation(item);
                byId('flashcard-back-meaning').innerText = trans || (item.note || '詳細解釋');

                const exContainer = byId('flashcard-back-examples');
                exContainer.innerHTML = '';
                if (item.example || item.commonExpressions) {
                    const exText = item.example || item.commonExpressions;
                    const exDiv = document.createElement('div');
                    exDiv.className = 'note-expr';
                    exDiv.innerHTML = `
                        <div class="note-expr-kr">
                            <span>${exText}</span>
                            <button class="mini-play" onclick="event.stopPropagation(); speakTTS('${exText.replace(/'/g, "\\'")}', 0.85);"><i class="fa-solid fa-volume-high"></i></button>
                        </div>
                    `;
                    exContainer.appendChild(exDiv);
                }

                byId('btn-flashcard-prev').disabled = flashcardIndex <= 0;
                byId('btn-flashcard-next').disabled = flashcardIndex >= flashcardList.length - 1;

                playWordAudioGeneric(item);
            }

            function stepFlashcard(delta) {
                const next = flashcardIndex + delta;
                if (next >= 0 && next < flashcardList.length) {
                    flashcardIndex = next;
                    renderFlashcardContent();
                }
            }

            function playFlashcardAudio(e) {
                if (e) e.stopPropagation();
                if (!flashcardList.length) return;
                playWordAudioGeneric(flashcardList[flashcardIndex]);
            }

            function playWordAudioGeneric(item) {
                if (!item) return;
                playAudioOrTTS(item.audio_url, item.text, 0.85);
            }

            (function initFlashcardSwipe() {
                const zone = byId('flashcard-swipe-zone');
                if (!zone) return;
                let startX = 0, startY = 0, tracking = false;
                zone.addEventListener('touchstart', (e) => {
                    const t = e.touches[0];
                    startX = t.clientX; startY = t.clientY; tracking = true;
                }, { passive: true });
                zone.addEventListener('touchend', (e) => {
                    if (!tracking) return;
                    tracking = false;
                    const t = e.changedTouches[0];
                    const dx = t.clientX - startX, dy = t.clientY - startY;
                    if (Math.abs(dx) > 55 && Math.abs(dx) > Math.abs(dy) * 1.4) {
                        if (dx > 0) stepFlashcard(-1);
                        else stepFlashcard(1);
                    }
                }, { passive: true });
            })();
