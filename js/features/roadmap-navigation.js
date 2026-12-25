/*
 * roadmap-navigation.js — 島嶼地圖、程度/階段選擇、Modal 與畫面切換（首屏載入）
 * 入口：renderAllLessonsForLevel、goToStep、selectLevel、openModal/closeModal。
 * 題目是否存在由 core/01-performance.js 的索引回答，不要在這裡重新掃描全部題庫。
 */

        let __lastGuideMode = '';
        let __islandLoadingHideTimer = null;
        let __lastFlagCategory = '';
        let __stagePillsSignature = '';
        let __lastRoadmapRenderKey = '';
        let __roadmapButtons = [];
        let __roadmapCurrentNode = null;
        let __lastRoadmapPathKey = '';
        let __traceDataRequested = false;
        let __activeStepId = 'step-welcome';
        let __levelMenuSignature = '';

            function openGuideModesModal() { openModal('modal-guide-modes'); }
            function openGuideDetail(modeKey, modeTitle) {
                closeModal('modal-guide-modes');
                if (__lastGuideMode !== modeKey) {
                    __lastGuideMode = modeKey;
                    const detail = GUIDE_DETAILS_MAP[modeKey] || {
                        title: `${modeTitle} 玩法說明`,
                        content: `<strong>1.</strong> 點選關卡進入挑戰。<br><strong>2.</strong> 依照指引作答。<br><strong>3.</strong> 通關並累積經驗值！`
                    };
                    setHtmlIfChanged(byId('lbl-guide-detail-title'), detail.title);
                    setHtmlIfChanged(byId('guide-detail-content-box'), detail.content);
                }
                openModal('modal-guide-detail');
            }

            function backToGuideModes() {
                closeModal('modal-guide-detail');
                openModal('modal-guide-modes');
            }

            function showIslandLoading(subText = "🏝️ 島嶼生成中，正在同步最新地圖...", progressPct = 30) {
                if (__islandLoadingHideTimer) {
                    clearTimeout(__islandLoadingHideTimer);
                    __islandLoadingHideTimer = null;
                }
                const overlay = byId('game-loading-overlay');
                if (!overlay) return;
                setClass(overlay, 'show', true);
                setText(byId('lbl-island-loading-sub'), subText);
                const bar = byId('island-loading-bar');
                if (bar && bar.style.width !== `${progressPct}%`) bar.style.width = `${progressPct}%`;
            }

            function updateIslandLoading(subText, progressPct) {
                setText(byId('lbl-island-loading-sub'), subText);
                const bar = byId('island-loading-bar');
                if (bar && bar.style.width !== `${progressPct}%`) bar.style.width = `${progressPct}%`;
            }

            function hideIslandLoading() {
                const bar = byId('island-loading-bar');
                if (bar && bar.style.width !== '100%') bar.style.width = '100%';
                if (__islandLoadingHideTimer) clearTimeout(__islandLoadingHideTimer);
                __islandLoadingHideTimer = setTimeout(() => {
                    __islandLoadingHideTimer = null;
                    setClass(byId('game-loading-overlay'), 'show', false);
                }, 300);
            }

            function updateUserFlagIcon() {
                if (__lastFlagCategory === currentConfig.category) return;
                __lastFlagCategory = currentConfig.category;
                const flagMap = { 'korean': '🇰🇷', 'japanese': '🇯🇵', 'english': '🇺🇸' };
                setText(byId('lbl-user-flag'), flagMap[currentConfig.category] || '🌐');
            }

        function renderAllLessonsForLevel(level) {
            const targetLevelNormalized = normalizeLevelStr(level);
            setText(byId('lbl-lesson-unit'), `Level ${level} 冒險地圖`);
            ensureDataIndexes();

            const units = getLevelUnits(targetLevelNormalized);
            const is0ALevel = targetLevelNormalized === '0A';
            const alphabetList = (window.ALPHABET_TRACE_DATA && ALPHABET_TRACE_DATA[currentConfig.category]) || [];

            if (is0ALevel) {
                alphabetList.forEach(item => {
                    const unit = String(item.unit_id);
                    if (unit && !units.includes(unit)) units.push(unit);
                });
                units.sort((a, b) => Number(a) - Number(b));

                // 字母資料改為需要時才載入；載入完成後若還在 0A，再補畫一次地圖。
                if (!window.ALPHABET_TRACE_DATA && !__traceDataRequested) {
                    __traceDataRequested = true;
                    ensureFeature('traceData').then(() => {
                        __lastRoadmapRenderKey = '';
                        if (normalizeLevelStr(currentConfig.level) === '0A') {
                            renderAllLessonsForLevel(currentConfig.level);
                        }
                    }).catch(error => console.warn('字母臨摹資料載入失敗:', error));
                }
            }

            const nodesContainer = byId('roadmap-nodes-list');
            if (units.length === 0) {
                const message = (is0ALevel && !window.ALPHABET_TRACE_DATA)
                    ? '字母課程載入中...'
                    : `目前 ${level} 尚未設定課程內容。`;
                setHtmlIfChanged(nodesContainer, `<div style="color: #6b7280; padding: 40px 0;">${message}</div>`);
                __roadmapButtons = [];
                __roadmapCurrentNode = null;
                return;
            }

            if (!units.includes(String(currentConfig.unit_id))) {
                currentConfig.unit_id = units[0];
            }

            renderStagePills(units);

            const renderKey = [
                currentConfig.category,
                targetLevelNormalized,
                currentConfig.unit_id,
                dataVersion,
                roadmapVersion,
                window.ALPHABET_TRACE_DATA ? 'trace-ready' : 'trace-pending'
            ].join('|');
            if (__lastRoadmapRenderKey === renderKey && nodesContainer && nodesContainer.childElementCount > 0) {
                scheduleRoadmapDrawAndScroll();
                return;
            }
            __lastRoadmapRenderKey = renderKey;
            renderCandyRoadmap(currentConfig.unit_id, units);
        }

        function renderStagePills(units) {
            const pillContainer = byId('container-stage-pills');
            if (!pillContainer) return;
            const signature = units.join(',');
            if (__stagePillsSignature !== signature) {
                __stagePillsSignature = signature;
                const fragment = document.createDocumentFragment();
                units.forEach(u => {
                    const btn = document.createElement('button');
                    btn.className = 'stage-pill-btn';
                    btn.dataset.unitId = String(u);
                    btn.innerText = String(u).padStart(2, '0');
                    btn.onclick = () => openStageFocusModal(u);
                    fragment.appendChild(btn);
                });
                pillContainer.replaceChildren(fragment);
            }
            Array.from(pillContainer.children).forEach(btn => {
                setClass(btn, 'active', btn.dataset.unitId === String(currentConfig.unit_id));
            });
        }

        let __pendingStageUnit = null;
        function enterStageFromFocus() {
            const unitId = __pendingStageUnit;
            closeModal('modal-stage-focus');
            if (unitId && String(unitId) !== String(currentConfig.unit_id)) { currentConfig.unit_id = String(unitId); renderAllLessonsForLevel(currentConfig.level); }
        }
        function openStageFocusModal(unitId) {
            __pendingStageUnit = String(unitId);
            const unitLabel = String(unitId).padStart(2, '0');
            const enterBtn = byId('btn-stage-focus-enter');
            if (enterBtn) enterBtn.innerText = String(unitId) === String(currentConfig.unit_id) ? '回到地圖開始練習' : `開始第 ${unitLabel} 階段`;
            const title = byId('stage-focus-title');
            const list = byId('stage-focus-list');
            if (title) title.innerText = `第 ${unitLabel} 階段重點句型`;
            // 地圖索引已把 unit 正規化（02 -> 2），文法表可能仍是 02，比對前也要正規化，
            // 否則重點句型永遠抓不到、只會顯示「整理中」。
            const normUnit = (typeof __normNumKey === 'function') ? __normNumKey : (v => String(v ?? '').trim());
            const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
            const seen = new Set();
            const items = (globalGrammarData || []).filter(item =>
                normalizeLevelStr(getItemField(item, 'level')) === normalizeLevelStr(currentConfig.level) &&
                normUnit(getItemField(item, 'unit_id')) === normUnit(unitId))
                .sort((a, b) => Number(getItemField(a, 'lesson')) - Number(getItemField(b, 'lesson')))
                .filter(item => {
                    const key = `${normUnit(getItemField(item, 'lesson'))}|${getItemField(item, 'pattern') || getItemField(item, 'title')}`;
                    if (seen.has(key)) return false;
                    seen.add(key);
                    return true;
                });
            if (!items.length) {
                list.innerHTML = '<div style="text-align:center;color:#94a3b8;font-weight:800;padding:16px;">此階段重點句型整理中，先從地圖關卡開始練習</div>';
            } else {
                list.innerHTML = items.map(item => {
                    const lesson = String(getItemField(item, 'lesson')).padStart(2, '0');
                    const dialogs = item.dialogs || [];
                    const first = dialogs[0] || {};
                    const text = getItemField(item, 'pattern') || getItemField(item, 'focus') || getItemField(item, 'focus_pattern') || getItemField(item, 'title') || first.text || first.kr || first.sentence || '';
                    const zh = getItemField(item, 'pattern_zh') || getItemField(item, 'focus_zh') || getItemField(item, 'example') || first.zh_tw || first.zh || first.translation || '';
                    return `<div style="background:#f8fafc;border:2px solid #e2e8f0;border-bottom-width:4px;border-radius:16px;padding:14px;">
                        <div style="font-weight:900;color:#0284c7;">${esc(lesson)} 重點句型</div>
                        ${text ? `<div style="font-size:1.05rem;font-weight:800;color:#1e293b;margin-top:6px;">${esc(text)}</div>` : ''}
                        ${zh ? `<div style="color:#64748b;font-weight:700;margin-top:4px;">${esc(zh)}</div>` : ''}
                    </div>`;
                }).join('');
            }
            openModal('modal-stage-focus');
        }

        function renderCandyRoadmap(unitId, units) {
            const nodesContainer = byId('roadmap-nodes-list');
            const svgCanvas = byId('roadmap-svg-canvas');
            if (!nodesContainer || !svgCanvas) return;

            const targetLevelNormalized = normalizeLevelStr(currentConfig.level);
            const is0ALevel = targetLevelNormalized === '0A';
            const completedSet = new Set((window.currentUserData && window.currentUserData.completedLessons) || []);
            const lessons = getUnitLessons(targetLevelNormalized, unitId);
            const alphabetList = (window.ALPHABET_TRACE_DATA && ALPHABET_TRACE_DATA[currentConfig.category]) || [];
            const traceLessons = new Set();

            if (is0ALevel) {
                alphabetList.forEach(item => {
                    if (String(Number(item.unit_id)) === String(Number(unitId))) {
                        const lesson = String(item.lesson);
                        traceLessons.add(lesson);
                        if (!lessons.includes(lesson)) lessons.push(lesson);
                    }
                });
                lessons.sort((a, b) => Number(a) - Number(b));
            }

            if (lessons.length === 0) {
                setHtmlIfChanged(nodesContainer, '<div style="color: #6b7280; padding: 40px 0;">此階段暫無關卡</div>');
                svgCanvas.innerHTML = '';
                __roadmapButtons = [];
                __roadmapCurrentNode = null;
                return;
            }

            const stageTasks = [];
            lessons.forEach(lesson => {
                const lesStr = String(lesson);
                if (hasIndexedMode('grammar', targetLevelNormalized, unitId, lesStr)) {
                    stageTasks.push({ unitId, lesson: lesStr, mode: 'grammar', title: `${lesStr} 關卡任務`, label: '關卡任務' });
                }
                if (traceLessons.has(lesStr)) {
                    stageTasks.push({ unitId, lesson: lesStr, mode: 'trace', title: `${lesStr} 字母臨摹`, label: '字母臨摹' });
                }
                if (hasIndexedMode('word_shadow', targetLevelNormalized, unitId, lesStr)) {
                    stageTasks.push({ unitId, lesson: lesStr, mode: 'word_shadow', title: `${lesStr} 單字跟讀`, label: '單字跟讀' });
                    stageTasks.push({ unitId, lesson: lesStr, mode: 'word_choice', title: `${lesStr} 單字選擇`, label: '單字選擇' });
                }
                if (hasIndexedMode('shadow', targetLevelNormalized, unitId, lesStr)) {
                    stageTasks.push({ unitId, lesson: lesStr, mode: 'shadow', title: `${lesStr} 句子跟讀`, label: '句子跟讀' });
                }
                if (hasIndexedMode('blocks', targetLevelNormalized, unitId, lesStr)) {
                    stageTasks.push({ unitId, lesson: lesStr, mode: 'blocks', title: `${lesStr} 字塊重組`, label: '字塊重組' });
                }
                if (hasIndexedMode('sentence_chat', targetLevelNormalized, unitId, lesStr)) {
                    stageTasks.push({ unitId, lesson: lesStr, mode: 'sentence_chat', title: `${lesStr} 對話挑戰`, label: '對話挑戰' });
                }
            });

            if (stageTasks.length === 0) {
                setHtmlIfChanged(nodesContainer, '<div style="color: #6b7280; padding: 40px 0;">此階段暫無可挑戰內容</div>');
                svgCanvas.innerHTML = '';
                __roadmapButtons = [];
                __roadmapCurrentNode = null;
                return;
            }

            let currentTaskIndex = stageTasks.length - 1;
            for (let i = 0; i < stageTasks.length; i++) {
                const task = stageTasks[i];
                const key = `${currentConfig.category}_${currentConfig.level}_${unitId}_${task.lesson}_${task.mode}`;
                if (!completedSet.has(key)) {
                    currentTaskIndex = i;
                    break;
                }
            }

            const offsets = ['offset-center', 'offset-left-1', 'offset-left-2', 'offset-left-1', 'offset-center', 'offset-right-1', 'offset-right-2', 'offset-right-1'];
            const fragment = document.createDocumentFragment();
            const recordCache = new Map();
            const getRecord = (lesson, mode, type) => {
                const key = `${lesson}|${mode}|${type}|${unitId}`;
                if (!recordCache.has(key)) recordCache.set(key, getStoredBestRecord(lesson, mode, type, unitId));
                return recordCache.get(key);
            };

            __roadmapButtons = [];
            __roadmapCurrentNode = null;

            stageTasks.forEach((task, idx) => {
                const isCompleted = completedSet.has(`${currentConfig.category}_${currentConfig.level}_${unitId}_${task.lesson}_${task.mode}`);
                const isCurrent = idx === currentTaskIndex;

                let passType = null;
                let passStars = 0;
                // 新版「階梯式」挑戰紀錄優先：1 星藍、2 星綠、3 星黃
                if (LADDER_MODES.includes(task.mode)) {
                    let ldBest = 0;
                    ['ladder', 'ladderd'].forEach(type => {
                        const record = getRecord(task.lesson, task.mode, type);
                        if (record && record.stars > ldBest) ldBest = record.stars;
                    });
                    if (ldBest > 0) {
                        passType = ldBest >= 3 ? 'timed' : (ldBest === 2 ? 'entry' : 'practice');
                        passStars = ldBest;
                    }
                }
                if (passType) {
                    // 已由階梯式紀錄決定
                } else if (task.mode === 'trace') {
                    const record = getRecord(task.lesson, task.mode, 'practice');
                    if (record && record.stars > 0) { passType = 'practice'; passStars = record.stars; }
                } else if (task.mode !== 'grammar') {
                    for (const type of ['timed', 'entry', 'practice']) {
                        const record = getRecord(task.lesson, task.mode, type);
                        if (record && record.stars > 0) { passType = type; passStars = record.stars; break; }
                    }
                }
                if (!passType && isCompleted) passType = 'practice';

                const nodePassClass = passType ? `pass-${passType}` : '';
                const ringHtml = '';
                let starsHtml = '';
                if (passType && passStars > 0) {
                    starsHtml = `<span class="candy-node-stars">${[1, 2, 3].map(n => `<i class="fa-solid fa-star ${n <= passStars ? 'on' : 'off'}"></i>`).join('')}</span>`;
                } else if (passType) {
                    starsHtml = '<span class="candy-node-stars"><i class="fa-solid fa-check"></i></span>';
                }

                const modeIconMap = {
                    grammar: 'fa-book-open-reader',
                    trace: 'fa-pen-nib',
                    word_shadow: 'fa-microphone-lines',
                    word_choice: 'fa-list-check',
                    shadow: 'fa-headphones',
                    blocks: 'fa-cubes-stacked',
                    sentence_chat: 'fa-comments'
                };
                const modeIconClass = modeIconMap[task.mode] || 'fa-star';
                const googlePhoto = (typeof currentUser !== 'undefined' && currentUser && currentUser.photoURL) ? String(currentUser.photoURL).replace(/"/g, '&quot;') : '';
                const avatarSrc = googlePhoto || 'images/avatar.png';
                const row = document.createElement('div');
                row.className = `roadmap-node-row ${offsets[idx % offsets.length]}`;
                row.innerHTML = `
                    <div style="position: relative; display: flex; flex-direction: column; align-items: center;">
                        ${isCurrent ? `<img loading="lazy" decoding="async" src="${avatarSrc}" referrerpolicy="no-referrer" onerror="this.onerror=null; this.src='images/avatar.png';" class="node-avatar-badge" alt="Player">` : ''}
                        ${ringHtml}
                        <button class="candy-node-btn ${nodePassClass} ${isCompleted ? 'completed' : ''} ${isCurrent ? 'current' : ''}"
                                data-mode="${task.mode}"
                                onclick="promptSelectModeType('${task.unitId}', '${task.lesson}', '${task.mode}', '${task.title}')">
                            <span class="candy-node-num">${idx + 1}</span>
                        </button>
                        ${starsHtml}
                        <span class="candy-node-label" title="${task.label}" aria-label="${task.label}"><i class="fa-solid ${modeIconClass}"></i></span>
                    </div>`;
                const button = row.querySelector('.candy-node-btn');
                __roadmapButtons.push(button);
                if (isCurrent) __roadmapCurrentNode = button;
                fragment.appendChild(row);
            });

            // 整批換上 DOM，只觸發一次主要重排；不要逐列 appendChild。
            nodesContainer.replaceChildren(fragment);
            svgCanvas.innerHTML = '';
            __lastRoadmapPathKey = '';
            scheduleRoadmapDrawAndScroll();
        }

        function scheduleRoadmapDrawAndScroll() {
            scheduleFrame('roadmap-draw-scroll', () => {
                drawRoadmapSvgPath();
                const mainScrollView = byId('learning-content-view');
                const currentNode = __roadmapCurrentNode || __roadmapButtons[0];
                if (currentNode && mainScrollView && byId('step-lesson')?.classList.contains('active')) {
                    currentNode.scrollIntoView({ behavior: 'auto', block: 'center' });
                } else if (mainScrollView && byId('step-lesson')?.classList.contains('active')) {
                    mainScrollView.scrollTop = mainScrollView.scrollHeight;
                }
            });
        }

        function drawRoadmapSvgPath() {
            const svg = byId('roadmap-svg-canvas');
            const container = byId('roadmap-main-area');
            const btns = __roadmapButtons.filter(btn => btn && btn.isConnected);
            if (!svg || !container || btns.length < 2) return;

            // 先一次讀完所有尺寸/位置，再一次寫 SVG，避免讀寫交錯造成 layout thrashing。
            const width = container.offsetWidth;
            const height = container.offsetHeight;
            const containerRect = container.getBoundingClientRect();
            const points = btns.map(btn => {
                const rect = btn.getBoundingClientRect();
                return {
                    x: Math.round((rect.left + rect.width / 2 - containerRect.left) * 10) / 10,
                    y: Math.round((rect.top + rect.height / 2 - containerRect.top + container.scrollTop) * 10) / 10
                };
            });

            let pathD = `M ${points[0].x} ${points[0].y}`;
            for (let i = 0; i < points.length - 1; i++) {
                const p1 = points[i];
                const p2 = points[i + 1];
                const midY = (p1.y + p2.y) / 2;
                pathD += ` C ${p1.x} ${midY}, ${p2.x} ${midY}, ${p2.x} ${p2.y}`;
            }

            const pathKey = `${width}x${height}|${pathD}`;
            if (__lastRoadmapPathKey === pathKey) return;
            __lastRoadmapPathKey = pathKey;
            if (svg.getAttribute('width') !== String(width)) svg.setAttribute('width', width);
            if (svg.getAttribute('height') !== String(height)) svg.setAttribute('height', height);
            svg.innerHTML = `
                <path d="${pathD}" fill="none" stroke="#bae6fd" stroke-width="18" stroke-linecap="round" />
                <path d="${pathD}" fill="none" stroke="#0284c7" stroke-width="8" stroke-linecap="round" stroke-dasharray="14 10" />`;
        }

        function closeGrammarCompleteModal() {
            closeModal('modal-grammar-complete');
            renderAllLessonsForLevel(currentConfig.level);
            goToStep('step-lesson');
        }

        function openModal(modalId) {
            const modal = byId(modalId);
            if (!modal) return;
            if (modalId === 'modal-heart-help' && !(typeof currentUser !== 'undefined' && currentUser && window.currentUserData)) return;
            setClass(modal, 'hidden', false);
            setClass(modal, 'show', true);
        }

        function closeModal(modalId) {
            const modal = byId(modalId);
            if (!modal) return;
            setClass(modal, 'show', false);
            setClass(modal, 'hidden', true);
        }

        function toggleGearDropdown(dropdownId) {
            const dropdown = byId(dropdownId);
            closeGearDropdowns(dropdownId);
            if (dropdown) dropdown.classList.toggle('show');
        }


        function __clearQuizVisualResidue(stepId) {
            if (!stepId || (!stepId.startsWith('step-quiz-') && stepId !== 'step-grammar')) return;
            const textMap = {
                'step-quiz-shadow': ['lbl-target-text', 'lbl-translation', 'lbl-hint'],
                'step-quiz-word-shadow': ['lbl-word-shadow-target-text', 'lbl-word-shadow-translation', 'lbl-word-shadow-subtext'],
                'step-quiz-word-choice': ['lbl-word-choice-text', 'lbl-word-choice-sub'],
                'step-quiz-blocks': ['lbl-block-translation', 'lbl-blocks-instruction-title']
            };
            (textMap[stepId] || []).forEach(id => {
                const el = byId(id);
                if (el) el.textContent = '';
            });
            ['lbl-recognized-text', 'lbl-word-shadow-recognized-text', 'lbl-chat-recognized-text'].forEach(id => {
                const el = byId(id);
                if (el) el.textContent = '-';
            });
            ['lbl-score', 'lbl-word-shadow-score', 'lbl-chat-score', 'lbl-block-score', 'lbl-word-choice-score'].forEach(id => {
                const el = byId(id);
                if (el) el.textContent = '判定結果：--';
            });
            document.querySelectorAll('.answer-typing-input').forEach(inp => { inp.value = ''; });
            document.querySelectorAll('.sl-card.peek-open').forEach(c => c.classList.remove('peek-open'));
        }

        function goToStep(stepId) {
            const targetPage = byId(stepId);
            if (!targetPage) return;

            stopSpeechRecognition();
            revokeUserAudioUrl();
            if (stepId === 'step-lesson' && ladderSession.active) ladderAbort();   // 中途離開：存檔並結束階梯模式
            if (!stepId.startsWith('step-quiz-') && stepId !== 'step-grammar') clearIdleTimer();
            closeGearDropdowns();
            if (__activeStepId !== stepId) __clearQuizVisualResidue(stepId);

            if (__activeStepId !== stepId) {
                const previousPage = byId(__activeStepId);
                if (previousPage) setClass(previousPage, 'active', false);
                setClass(targetPage, 'active', true);
                __activeStepId = stepId;
            }
            if (String(stepId).startsWith('step-quiz-')) {
                setClass(targetPage, 'active', true);
                if (typeof restoreQuestionViewsAfterSettlement === 'function') restoreQuestionViewsAfterSettlement();
            }
            if (typeof applyAnswerModeUI === 'function') applyAnswerModeUI();
            else if (typeof syncGlobalAnswerModeToggle === 'function') syncGlobalAnswerModeToggle();
            if (typeof hideTapToListenButton === 'function' && !(String(stepId).startsWith('step-quiz-'))) hideTapToListenButton(true);

            const isWelcome = stepId === 'step-welcome';
            const isDoingQuiz = stepId.startsWith('step-quiz-') || stepId === 'step-grammar';
            setDisplay(byId('app-user-meta-bar'), (isWelcome || isDoingQuiz) ? 'none' : 'flex');
            updateUserFlagIcon();
            setDisplay(byId('app-bottom-bar'), stepId === 'step-lesson' ? 'flex' : 'none');

            if (stepId === 'step-level') renderLevelMenu();
            if (stepId === 'step-lesson') {
                scheduleRoadmapDrawAndScroll();
                scheduleSharedPreload();
            }
        }

        function setUserLang(lang) {
            if (currentConfig.lang === lang) return;
            currentConfig.lang = lang;
            try { localStorage.setItem('preferred_user_lang', lang); } catch (error) {}
        }

        function renderLevelMenu() {
            const container = byId('container-levels');
            if (!container) return;

            let cachedUnlocked = [];
            try { cachedUnlocked = JSON.parse(localStorage.getItem('cached_unlocked_levels') || '[]'); } catch (error) {}
            const userUnlocked = ((window.currentUserData && window.currentUserData.unlockedLevels)
                ? window.currentUserData.unlockedLevels
                : (cachedUnlocked.length > 0 ? cachedUnlocked : ['0A'])).map(level => String(level).trim().toUpperCase());

            const signature = userUnlocked.slice().sort().join(',');
            if (__levelMenuSignature === signature && container.childElementCount > 0) return;
            __levelMenuSignature = signature;

            const levels = [
                { code: '0A', title: '0A 認識字母' },
                { code: '1A', title: '1A 基礎級' },
                { code: '1B', title: '1B 初級' },
                { code: '2A', title: '2A 中初級' },
                { code: '2B', title: '2B 中級' },
                { code: '3A', title: '3A 中高級' },
                { code: '3B', title: '3B 高級' },
                { code: '4A', title: '4A 精通級' },
                { code: 'JLPT/TOPIK', title: '檢定課程' }
            ];

            const fragment = document.createDocumentFragment();
            levels.forEach(item => {
                const btn = document.createElement('button');
                const isUnlocked = userUnlocked.includes(item.code.toUpperCase());
                if (isUnlocked) {
                    btn.className = 'btn-option';
                    btn.innerText = item.title;
                    btn.onclick = () => selectLevel(item.code, item.title);
                } else {
                    btn.className = 'btn-option locked';
                    btn.innerHTML = `<i class="fa-solid fa-lock"></i> ${item.title}`;
                    btn.onclick = () => alert(`「${item.title}」未開通！\n請聯繫管理員購買該程度課程。`);
                }
                fragment.appendChild(btn);
            });
            container.replaceChildren(fragment);
        }

        function selectLevel(levelCode, levelTitle) {
            stopSpeechRecognition();
            revokeUserAudioUrl();
            currentConfig.level = levelCode;
            try { localStorage.setItem('last_played_level', levelCode); } catch (error) {}
            setText(byId('lbl-user-level'), levelCode);
            renderAllLessonsForLevel(levelCode);
            goToStep('step-lesson');
        }

        // 視窗尺寸改變時才重畫地圖路徑，並合併到同一幀。
        (function initRoadmapResizeObserver() {
            const container = byId('roadmap-main-area');
            if (!container || !('ResizeObserver' in window)) return;
            let firstObservation = true;
            new ResizeObserver(() => {
                if (firstObservation) { firstObservation = false; return; }
                if (byId('step-lesson')?.classList.contains('active')) {
                    scheduleFrame('roadmap-resize', drawRoadmapSvgPath);
                }
            }).observe(container);
        })();

