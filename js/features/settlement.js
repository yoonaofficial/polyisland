/*
 * settlement.js — 通關結算視窗與煙火動畫（首屏載入）
 * 分數/金幣/XP 的計算在 challenge-flow.js 與 progress-rewards.js，這裡只負責呈現。
 */

        function triggerFireworks(durationMs = 3500) {
            const canvas = byId('settlement-canvas');
            if (!canvas) return;
            const ctx = canvas.getContext('2d');
            canvas.width = window.innerWidth;
            canvas.height = window.innerHeight;

            if (fireworksAnimationId) {
                cancelAnimationFrame(fireworksAnimationId);
                fireworksAnimationId = null;
            }

            const particles = [];
            const colors = ['#f59e0b', '#1cb0f6', '#58cc02', '#ff4b4b', '#ec4899', '#8b5cf6', '#eab308'];

            function createFirework(x, y) {
                for (let i = 0; i < 22; i++) {
                    const angle = Math.random() * Math.PI * 2;
                    const speed = Math.random() * 5 + 2;
                    particles.push({
                        x: x, y: y,
                        vx: Math.cos(angle) * speed,
                        vy: Math.sin(angle) * speed,
                        size: Math.random() * 4 + 2,
                        color: colors[Math.floor(Math.random() * colors.length)],
                        alpha: 1, decay: Math.random() * 0.015 + 0.015
                    });
                }
            }

            const startTime = Date.now();
            let lastBurst = 0;

            function animate() {
                ctx.clearRect(0, 0, canvas.width, canvas.height);
                const now = Date.now();

                if (!document.hidden && now - startTime < durationMs && now - lastBurst > 340) {
                    createFirework(canvas.width * 0.2 + Math.random() * (canvas.width * 0.6), canvas.height * 0.15 + Math.random() * (canvas.height * 0.35));
                    lastBurst = now;
                }

                for (let i = particles.length - 1; i >= 0; i--) {
                    const p = particles[i];
                    p.x += p.vx;
                    p.y += p.vy;
                    p.vy += 0.06;
                    p.alpha -= p.decay;

                    if (p.alpha <= 0) particles.splice(i, 1);
                    else {
                        ctx.globalAlpha = Math.max(0, p.alpha);
                        ctx.fillStyle = p.color;
                        ctx.beginPath();
                        ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
                        ctx.fill();
                    }
                }

                if (particles.length > 0 || (now - startTime < durationMs)) {
                    fireworksAnimationId = requestAnimationFrame(animate);
                } else {
                    ctx.globalAlpha = 1;
                    ctx.clearRect(0, 0, canvas.width, canvas.height);
                    fireworksAnimationId = null;
                }
            }
            animate();
        }

        function launchSettlementModal(data) {
            const { finalScore, starInfo, elapsedSeconds, bestTime, accuracy, gainedXp, gainedCoins, entryCost, coinCapNote, globalBest } = data;
            const starsCount = starInfo.stars;
            ladderRenderSettlement(data.ladder || { weakCount: 0 });

            playSfx(starsCount >= 1 ? 'win' : 'lost');   // 過關 / 沒過關音效

            setText(byId('lbl-settlement-score'), `${finalScore} 分`);

            // 答題率（百分比）
            const accuracyValue = (typeof accuracy === 'number') ? accuracy : finalScore;
            setText(byId('lbl-settlement-accuracy'), `${accuracyValue}%`);

            // 獲得經驗值
            const xpElem = byId('lbl-settlement-xp');
            const xpValue = Number(gainedXp) || 0;
            xpElem.innerText = (xpValue > 0) ? `+${xpValue} XP` : (starsCount >= 1 ? "+0 XP" : "+0 XP（需至少一星）");

            // 獲得金幣
            const coinElem = byId('lbl-settlement-coins');
            if (coinElem) {
                const coinValue = Number(gainedCoins) || 0;
                const costSuffix = (Number(entryCost) > 0) ? `（進入花費 -${entryCost}）` : '';
                coinElem.innerText = ((coinValue > 0) ? `+${coinValue}` : (starsCount >= 1 ? "+0" : "+0（需至少一星）")) + costSuffix + (coinCapNote || '');
            }

            // 通關時間：至少一顆星才會記錄
            setText(byId('lbl-settlement-time'), (starsCount >= 1) ? formatDurationCN(elapsedSeconds, '--') : "未記錄（需至少一星）");
            setText(byId('lbl-settlement-best-time'), formatDurationCN(bestTime, '--'));

            // 全站最快
            const globalElem = byId('lbl-settlement-global-best');
            if (globalBest && globalBest.time > 0) {
                const holder = globalBest.isMine ? '你' : globalBest.name;
                const isNewRecord = (starsCount >= 1 && globalBest.isMine && Number(elapsedSeconds) > 0 && Number(elapsedSeconds) <= globalBest.time);
                globalElem.innerText = `${formatDurationCN(globalBest.time)}（${holder}）${isNewRecord ? ' 🏆新紀錄！' : ''}`;
            } else {
                globalElem.innerText = '--';
            }

            const titleElem = byId('lbl-settlement-title');
            const subElem = byId('lbl-settlement-subtitle');

            if (starsCount === 3) {
                titleElem.innerText = "🏆 完美滿分！";
                subElem.innerText = "太神啦！獲得三星榮譽 ⭐⭐⭐";
            } else if (starsCount === 2) {
                titleElem.innerText = "🎉 表現優異！";
                subElem.innerText = "獲得二星榮譽 ⭐⭐";
            } else if (starsCount === 1) {
                titleElem.innerText = "👍 挑戰成功！";
                subElem.innerText = "獲得一星榮譽 ⭐";
            } else {
                titleElem.innerText = "挑戰失敗❤️‍🩹";
                subElem.innerText = "再接再厲！";
            }

            for (let i = 1; i <= 3; i++) {
                const starElem = byId(`settlement-star-${i}`);
                if (starElem) {
                    starElem.className = 'fa-solid fa-star settlement-star';
                    if (i <= starsCount) starElem.classList.add('active', `star-anim-${i}`);
                    else starElem.classList.add('inactive');
                }
            }

            openModal('modal-challenge-settlement');
            hideQuestionViewsBehindSettlement();
            if (starsCount > 0) triggerFireworks(3500);
        }

        const SETTLEMENT_QUESTION_PAGES = [
            'step-quiz-shadow',
            'step-quiz-word-shadow',
            'step-quiz-word-choice',
            'step-quiz-blocks',
            'step-quiz-sentence-chat',
            'step-quiz-trace',
            'step-quiz-ld-card'
        ];

        function isSettlementOpen() {
            const modal = byId('modal-challenge-settlement');
            return !!(modal && modal.classList && modal.classList.contains('show'));
        }

        function hideQuestionViewsBehindSettlement() {
            SETTLEMENT_QUESTION_PAGES.forEach(id => {
                const page = byId(id);
                if (!page) return;
                page.classList.remove('active');
                page.setAttribute('aria-hidden', 'true');
            });
            document.querySelectorAll('.btn-nav-next').forEach(btn => {
                btn.style.display = 'none';
                btn.disabled = true;
            });
        }

        function restoreQuestionViewsAfterSettlement() {
            SETTLEMENT_QUESTION_PAGES.forEach(id => {
                const page = byId(id);
                if (page) page.removeAttribute('aria-hidden');
            });
            document.querySelectorAll('.btn-nav-next').forEach(btn => {
                btn.disabled = false;
            });
        }

        function closeSettlementAndReturn() {
            if (fireworksAnimationId) {
                cancelAnimationFrame(fireworksAnimationId);
                fireworksAnimationId = null;
            }
            const canvas = byId('settlement-canvas');
            if (canvas) {
                const ctx = canvas.getContext('2d');
                ctx.clearRect(0, 0, canvas.width, canvas.height);
            }
            closeModal('modal-challenge-settlement');
            renderAllLessonsForLevel(currentConfig.level);
            goToStep('step-lesson');
        }

