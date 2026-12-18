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
                            <img loading="lazy" decoding="async" src="https://lh3.googleusercontent.com/a/default-user" style="width: 38px; height: 38px; border-radius: 50%; object-fit: cover; flex-shrink: 0;">
                            <div style="overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">
                                <div style="font-weight: 800; color: #1e293b; font-size: 0.92rem; overflow: hidden; text-overflow: ellipsis;">
                                    ${data.displayName || '學生'}${isMe ? ' <span style="font-size:0.75rem; color:var(--duo-green);">(你)</span>' : ''}
                                </div>
                                <div style="font-size: 0.75rem; color: #94a3b8;">${data.unlockedLevels ? data.unlockedLevels[0] : '1A'}</div>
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
                level: window.currentUserData.unlockedLevels ? window.currentUserData.unlockedLevels[0] : '1A',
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
                                level: d.unlockedLevels ? d.unlockedLevels[0] : '1A',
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
                            <img loading="lazy" decoding="async" src="https://lh3.googleusercontent.com/a/default-user" style="width: 38px; height: 38px; border-radius: 50%; object-fit: cover; flex-shrink: 0;">
                            <div style="display: flex; flex-direction: column; overflow: hidden;">
                                <div style="font-weight: 800; color: #1e293b; font-size: 0.92rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">
                                    ${u.displayName}${u.isMe ? ' <span style="font-size:0.75rem; color:var(--duo-green);">(你)</span>' : ''}
                                </div>
                                <div style="font-size: 0.75rem; color: #94a3b8; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">${u.email}</div>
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

        byId('btn-confirm-add-friend').onclick = async () => {
            const input = byId('input-friend-email');
            const errDiv = byId('add-friend-error-msg');
            const targetEmail = input.value.trim().toLowerCase();

            if (!targetEmail) return (errDiv.innerText = "請輸入好友的電子信箱！", errDiv.classList.remove('hidden'));
            if (targetEmail === currentUser.email.toLowerCase()) return (errDiv.innerText = "不能將自己加為好友喔！", errDiv.classList.remove('hidden'));

            const currentFriends = window.currentUserData.friends || [];
            if (currentFriends.map(e => e.toLowerCase()).includes(targetEmail)) {
                return (errDiv.innerText = "此使用者已經在您的好友名單中囉！", errDiv.classList.remove('hidden'));
            }

            const btnConfirm = byId('btn-confirm-add-friend');
            btnConfirm.disabled = true;
            btnConfirm.innerText = "驗證中...";
            try {
                const querySnap = await db.collection("users").where("email", "==", targetEmail).limit(1).get();
                if (querySnap.empty) {
                    errDiv.innerText = "找不到此帳號！請確認對方是否已登入系統建立角色。";
                    errDiv.classList.remove('hidden');
                    return;
                }
                currentFriends.push(targetEmail);
                await db.collection("users").doc(currentUser.uid).set({ friends: currentFriends }, { merge: true });
                window.currentUserData.friends = currentFriends;
                __friendsLeaderboardCache.at = 0;
                input.value = "";
                errDiv.classList.add('hidden');
                closeModal('modal-add-friend');
                alert("已成功加入好友！");
                loadFriendsLeaderboardData();
            } catch (e) {
                errDiv.innerText = "新增好友失敗：" + e.message;
                errDiv.classList.add('hidden');
            } finally {
                btnConfirm.disabled = false;
                btnConfirm.innerText = "確認新增";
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

