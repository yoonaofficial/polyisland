/*
 * ladder.js — 單關三階學習模式（延遲載入）
 * 入口：ladderHandleEntry（地圖節點）、ladderChooseRoute（路線選擇）、ladderBegin（題目建立後接手）。
 * 支援題型：shadow / word_shadow / word_choice / blocks；網址加 ?ladder=0 回到舊三模式。
 * 題目狀態存 Firestore users/{uid}/qstate/{lessonKey}，摘要存 users/{uid}.lessonSummary。
 * 修改提示點/階梯/Boss 數字：改下方 LADDER_* 常數；修改出題排程：ladderPickNext / ladderResolveLadderAnswer。
 */

        /* ===== LADDER:START ===== 單關三階學習模式（階梯式）
           同一關內，每一題各自由「第 1 階 認識 → 第 2 階 回想 → 第 3 階 流利」逐階升級；
           第 1~3 階直接重用原本的 練習 / 入門 / 挑戰 呈現方式。想調整數字只要改下面的常數。 */
        var LADDER_ENABLED = !/[?&]ladder=0(&|$)/.test(location.search);   // 網址加上 ?ladder=0 可暫時關閉，回到舊的三模式
        var LADDER_MODES = ['shadow', 'word_shadow', 'word_choice', 'blocks'];
        const LADDER_HINT_POINTS = 3;          // 每次挑戰的提示點
        const LADDER_ADVANCE_GAP = 4;          // 答對升階後，隔幾題再出現
        const LADDER_RETRY_GAP = 3;            // 答錯或用提示後，隔幾題再出現
        const LADDER_MAX_RETRY = 2;            // 同一題最多重出幾次，超過就標記「待複習」
        const LADDER_MAX_PRESENT_FACTOR = 4;   // 階梯回合呈現次數上限 = 題數 × 此值
        const LADDER_PASS_RATIO = 0.6;         // 熟練比例達標線
        const LADDER_BOSS_COUNT = 3;           // Boss 題數上限
        const LADDER_STAR3_MAX_HINTS = 0;      // 三星允許的提示點使用數
        const LADDER_WARMUP_ENABLED = true;    // 標準路線的熱身
        const LADDER_FLUENT_XP = 3;            // Boss 每題流利加分（XP）
        const LADDER_FLUENCY = { wordSec: 6, sentBase: 4, sentPerChar: 0.5, sentMin: 6, sentMax: 25 };
        const LADDER_STAGE_TYPE = { 1: 'practice', 2: 'entry', 3: 'timed' };
        // 各題型在各階可使用的支援：free = 免費、paid = 花 1 提示點、off = 不提供；auto = 是否自動播放
        const LADDER_SUPPORT = {
            shadow:      { 1: { audio: 'free', peek: 'free', auto: false }, 2: { audio: 'paid', peek: 'paid', auto: false }, 3: { audio: 'free', peek: 'off', auto: false } },
            word_shadow: { 1: { audio: 'free', peek: 'free', auto: true  }, 2: { audio: 'paid', peek: 'off',  auto: false }, 3: { audio: 'free', peek: 'off', auto: false } },
            word_choice: { 1: { audio: 'free', peek: 'off',  auto: true  }, 2: { audio: 'free', peek: 'off',  auto: true  }, 3: { audio: 'free', peek: 'off', auto: true  } },
            blocks:      { 1: { audio: 'free', peek: 'free', auto: true  }, 2: { audio: 'free', peek: 'paid', auto: true  }, 3: { audio: 'free', peek: 'off', auto: true  } }
        };
        const LADDER_TIMER_KEY = { shadow: 'shadow', word_shadow: 'word-shadow', word_choice: 'word-choice', blocks: 'blocks' };
        const LADDER_PROGRESS_ID = { shadow: 'lbl-shadow-progress', word_shadow: 'lbl-word-shadow-progress', word_choice: 'lbl-word-choice-progress', blocks: 'lbl-blocks-progress' };
        const LADDER_PAGE_ID = { shadow: 'step-quiz-shadow', word_shadow: 'step-quiz-word-shadow', word_choice: 'step-quiz-word-choice', blocks: 'step-quiz-blocks' };
        const LADDER_TITLE_ID = { shadow: 'lbl-shadow-mode-title', word_shadow: 'lbl-word-shadow-title', word_choice: 'lbl-word-choice-title', blocks: 'lbl-blocks-mode-title' };
        const LADDER_TITLE_NAME = { shadow: '句子跟讀', word_shadow: '單字跟讀', word_choice: '單字選擇', blocks: '字塊重組' };

        // ladderSession 已在 core/01-performance.js 建立輕量物件；載入後由 ladderResetSession() 補齊欄位。
        let ladderPendingEntry = null;
        let ladderFluencyTimer = null;
        let ladderListRows = [];
        let ladderCards = { list: [], i: 0, mode: 'warmup', onDone: null };

        function ladderEsc(v) {
            return String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
        }

        function ladderResetSession() {
            ladderStopFluency(true);
            Object.keys(ladderSession).forEach(k => delete ladderSession[k]);
            Object.assign(ladderSession, {
                active: false, route: 'standard', mode: '', lesson: '', lessonKey: '', kind: 'S',
                items: [], totalItems: 0, presented: 0, lastKey: '', current: null, phase: 'idle',
                hintPoints: LADDER_HINT_POINTS, hintsUsedTotal: 0,
                bossItems: [], bossIndex: 0, bossCorrect: 0, bossFluent: 0, fluentXp: 0, result: null
            });
        }
        ladderResetSession();

        /* ---------- 題目識別碼 ---------- */
        function ladderKindPrefix(mode) { return mode === 'shadow' ? 'S' : (mode === 'blocks' ? 'B' : 'W'); }

        function ladderLessonKey(lesson, mode, unitId) {
            return `${currentConfig.category}_${currentConfig.level}_${unitId || currentConfig.unit_id}_${lesson}_${mode}`;
        }

        function ladderRawId(r) {
            if (r && !Array.isArray(r) && r.id !== undefined && r.id !== null && String(r.id).trim() !== '') return String(r.id).trim();
            const v = getItemField(r, 'id');
            return (v === undefined || v === null) ? '' : String(v).trim();
        }

        function ladderRawRows(mode, lesson) {
            const dataset = (mode === 'shadow') ? 'shadow' : (mode === 'blocks') ? 'blocks' : 'word';
            return getIndexedItems(dataset, currentConfig.level, currentConfig.unit_id, lesson);
        }

        // 每一題都要有「不空白、不重複」的 ID，否則這一關退回原本的三模式（學生不會看到錯誤）
        function ladderKeysValid(mode, lesson) {
            const rows = ladderRawRows(mode, lesson);
            if (!rows.length) return false;
            const seen = new Set();
            for (const r of rows) {
                const id = ladderRawId(r);
                if (!id || seen.has(id)) {
                    console.warn(`LADDER: ID 缺失或重複，這一關改用原本模式 (${mode}/${lesson})`);
                    return false;
                }
                seen.add(id);
            }
            return true;
        }

        function ladderCanHandle(mode, lesson) {
            return LADDER_ENABLED && LADDER_MODES.includes(mode) && !!currentUser && !!window.currentUserData && ladderKeysValid(mode, lesson);
        }

        /* ---------- 學生狀態存取（Firestore + 本機備份）---------- */
        function ladderStateDocRef(lessonKey) {
            return db.collection('users').doc(currentUser.uid).collection('qstate').doc(String(lessonKey).replace(/\//g, '_'));
        }
        function ladderPendingKey(lessonKey) { return `ladder_pending_${currentUser ? currentUser.uid : 'x'}_${lessonKey}`; }

        async function ladderLoadState(lessonKey) {
            let items = {};
            try {
                const snap = await Promise.race([
                    ladderStateDocRef(lessonKey).get(),
                    new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 2500))
                ]);
                if (snap && snap.exists) items = (snap.data() || {}).items || {};
            } catch (e) { console.warn('LADDER: 讀取題目狀態失敗，改用空白狀態', e); }
            try {
                const raw = localStorage.getItem(ladderPendingKey(lessonKey));
                if (raw) {
                    const pend = JSON.parse(raw);
                    Object.keys(pend).forEach(k => { if (!items[k] || (pend[k].t || 0) > (items[k].t || 0)) items[k] = pend[k]; });
                }
            } catch (e) {}
            return items;
        }

        function ladderBuildStateMap() {
            const S = ladderSession;
            const write = {};
            const sum = { m: 0, n: S.totalItems, c1: 0, c2: 0, c3: 0 };
            (S.items || []).forEach(it => {
                let st = null;
                if (it.touched) {
                    st = {
                        lv: Math.max(1, Math.min(3, it.lv)), ok: it.mastered ? 1 : 0,
                        w: ((it.prev && it.prev.w) || 0) + it.wrong, h: ((it.prev && it.prev.h) || 0) + it.hints, t: Date.now()
                    };
                    write[it.key] = st;
                } else if (it.prev) { st = it.prev; }
                if (!st) return;
                if (st.ok) sum.m++; else if (st.lv >= 3) sum.c3++; else if (st.lv === 2) sum.c2++; else sum.c1++;
            });
            return { write, summary: sum };
        }

        async function ladderSaveState() {
            const S = ladderSession;
            if (!currentUser || !S.lessonKey) return;
            const lessonKey = S.lessonKey;
            const uid = currentUser.uid;
            const { write, summary } = ladderBuildStateMap();
            const prevSum = (window.currentUserData.lessonSummary || {})[lessonKey] || {};
            summary.stars = Math.max(prevSum.stars || 0, S.result ? S.result.stars : 0);
            summary.route = S.route;
            summary.t = Date.now();
            window.currentUserData.lessonSummary = window.currentUserData.lessonSummary || {};
            window.currentUserData.lessonSummary[lessonKey] = summary;
            bumpRoadmapVersion();

            const pKey = ladderPendingKey(lessonKey);
            try {
                if (Object.keys(write).length) {
                    const old = JSON.parse(localStorage.getItem(pKey) || '{}');
                    localStorage.setItem(pKey, JSON.stringify(Object.assign(old, write)));
                }
            } catch (e) {}
            try {
                await ladderStateDocRef(lessonKey).set({ items: write, updatedAt: Date.now() }, { merge: true });
                await db.collection('users').doc(uid).set({ lessonSummary: { [lessonKey]: summary } }, { merge: true });
                try { localStorage.removeItem(pKey); } catch (e) {}
            } catch (e) {
                console.error('LADDER: 儲存題目狀態失敗（已存在本機，下次進入會補寫）', e);
            }
        }

        /* ---------- 進入關卡：單字列表 / 路線選擇 ---------- */
        function ladderHandleEntry(unitId, lesson, mode, label) {
            if (!ladderCanHandle(mode, lesson)) return false;   // 不支援（或 ID 不完整）：走原本流程
            ladderResetSession();
            pendingLesson = lesson;
            pendingMode = mode;
            ladderPendingEntry = { unitId: unitId, lesson: lesson, mode: mode, label: label };
            if (mode === 'word_shadow') ladderOpenWordList();
            else ladderShowRouteModal();
            return true;
        }

        function ladderShowRouteModal() {
            const e = ladderPendingEntry;
            if (!e) return;
            byId('ld-route-title').innerText = e.label || '關卡挑戰';
            const sm = ((window.currentUserData && window.currentUserData.lessonSummary) || {})[ladderLessonKey(e.lesson, e.mode, e.unitId)];
            byId('ld-route-sub').innerText = (sm && sm.n) ? `目前熟練 ${sm.m || 0} / ${sm.n} 題` : '第一次挑戰這一關';
            openModal('modal-select-route');
        }

        async function ladderChooseRoute(route) {
            const e = ladderPendingEntry;
            if (!e) return;
            try {
                // 先確認題型模組載入成功，再跳扣金幣視窗，避免載入失敗卻已扣款。
                await ensureFeature(featureForMode(e.mode));
            } catch (error) {
                console.error(error);
                alert('關卡載入失敗，請確認網路後再試一次。');
                return;
            }
            requestEntryPayment('ladder', () => ladderLaunch(route));   // 先跳出扣金幣確認視窗
        }

        function ladderLaunch(route) {
            const e = ladderPendingEntry;
            if (!e) return;
            closeModal('modal-select-route');
            ladderResetSession();
            ladderSession.active = true;
            ladderSession.route = route;
            ladderSession.mode = e.mode;
            ladderSession.lesson = e.lesson;
            ladderSession.lessonKey = ladderLessonKey(e.lesson, e.mode, e.unitId);
            ladderSession.kind = ladderKindPrefix(e.mode);
            activeChallengeType = 'practice';
            selectLessonAndMode(e.lesson, e.mode);   // 既有流程會建立題目清單，最後由 ladderBegin 接手
        }

        /* ---------- 單字列表頁 ---------- */
        function ladderFavKey(r) { return 'W:' + ladderRawId(r); }
        function ladderIsFav(r) { const f = (window.currentUserData && window.currentUserData.favoriteWords) || {}; return !!f[ladderFavKey(r)]; }

        function ladderOpenWordList() {
            const e = ladderPendingEntry;
            ladderListRows = ladderRawRows('word_shadow', e.lesson);
            byId('ld-list-title').innerText = e.label || '單字列表';
            const sm = ((window.currentUserData && window.currentUserData.lessonSummary) || {})[ladderLessonKey(e.lesson, 'word_shadow', e.unitId)];
            byId('ld-list-sub').innerText = `共 ${ladderListRows.length} 個單字` + ((sm && sm.n) ? `｜已熟練 ${sm.m || 0}/${sm.n}` : '');
            byId('ld-word-list').innerHTML = ladderListRows.map((r, i) => {
                const pos = r.pos ? `(${ladderEsc(r.pos)}) ` : '';
                const fav = ladderIsFav(r);
                return `<div class="ld-word-row">
                    <div class="ld-w-main">
                        <div class="ld-w-text">${ladderEsc(r.text)}</div>
                        <div class="ld-w-mean">${pos}${ladderEsc(getWordTranslation(r))}</div>
                    </div>
                    <button class="ld-icon-btn ${fav ? 'on' : ''}" id="ld-fav-${i}" onclick="ladderToggleFav(${i})" title="收藏"><i class="${fav ? 'fa-solid' : 'fa-regular'} fa-bookmark"></i></button>
                    <button class="ld-icon-btn" onclick="ladderPlayListWord(${i})" title="發音"><i class="fa-solid fa-volume-high"></i></button>
                </div>`;
            }).join('');
            goToStep('step-word-list');
            const view = byId('learning-content-view');
            if (view) view.scrollTop = 0;
        }

        async function ladderPlayListWord(i) {
            const r = ladderListRows[i];
            if (!r) return;
            try {
                await ensureFeature('shared');
                playAudioOrTTS(r.audio_url, r.text, 0.85);
            } catch (error) {
                console.error(error);
                showCoinToast('發音載入失敗，請確認網路後再試一次');
            }
        }

        function ladderToggleFav(i) {
            const r = ladderListRows[i];
            if (!r || !window.currentUserData) return;
            const key = ladderFavKey(r);
            const ud = window.currentUserData;
            ud.favoriteWords = ud.favoriteWords || {};
            const on = !ud.favoriteWords[key];
            if (on) ud.favoriteWords[key] = 1; else delete ud.favoriteWords[key];
            const btn = byId('ld-fav-' + i);
            if (btn) {
                btn.classList.toggle('on', on);
                btn.innerHTML = `<i class="${on ? 'fa-solid' : 'fa-regular'} fa-bookmark"></i>`;
            }
            if (currentUser) {
                db.collection('users').doc(currentUser.uid).set(
                    { favoriteWords: { [key]: on ? 1 : firebase.firestore.FieldValue.delete() } }, { merge: true }
                ).catch(err => console.error('LADDER: 更新收藏失敗', err));
            }
        }

        async function ladderOpenFlashcards() {
            const e = ladderPendingEntry;
            if (!e) return;
            try {
                await ensureFeature('flashcard');
                launchFlashcardForStage(e.unitId, e.lesson);
            } catch (error) {
                console.error(error);
                alert('單字卡載入失敗，請確認網路後再試一次。');
            }
        }
        function ladderBackFromList() { goToStep('step-lesson'); }
        function ladderStartFromList() { ladderShowRouteModal(); }

        /* ---------- 通用資訊視窗 ---------- */
        let ladderInfoCallback = null;
        function ladderShowInfo(title, text, btnText, cb) {
            byId('ld-info-title').innerText = title;
            byId('ld-info-text').innerText = text;
            byId('ld-info-btn').innerText = btnText || '開始';
            ladderInfoCallback = cb || null;
            openModal('modal-ld-info');
        }
        function ladderInfoOk() {
            closeModal('modal-ld-info');
            const cb = ladderInfoCallback;
            ladderInfoCallback = null;
            if (cb) cb();
        }

        /* ---------- 階梯引擎：開始 ---------- */
        async function ladderBegin() {
            const S = ladderSession;
            const isWord = (S.kind === 'W');
            const base = isWord ? wordQuestions.slice() : questions.slice();
            const keys = base.map(r => `${S.kind}:${ladderRawId(r)}`);
            const valid = base.length > 0 && keys.every(k => !k.endsWith(':')) && new Set(keys).size === keys.length;
            if (!valid) {
                // 安全回退：資料不完整時，直接用原本的練習模式
                console.warn('LADDER: 題目 ID 不完整，改用原本練習模式');
                S.active = false;
                activeChallengeType = 'practice';
                if (isWord) { wordQuestions = base; wordIndex = 0; if (base.length) displayWordQuestion(); }
                else { questions = base; currentIndex = 0; if (base.length) displayQuestion(); }
                return;
            }
            if (isWord) { wordQuestions = []; wordIndex = -1; } else { questions = []; currentIndex = -1; }
            totalChallengeQuestions = 999999;   // 結算前改回實際題數；避免被當成「最後一題」

            const stored = await ladderLoadState(S.lessonKey);
            if (!S.active) return;   // 載入期間玩家已離開

            S.items = base.map((ref, idx) => {
                const st = stored[keys[idx]] || null;
                let lv = st ? Math.max(1, Math.min(3, st.lv || 1)) : 1;
                if (st && st.ok) lv = 3;                         // 學過的題目只要再驗證一次
                if (S.route === 'direct') lv = Math.max(lv, 2);  // 直接挑戰：從第 2 階開始考
                return { key: keys[idx], ref: ref, idx: idx, prev: st, lv: lv, mastered: false, review: false,
                         wrong: 0, hints: 0, retries: 0, due: idx, needTeach: false, touched: false };
            });
            S.totalItems = S.items.length;
            S.phase = 'ladder';

            const warm = (S.route === 'standard' && LADDER_WARMUP_ENABLED) ? S.items.filter(i => i.lv === 1) : [];
            if (warm.length) ladderShowCardPage(warm, { mode: 'warmup', onDone: () => ladderPresentNext() });
            else ladderPresentNext();
        }

        /* ---------- 出題排程 ---------- */
        function ladderPickNext() {
            const S = ladderSession;
            if (S.presented >= S.totalItems * LADDER_MAX_PRESENT_FACTOR) return null;
            const cands = S.items.filter(i => !i.mastered && !i.review);
            if (!cands.length) return null;
            cands.sort((a, b) => (a.due - b.due) || (a.idx - b.idx));
            let pick = cands[0];
            if (pick.key === S.lastKey && cands.length > 1) pick = cands[1];   // 避免同一題連續出現
            return pick;
        }

        function ladderPresentNext() {
            const S = ladderSession;
            if (!S.active) return;
            if (S.phase === 'ladder') {
                const item = ladderPickNext();
                if (!item) { ladderEndLadderPhase(); return; }
                if (item.needTeach) {   // 先考再教：答錯降階的題目，先看學習卡再考
                    item.needTeach = false;
                    ladderShowCardPage([item], { mode: 'teach', onDone: () => ladderPresentItem(item, false) });
                    return;
                }
                ladderPresentItem(item, false);
            } else if (S.phase === 'boss') {
                if (S.bossIndex >= S.bossItems.length) { ladderFinish(); return; }
                ladderPresentItem(S.bossItems[S.bossIndex], true);
            }
        }

        function ladderPresentItem(item, isBoss) {
            const S = ladderSession;
            if (!S.active) return;
            S.current = { item: item, stage: isBoss ? 3 : item.lv, boss: !!isBoss, startTs: 0,
                          passed: false, hintUsed: false, audioPaid: false, peekPaid: false, elapsedMs: null };
            ladderPresentCurrent();
        }

        function ladderApplyStageFlags(type) {
            activeChallengeType = type;
            const is0A = (normalizeLevelStr(currentConfig.level) === '0A');
            if (ladderSession.mode === 'shadow') {
                isSentenceKeywordMode = (type === 'entry' && !is0A);
                isSentenceChallengeMode = (type === 'timed');
            }
            if (ladderSession.mode === 'word_shadow' || ladderSession.mode === 'word_choice') {
                const isHard = (type === 'timed' || (type === 'entry' && !is0A));
                const btn = byId('btn-toggle-word-pron');
                if (btn) btn.style.display = isHard ? 'none' : 'flex';
            }
        }

        function ladderPresentCurrent() {
            const S = ladderSession;
            const c = S.current;
            if (!S.active || !c) return;
            ladderStopFluency(true);
            const pageId = LADDER_PAGE_ID[S.mode];
            const pg = byId(pageId);
            if (pg && !pg.classList.contains('active')) goToStep(pageId);
            ladderApplyStageFlags(LADDER_STAGE_TYPE[c.stage]);
            if (S.kind === 'W') { wordQuestions.push(c.item.ref); wordIndex = wordQuestions.length - 1; displayWordQuestion(); }
            else { questions.push(c.item.ref); currentIndex = questions.length - 1; displayQuestion(); }
            c.startTs = performance.now();
            ladderRenderProgress();
            if (c.stage === 3) ladderStartFluency();
        }

        /* ---------- 答題結果（由既有流程回報）---------- */
        function ladderMarkPassed() {
            const c = ladderSession.current;
            if (!c || c.passed) return;
            c.passed = true;
            c.elapsedMs = performance.now() - c.startTs;
            ladderStopFluency(false);   // 凍結流利計時條
        }

        function ladderAdvance() {
            const S = ladderSession;
            const c = S.current;
            if (!S.active || !c) return;
            ladderStopFluency(true);
            if (S.phase === 'ladder') ladderResolveLadderAnswer(c);
            else if (S.phase === 'boss') ladderResolveBossAnswer(c);
            ladderPresentNext();
        }

        function ladderResolveLadderAnswer(c) {
            const S = ladderSession;
            const it = c.item;
            it.touched = true;
            S.presented++;
            S.lastKey = it.key;
            it.hints += (c.audioPaid ? 1 : 0) + (c.peekPaid ? 1 : 0);
            const clean = c.passed && !c.hintUsed;
            if (clean) {
                if (it.lv >= 3) { it.mastered = true; }
                else { it.lv++; it.due = S.presented + LADDER_ADVANCE_GAP - 1; }
            } else {
                it.retries++;
                if (!c.passed) {
                    it.wrong++;
                    if (it.lv >= 2) { it.lv = 1; it.needTeach = true; }
                }
                it.due = S.presented + LADDER_RETRY_GAP - 1;
                if (it.retries > LADDER_MAX_RETRY) it.review = true;
            }
            if (S.presented % 5 === 0) ladderSaveState();   // 中途定期存檔
        }

        function ladderFluencyLimit(item) {
            const f = LADDER_FLUENCY;
            if (ladderSession.kind === 'W') return f.wordSec;
            const r = item.ref || {};
            const chars = String(r.text || r.fullText || '').replace(/\s/g, '').length;
            return Math.max(f.sentMin, Math.min(f.sentMax, f.sentBase + f.sentPerChar * chars));
        }

        function ladderResolveBossAnswer(c) {
            const S = ladderSession;
            const it = c.item;
            it.touched = true;
            if (c.passed) {
                S.bossCorrect++;
                if (c.elapsedMs !== null && c.elapsedMs <= ladderFluencyLimit(it) * 1000) {
                    S.bossFluent++;
                    S.fluentXp += LADDER_FLUENT_XP;
                }
            } else {
                it.mastered = false; it.review = true; it.lv = 1;   // Boss 答錯：列入待複習
            }
            S.bossIndex++;
        }

        function ladderEndLadderPhase() {
            const S = ladderSession;
            S.items.forEach(i => { if (!i.mastered) i.review = true; });
            const mastered = S.items.filter(i => i.mastered).length;
            if (!S.totalItems || mastered / S.totalItems < LADDER_PASS_RATIO) { ladderFinish(); return; }
            const pool = S.items.filter(i => i.mastered);
            pool.sort((a, b) => {
                const fa = Number(getItemField(a.ref, 'boss') ? 1 : 0), fb = Number(getItemField(b.ref, 'boss') ? 1 : 0);
                if (fa !== fb) return fb - fa;
                const sa = a.wrong + a.hints, sb = b.wrong + b.hints;
                if (sa !== sb) return sb - sa;
                return String((b.ref.text || b.ref.fullText || '')).length - String((a.ref.text || a.ref.fullText || '')).length;
            });
            S.bossItems = pool.slice(0, Math.min(LADDER_BOSS_COUNT, pool.length));
            S.bossIndex = 0;
            S.phase = 'boss';
            ladderShowInfo('Boss 回合', `最後 ${S.bossItems.length} 題：要流利答對，而且不能使用提示。`, '開始', () => ladderPresentNext());
        }

        /* ---------- 結算 ---------- */
        function ladderComputeStars() {
            const S = ladderSession;
            const mastered = S.items.filter(i => i.mastered).length;
            const total = S.totalItems;
            if (!total || mastered / total < LADDER_PASS_RATIO) return 0;
            let stars = 1;
            if (S.bossItems.length && S.bossCorrect === S.bossItems.length) {
                stars = 2;
                if (S.bossFluent === S.bossItems.length && S.hintsUsedTotal <= LADDER_STAR3_MAX_HINTS) stars = 3;
            }
            return stars;
        }
        function ladderMasteryPercent() {
            const S = ladderSession;
            return S.totalItems ? Math.round(S.items.filter(i => i.mastered).length / S.totalItems * 100) : 0;
        }
        // 換算成既有星級系統看得懂的分數：3 星 100、2 星 80、1 星 60
        function ladderFinalScore() {
            const stars = ladderComputeStars();
            return stars >= 3 ? 100 : (stars === 2 ? 80 : (stars === 1 ? 60 : Math.min(50, ladderMasteryPercent())));
        }

        function ladderSettlementInfo() {
            const S = ladderSession;
            return {
                mastered: S.items.filter(i => i.mastered).length, total: S.totalItems,
                review: S.items.filter(i => i.review).length,
                bossCount: S.bossItems.length, bossCorrect: S.bossCorrect, bossFluent: S.bossFluent,
                hints: S.hintsUsedTotal, route: S.route
            };
        }

        function ladderRenderSettlement(info) {
            const box = byId('ld-settle-extra');
            if (!box) return;
            if (!info) { box.style.display = 'none'; box.innerHTML = ''; return; }
            const lines = [`🧠 熟練 ${info.mastered} / ${info.total} 題（${info.route === 'direct' ? '直接挑戰' : '標準路線'}）`];
            if (info.bossCount) lines.push(`👑 Boss ${info.bossCorrect} / ${info.bossCount} 答對，流利 ${info.bossFluent} 題`);
            lines.push(`💡 使用提示點 ${info.hints} 個`);
            if (info.review) lines.push(`📌 待複習 ${info.review} 題（下次會再出現）`);
            box.innerHTML = lines.map(t => `<div>${ladderEsc(t)}</div>`).join('');
            box.style.display = 'block';
        }

        async function ladderFinish() {
            const S = ladderSession;
            if (!S.active) return;
            S.phase = 'done';
            ladderStopFluency(true);
            S.result = { stars: ladderComputeStars() };
            await ladderSaveState();
            totalChallengeQuestions = S.totalItems;
            activeChallengeType = (S.route === 'direct') ? 'ladderd' : 'ladder';
            await finishCurrentChallenge();   // 沿用既有結算：紀錄、經驗值、金幣、每日任務、結算視窗
        }

        function ladderPostFinish() {
            ladderResetSession();
            activeChallengeType = 'practice';
        }

        function ladderAbort() {
            const S = ladderSession;
            if (!S.active) return;
            ladderStopFluency(true);
            if (S.items && S.items.some(i => i.touched)) ladderSaveState();
            ladderResetSession();
            activeChallengeType = 'practice';
        }

        /* ---------- 提示點與支援規則 ---------- */
        function ladderSupportNow() {
            const S = ladderSession;
            const tbl = LADDER_SUPPORT[S.mode] || LADDER_SUPPORT.shadow;
            const stage = S.current ? S.current.stage : 1;
            return tbl[stage] || tbl[1];
        }

        function ladderSpendHint(kind) {
            const S = ladderSession;
            const c = S.current;
            if (S.hintPoints <= 0) { showCoinToast('提示點用完了，這題靠自己加油！'); return false; }
            S.hintPoints--;
            S.hintsUsedTotal++;
            c.hintUsed = true;
            if (kind === 'audio') c.audioPaid = true; else c.peekPaid = true;
            ladderRenderProgress();
            showCoinToast(`💡 使用 1 個提示點（剩 ${S.hintPoints}）`);
            return true;
        }

        // kind：'press' 玩家按播放鍵｜'auto' 出題時自動播放｜其他（沒帶）作答後的回饋播放，一律免費
        function ladderAuthorizeAudio(kind) {
            if (!ladderSession.active || !ladderSession.current) return true;
            if (kind !== 'press' && kind !== 'auto') return true;
            if (isCurrentQuestionAnswered) return true;
            const sup = ladderSupportNow();
            if (kind === 'auto') return !!sup.auto;
            if (sup.audio !== 'paid') return true;
            if (ladderSession.current.audioPaid) return true;
            return ladderSpendHint('audio');
        }

        function ladderAuthorizePeek(card) {
            if (!ladderSession.active || !ladderSession.current) return true;
            if (card.classList.contains('peek-open')) return true;   // 收起不用花提示點
            if (isCurrentQuestionAnswered) return true;
            const sup = ladderSupportNow();
            if (sup.peek !== 'paid') return true;
            if (ladderSession.current.peekPaid) return true;
            return ladderSpendHint('peek');
        }

        /* ---------- 流利計時條（只加分，不扣分）---------- */
        function ladderStopFluency(hide) {
            if (ladderFluencyTimer) { clearInterval(ladderFluencyTimer); ladderFluencyTimer = null; }
            if (hide) {
                Object.keys(LADDER_TIMER_KEY).forEach(m => {
                    const k = LADDER_TIMER_KEY[m];
                    const b = byId('lbl-timer-' + k);
                    const w = byId('bar-wrapper-' + k);
                    if (b) b.style.display = 'none';
                    if (w) w.style.display = 'none';
                });
            }
        }

        function ladderStartFluency() {
            const S = ladderSession;
            const c = S.current;
            if (!c) return;
            const k = LADDER_TIMER_KEY[S.mode];
            const badge = byId('lbl-timer-' + k);
            const wrap = byId('bar-wrapper-' + k);
            const bar = byId('bar-progress-' + k);
            if (!badge || !wrap || !bar) return;
            const limit = ladderFluencyLimit(c.item);
            const t0 = performance.now();
            badge.style.display = 'inline-block';
            wrap.style.display = 'block';
            const tick = () => {
                if (!ladderSession.active || ladderSession.current !== c) { ladderStopFluency(false); return; }
                const left = Math.max(0, limit - (performance.now() - t0) / 1000);
                bar.style.width = (left / limit * 100) + '%';
                bar.style.background = left > 0 ? (left > limit * 0.3 ? '' : '#f59e0b') : '#cbd5e1';
                badge.innerText = left > 0 ? `⚡ 流利 ${Math.ceil(left)}s` : '⚡ 超時不扣分';
            };
            tick();
            ladderFluencyTimer = setInterval(() => { if (c.passed) { ladderStopFluency(false); return; } tick(); }, 100);
        }

        /* ---------- 作答畫面：熟練度、階級小圓點、提示點 ---------- */
        function ladderRenderProgress() {
            const S = ladderSession;
            if (!S.active) return;
            const mode = S.mode;
            const c = S.current;
            const mastered = S.items.filter(i => i.mastered).length;
            const hintsOn = (mode !== 'word_choice');
            const label = byId(LADDER_PROGRESS_ID[mode]);
            if (label) {
                label.innerText = (S.phase === 'boss')
                    ? `Boss ${Math.min(S.bossIndex + 1, S.bossItems.length)} / ${S.bossItems.length}`
                    : `熟練 ${mastered}/${S.totalItems}` + (hintsOn ? `　💡${S.hintPoints}` : '');
            }
            const titleEl = byId(LADDER_TITLE_ID[mode]);
            if (titleEl) titleEl.innerText = `${LADDER_TITLE_NAME[mode]}・${S.phase === 'boss' ? 'Boss' : '第 ' + (c ? c.stage : 1) + ' 階'}`;

            const page = byId(LADDER_PAGE_ID[mode]);
            const card = page ? page.querySelector('.sl-card') : null;
            if (!card) return;
            let dots = card.querySelector('.ld-stage-dots');
            if (!dots) {
                dots = document.createElement('span');
                dots.className = 'ld-stage-dots';
                dots.innerHTML = '<i class="s1"></i><i class="s2"></i><i class="s3"></i>';
                card.appendChild(dots);
            }
            const stage = c ? c.stage : 1;
            dots.classList.toggle('boss', S.phase === 'boss');
            dots.querySelectorAll('i').forEach((d, idx) => d.classList.toggle('on', (idx + 1) <= stage));

            const sup = ladderSupportNow();
            card.classList.toggle('ld-paid-audio', sup.audio === 'paid' && !(c && c.audioPaid));
            card.classList.toggle('ld-paid-peek', sup.peek === 'paid' && !(c && c.peekPaid));
        }

        /* ---------- 熱身 / 教學卡頁面 ---------- */
        function ladderShowCardPage(list, opts) {
            ladderCards = { list: list, i: 0, mode: opts.mode, onDone: opts.onDone };
            ladderStopFluency(true);
            goToStep('step-quiz-ld-card');
            ladderCardRender();
        }

        function ladderCardInfo(item) {
            const r = item.ref || {};
            if (ladderSession.kind === 'W') {
                const pron = r.kr_pron ? `[${r.kr_pron}]` : (r.romanization ? `[${r.romanization}]` : '');
                const pos = r.pos ? `(${r.pos}) ` : '';
                return { text: r.text || '', sub: (pos + pron).trim(), trans: getWordTranslation(r) || '', audio: r.audio_url, speak: r.text || '' };
            }
            if (ladderSession.kind === 'B') return { text: r.fullText || '', sub: '', trans: r.translation || '', audio: r.audioUrl, speak: r.voice || r.fullText || '' };
            return { text: r.text || '', sub: '', trans: r.translation || '', audio: r.audioUrl, speak: r.text || '' };
        }

        function ladderCardRender() {
            const c = ladderCards;
            const item = c.list[c.i];
            if (!item) return;
            const info = ladderCardInfo(item);
            const isW = ladderSession.kind === 'W';
            const page = byId('step-quiz-ld-card');
            byId('ld-card-title').innerText = (c.mode === 'teach') ? '先記一下這一題' : '熱身：先看一遍';
            byId('ld-card-progress').innerText = `${c.i + 1} / ${c.list.length}`;
            byId('ld-card-text').innerText = info.text;
            byId('ld-card-sub').innerText = info.sub;
            byId('ld-card-trans').innerText = info.trans;
            const tSlot = page.querySelector('.sl-slot-target');
            const rSlot = page.querySelector('.sl-slot-trans');
            if (tSlot) tSlot.classList.toggle('sl-word', isW);
            if (rSlot) rSlot.classList.toggle('sl-word', isW);
            const last = (c.i >= c.list.length - 1);
            byId('ld-card-prev').style.visibility = (c.i === 0) ? 'hidden' : 'visible';
            byId('ld-card-next').innerHTML = last
                ? (c.mode === 'teach' ? '我記住了' : '開始挑戰')
                : '下一張 <i class="fa-solid fa-arrow-right"></i>';
            byId('ld-card-skip').style.display = (c.mode === 'teach') ? 'none' : 'inline-block';
            setTimeout(ladderCardPlay, 250);
        }

        function ladderCardPlay() {
            const item = ladderCards.list[ladderCards.i];
            if (!item) return;
            const info = ladderCardInfo(item);
            playAudioOrTTS(info.audio, info.speak, 0.85);
        }

        function ladderCardMove(d) {
            const c = ladderCards;
            const ni = c.i + d;
            if (ni < 0) return;
            if (ni >= c.list.length) { ladderCardSkip(); return; }
            c.i = ni;
            ladderCardRender();
        }

        function ladderCardSkip() {
            const done = ladderCards.onDone;
            ladderCards.onDone = null;
            if (done) done();
        }
        /* ===== LADDER:END ===== */
