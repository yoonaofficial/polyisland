/* ================= 大地圖路線繪製、關卡切換、計時器與結算煙火動畫 ================= */
function getItemField(item, fieldName) {
    if (!item) return '';
    const f = String(fieldName).toLowerCase().replace(/[\s_\-]/g, '');
    if (Array.isArray(item)) {
        if (f === 'id') return item[0] !== undefined ? String(item[0]) : '';
        if (f === 'level' || f === 'lvl') return String(item[1] || '');
        if (f === 'unitid' || f === 'unit') return String(item[2] || '');
        if (f === 'lesson' || f === 'stage') return String(item[3] || '');
        if (f === 'text' || f === 'fulltext') return String(item[4] || '');
        if (f === 'voice') return String(item[10] || '');
        return '';
    }
    if (f === 'lesson' || f === 'stage') return String(item.lesson || item.stage || '');
    if (f === 'unitid' || f === 'unit') return String(item.unit_id || item.unitid || item.unit || '');
    if (f === 'level' || f === 'lvl') return String(item.level || item.lvl || '');
    return item[fieldName] !== undefined ? String(item[fieldName]) : (item[f] !== undefined ? String(item[f]) : '');
}

function normalizeLevelStr(val) {
    if (!val) return "";
    let s = String(val).trim().toUpperCase().replace(/[\s_\-\/]/g, '');
    return (s === 'JLPT' || s === 'TOPIK' || s === 'JLPTTOPIK') ? 'JLPTTOPIK' : s;
}

function calculateStars(score) {
    if (score >= 90) return { stars: 3, label: '⭐⭐⭐' };
    if (score >= 71) return { stars: 2, label: '⭐⭐' };
    if (score >= 51) return { stars: 1, label: '⭐' };
    return { stars: 0, label: '未達成' };
}

function getRecordKey(lesson, mode, chalType, unitId = null) {
    const actualUnit = unitId || currentConfig.unit_id;
    return `${currentConfig.category}_${currentConfig.level}_${actualUnit}_${lesson}_${mode}_${chalType}`;
}

function getStoredBestRecord(lesson, mode, chalType, unitId = null) {
    const key = getRecordKey(lesson, mode, chalType, unitId);
    const userScores = (window.currentUserData && window.currentUserData.modeScores) || {};
    if (userScores[key]) return userScores[key];
    try { return JSON.parse(localStorage.getItem(`score_${key}`) || 'null'); } catch (e) { return null; }
}

function goToStep(stepId) {
    if (typeof stopSpeechRecognition === 'function') stopSpeechRecognition();
    if (typeof revokeUserAudioUrl === 'function') revokeUserAudioUrl();
    if (!stepId.startsWith('step-quiz-') && stepId !== 'step-grammar' && typeof clearIdleTimer === 'function') {
        clearIdleTimer();
    }
    document.querySelectorAll('.gear-dropdown').forEach(d => d.classList.remove('show'));
    document.querySelectorAll('.step-page').forEach(page => page.classList.remove('active'));
    const targetPage = document.getElementById(stepId);
    if (targetPage) targetPage.classList.add('active');

    const isWelcome = (stepId === 'step-welcome');
    const isDoingQuiz = stepId.startsWith('step-quiz-') || stepId === 'step-grammar';
    const metaBar = document.getElementById('app-user-meta-bar');
    if (metaBar) metaBar.style.display = (isWelcome || isDoingQuiz) ? 'none' : 'flex';
    const bottomBar = document.getElementById('app-bottom-bar');
    if (bottomBar) bottomBar.style.display = (stepId === 'step-lesson') ? 'flex' : 'none';
}

function showIslandLoading(subText = "島嶼生成中，正在同步最新地圖...", progressPct = 30) {
    const overlay = document.getElementById('game-loading-overlay');
    const subElem = document.getElementById('lbl-island-loading-sub');
    const bar = document.getElementById('island-loading-bar');
    if (overlay) {
        overlay.classList.add('show');
        if (subElem) subElem.innerText = subText;
        if (bar) bar.style.width = `${progressPct}%`;
    }
}

function updateIslandLoading(subText, progressPct) {
    const subElem = document.getElementById('lbl-island-loading-sub');
    const bar = document.getElementById('island-loading-bar');
    if (subElem) subElem.innerText = subText;
    if (bar) bar.style.width = `${progressPct}%`;
}

function hideIslandLoading() {
    const bar = document.getElementById('island-loading-bar');
    if (bar) bar.style.width = '100%';
    setTimeout(() => {
        const overlay = document.getElementById('game-loading-overlay');
        if (overlay) overlay.classList.remove('show');
    }, 300);
}

function startChallengeTimer(targetModeKey) {
    stopChallengeTimer();
    challengeTimeRemaining = 300;
    const badgeElem = document.getElementById(`lbl-timer-${targetModeKey}`);
    const barWrapper = document.getElementById(`bar-wrapper-${targetModeKey}`);
    const barElem = document.getElementById(`bar-progress-${targetModeKey}`);
    if (!badgeElem || !barWrapper || !barElem) return;
    badgeElem.style.display = 'inline-block';
    barWrapper.style.display = 'block';
    barElem.style.width = '100%';
    challengeTimerInterval = setInterval(() => {
        challengeTimeRemaining--;
        if (challengeTimeRemaining <= 0) {
            stopChallengeTimer();
            alert("時間到！300 秒挑戰已結束。");
            goToStep('step-lesson');
        } else {
            const mins = Math.floor(challengeTimeRemaining / 60);
            const secs = challengeTimeRemaining % 60;
            badgeElem.innerText = `⏱ ${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
            barElem.style.width = `${(challengeTimeRemaining / 300) * 100}%`;
        }
    }, 1000);
}

function stopChallengeTimer() {
    if (challengeTimerInterval) { clearInterval(challengeTimerInterval); challengeTimerInterval = null; }
    ['shadow', 'chat', 'blocks', 'word-shadow', 'word-choice'].forEach(k => {
        const badge = document.getElementById(`lbl-timer-${k}`);
        const wrapper = document.getElementById(`bar-wrapper-${k}`);
        if (badge) badge.style.display = 'none';
        if (wrapper) wrapper.style.display = 'none';
    });
}

function clearIdleTimer() {
    if (idleTimer) { clearTimeout(idleTimer); idleTimer = null; }
}

function triggerFireworks(durationMs = 3500) {
    const canvas = document.getElementById('settlement-canvas');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;
    if (fireworksAnimationId) cancelAnimationFrame(fireworksAnimationId);
    const particles = [];
    const colors = ['#f59e0b', '#1cb0f6', '#58cc02', '#ff4b4b', '#ec4899', '#8b5cf6'];
    const startTime = Date.now();
    let lastBurst = 0;

    function createFirework(x, y) {
        for (let i = 0; i < 35; i++) {
            const angle = Math.random() * Math.PI * 2;
            const speed = Math.random() * 5 + 2;
            particles.push({
                x, y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed,
                size: Math.random() * 4 + 2, color: colors[Math.floor(Math.random() * colors.length)],
                alpha: 1, decay: Math.random() * 0.015 + 0.015
            });
        }
    }

    function animate() {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        const now = Date.now();
        if (now - startTime < durationMs && now - lastBurst > 280) {
            createFirework(canvas.width * (0.2 + Math.random() * 0.6), canvas.height * (0.15 + Math.random() * 0.35));
            lastBurst = now;
        }
        for (let i = particles.length - 1; i >= 0; i--) {
            const p = particles[i];
            p.x += p.vx; p.y += p.vy; p.vy += 0.06; p.alpha -= p.decay;
            if (p.alpha <= 0) particles.splice(i, 1);
            else {
                ctx.save(); ctx.globalAlpha = p.alpha; ctx.fillStyle = p.color;
                ctx.beginPath(); ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2); ctx.fill(); ctx.restore();
            }
        }
        if (particles.length > 0 || now - startTime < durationMs) {
            fireworksAnimationId = requestAnimationFrame(animate);
        } else {
            ctx.clearRect(0, 0, canvas.width, canvas.height);
            fireworksAnimationId = null;
        }
    }
    animate();
}

function drawRoadmapSvgPath() {
    const svg = document.getElementById('roadmap-svg-canvas');
    const container = document.getElementById('roadmap-main-area');
    const btns = Array.from(document.querySelectorAll('.candy-node-btn'));
    if (!svg || !container || btns.length < 2) return;
    svg.setAttribute('width', container.offsetWidth);
    svg.setAttribute('height', container.offsetHeight);
    const containerRect = container.getBoundingClientRect();
    const points = btns.map(b => {
        const r = b.getBoundingClientRect();
        return { x: r.left + r.width / 2 - containerRect.left, y: r.top + r.height / 2 - containerRect.top + container.scrollTop };
    });
    let pathD = `M ${points[0].x} ${points[0].y}`;
    for (let i = 0; i < points.length - 1; i++) {
        const p1 = points[i], p2 = points[i + 1];
        const cy = (p1.y + p2.y) / 2;
        pathD += ` C ${p1.x} ${cy}, ${p2.x} ${cy}, ${p2.x} ${p2.y}`;
    }
    svg.innerHTML = `<path d="${pathD}" fill="none" stroke="#bae6fd" stroke-width="18" stroke-linecap="round" />` +
                    `<path d="${pathD}" fill="none" stroke="#0284c7" stroke-width="8" stroke-linecap="round" stroke-dasharray="14 10" />`;
}

function resetChallengeProgress() {
    passedSubQuestions.clear();
    currentChallengeScore = 0;
    document.querySelectorAll('.btn-finish-challenge').forEach(btn => btn.style.display = 'none');
    document.querySelectorAll('.btn-nav-next').forEach(btn => btn.style.display = 'none');
}

function markQuestionAnswered(qIndex) {
    isCurrentQuestionAnswered = true;
    if (!passedSubQuestions.has(qIndex)) {
        passedSubQuestions.add(qIndex);
        currentChallengeScore = Math.min(100, Math.round(passedSubQuestions.size * pointsPerQuestion));
    }
    if (qIndex >= totalChallengeQuestions - 1) {
        document.querySelectorAll('.btn-finish-challenge').forEach(btn => btn.style.display = 'block');
        document.querySelectorAll('.btn-nav-next').forEach(btn => btn.style.display = 'none');
    } else {
        const nextBtnId = (currentConfig.mode === 'shadow') ? 'btn-next' :
                          (currentConfig.mode === 'blocks') ? 'btn-block-next' :
                          (currentConfig.mode === 'sentence_chat') ? 'btn-chat-next' :
                          (currentConfig.mode === 'trace') ? 'btn-trace-next' :
                          (currentConfig.mode === 'word_shadow') ? 'btn-word-shadow-next' : 'btn-word-choice-next';
        const nextBtn = document.getElementById(nextBtnId);
        if (nextBtn) nextBtn.style.display = 'inline-block';
    }
}
