/*
 * auth-account.js — 登入、白名單驗證、帳號資料同步（首屏最後載入）
 * 依賴 index.html 先載入 Firebase SDK 與 js/firebase-config.js 提供的 auth/db/ProgressModel。
 */

let __renderUserInfoSignature = '';

async function verifyAndSyncUser(user, isInteractive = false) {
            try {
                const gasResult = await requestGAS(AUTH_WHITELIST_API, '', `email=${encodeURIComponent(user.email)}`);
                if (!gasResult || gasResult.status !== "success") {
                    if (isInteractive) hideIslandLoading();
                    alert("您不在系統白名單內或帳號已被停權！\n請聯繫管理員開通。");
                    await auth.signOut();
                    return;
                }

                let rawLevels = gasResult.allowedLevels || [];
                if (!Array.isArray(rawLevels)) rawLevels = [String(rawLevels)];
                let unlockedLevels = rawLevels.map(l => String(l).trim().toUpperCase()).filter(Boolean);

                if (gasResult.memberships && Array.isArray(gasResult.memberships)) {
                    gasResult.memberships.forEach(m => {
                        if (m.courseId && !unlockedLevels.includes(m.courseId.toUpperCase())) {
                            unlockedLevels.push(m.courseId.toUpperCase());
                        }
                    });
                }
                if (unlockedLevels.length === 0) unlockedLevels = ['0A'];
                localStorage.setItem('cached_unlocked_levels', JSON.stringify(unlockedLevels));

                const memberships = unlockedLevels.map(lvl => ({
                    courseId: lvl,
                    expireDate: gasResult.expireAt || "2027-12-31",
                    status: "active"
                }));

                const firestoreData = await ProgressModel.loadProgress(user.uid);
                if (!firestoreData) {
                    window.tempMemberInfo = {
                        realName: gasResult.realName || "",
                        nickname: gasResult.nickname || "",
                        role: gasResult.role || "student",
                        status: "active"
                    };
                    window.tempMemberships = memberships;
                    window.tempUnlockedLevels = unlockedLevels;
                    if (isInteractive) hideIslandLoading();
                    closeModal('login-modal');
                    openModal('modal-setup-nickname');
                    syncMutualExclusiveLangs('setup');
                } else {
                    window.currentUserData = firestoreData;
                    if (typeof ensureCoinEconomyMigration === 'function') ensureCoinEconomyMigration();
                    window.currentUserData.realName = gasResult.realName || firestoreData.realName || "-";
                    window.currentUserData.role = gasResult.role || firestoreData.role || "Student";
                    window.currentUserData.status = "開通中";
                    window.currentUserData.memberships = memberships;
                    window.currentUserData.unlockedLevels = unlockedLevels;
                    if (user.photoURL && window.currentUserData.photoURL !== user.photoURL) {
                        window.currentUserData.photoURL = user.photoURL;
                        ProgressModel.saveProgress(user.uid, { photoURL: user.photoURL }).catch(() => {});
                    }
                    
                    if (!Array.isArray(window.currentUserData.completedLessons)) window.currentUserData.completedLessons = [];
                    if (!Array.isArray(window.currentUserData.friends)) window.currentUserData.friends = [];
                    if (!window.currentUserData.modeScores) window.currentUserData.modeScores = {};

                    if (window.currentUserData.learnCategory) setLearnCategory(window.currentUserData.learnCategory);
                    if (window.currentUserData.nativeLanguage) setUserLang(window.currentUserData.nativeLanguage);
                    if (!unlockedLevels.includes(currentConfig.level)) currentConfig.level = unlockedLevels[0];
                    __renderUserInfoSignature = '';
                    bumpRoadmapVersion();

                    closeModal('login-modal');
                    renderUserInfo();
                    if (typeof checkFriendRequests === 'function') setTimeout(() => checkFriendRequests(), 800);
                    if (typeof checkHeartRequests === 'function') setTimeout(() => checkHeartRequests(), 1200);
                    if (typeof updateHeartDisplay === 'function') updateHeartDisplay();

                    if (isInteractive) {
                        updateIslandLoading("🏝️ 同步最新地圖中...", 75);
                        await autoLoadCategoryData(currentConfig.category, true);
                        hideIslandLoading();
                        resumeLastPlayedProgress();
                    }

                    claimDailyLoginBonus();   // 每日登入獎勵（每天第一次登入發放）
                }
            } catch (err) {
                if (isInteractive) hideIslandLoading();
                console.error("驗證失敗:", err);
                alert("伺服器連線驗證失敗：" + err.message);
                await auth.signOut();
            }
        }

        async function isNicknameTaken(nickname, excludeUid = null) {
            try {
                const snap = await db.collection("users").where("displayName", "==", nickname).get();
                if (snap.empty) return false;
                if (excludeUid) {
                    let hasOtherUser = false;
                    snap.forEach(doc => { if (doc.id !== excludeUid) hasOtherUser = true; });
                    return hasOtherUser;
                }
                return true;
            } catch (err) {
                console.error("檢查暱稱失敗:", err);
                return false;
            }
        }

        let authMode = 'login';
        const tabLogin = byId('tab-login');
        const tabRegister = byId('tab-register');
        const btnAuthSubmit = byId('btn-auth-submit');
        const loginErrorMsg = byId('login-error-msg');

        tabLogin.onclick = () => {
            authMode = 'login';
            tabLogin.classList.replace('btn-3d-secondary', 'btn-3d-primary');
            tabRegister.classList.replace('btn-3d-primary', 'btn-3d-secondary');
            btnAuthSubmit.innerText = '登入';
        };

        tabRegister.onclick = () => {
            authMode = 'register';
            tabRegister.classList.replace('btn-3d-secondary', 'btn-3d-primary');
            tabLogin.classList.replace('btn-3d-primary', 'btn-3d-secondary');
            btnAuthSubmit.innerText = '註冊帳號';
        };

        function handleOpenRegisterModal() {
            authMode = 'register';
            tabRegister.classList.replace('btn-3d-secondary', 'btn-3d-primary');
            tabLogin.classList.replace('btn-3d-primary', 'btn-3d-secondary');
            btnAuthSubmit.innerText = '註冊帳號';
            openModal('login-modal');
        }

        auth.onAuthStateChanged(async (user) => {
            if (user) {
                currentUser = user;
                await verifyAndSyncUser(user, false);
            } else {
                currentUser = null;
                window.currentUserData = null;
                __renderUserInfoSignature = '';
                bumpRoadmapVersion();
                goToStep('step-welcome');
                byId('lbl-username').innerText = "訪客";
                byId('lbl-bolt-xp').innerText = "0";
                byId('lbl-coins').innerText = "0";
                updateDailyTaskBadge();
            }
        });

        byId('btn-save-initial-nickname').onclick = async () => {
            const nickname = byId('input-setup-nickname').value.trim();
            const learnCategory = byId('select-setup-learn-lang').value;
            const nativeLang = byId('select-native-language').value;
            const errDiv = byId('setup-nickname-error');
            const submitBtn = byId('btn-save-initial-nickname');

            if (nickname.length < 2 || nickname.length > 12) {
                errDiv.innerText = "暱稱需介於 2 到 12 個字元！";
                errDiv.classList.remove('hidden');
                return;
            }

            submitBtn.disabled = true;
            submitBtn.innerText = "檢查暱稱中...";

            try {
                if (await isNicknameTaken(nickname, currentUser.uid)) {
                    errDiv.innerText = "此暱稱已被其他學員使用，請換一個再試！";
                    errDiv.classList.remove('hidden');
                    return;
                }

                showIslandLoading("角色誕生！正在開闢專屬島嶼...", 50);
                const initialData = {
                    email: currentUser.email,
                    displayName: nickname,
                    photoURL: currentUser.photoURL || "",
                    realName: window.tempMemberInfo.realName || "",
                    role: window.tempMemberInfo.role || "student",
                    status: "開通中",
                    learnCategory: learnCategory,
                    nativeLanguage: nativeLang,
                    xp: 0,
                    streakDays: 0,
                    lastCheckInDate: "",
                    checkInHistory: [],
                    focusSeconds: 0,
                    focusHours: 0.0,
                    unlockedLevels: window.tempUnlockedLevels || ['0A'],
                    memberships: window.tempMemberships || [],
                    lastNicknameUpdatedAt: 0,
                    unitProgress: {},
                    friends: [],
                    completedLessons: [],
                    modeScores: {},
                    ...(typeof buildNewAccountEconomyFields === 'function' ? buildNewAccountEconomyFields() : {
                        coins: 100,
                        coinEconomyV2: 1,
                        skillV2: 1,
                        skillScore: 100,
                        hearts: 3,
                        heartUpdatedAt: Date.now(),
                        createdAt: Date.now()
                    })
                };

                await db.collection('users').doc(currentUser.uid).set(initialData, { merge: true });
                window.currentUserData = initialData;
                closeModal('modal-setup-nickname');
                setLearnCategory(learnCategory);
                setUserLang(nativeLang);
                renderUserInfo();

                updateIslandLoading("正在載入最新地圖...", 85);
                await autoLoadCategoryData(learnCategory, true);
                hideIslandLoading();
                resumeLastPlayedProgress();
            } catch (e) {
                hideIslandLoading();
                errDiv.innerText = "儲存失敗：" + e.message;
                errDiv.classList.remove('hidden');
            } finally {
                submitBtn.disabled = false;
                submitBtn.innerText = "完成設定並開始學習";
            }
        };

        function setLearnCategory(cat) {
            if (currentConfig.category !== cat) {
                currentConfig.category = cat;
                try { localStorage.setItem('preferred_learn_category', cat); } catch (error) {}
            }
            updateUserFlagIcon();
        }

        async function updateAccountLearnCategory(cat) {
            setLearnCategory(cat);
            if (currentUser) {
                try {
                    await db.collection('users').doc(currentUser.uid).set({ learnCategory: cat }, { merge: true });
                    if (window.currentUserData) window.currentUserData.learnCategory = cat;
                } catch (e) { console.error("更新學習語言偏好失敗:", e); }
            }

            syncMutualExclusiveLangs('account');
            closeProfileView();
            showIslandLoading(`🏝️ 島嶼生成中，正在同步最新地圖...`, 35);
            try {
                await autoLoadCategoryData(cat, true);
                hideIslandLoading();
                renderAllLessonsForLevel(currentConfig.level);
                goToStep('step-lesson');
            } catch (e) {
                hideIslandLoading();
                alert(`載入地圖失敗，請確認網路！`);
            }
        }

        async function updateAccountNativeLang(lang) {
            setUserLang(lang);
            localStorage.setItem('preferred_user_lang', lang);
            if (currentUser) {
                try {
                    await db.collection('users').doc(currentUser.uid).set({ nativeLanguage: lang }, { merge: true });
                    if (window.currentUserData) window.currentUserData.nativeLanguage = lang;
                } catch (e) { console.error("更新母語偏好失敗:", e); }
            }
            syncMutualExclusiveLangs('account');
        }

        function renderUserInfo() {
            if (!window.currentUserData) return;
            const __signature = JSON.stringify([
                currentUser ? currentUser.uid : '',
                window.currentUserData.displayName,
                window.currentUserData.email,
                window.currentUserData.xp,
                window.currentUserData.coins,
                window.currentUserData.streakDays,
                window.currentUserData.focusSeconds,
                window.currentUserData.focusHours,
                window.currentUserData.nativeLanguage,
                window.currentUserData.learnCategory,
                window.currentUserData.memberships,
                currentConfig.level
            ]);
            if (__renderUserInfoSignature === __signature) {
                updateCoinDisplay();
                updateDailyTaskBadge();
                return;
            }
            __renderUserInfoSignature = __signature;
            const streakDays = window.currentUserData.streakDays || 0;
            const xp = window.currentUserData.xp || 0;
            const displayName = window.currentUserData.displayName || "學生";
            const totalSeconds = Number(window.currentUserData.focusSeconds || (window.currentUserData.focusHours ? window.currentUserData.focusHours * 3600 : 0));
            const focusText = formatFocusDurationText(totalSeconds);

            const savedLang = window.currentUserData.nativeLanguage || localStorage.getItem('preferred_user_lang') || 'zh';
            setUserLang(savedLang);
            const accountLangSelect = byId('select-account-language');
            if (accountLangSelect) accountLangSelect.value = savedLang;

            const savedCategory = window.currentUserData.learnCategory || localStorage.getItem('preferred_learn_category') || 'korean';
            setLearnCategory(savedCategory);
            const accountLearnLangSelect = byId('select-account-learn-language');
            if (accountLearnLangSelect) accountLearnLangSelect.value = savedCategory;

            syncMutualExclusiveLangs('account');
            updateUserFlagIcon();
            byId('lbl-username').innerText = displayName;
            byId('lbl-streak-days').innerText = streakDays;
            byId('lbl-bolt-xp').innerText = xp;
            updateCoinDisplay();
            updateDailyTaskBadge();
            byId('lbl-user-level').innerText = currentConfig.level || "1A";
            
            const dashDays = byId('dash-streak-days');
            const dashFocus = byId('dash-focus-hours');
            if (dashDays) dashDays.innerText = streakDays;
            if (dashFocus) dashFocus.innerText = focusText;

            byId('myaccount-nickname').innerText = displayName;
            byId('myaccount-email').innerText = currentUser ? currentUser.email : "";
            byId('myaccount-xp').innerText = xp;
            byId('myaccount-streak').innerText = streakDays;

            const myaccountFocus = byId('myaccount-focus-text');
            if (myaccountFocus) myaccountFocus.innerText = focusText;

            const courseContainer = byId('myaccount-memberships-list');
            const list = window.currentUserData.memberships || [];
            if (list.length > 0) {
                const fragment = document.createDocumentFragment();
                list.forEach(c => {
                    const pill = document.createElement('div');
                    pill.className = "course-pill";
                    pill.innerText = `${c.courseId} | 到期日 ${c.expireDate}`;
                    fragment.appendChild(pill);
                });
                courseContainer.replaceChildren(fragment);
            } else {
                setHtmlIfChanged(courseContainer, "<span class='course-pill'>尚無開通課程</span>");
            }
        }

        byId('btn-save-nickname').onclick = async () => {
            const newName = byId('input-edit-nickname').value.trim();
            const errDiv = byId('edit-nickname-error-msg');
            const btnSave = byId('btn-save-nickname');
            const now = Date.now();

            if (newName.length < 2 || newName.length > 12) {
                errDiv.innerText = "暱稱需介於 2 到 12 個字元！";
                errDiv.classList.remove('hidden');
                return;
            }
            if (newName === (window.currentUserData.displayName || '')) {
                errDiv.innerText = "新暱稱與現有暱稱相同！";
                errDiv.classList.remove('hidden');
                return;
            }
            const lastUpdated = window.currentUserData.lastNicknameUpdatedAt || 0;
            const diffSeconds = Math.floor((now - lastUpdated) / 1000);
            if (diffSeconds < 30) {
                errDiv.innerText = `冷卻中！請等待 ${30 - diffSeconds} 秒後再修改。`;
                errDiv.classList.remove('hidden');
                return;
            }

            btnSave.disabled = true;
            btnSave.innerText = "檢查重複中...";
            try {
                if (await isNicknameTaken(newName, currentUser.uid)) {
                    errDiv.innerText = "此暱稱已被其他學員使用，請換一個再試！";
                    errDiv.classList.remove('hidden');
                    return;
                }
                await ProgressModel.saveProgress(currentUser.uid, { displayName: newName, lastNicknameUpdatedAt: now });
                window.currentUserData.displayName = newName;
                window.currentUserData.lastNicknameUpdatedAt = now;
                renderUserInfo();
                closeModal('modal-edit-nickname');
                alert("暱稱修改成功！");
            } catch (e) {
                errDiv.innerText = "修改失敗：" + e.message;
                errDiv.classList.remove('hidden');
            } finally {
                btnSave.disabled = false;
                btnSave.innerText = "儲存修改";
            }
        };

        const btnCancelNickname = byId('btn-cancel-nickname');
        if (btnCancelNickname) btnCancelNickname.onclick = () => closeModal('modal-edit-nickname');

byId('btn-google-login').onclick = async () => {
            const provider = new firebase.auth.GoogleAuthProvider();
            provider.setCustomParameters({ prompt: 'select_account' });
            try { 
                showIslandLoading("地圖生成中...", 30);
                const cred = await auth.signInWithPopup(provider);
                await verifyAndSyncUser(cred.user, true);
            } catch (err) { 
                if (err.code === 'auth/popup-blocked' || err.code === 'auth/operation-not-supported-in-this-environment') {
                    try {
                        await auth.signInWithRedirect(provider);
                        return;
                    } catch (redirErr) {
                        hideIslandLoading();
                        showLoginError(redirErr.message);
                    }
                } else {
                    hideIslandLoading();
                    showLoginError(err.message); 
                }
            }
        };

        btnAuthSubmit.onclick = async () => {
            const email = byId('email-input').value.trim();
            const password = byId('password-input').value;
            if (!email || !password) return showLoginError("請輸入信箱與密碼！");
            try {
                showIslandLoading("帳號驗證中...", 30);
                let cred;
                if (authMode === 'login') cred = await auth.signInWithEmailAndPassword(email, password);
                else cred = await auth.createUserWithEmailAndPassword(email, password);
                await verifyAndSyncUser(cred.user, true);
            } catch (err) { 
                hideIslandLoading();
                showLoginError(err.message); 
            }
        };

        function showLoginError(msg) {
            loginErrorMsg.innerText = msg;
            loginErrorMsg.classList.remove('hidden');
        }

        byId('btn-forgot-password').onclick = () => openModal('modal-forgot-password');
        byId('btn-cancel-forgot-password').onclick = () => closeModal('modal-forgot-password');
        byId('btn-send-reset-email').onclick = async () => {
            const email = byId('input-forgot-email').value.trim();
            if (!email) return alert("請輸入電子郵件！");
            try {
                await auth.sendPasswordResetEmail(email);
                alert("重設信件已寄出，請至信箱查收！");
                closeModal('modal-forgot-password');
            } catch (err) {
                alert("寄送失敗：" + err.message);
            }
        };
