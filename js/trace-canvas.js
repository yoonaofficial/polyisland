/* ================= 字母臨摹 Canvas 控制與筆劃評判 (新版筆畫痕跡樣式) ================= */
function sampleStrokePoints(stroke, size, stepsPerSegment = 18) {
    const pts = (stroke.points || []).map(p => ({ x: p.x * size, y: p.y * size }));
    if (pts.length <= 2 || stroke.type === "line" || stroke.type === "bend") {
        return pts;
    }
    const sampled = [pts[0]];
    for (let i = 1; i < pts.length - 1; i++) {
        const xc = (pts[i].x + pts[i + 1].x) / 2;
        const yc = (pts[i].y + pts[i + 1].y) / 2;
        for (let t = 1; t <= stepsPerSegment; t++) {
            const u = t / stepsPerSegment;
            const x = (1 - u) * (1 - u) * pts[i - 1].x + 2 * (1 - u) * u * pts[i].x + u * u * xc;
            const y = (1 - u) * (1 - u) * pts[i - 1].y + 2 * (1 - u) * u * pts[i].y + u * u * yc;
            sampled.push({ x, y });
        }
    }
    sampled.push(pts[pts.length - 1]);
    return sampled;
}

function traceSmoothPath(ctx, pts) {
    if (!pts || !pts.length) return;
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) {
        ctx.lineTo(pts[i].x, pts[i].y);
    }
}

function initTraceCanvas(curItem) {
    const container = document.getElementById('trace-canvas-container');
    if (!container) return;
    const size = Math.min(280, window.innerWidth - 64);
    container.innerHTML = `
        <canvas id="trace-bg-canvas" width="${size}" height="${size}" style="position:absolute; top:0; left:0; pointer-events:none;"></canvas>
        <canvas id="trace-guide-canvas" width="${size}" height="${size}" style="position:absolute; top:0; left:0; pointer-events:none;"></canvas>
        <canvas id="trace-draw-canvas" width="${size}" height="${size}" style="position:relative; touch-action:none; display:block;"></canvas>
    `;

    const bgCanvas = document.getElementById('trace-bg-canvas');
    const bgCtx = bgCanvas.getContext('2d');
    bgCtx.fillStyle = '#131f24';
    bgCtx.fillRect(0, 0, size, size);

    // 十字虛線輔助線
    bgCtx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
    bgCtx.lineWidth = 2;
    bgCtx.setLineDash([7, 7]);
    bgCtx.beginPath();
    bgCtx.moveTo(size / 2, 12); bgCtx.lineTo(size / 2, size - 12);
    bgCtx.moveTo(12, size / 2); bgCtx.lineTo(size - 12, size / 2);
    bgCtx.stroke();
    bgCtx.setLineDash([]);

    // 深灰色筆畫軌道（筆畫痕跡）
    const trackWidth = Math.max(18, size * 0.068);
    if (curItem.strokes && curItem.strokes.length) {
        curItem.strokes.forEach(stroke => {
            const pts = sampleStrokePoints(stroke, size);
            bgCtx.save();
            traceSmoothPath(bgCtx, pts);
            bgCtx.strokeStyle = '#3b4b54';
            bgCtx.lineWidth = trackWidth;
            bgCtx.lineCap = 'round';
            bgCtx.lineJoin = 'round';
            bgCtx.stroke();
            bgCtx.restore();
        });
    }

    traceGuideCanvas = document.getElementById('trace-guide-canvas');
    traceGuideCtx = traceGuideCanvas.getContext('2d');

    currentTraceCanvas = document.getElementById('trace-draw-canvas');
    currentTraceCtx = currentTraceCanvas.getContext('2d');
    traceStrokes = [];
    currentTraceStrokeIndex = 0;

    drawCurrentStrokeGuide(curItem);

    const getPos = (e) => {
        const rect = currentTraceCanvas.getBoundingClientRect();
        const clientX = e.touches ? e.touches[0].clientX : e.clientX;
        const clientY = e.touches ? e.touches[0].clientY : e.clientY;
        return {
            x: (clientX - rect.left) / rect.width,
            y: (clientY - rect.top) / rect.height,
            px: clientX - rect.left,
            py: clientY - rect.top
        };
    };

    const startDraw = (e) => {
        if (isCurrentQuestionAnswered) return;
        e.preventDefault();
        isDrawingTrace = true;
        traceStrokes.push([getPos(e)]);
        redrawTrace();
    };

    const drawMove = (e) => {
        if (!isDrawingTrace || isCurrentQuestionAnswered) return;
        e.preventDefault();
        traceStrokes[traceStrokes.length - 1].push(getPos(e));
        redrawTrace();
    };

    const endDraw = () => {
        if (!isDrawingTrace) return;
        isDrawingTrace = false;
        onStrokeFinished(curItem);
    };

    currentTraceCanvas.onmousedown = startDraw;
    currentTraceCanvas.onmousemove = drawMove;
    window.onmouseup = endDraw;
    currentTraceCanvas.ontouchstart = startDraw;
    currentTraceCanvas.ontouchmove = drawMove;
    currentTraceCanvas.ontouchend = endDraw;
}

function drawCurrentStrokeGuide(curItem) {
    if (!traceGuideCtx || !traceGuideCanvas) return;
    const size = traceGuideCanvas.width;
    traceGuideCtx.clearRect(0, 0, size, size);

    const strokes = curItem.strokes;
    if (!strokes || !strokes[currentTraceStrokeIndex]) return;

    const pts = sampleStrokePoints(strokes[currentTraceStrokeIndex], size);
    if (pts.length < 2) return;

    const start = pts[0];
    const end = pts[pts.length - 1];
    const prev = pts[Math.max(0, pts.length - 2)];
    const angleEnd = Math.atan2(end.y - prev.y, end.x - prev.x);
    const angleStart = Math.atan2(pts[1].y - start.y, pts[1].x - start.x);

    // 藍色虛線引導路徑
    traceGuideCtx.save();
    traceSmoothPath(traceGuideCtx, pts);
    traceGuideCtx.strokeStyle = '#1cb0f6';
    traceGuideCtx.lineWidth = 6;
    traceGuideCtx.lineCap = 'round';
    traceGuideCtx.lineJoin = 'round';
    traceGuideCtx.setLineDash([10, 10]);
    traceGuideCtx.stroke();
    traceGuideCtx.restore();

    // 終點三角形箭頭
    traceGuideCtx.save();
    traceGuideCtx.translate(end.x, end.y);
    traceGuideCtx.rotate(angleEnd);
    traceGuideCtx.fillStyle = '#1cb0f6';
    traceGuideCtx.beginPath();
    traceGuideCtx.moveTo(10, 0);
    traceGuideCtx.lineTo(-8, -7);
    traceGuideCtx.lineTo(-8, 7);
    traceGuideCtx.closePath();
    traceGuideCtx.fill();
    traceGuideCtx.restore();

    // 起點藍色圓形 + 白色箭頭
    traceGuideCtx.save();
    traceGuideCtx.translate(start.x, start.y);
    traceGuideCtx.fillStyle = '#1cb0f6';
    traceGuideCtx.beginPath();
    traceGuideCtx.arc(0, 0, 15, 0, Math.PI * 2);
    traceGuideCtx.fill();

    traceGuideCtx.rotate(angleStart);
    traceGuideCtx.strokeStyle = '#ffffff';
    traceGuideCtx.lineWidth = 3;
    traceGuideCtx.lineCap = 'round';
    traceGuideCtx.lineJoin = 'round';
    traceGuideCtx.beginPath();
    traceGuideCtx.moveTo(-6, 0);
    traceGuideCtx.lineTo(6, 0);
    traceGuideCtx.moveTo(1, -5);
    traceGuideCtx.lineTo(6, 0);
    traceGuideCtx.lineTo(1, 5);
    traceGuideCtx.stroke();
    traceGuideCtx.restore();
}

function redrawTrace() {
    if (!currentTraceCtx || !currentTraceCanvas) return;
    const size = currentTraceCanvas.width;
    currentTraceCtx.clearRect(0, 0, size, size);
    const trackWidth = Math.max(18, size * 0.068);

    currentTraceCtx.lineWidth = trackWidth * 0.85;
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
    const feedbackElem = document.getElementById('lbl-trace-feedback');

    if (!strokesDef || strokesDef.length === 0) {
        feedbackElem.innerText = "已收錄筆劃，請繼續書寫或點擊完成！";
        feedbackElem.style.color = "#0284c7";
        return;
    }

    const currentDrawnStroke = traceStrokes[traceStrokes.length - 1];
    if (!currentDrawnStroke || currentDrawnStroke.length < 3) {
        traceStrokes.pop();
        redrawTrace();
        feedbackElem.innerText = "劃痕太短囉，請沿著藍色箭頭方向描寫！";
        feedbackElem.style.color = "#ff4b4b";
        return;
    }

    const expectedStroke = strokesDef[currentTraceStrokeIndex];
    if (!expectedStroke) {
        feedbackElem.innerText = "已完成所有筆畫，請點擊驗證筆畫並完成！";
        feedbackElem.style.color = "#58cc02";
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
        if (currentTraceStrokeIndex >= strokesDef.length) {
            feedbackElem.innerText = "筆順與形狀完全正確！太棒了！";
            feedbackElem.style.color = "#58cc02";
            if (traceGuideCtx && traceGuideCanvas) {
                traceGuideCtx.clearRect(0, 0, traceGuideCanvas.width, traceGuideCanvas.height);
            }
        } else {
            feedbackElem.innerText = `第 ${currentTraceStrokeIndex} 筆正確！請繼續下一筆。`;
            feedbackElem.style.color = "#0284c7";
            drawCurrentStrokeGuide(curItem);
        }
    } else {
        traceStrokes.pop();
        redrawTrace();
        if (typeof playSfx === 'function') playSfx('warning');
        feedbackElem.innerText = "請沿著藍色箭頭方向描寫！";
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
        drawCurrentStrokeGuide(cur);
        const feedbackElem = document.getElementById('lbl-trace-feedback');
        if (feedbackElem) {
            feedbackElem.innerText = "已回復上一筆，請沿著藍色箭頭繼續描寫。";
            feedbackElem.style.color = "#0284c7";
        }
    }
}

function traceReset() {
    if (isCurrentQuestionAnswered) return;
    traceStrokes = [];
    currentTraceStrokeIndex = 0;
    redrawTrace();
    const cur = traceQuestions[traceIndex];
    if (cur) drawCurrentStrokeGuide(cur);
    const feedbackElem = document.getElementById('lbl-trace-feedback');
    if (feedbackElem) {
        feedbackElem.innerText = "畫布已重置，請沿著藍色箭頭方向描寫。";
        feedbackElem.style.color = "#0284c7";
    }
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

    document.getElementById('lbl-trace-progress').innerText = `${traceIndex + 1} / ${traceQuestions.length}`;
    document.getElementById('lbl-trace-char-title').innerText = cur.name || cur.char;
    document.getElementById('btn-trace-next').style.display = 'none';

    const feedbackElem = document.getElementById('lbl-trace-feedback');
    feedbackElem.innerText = "請沿著藍色箭頭方向描寫";
    feedbackElem.style.color = "#0284c7";

    const submitBtn = document.getElementById('btn-submit-trace');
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
    const feedbackElem = document.getElementById('lbl-trace-feedback');

    if (strokesDef && strokesDef.length > 0) {
        if (currentTraceStrokeIndex < strokesDef.length) {
            feedbackElem.innerText = `尚未完成全部筆畫！目前完成 ${currentTraceStrokeIndex} / ${strokesDef.length} 筆。`;
            feedbackElem.style.color = "#ff4b4b";
            return;
        }
    } else if (traceStrokes.length === 0) {
        feedbackElem.innerText = "請先在格子內描寫喔！";
        feedbackElem.style.color = "#ff4b4b";
        return;
    }

    const submitBtn = document.getElementById('btn-submit-trace');
    if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.style.opacity = '0.6';
    }

    if (typeof playSfx === 'function') playSfx('correct');
    feedbackElem.innerText = "臨摹判定完全正確！恭喜通關！";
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
