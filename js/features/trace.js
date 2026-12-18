/*
 * trace.js — 字母臨摹 Canvas 與筆劃評判（延遲載入）
 * 入口：startTraceChallenge。筆劃資料由 js/alphabet-trace-data.js 延遲載入。
 */

/* ================= 字母臨摹 Canvas 控制與筆劃評判 ================= */
        function initTraceCanvas(curItem) {
            const container = byId('trace-canvas-container');
            const size = Math.min(270, window.innerWidth - 70);
            container.innerHTML = `
                <canvas id="trace-bg-canvas" width="${size}" height="${size}" style="position:absolute; top:0; left:0; pointer-events:none;"></canvas>
                <canvas id="trace-guide-canvas" width="${size}" height="${size}" style="position:absolute; top:0; left:0; pointer-events:none;"></canvas>
                <canvas id="trace-draw-canvas" width="${size}" height="${size}" style="position:relative; touch-action:none; display:block;"></canvas>
            `;

            const bgCanvas = byId('trace-bg-canvas');
            const bgCtx = bgCanvas.getContext('2d');
            
            bgCtx.strokeStyle = '#e2e8f0';
            bgCtx.lineWidth = 1.5;
            bgCtx.setLineDash([5, 5]);
            bgCtx.beginPath();
            bgCtx.moveTo(size / 2, 0); bgCtx.lineTo(size / 2, size);
            bgCtx.moveTo(0, size / 2); bgCtx.lineTo(size, size / 2);
            bgCtx.moveTo(0, 0); bgCtx.lineTo(size, size);
            bgCtx.moveTo(size, 0); bgCtx.lineTo(0, size);
            bgCtx.stroke();

            bgCtx.setLineDash([]);
            bgCtx.font = `bold ${size * 0.62}px "Noto Sans KR", "Noto Sans JP", sans-serif`;
            bgCtx.fillStyle = '#e2e8f0';
            bgCtx.textAlign = 'center';
            bgCtx.textBaseline = 'middle';
            bgCtx.fillText(curItem.char, size / 2, size / 2 + size * 0.04);

            traceGuideCanvas = byId('trace-guide-canvas');
            traceGuideCtx = traceGuideCanvas.getContext('2d');

            currentTraceCanvas = byId('trace-draw-canvas');
            currentTraceCtx = currentTraceCanvas.getContext('2d');
            traceStrokes = [];
            currentTraceStrokeIndex = 0;

            updateTraceStrokeGuideUI(curItem);
            drawCurrentStrokeGuide(curItem);

            let cachedRect = null;
            let pendingPoint = null;
            let drawFramePending = false;

            const getPos = (e) => {
                if (!cachedRect) cachedRect = currentTraceCanvas.getBoundingClientRect();
                const clientX = e.touches ? e.touches[0].clientX : e.clientX;
                const clientY = e.touches ? e.touches[0].clientY : e.clientY;
                return {
                    x: (clientX - cachedRect.left) / cachedRect.width,
                    y: (clientY - cachedRect.top) / cachedRect.height,
                    px: clientX - cachedRect.left,
                    py: clientY - cachedRect.top
                };
            };

            const drawSegment = (from, to) => {
                if (!currentTraceCtx) return;
                currentTraceCtx.lineWidth = 14;
                currentTraceCtx.lineCap = 'round';
                currentTraceCtx.lineJoin = 'round';
                currentTraceCtx.strokeStyle = '#0284c7';
                currentTraceCtx.beginPath();
                currentTraceCtx.moveTo(from.px, from.py);
                currentTraceCtx.lineTo(to.px, to.py);
                currentTraceCtx.stroke();
            };

            const flushPendingPoint = () => {
                drawFramePending = false;
                if (!pendingPoint || !isDrawingTrace) return;
                const stroke = traceStrokes[traceStrokes.length - 1];
                if (!stroke) return;
                const last = stroke[stroke.length - 1];
                const distance = Math.hypot(pendingPoint.px - last.px, pendingPoint.py - last.py);
                if (distance < 1.5) return;
                stroke.push(pendingPoint);
                drawSegment(last, pendingPoint);
                pendingPoint = null;
            };

            const startDraw = (e) => {
                if (isCurrentQuestionAnswered) return;
                e.preventDefault();
                cachedRect = currentTraceCanvas.getBoundingClientRect();
                isDrawingTrace = true;
                const pos = getPos(e);
                traceStrokes.push([pos]);
                drawSegment(pos, pos);
            };

            const drawMove = (e) => {
                if (!isDrawingTrace || isCurrentQuestionAnswered) return;
                e.preventDefault();
                pendingPoint = getPos(e);
                if (!drawFramePending) {
                    drawFramePending = true;
                    requestAnimationFrame(flushPendingPoint);
                }
            };

            const endDraw = () => {
                if (!isDrawingTrace) return;
                if (pendingPoint) flushPendingPoint();
                isDrawingTrace = false;
                cachedRect = null;
                onStrokeFinished(curItem);
            };

            currentTraceCanvas.onmousedown = startDraw;
            currentTraceCanvas.onmousemove = drawMove;
            window.onmouseup = endDraw;

            currentTraceCanvas.ontouchstart = startDraw;
            currentTraceCanvas.ontouchmove = drawMove;
            currentTraceCanvas.ontouchend = endDraw;
        }

        function updateTraceStrokeGuideUI(curItem) {
            const expectedCount = (curItem.strokes && curItem.strokes.length) ? curItem.strokes.length : 1;
            const currentStrokeNumElem = byId('lbl-trace-current-stroke-num');
            const totalStrokesElem = byId('lbl-trace-total-strokes');
            const dotsContainer = byId('trace-stroke-dots-container');

            if (currentStrokeNumElem) currentStrokeNumElem.innerText = Math.min(currentTraceStrokeIndex + 1, expectedCount);
            if (totalStrokesElem) totalStrokesElem.innerText = expectedCount;

            if (dotsContainer) {
                if (dotsContainer.childElementCount !== expectedCount) {
                    const fragment = document.createDocumentFragment();
                    for (let i = 0; i < expectedCount; i++) {
                        const dot = document.createElement('span');
                        dot.className = 'trace-stroke-step-dot';
                        fragment.appendChild(dot);
                    }
                    dotsContainer.replaceChildren(fragment);
                }
                Array.from(dotsContainer.children).forEach((dot, i) => {
                    setClass(dot, 'done', i < currentTraceStrokeIndex);
                    setClass(dot, 'active', i === currentTraceStrokeIndex);
                });
            }
        }

        function drawCurrentStrokeGuide(curItem) {
            if (!traceGuideCtx || !traceGuideCanvas) return;
            traceGuideCtx.clearRect(0, 0, traceGuideCanvas.width, traceGuideCanvas.height);

            const strokes = curItem.strokes;
            if (!strokes || !strokes[currentTraceStrokeIndex]) return;

            const strokeDef = strokes[currentTraceStrokeIndex];
            const size = traceGuideCanvas.width;
            const startPt = strokeDef.points[0];

            if (startPt) {
                const sx = startPt.x * size;
                const sy = startPt.y * size;

                traceGuideCtx.beginPath();
                traceGuideCtx.arc(sx, sy, 12, 0, Math.PI * 2);
                traceGuideCtx.fillStyle = 'rgba(2, 132, 199, 0.25)';
                traceGuideCtx.fill();

                traceGuideCtx.beginPath();
                traceGuideCtx.arc(sx, sy, 6, 0, Math.PI * 2);
                traceGuideCtx.fillStyle = '#0284c7';
                traceGuideCtx.fill();

                traceGuideCtx.fillStyle = '#ffffff';
                traceGuideCtx.font = 'bold 9px sans-serif';
                traceGuideCtx.textAlign = 'center';
                traceGuideCtx.textBaseline = 'middle';
                traceGuideCtx.fillText(String(currentTraceStrokeIndex + 1), sx, sy);
            }
        }

        function redrawTrace() {
            if (!currentTraceCtx || !currentTraceCanvas) return;
            currentTraceCtx.clearRect(0, 0, currentTraceCanvas.width, currentTraceCanvas.height);
            currentTraceCtx.lineWidth = 14;
            currentTraceCtx.lineCap = 'round';
            currentTraceCtx.lineJoin = 'round';
            currentTraceCtx.strokeStyle = '#0284c7';

            traceStrokes.forEach(stroke => {
                if (stroke.length < 2) return;
                currentTraceCtx.beginPath();
                currentTraceCtx.moveTo(stroke[0].px, stroke[0].py);
                for (let i = 1; i < stroke.length; i++) {
                    currentTraceCtx.lineTo(stroke[i].px, stroke[i].py);
                }
                currentTraceCtx.stroke();
            });
        }

        function onStrokeFinished(curItem) {
            const strokesDef = curItem.strokes;
            const feedbackElem = byId('lbl-trace-feedback');

            if (!strokesDef || strokesDef.length === 0) {
                feedbackElem.innerText = "已收錄筆劃，請繼續書寫或點擊完成！";
                feedbackElem.style.color = "#0284c7";
                return;
            }

            const currentDrawnStroke = traceStrokes[traceStrokes.length - 1];
            if (!currentDrawnStroke || currentDrawnStroke.length < 3) {
                traceStrokes.pop();
                redrawTrace();
                feedbackElem.innerText = "❌ 劃痕太短囉，請照著軌跡書寫！";
                feedbackElem.style.color = "#ff4b4b";
                return;
            }

            const expectedStroke = strokesDef[currentTraceStrokeIndex];
            if (!expectedStroke) {
                feedbackElem.innerText = `⚠ 筆劃數已超過標準 (${strokesDef.length} 筆)，可點擊「重寫」重新作答！`;
                feedbackElem.style.color = "#f59e0b";
                return;
            }

            const expectedStart = expectedStroke.points[0];
            const drawnStart = currentDrawnStroke[0];
            const startDist = Math.hypot(drawnStart.x - expectedStart.x, drawnStart.y - expectedStart.y);

            const expectedEnd = expectedStroke.points[expectedStroke.points.length - 1];
            const drawnEnd = currentDrawnStroke[currentDrawnStroke.length - 1];
            const endDist = Math.hypot(drawnEnd.x - expectedEnd.x, drawnEnd.y - expectedEnd.y);

            const expectedAngle = Math.atan2(expectedEnd.y - expectedStart.y, expectedEnd.x - expectedStart.x);
            const drawnAngle = Math.atan2(drawnEnd.y - drawnStart.y, drawnEnd.x - drawnStart.x);
            let angleDiff = Math.abs(expectedAngle - drawnAngle);
            if (angleDiff > Math.PI) angleDiff = 2 * Math.PI - angleDiff;

            const isStartClose = startDist <= 0.28;
            const isEndClose = endDist <= 0.32;
            const isDirectionOk = (expectedStroke.type === 'circle') ? true : (angleDiff < Math.PI / 2.2);

            if (isStartClose && isEndClose && isDirectionOk) {
                currentTraceStrokeIndex++;
                updateTraceStrokeGuideUI(curItem);

                if (currentTraceStrokeIndex >= strokesDef.length) {
                    feedbackElem.innerText = "🎉 筆順與形狀完全正確！太棒了！";
                    feedbackElem.style.color = "#58cc02";
                    if (traceGuideCtx && traceGuideCanvas) {
                        traceGuideCtx.clearRect(0, 0, traceGuideCanvas.width, traceGuideCanvas.height);
                    }
                } else {
                    feedbackElem.innerText = `✔ 第 ${currentTraceStrokeIndex} 筆正確！請接著寫第 ${currentTraceStrokeIndex + 1} 筆。`;
                    feedbackElem.style.color = "#0284c7";
                    drawCurrentStrokeGuide(curItem);
                }
            } else {
                traceStrokes.pop();
                redrawTrace();
                playSfx('warning');   // 筆劃不正確

                if (!isStartClose) {
                    feedbackElem.innerText = `❌ 第 ${currentTraceStrokeIndex + 1} 筆起點位置有偏差，請由圓圈處起筆！`;
                } else if (!isDirectionOk) {
                    feedbackElem.innerText = `❌ 第 ${currentTraceStrokeIndex + 1} 筆書寫方向反了喔，請依筆順方向臨摹！`;
                } else {
                    feedbackElem.innerText = `❌ 第 ${currentTraceStrokeIndex + 1} 筆軌跡不太對，再對齊底字試一次！`;
                }
                feedbackElem.style.color = "#ff4b4b";
                drawCurrentStrokeGuide(curItem);
            }
        }

        function traceUndo() {
            if (isCurrentQuestionAnswered) return;
            if (traceStrokes.length > 0) {
                traceStrokes.pop();
                currentTraceStrokeIndex = Math.max(0, currentTraceStrokeIndex - 1);
                redrawTrace();
                const cur = traceQuestions[traceIndex];
                updateTraceStrokeGuideUI(cur);
                drawCurrentStrokeGuide(cur);
                const feedbackElem = byId('lbl-trace-feedback');
                feedbackElem.innerText = `已回復上一筆，請寫第 ${currentTraceStrokeIndex + 1} 筆。`;
                feedbackElem.style.color = "#0284c7";
            }
        }

        function traceReset() {
            if (isCurrentQuestionAnswered) return;
            traceStrokes = [];
            currentTraceStrokeIndex = 0;
            redrawTrace();
            const cur = traceQuestions[traceIndex];
            updateTraceStrokeGuideUI(cur);
            drawCurrentStrokeGuide(cur);
            const feedbackElem = byId('lbl-trace-feedback');
            feedbackElem.innerText = "畫布已重置，請由第 1 筆圓圈處開始書寫。";
            feedbackElem.style.color = "#0284c7";
        }

        function startTraceChallenge() {
            stopSpeechRecognition();
            stopChallengeTimer();
            revokeUserAudioUrl();

            const alphabetList = (window.ALPHABET_TRACE_DATA && ALPHABET_TRACE_DATA[currentConfig.category]) || [];
            traceQuestions = alphabetList.filter(item => 
                String(item.unit_id) === String(currentConfig.unit_id) && 
                String(item.lesson) === String(currentConfig.lesson)
            );

            if (traceQuestions.length === 0) {
                alert("此關卡暫無字母臨摹資料！");
                goToStep('step-lesson');
                return;
            }

            traceIndex = 0;
            totalChallengeQuestions = traceQuestions.length;
            pointsPerQuestion = 100 / totalChallengeQuestions;

            goToStep('step-quiz-trace');
            displayTraceQuestion();
        }

        function displayTraceQuestion() {
            onActiveQuestionChanged();
            isCurrentQuestionAnswered = false;
            const cur = traceQuestions[traceIndex];
            
            byId('lbl-trace-progress').innerText = `${traceIndex + 1} / ${traceQuestions.length}`;
            byId('lbl-trace-char-title').innerText = cur.name || cur.char;
            byId('btn-trace-next').style.display = 'none';

            const feedbackElem = byId('lbl-trace-feedback');
            feedbackElem.innerText = "請依光圈引導，按筆順由起點開始臨摹：";
            feedbackElem.style.color = "#0284c7";

            const submitBtn = byId('btn-submit-trace');
            if (submitBtn) {
                submitBtn.disabled = false;
                submitBtn.style.opacity = '1';
            }

            initTraceCanvas(cur);
            playTraceAudio();
        }

        function playTraceAudio() {
            const cur = traceQuestions[traceIndex];
            if (cur) {
                playAudioOrTTS(cur.audio_url, cur.audio_text || cur.char, 0.85);
            }
        }

        function submitTraceAnswer() {
            if (isCurrentQuestionAnswered) return;
            const cur = traceQuestions[traceIndex];
            const strokesDef = cur.strokes;
            const feedbackElem = byId('lbl-trace-feedback');

            if (strokesDef && strokesDef.length > 0) {
                if (currentTraceStrokeIndex < strokesDef.length) {
                    feedbackElem.innerText = `❌ 尚未完成全部筆劃！目前才完成 ${currentTraceStrokeIndex} / ${strokesDef.length} 筆，請寫完整喔！`;
                    feedbackElem.style.color = "#ff4b4b";
                    return;
                }
            } else {
                if (traceStrokes.length === 0) {
                    feedbackElem.innerText = "❌ 請先在格子內照著筆順寫寫看喔！";
                    feedbackElem.style.color = "#ff4b4b";
                    return;
                }
            }

            const submitBtn = byId('btn-submit-trace');
            if (submitBtn) {
                submitBtn.disabled = true;
                submitBtn.style.opacity = '0.6';
            }

            playSfx('correct');
            feedbackElem.innerText = "🎉 臨摹判定完全正確！恭喜通關！";
            feedbackElem.style.color = "#58cc02";

            playTraceAudio();
            markQuestionAnswered(traceIndex);
        }

        function nextTraceQuestion() {
            if (traceIndex < traceQuestions.length - 1) {
                traceIndex++;
                displayTraceQuestion();
            }
        }
