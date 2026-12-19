/*
 * profile-leaderboard.js — 個人頁、排行榜、好友、連續學習日曆（首屏載入）
 * 排行榜有短時間快取；新增/移除好友後會主動失效。
 */

        const LEADERBOARD_CACHE_TTL_MS = 60 * 1000;
        let __leaderboardCache = { key: '', html: '', at: 0 };
        let __friendsLeaderboardCache = { key: '', html: '', at: 0 };
        let __calendarRenderSignature = '';
        let __levelModalSignature = '';
        let __activeProfileTab = '';

        function openProfileView() {
            clearIdleTimer();
            setClass(byId('learning-content-view'), 'hidden', true);
            setClass(byId('profile-view'), 'hidden', false);
            renderUserInfo();
            checkFriendRequests();
            switchProfileTab('leaderboard');
        }

        function closeProfileView() {
            setClass(byId('profile-view'), 'hidden', true);
            setClass(byId('learning-content-view'), 'hidden', false);
        }

        function switchProfileTab(tab) {
            __activeProfileTab = tab;
            const btnLeaderboard = byId('btn-nav-leaderboard');
            const btnMyAccount = byId('btn-nav-myaccount');
            const pageLeaderboard = byId('sub-page-leaderboard');
            const pageMyAccount = byId('sub-page-myaccount');

            if (tab === 'leaderboard') {
                setClass(btnLeaderboard, 'active', true);
                setClass(btnMyAccount, 'active', false);
                setClass(pageLeaderboard, 'hidden', false);
                setClass(pageMyAccount, 'hidden', true);
                switchRankSubTab(currentRankSubTab);
            } else {
                setClass(btnMyAccount, 'active', true);
                setClass(btnLeaderboard, 'active', false);
                setClass(pageMyAccount, 'hidden', false);
                setClass(pageLeaderboard, 'hidden', true);
            }
        }

        function switchRankSubTab(subTab) {
            currentRankSubTab = subTab;
            const btnFriends = byId('tab-rank-friends');
            const btnGlobal = byId('tab-rank-global');
            const btnAddFriend = byId('btn-open-add-friend');

            if (subTab === 'global') {
                setClass(btnGlobal, 'active', true);
                setClass(btnFriends, 'active', false);
                setDisplay(btnAddFriend, 'none');
                loadLeaderboardData();
            } else {
                setClass(btnFriends, 'active', true);
                setClass(btnGlobal, 'active', false);
                setDisplay(btnAddFriend, 'inline-block');
                loadFriendsLeaderboardData();
            }
        }

        // 取得某使用者的累計學習秒數（相容舊的 focusHours 欄位）
        function getFocusSecondsOf(userObj) {
            if (!userObj) return 0;
            return Number(userObj.focusSeconds || (userObj.focusHours ? userObj.focusHours * 3600 : 0)) || 0;
        }

        function titleText(data) {
            if (!data) return '';
            if ((data.heartsSent || 0) >= 50) return '愛心天使';
            if ((data.bestCombo || 0) >= 50) return '不敗傳說';
            if ((data.streak || 0) >= 100) return '百日傳奇';
            if ((data.heartsSent || 0) >= 10) return '暖心夥伴';
            if ((data.bestCombo || 0) >= 30) return '連擊大師';
            if ((data.streak || 0) >= 30) return '不滅之火';
            if ((data.bestCombo || 0) >= 10) return '連擊新星';
            if ((data.streak || 0) >= 7) return '七日勇者';
            const badge = data.badgeLevel || '';
            if (/-10$/.test(badge)) return '韓語新星';
            if (/-[5-9]$/.test(badge)) return '句子獵手';
            if (/-[1-4]$/.test(badge)) return '新手冒險者';
            return '';
        }
        function badgeLevelText(data) {
            if (data && data.badgeLevel) return `徽章等級 ${data.badgeLevel}` + (titleText(data) ? `｜${titleText(data)}` : '');
            const lv = (data && data.unlockedLevels && data.unlockedLevels[0]) || (data && data.level) || '1A';
            return `徽章等級 ${lv}-1`;
        }
        function avatarUrl(data) {
            const raw = data && (data.photoURL || data.photoUrl || data.avatarUrl);
            if (!raw) return 'https://lh3.googleusercontent.com/a/default-user=s96-c';
            return String(raw).replace(/=s\d+-c$/, '=s96-c');
        }
        async function loadLeaderboardData() {
            const container = byId('leaderboard-list-container');
            const cacheKey = currentUser ? `${currentUser.uid}|${window.currentUserData?.xp || 0}|${window.currentUserData?.focusSeconds || 0}` : 'guest';
            if (__leaderboardCache.key === cacheKey && Date.now() - __leaderboardCache.at < LEADERBOARD_CACHE_TTL_MS) {
                setHtmlIfChanged(container, __leaderboardCache.html);
                return;
            }
            setHtmlIfChanged(container, "<div style='text-align:center; color:#94a3b8; padding:20px 0;'>載入排行榜中...</div>");
            try {
                const snapshot = await db.collection("users").orderBy("xp", "desc").limit(20).get();
                if (snapshot.empty) {
                    const html = "<div style='text-align:center; color:#94a3b8; padding:20px 0;'>暫無榜單資料</div>";
                    __leaderboardCache = { key: cacheKey, html, at: Date.now() };
                    setHtmlIfChanged(container, html);
                    return;
                }
                const fragment = document.createDocumentFragment();
                let rank = 1;
                snapshot.forEach(doc => {
                    const data = doc.data();
                    const isMe = currentUser && doc.id === currentUser.uid;
                    const row = document.createElement('div');
                    row.className = "rank-item-row" + (isMe ? " me-row" : "");
                    let rankClass = rank === 1 ? "rank-1" : (rank === 2 ? "rank-2" : (rank === 3 ? "rank-3" : ""));

                    row.innerHTML = `
                        <div style="display: flex; align-items: center; gap: 10px; overflow: hidden;">
                            <div class="rank-num ${rankClass}">${rank}</div>
                            <img loading="lazy" decoding="async" src="${avatarUrl(data)}" referrerpolicy="no-referrer" onerror="this.src='https://lh3.googleusercontent.com/a/default-user=s96-c'" style="width: 38px; height: 38px; border-radius: 50%; object-fit: cover; flex-shrink: 0;">
                            <div style="overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">
                                <div style="font-weight: 800; color: #1e293b; font-size: 0.92rem; overflow: hidden; text-overflow: ellipsis;">
                                    ${data.displayName || '學生'}${isMe ? ' <span style="font-size:0.75rem; color:var(--duo-green);">(你)</span>' : ''}
                                </div>
                                <div style="font-size: 0.75rem; color: #94a3b8;">${badgeLevelText(data)}</div>
                            </div>
                        </div>
                        <div style="text-align: right; flex-shrink: 0;">
                            <div style="font-weight: 800; color: var(--duo-purple); font-size: 0.92rem;"><i class="fa-solid fa-bolt-lightning"></i> ${data.xp || 0}</div>
                            <div style="font-size: 0.75rem; color: var(--duo-blue); font-weight: bold;"><i class="fa-solid fa-stopwatch"></i> ${formatFocusDurationText(getFocusSecondsOf(data))}</div>
                        </div>
                    `;
                    fragment.appendChild(row);
                    rank++;
                });
                container.replaceChildren(fragment);
                __leaderboardCache = { key: cacheKey, html: container.innerHTML, at: Date.now() };
            } catch (e) {
                setHtmlIfChanged(container, "<div style='text-align:center; color:#ef4444; padding:20px 0;'>載入失敗，請確認網路！</div>");
            }
        }

        async function loadFriendsLeaderboardData() {
            const container = byId('leaderboard-list-container');
            if (!currentUser || !window.currentUserData) {
                setHtmlIfChanged(container, "<div style='text-align:center; color:#94a3b8; padding:20px 0;'>請先登入後查看好友</div>");
                return;
            }
            const friendsCacheKey = `${currentUser.uid}|${(window.currentUserData.friends || []).join(',')}|${window.currentUserData.xp || 0}`;
            if (__friendsLeaderboardCache.key === friendsCacheKey && Date.now() - __friendsLeaderboardCache.at < LEADERBOARD_CACHE_TTL_MS) {
                setHtmlIfChanged(container, __friendsLeaderboardCache.html);
                return;
            }
            setHtmlIfChanged(container, "<div style='text-align:center; color:#94a3b8; padding:20px 0;'>載入好友排行中...</div>");

            const friendsEmails = window.currentUserData.friends || [];
            let targetUsers = [{
                email: currentUser.email,
                displayName: window.currentUserData.displayName || "我",
                xp: window.currentUserData.xp || 0,
                streakDays: window.currentUserData.streakDays || 0,
                focusSeconds: getFocusSecondsOf(window.currentUserData),
                level: window.currentUserData.unlockedLevels ? window.currentUserData.unlockedLevels[0] : '1A', badgeLevel: window.currentUserData.badgeLevel, photoURL: window.currentUserData.photoURL || (currentUser && currentUser.photoURL),
                isMe: true
            }];

            try {
                if (friendsEmails.length > 0) {
                    for (let i = 0; i < friendsEmails.length; i += 10) {
                        const chunk = friendsEmails.slice(i, i + 10);
                        const snap = await db.collection("users").where("email", "in", chunk).get();
                        snap.forEach(doc => {
                            const d = doc.data();
                            targetUsers.push({
                                email: d.email,
                                displayName: d.displayName || "好友",
                                xp: d.xp || 0,
                                streakDays: d.streakDays || 0,
                                focusSeconds: getFocusSecondsOf(d),
                                level: d.unlockedLevels ? d.unlockedLevels[0] : '1A', badgeLevel: d.badgeLevel, photoURL: d.photoURL,
                                isMe: false
                            });
                        });
                    }
                }

                targetUsers.sort((a, b) => (b.xp || 0) - (a.xp || 0));
                const fragment = document.createDocumentFragment();
                let rank = 1;
                targetUsers.forEach(u => {
                    const row = document.createElement('div');
                    row.className = "rank-item-row" + (u.isMe ? " me-row" : "");
                    let rankClass = rank === 1 ? "rank-1" : (rank === 2 ? "rank-2" : (rank === 3 ? "rank-3" : ""));

                    row.innerHTML = `
                        <div style="display: flex; align-items: center; gap: 10px; overflow: hidden;">
                            <div class="rank-num ${rankClass}">${rank}</div>
                            <img loading="lazy" decoding="async" src="${avatarUrl(data)}" referrerpolicy="no-referrer" onerror="this.src='https://lh3.googleusercontent.com/a/default-user=s96-c'" style="width: 38px; height: 38px; border-radius: 50%; object-fit: cover; flex-shrink: 0;">
                            <div style="display: flex; flex-direction: column; overflow: hidden;">
                                <div style="font-weight: 800; color: #1e293b; font-size: 0.92rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">
                                    ${u.displayName}${u.isMe ? ' <span style="font-size:0.75rem; color:var(--duo-green);">(你)</span>' : ''}
                                </div>
                                <div style="font-size: 0.75rem; color: #94a3b8; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">${badgeLevelText(u)}</div>
                            </div>
                        </div>
                        <div style="display: flex; align-items: center; gap: 8px; flex-shrink: 0;">
                            <div style="text-align: right;">
                                <div style="font-weight: 800; color: var(--duo-purple); font-size: 0.92rem;"><i class="fa-solid fa-bolt-lightning"></i> ${u.xp || 0}</div>
                                <div style="font-size: 0.75rem; color: var(--duo-blue); font-weight: bold;"><i class="fa-solid fa-stopwatch"></i> ${formatFocusDurationText(getFocusSecondsOf(u))}</div>
                            </div>
                            ${!u.isMe ? `<button onclick="removeFriend('${u.email}')" title="刪除好友" style="background:none; border:none; color:#9ca3af; cursor:pointer; padding:4px;"><i class="fa-solid fa-user-xmark"></i></button>` : ''}
                        </div>
                    `;
                    fragment.appendChild(row);
                    rank++;
                });

                if (friendsEmails.length === 0) {
                    const notice = document.createElement('div');
                    notice.style.cssText = "text-align:center; color:#6b7280; font-size:0.85rem; padding:15px 0;";
                    notice.innerHTML = `目前只有你一人喔！點擊右上角「<strong>+ 加好友</strong>」與好友一同切磋！`;
                    fragment.appendChild(notice);
                }
                container.replaceChildren(fragment);
                __friendsLeaderboardCache = { key: friendsCacheKey, html: container.innerHTML, at: Date.now() };
            } catch (err) {
                setHtmlIfChanged(container, "<div style='text-align:center; color:#ef4444; padding:20px 0;'>載入好友資料失敗，請確認網路！</div>");
            }
        }

        function friendEsc(v) {
            return String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));
        }
        async function addFriendEmailToMine(email) {
            const normalized = String(email || '').trim().toLowerCase();
            if (!normalized) return;
            const friends = Array.isArray(window.currentUserData.friends) ? [...window.currentUserData.friends] : [];
            if (!friends.map(e => String(e).toLowerCase()).includes(normalized)) friends.push(normalized);
            window.currentUserData.friends = friends;
            __friendsLeaderboardCache.at = 0;
            await db.collection('users').doc(currentUser.uid).set({ friends }, { merge: true });
        }
        async function checkFriendRequests(showModal = true) {
            if (!currentUser || !window.currentUserData) return [];
            try {
                const sentSnap = await db.collection('friendRequests').where('fromUid', '==', currentUser.uid).get();
                const sent = [];
                sentSnap.forEach(doc => { const d = doc.data(); if (d.fromUid === currentUser.uid && d.toUid !== currentUser.uid) sent.push({ id: doc.id, ...d }); });
                for (const req of sent.filter(r => r.status === 'accepted')) {
                    await addFriendEmailToMine(req.toEmail);
                    await db.collection('friendRequests').doc(req.id).set({ status: 'completed', completedAt: Date.now() }, { merge: true });
                    showCoinToast(`🎉 ${req.toName || req.toEmail} 已接受好友邀請！`);
                }
                const incomingSnap = await db.collection('friendRequests').where('toUid', '==', currentUser.uid).get();
                const incoming = [];
                incomingSnap.forEach(doc => { const d = doc.data(); if (d.toUid === currentUser.uid && d.status === 'pending') incoming.push({ id: doc.id, ...d }); });
                const list = byId('friend-request-list');
                if (list) {
                    list.innerHTML = incoming.length ? incoming.map(req => `
                        <div style="display:flex; align-items:center; gap:10px; padding:12px; border:2px solid #e2e8f0; border-radius:14px; text-align:left;">
                            <div style="flex:1; min-width:0;">
                                <div style="font-weight:900; color:#1e293b;">${friendEsc(req.fromName || '一位學生')}</div>
                                <div style="font-size:.78rem; color:#94a3b8; overflow:hidden; text-overflow:ellipsis;">${friendEsc(req.fromEmail || '')}</div>
                            </div>
                            <button class="btn-3d btn-3d-primary" style="padding:8px 12px;" onclick="respondFriendRequest('${req.id}', true)">接受</button>
                            <button class="btn-3d btn-3d-secondary" style="padding:8px 12px;" onclick="respondFriendRequest('${req.id}', false)">拒絕</button>
                        </div>`).join('') : '<div style="text-align:center; color:#94a3b8; padding:16px;">目前沒有新的好友邀請</div>';
                }
                if (incoming.length && showModal) openModal('modal-friend-requests');
                return incoming;
            } catch (e) {
                console.warn('讀取好友邀請失敗:', e);
                return [];
            }
        }
        async function respondFriendRequest(requestId, accept) {
            if (!currentUser || !window.currentUserData) return;
            try {
                const ref = db.collection('friendRequests').doc(requestId);
                const snap = await ref.get();
                if (!snap.exists) return;
                const req = snap.data();
                if (req.toUid !== currentUser.uid || req.status !== 'pending') return;
                if (accept) await addFriendEmailToMine(req.fromEmail);
                await ref.set({ status: accept ? 'accepted' : 'declined', respondedAt: Date.now() }, { merge: true });
                showCoinToast(accept ? '🎉 已成為好友，雙方互相關注！' : '已拒絕好友邀請');
                const incoming = await checkFriendRequests(false);
                if (!incoming.length) closeModal('modal-friend-requests');
                loadFriendsLeaderboardData();
            } catch (e) {
                alert('處理好友邀請失敗：' + e.message);
            }
        }

        byId('btn-confirm-add-friend').onclick = async () => {
            const input = byId('input-friend-email');
            const errDiv = byId('add-friend-error-msg');
            const targetEmail = input.value.trim().toLowerCase();
            if (!targetEmail) return (errDiv.innerText = "請輸入好友的電子信箱！", errDiv.classList.remove('hidden'));
            if (targetEmail === currentUser.email.toLowerCase()) return (errDiv.innerText = "不能邀請自己喔！", errDiv.classList.remove('hidden'));
            const currentFriends = window.currentUserData.friends || [];
            if (currentFriends.map(e => e.toLowerCase()).includes(targetEmail)) {
                return (errDiv.innerText = "此使用者已經在您的好友名單中囉！", errDiv.classList.remove('hidden'));
            }
            const btnConfirm = byId('btn-confirm-add-friend');
            btnConfirm.disabled = true;
            btnConfirm.innerText = "送出中...";
            try {
                const querySnap = await db.collection("users").where("email", "==", targetEmail).limit(1).get();
                if (querySnap.empty) {
                    errDiv.innerText = "找不到此帳號！請確認對方是否已登入系統建立角色。";
                    errDiv.classList.remove('hidden');
                    return;
                }
                let targetDoc = null;
                querySnap.forEach(doc => { targetDoc = doc; });
                const targetData = targetDoc.data() || {};
                const requestId = `${currentUser.uid}_${targetDoc.id}`;
                const existing = await db.collection('friendRequests').doc(requestId).get();
                if (existing.exists && existing.data().status === 'pending') {
                    errDiv.innerText = "邀請已送出，等待對方接受中。";
                    errDiv.classList.remove('hidden');
                    return;
                }
                await db.collection('friendRequests').doc(requestId).set({
                    fromUid: currentUser.uid,
                    fromEmail: String(currentUser.email || '').toLowerCase(),
                    fromName: window.currentUserData.displayName || currentUser.displayName || '一位學生',
                    toUid: targetDoc.id,
                    toEmail: targetEmail,
                    toName: targetData.displayName || '',
                    status: 'pending',
                    createdAt: Date.now()
                }, { merge: true });
                input.value = "";
                errDiv.classList.add('hidden');
                closeModal('modal-add-friend');
                alert("好友邀請已送出！對方登入或打開排行榜時會看到接受通知。");
            } catch (e) {
                errDiv.innerText = "送出邀請失敗：" + e.message;
                errDiv.classList.remove('hidden');
            } finally {
                btnConfirm.disabled = false;
                btnConfirm.innerText = "送出邀請";
            }
        };

        async function removeFriend(email) {
            if (!confirm(`確定要將 ${email} 從好友名單中移除嗎？`)) return;
            try {
                let currentFriends = (window.currentUserData.friends || []).filter(e => e.toLowerCase() !== email.toLowerCase());
                await db.collection("users").doc(currentUser.uid).set({ friends: currentFriends }, { merge: true });
                window.currentUserData.friends = currentFriends;
                __friendsLeaderboardCache.at = 0;
                loadFriendsLeaderboardData();
            } catch (e) {
                alert("移除好友失敗：" + e.message);
            }
        }

        let calendarCurrentDate = new Date();

        function renderStreakCalendar(dateObj) {
            const year = dateObj.getFullYear();
            const month = dateObj.getMonth();
            byId('lbl-calendar-month-title').innerText = `${year}年 ${month + 1}月`;

            const container = byId('calendar-days-container');
            if (!container) return;

            const firstDayIndex = new Date(year, month, 1).getDay();
            const totalDays = new Date(year, month + 1, 0).getDate();
            const historyList = (window.currentUserData && Array.isArray(window.currentUserData.checkInHistory)) ? window.currentUserData.checkInHistory : [];
            const signature = `${year}-${month}|${historyList.join(',')}`;
            if (__calendarRenderSignature === signature && container.childElementCount > 0) return;
            __calendarRenderSignature = signature;
            const historySet = new Set(historyList);
            const fragment = document.createDocumentFragment();

            for (let i = 0; i < firstDayIndex; i++) {
                const emptyCell = document.createElement('div');
                emptyCell.className = "calendar-day empty";
                fragment.appendChild(emptyCell);
            }

            for (let day = 1; day <= totalDays; day++) {
                const dayCell = document.createElement('div');
                dayCell.className = "calendar-day";
                dayCell.innerText = day;
                const currentCellDateStr = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
                if (historySet.has(currentCellDateStr)) dayCell.classList.add('checked');
                fragment.appendChild(dayCell);
            }
            container.replaceChildren(fragment);
        }

        function openStreakDashboard() {
            renderStreakCalendar(calendarCurrentDate);
            openModal('modal-streak-dashboard');
        }

        byId('btn-cal-prev').onclick = () => {
            calendarCurrentDate.setMonth(calendarCurrentDate.getMonth() - 1);
            renderStreakCalendar(calendarCurrentDate);
        };
        byId('btn-cal-next').onclick = () => {
            calendarCurrentDate.setMonth(calendarCurrentDate.getMonth() + 1);
            renderStreakCalendar(calendarCurrentDate);
        };

        function triggerLevelSelectionModal() {
            let cachedUnlocked = [];
            try { cachedUnlocked = JSON.parse(localStorage.getItem('cached_unlocked_levels') || '[]'); } catch(e) {}
            const userUnlocked = ((window.currentUserData && window.currentUserData.unlockedLevels)
                ? window.currentUserData.unlockedLevels
                : (cachedUnlocked.length > 0 ? cachedUnlocked : ['0A'])).map(l => String(l).trim().toUpperCase());

            const allLevels = [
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

            const initialLevelSelect = byId('initial-level-select');
            if (!initialLevelSelect) return;
            const signature = `${userUnlocked.slice().sort().join(',')}|${currentConfig.level || '1A'}`;
            if (__levelModalSignature === signature && initialLevelSelect.options.length > 0) {
                openModal('modal-select-initial-level');
                return;
            }
            __levelModalSignature = signature;
            const fragment = document.createDocumentFragment();
            allLevels.forEach(item => {
                const opt = document.createElement('option');
                opt.value = item.code;
                const isUnlocked = userUnlocked.includes(item.code.toUpperCase());
                opt.innerText = isUnlocked ? item.title : `🔒 ${item.title} (未開通)`;
                opt.disabled = !isUnlocked;
                if (item.code.toUpperCase() === (currentConfig.level || '1A').toUpperCase()) opt.selected = true;
                fragment.appendChild(opt);
            });
            initialLevelSelect.replaceChildren(fragment);
            openModal('modal-select-initial-level');
        }

        byId('btn-confirm-initial-level').onclick = () => {
            const initialLevelSelect = byId('initial-level-select');
            if (!initialLevelSelect) return;
            const selectedVal = initialLevelSelect.value;
            const selectedText = initialLevelSelect.options[initialLevelSelect.selectedIndex].text;
            closeModal('modal-select-initial-level');
            selectLevel(selectedVal, selectedText);
        };

