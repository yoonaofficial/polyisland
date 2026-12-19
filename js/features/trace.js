/*
 * trace.js — 字母臨摹 Canvas 與筆劃評判（延遲載入）
 * 入口：startTraceChallenge。筆劃資料由 js/alphabet-trace-data.js 延遲載入。
 */

/* ================= 字母臨摹 Canvas 控制與筆劃評判 ================= */
        function initTraceCanvas(curItem) {
            const container = byId('trace-canvas-container');
            const size = Math.min(320, window.innerWidth - 64);
            container.innerHTML = `
                <canvas id="trace-bg-canvas" width="${size}" height="${size}" style="position:absolute; top:0; left:0; pointer-events:none;"></canvas>
                <canvas id="trace-guide-canvas" width="${size}" height="${size}" style="position:absolute; top:0; left:0; pointer-events:none;"></canvas>
                <canvas id="trace-draw-canvas" width="${size}" height="${size}" style="position:relative; touch-action:none; display:block;"></canvas>
            `;

            const bgCanvas = byId('trace-bg-canvas');
            const bgCtx = bgCanvas.getContext('2d');
            
            // 只保留十字輔助線，字母形狀由筆畫軌跡本身呈現。
            bgCtx.strokeStyle = '#cbd5e1';
            bgCtx.lineWidth = 1.5;
            bgCtx.setLineDash([5, 6]);
            bgCtx.beginPath();
            bgCtx.moveTo(size / 2, 0); bgCtx.lineTo(size / 2, size);
            bgCtx.moveTo(0, size / 2); bgCtx.lineTo(size, size / 2);
            bgCtx.stroke();
            bgCtx.setLineDash([]);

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
                currentTraceCtx.lineWidth = Math.max(12, Math.min(16, currentTraceCanvas.width * 0.045));
                currentTraceCtx.lineCap = 'round';
                currentTraceCtx.lineJoin = 'round';
                currentTraceCtx.strokeStyle = '#1cb0f6';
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
            const dotsContainer = byId('trace-stroke-dots-container');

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

        function traceStrokePath(ctx, strokeDef, size) {
            const pts = (strokeDef.points || []).map(pt => ({ x: pt.x * size, y: pt.y * size }));
            if (!pts.length) return pts;
            ctx.beginPath();
            ctx.moveTo(pts[0].x, pts[0].y);
            if (pts.length === 2) {
                if (strokeDef.type === 'curve') {
                    const mx = (pts[0].x + pts[1].x) / 2;
                    const my = (pts[0].y + pts[1].y) / 2;
                    const dx = pts[1].x - pts[0].x;
                    const dy = pts[1].y - pts[0].y;
                    const len = Math.hypot(dx, dy) || 1;
                    const bend = Math.min(18, len * 0.08);
                    ctx.quadraticCurveTo(mx - dy / len * bend, my + dx / len * bend, pts[1].x, pts[1].y);
                } else {
                    ctx.lineTo(pts[1].x, pts[1].y);
                }
            } else {
                for (let i = 1; i < pts.length - 1; i++) {
                    const mx = (pts[i].x + pts[i + 1].x) / 2;
                    const my = (pts[i].y + pts[i + 1].y) / 2;
                    ctx.quadraticCurveTo(pts[i].x, pts[i].y, mx, my);
                }
                const last = pts[pts.length - 1];
                ctx.lineTo(last.x, last.y);
            }
            return pts;
        }

        function drawCurrentStrokeGuide(curItem) {
            if (!traceGuideCtx || !traceGuideCanvas) return;
            const ctx = traceGuideCtx;
            const size = traceGuideCanvas.width;
            ctx.clearRect(0, 0, size, size);

            const strokes = curItem.strokes || [];
            if (!strokes.length) return;
            const trackWidth = Math.max(20, Math.min(28, size * 0.082));

            const drawTrack = (strokeDef, color, width, dash) => {
                traceStrokePath(ctx, strokeDef, size);
                ctx.strokeStyle = color;
                ctx.lineWidth = width;
                ctx.lineCap = 'round';
                ctx.lineJoin = 'round';
                ctx.setLineDash(dash || []);
                ctx.stroke();
                ctx.setLineDash([]);
            };

            // 未寫筆畫：淺灰軌跡；已完成：淺藍軌跡（使用者藍色筆跡會覆蓋在上方）。
            strokes.forEach((strokeDef, i) => {
                if (i > currentTraceStrokeIndex) drawTrack(strokeDef, '#dbe7ef', trackWidth);
                else if (i < currentTraceStrokeIndex) drawTrack(strokeDef, '#bae6fd', trackWidth);
            });

            const strokeDef = strokes[currentTraceStrokeIndex];
            if (!strokeDef) return;

            // 目前筆畫：深色軌道 + 藍色虛線中心線，和參考圖一樣指出書寫方向。
            drawTrack(strokeDef, '#475569', trackWidth);
            drawTrack(strokeDef, '#38bdf8', Math.max(4, size * 0.016), [1, 11]);

            const pts = (strokeDef.points || []).map(pt => ({ x: pt.x * size, y: pt.y * size }));
            if (pts.length < 2) return;
            const start = pts[0];
            const next = pts[1];
            const end = pts[pts.length - 1];
            const prev = pts[pts.length - 2];
            const startAngle = Math.atan2(next.y - start.y, next.x - start.x);
            const endAngle = Math.atan2(end.y - prev.y, end.x - prev.x);

            // 終點藍色箭頭。
            ctx.save();
            ctx.translate(end.x, end.y);
            ctx.rotate(endAngle);
            ctx.beginPath();
            ctx.moveTo(11, 0);
            ctx.lineTo(-7, -8);
            ctx.lineTo(-7, 8);
            ctx.closePath();
            ctx.fillStyle = '#1cb0f6';
            ctx.fill();
            ctx.restore();

            // 起點藍色圓圈 + 白色方向箭頭。
            ctx.beginPath();
            ctx.arc(start.x, start.y, Math.max(16, size * 0.056), 0, Math.PI * 2);
            ctx.fillStyle = '#1cb0f6';
            ctx.fill();
            ctx.save();
            ctx.translate(start.x, start.y);
            ctx.rotate(startAngle);
            ctx.strokeStyle = '#ffffff';
            ctx.lineWidth = 4;
            ctx.lineCap = 'round';
            ctx.lineJoin = 'round';
            ctx.beginPath();
            ctx.moveTo(-8, 0);
            ctx.lineTo(7, 0);
            ctx.moveTo(1, -6);
            ctx.lineTo(8, 0);
            ctx.lineTo(1, 6);
            ctx.stroke();
            ctx.restore();
        }

        function redrawTrace() {
            if (!currentTraceCtx || !currentTraceCanvas) return;
            currentTraceCtx.clearRect(0, 0, currentTraceCanvas.width, currentTraceCanvas.height);
            currentTraceCtx.lineWidth = Math.max(12, Math.min(16, currentTraceCanvas.width * 0.045));
            currentTraceCtx.lineCap = 'round';
            currentTraceCtx.lineJoin = 'round';
            currentTraceCtx.strokeStyle = '#1cb0f6';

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
                    drawCurrentStrokeGuide(curItem);
                } else {
                    feedbackElem.innerText = "✔ 這一筆正確！接著沿藍色虛線寫下一筆。";
                    feedbackElem.style.color = "#0284c7";
                    drawCurrentStrokeGuide(curItem);
                }
            } else {
                traceStrokes.pop();
                redrawTrace();
                playSfx('warning');   // 筆劃不正確

                if (!isStartClose) {
                    feedbackElem.innerText = "❌ 起點位置有偏差，請由藍色箭頭圓圈起筆！";
                } else if (!isDirectionOk) {
                    feedbackElem.innerText = "❌ 書寫方向反了喔，請沿箭頭方向書寫！";
                } else {
                    feedbackElem.innerText = "❌ 軌跡不太對，再沿著筆畫軌道試一次！";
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
                feedbackElem.innerText = "已回復上一筆，沿藍色虛線重新書寫。";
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
            feedbackElem.innerText = "已重寫，沿藍色虛線由箭頭起點書寫。";
            feedbackElem.style.color = "#0284c7";
        }

        function startTraceChallenge() {
            stopSpeechRecognition();
            stopChallengeTimer();
            revokeUserAudioUrl();

            const alphabetList = (window.ALPHABET_TRACE_DATA && ALPHABET_TRACE_DATA[currentConfig.category]) || [];
            traceQuestions = alphabetList.filter(item => 
                String(Number(item.unit_id)) === String(Number(currentConfig.unit_id)) && 
                String(Number(item.lesson)) === String(Number(currentConfig.lesson))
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
            byId('btn-finish-trace').style.display = 'none';

            const feedbackElem = byId('lbl-trace-feedback');
            feedbackElem.innerText = "沿著藍色虛線，由箭頭起點書寫";
            feedbackElem.style.color = "#0284c7";

            const submitBtn = byId('btn-submit-trace');
            if (submitBtn) {
                submitBtn.disabled = false;
                submitBtn.style.opacity = '1';
                submitBtn.style.visibility = 'visible';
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
                submitBtn.style.visibility = 'hidden';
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
