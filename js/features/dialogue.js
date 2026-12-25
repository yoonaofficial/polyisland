/*
 * dialogue.js — 雙角色對話挑戰（延遲載入）
 * 入口：startSentenceChatChallenge。語音評分在 services/speech-recognition.js。
 */

        function startSentenceChatChallenge() {
            stopSpeechRecognition();
            stopChallengeTimer();
            revokeUserAudioUrl();
            chatRounds = [];
            const targetLevelNormalized = normalizeLevelStr(currentConfig.level);
            const is0ALevel = (targetLevelNormalized === '0A');
            const tag = getModeTagText();

            const titleElem = byId('lbl-chat-mode-title');
            if (titleElem) titleElem.innerText = `對話挑戰 ${tag}`;

            const rows = getIndexedItems('dialogue', targetLevelNormalized, currentConfig.unit_id, currentConfig.lesson);

            let extractedRounds = [];
            rows.forEach((d, idx) => {
                const aText = (d.a1 || '').trim();
                const bText = (d.b1 || '').trim();
                if (aText || bText) {
                    extractedRounds.push({
                        roundNum: idx + 1,
                        aText: aText,
                        bText: bText,
                        axText: (d.a1x || aText).trim(),
                        bxText: (d.b1x || bText).trim(),
                        aAudio: d.a1_audio || d.audio_url || '',
                        bAudio: d.b1_audio || d.audio_url || '',
                        zh_tw: d.zh_tw || d.zh || ''
                    });
                }
            });

            if (extractedRounds.length === 0) return alert("此關卡 dialogue 分頁無題目資料！");

            chatRounds = shuffleArray(extractedRounds);

            chatRoundIndex = 0;
            totalChallengeQuestions = chatRounds.length * 2;
            pointsPerQuestion = totalChallengeQuestions > 0 ? (100 / totalChallengeQuestions) : 10;
            
            chatRole = 'A';
            isChatChallengeMode = (activeChallengeType === 'timed' || (activeChallengeType === 'entry' && !is0ALevel));

            goToStep('step-quiz-sentence-chat');
            displayChatRound();
            if (activeChallengeType === 'timed') startChallengeTimer('chat');
        }

        function handleBubbleAClick() {
            if (chatRole === 'B' && activeChallengeType === 'entry') {
                isBubbleARevealed = !isBubbleARevealed;   // 入門模式：點聲波顯示 / 收起韓文
                renderSpeakerABubbleContent();
                return;
            }
            if (chatRole === 'B' && activeChallengeType === 'timed') {
                if (!chatRoundPassed && !isCurrentQuestionAnswered) {
                    return;
                }
                isBubbleARevealed = !isBubbleARevealed;
                renderSpeakerABubbleContent();
            }
        }

        function handleBubbleBClick() {
            if (chatRole === 'A' && (chatRoundPassed || isCurrentQuestionAnswered)) {
                isBubbleBRevealed = !isBubbleBRevealed;   // 角色 A 答題後：點聲波才顯示/收起對方句子
                renderSpeakerBBubbleContent();
                return;
            }
            if (chatRole === 'B' && activeChallengeType === 'timed') {
                if (!chatRoundPassed && !isCurrentQuestionAnswered) {
                    return;
                }
                isBubbleBRevealed = !isBubbleBRevealed;
                renderSpeakerBBubbleContent();
            }
        }

        // 取得目前角色的提示詞（放進對話框，取代「依照提示念出句子」等指示文字）
        function getChatHintText() {
            const r = chatRounds[chatRoundIndex];
            if (!r) return '';
            const h = (chatRole === 'A') ? (r.axText || r.aText) : (r.bxText || r.bText);
            return (h && h.trim()) ? `💡 ${h.trim()}` : '';
        }

        function renderSpeakerABubbleContent() {
            const curRound = chatRounds[chatRoundIndex];
            if (!curRound) return;
            const lblBubbleAText = byId('lbl-chat-bubble-a-text');
            const btnPlayA = byId('btn-bubble-play-a');

            const isRevealed = (chatRoundPassed || isCurrentQuestionAnswered) && isBubbleARevealed;

            if (chatRole === 'B' && activeChallengeType === 'entry' && !isBubbleARevealed) {
                // 入門模式：對方的句子預設只顯示聲波與播放鍵，按下聲波才顯示韓文
                setHtmlIfChanged(lblBubbleAText, `
                    <div class="audio-wave-bar" title="點一下顯示韓文">
                        <div class="audio-wave-icon">
                            <span></span><span></span><span></span><span></span>
                            <span></span><span></span><span></span><span></span>
                        </div>
                    </div>
                `);
                if (btnPlayA) btnPlayA.style.display = 'inline-flex';
            } else if (chatRole === 'B' && activeChallengeType === 'timed' && !isRevealed) {
                setHtmlIfChanged(lblBubbleAText, `
                    <div class="audio-wave-bar" title="比對答案後點擊可切換查看原句提示">
                        <div class="audio-wave-icon">
                            <span></span><span></span><span></span><span></span>
                            <span></span><span></span><span></span><span></span>
                        </div>
                    </div>
                `);
                if (btnPlayA) btnPlayA.style.display = 'inline-flex';
            } else {
                lblBubbleAText.innerText = curRound.aText;
                if (btnPlayA) btnPlayA.style.display = (chatRole === 'B') ? 'inline-flex' : 'none';
            }
        }

        /* ===== 對話挑戰角色 B 氣泡文字渲染修改：入門程度改為「依照提示念出句子」 ===== */
        function renderSpeakerBBubbleContent() {
            const curRound = chatRounds[chatRoundIndex];
            if (!curRound) return;
            const lblBubbleBText = byId('lbl-chat-bubble-b-text');
            const btnPlayB = byId('btn-bubble-play-b');

            if (chatRole === 'B') {
                if (activeChallengeType === 'timed') {
                    if (chatRoundPassed || isCurrentQuestionAnswered) {
                        if (!isBubbleBRevealed) {
                            setHtmlIfChanged(lblBubbleBText, `
                                <div class="audio-wave-bar" title="點擊顯示正確句子">
                                    <div class="audio-wave-icon">
                                        <span></span><span></span><span></span><span></span>
                                        <span></span><span></span><span></span><span></span>
                                    </div>
                                </div>
                            `);
                            if (btnPlayB) btnPlayB.style.display = 'inline-flex';
                        } else {
                            lblBubbleBText.innerText = curRound.bText;
                            if (btnPlayB) btnPlayB.style.display = 'inline-flex';
                        }
                    } else {
                        lblBubbleBText.innerText = getChatHintText() || "請根據提示回答";
                        if (btnPlayB) btnPlayB.style.display = 'none';
                    }
                } else if (activeChallengeType === 'entry') {
                    // 入門模式且擔任角色 B 時
                    if (chatRoundPassed || isCurrentQuestionAnswered) {
                        lblBubbleBText.innerText = curRound.bText;
                        if (btnPlayB) btnPlayB.style.display = 'inline-flex';
                    } else {
                        lblBubbleBText.innerText = getChatHintText() || "依照提示念出句子";
                        if (btnPlayB) btnPlayB.style.display = 'inline-flex';   // 入門可在對話框內聽發音
                    }
                } else {
                    // 練習模式
                    lblBubbleBText.innerText = curRound.bText || curRound.bxText;
                    if (btnPlayB) btnPlayB.style.display = 'inline-flex';
                }
            } else if ((chatRoundPassed || isCurrentQuestionAnswered || activeChallengeType === 'entry') && !isBubbleBRevealed) {
                // 角色 A 答題後：對方回答只顯示聲波與播放鍵，按下聲波才顯示句子
                setHtmlIfChanged(lblBubbleBText, `
                    <div class="audio-wave-bar" title="點一下顯示韓文">
                        <div class="audio-wave-icon">
                            <span></span><span></span><span></span><span></span>
                            <span></span><span></span><span></span><span></span>
                        </div>
                    </div>
                `);
                if (btnPlayB) btnPlayB.style.display = 'inline-flex';
            } else {
                lblBubbleBText.innerText = curRound.bText || curRound.bxText;
                if (btnPlayB) btnPlayB.style.display = (chatRoundPassed || activeChallengeType !== 'timed') ? 'inline-flex' : 'none';
            }
        }

        function displayChatRound(autoPlayOpponent = true) {
            onActiveQuestionChanged();
            stopSpeechRecognition();
            revokeUserAudioUrl();
            restoreRecordingControls();
            isCurrentQuestionAnswered = false;
            isBubbleARevealed = false;
            isBubbleBRevealed = false;
            if (!chatRounds.length) return;

            chatRoundPassed = false;
            const curRound = chatRounds[chatRoundIndex];
            const roundTotal = chatRounds.length;

            const nextBtnChat = byId('btn-chat-next');
            if (nextBtnChat) nextBtnChat.style.display = 'none';

            const evalBtnChat = byId('btn-chat-submit-speech-eval');
            if (evalBtnChat) evalBtnChat.style.display = 'none';

            const rolePhaseText = (chatRole === 'A') ? `角色 A` : `角色 B`;
            byId('lbl-chat-progress').innerText = `${rolePhaseText} · ${chatRoundIndex + 1} / ${roundTotal}`;
            byId('lbl-chat-recognized-text').innerText = "-";
            byId('lbl-chat-score').innerText = "判定結果：--";
            byId('lbl-chat-score').style.color = "#58cc02";

            const rowBubbleA = byId('row-chat-bubble-a');
            const rowBubbleB = byId('row-chat-bubble-b');
            const avatarA = byId('avatar-chat-a');
            const avatarB = byId('avatar-chat-b');
            const btnPlayA = byId('btn-bubble-play-a');
            const btnPlayB = byId('btn-bubble-play-b');
            const hintBubble = byId('chat-a-hint-bubble');
            const instructionTopElem = byId('lbl-chat-instruction-top');
            const playAudioBtn = byId('btn-chat-play-audio');
            const recordBtn = byId('btn-chat-start-record');

            if (recordBtn) recordBtn.disabled = false;
            if (playAudioBtn) playAudioBtn.style.display = (activeChallengeType === 'timed') ? 'none' : 'flex';


        function syncDialoguePlayerAvatars() {
            const defaultAvatar = 'images/avatar.png';
            const photo = (typeof currentUser !== 'undefined' && currentUser && currentUser.photoURL)
                ? String(currentUser.photoURL)
                : defaultAvatar;
            const imgA = document.querySelector('#avatar-chat-a img');
            const imgB = document.querySelector('#avatar-chat-b img');
            const applyImg = (img, src) => {
                if (!img) return;
                img.referrerPolicy = 'no-referrer';
                img.onerror = function () {
                    this.onerror = null;
                    this.src = defaultAvatar;
                };
                if (img.getAttribute('src') !== src) img.src = src;
            };
            if (chatRole === 'A') {
                applyImg(imgA, photo);
                applyImg(imgB, defaultAvatar);
            } else {
                applyImg(imgA, defaultAvatar);
                applyImg(imgB, photo);
            }
        }

            syncDialoguePlayerAvatars();
            if (chatRole === 'A') {
                if (avatarA) avatarA.style.display = 'flex';
                if (avatarB) avatarB.style.display = 'none';

                rowBubbleA.style.display = 'flex';
                rowBubbleB.style.display = 'none';
                if (btnPlayA) btnPlayA.style.display = (activeChallengeType === 'timed') ? 'none' : 'inline-flex';   // 對話框內的播放鍵

                if (activeChallengeType === 'entry' || activeChallengeType === 'timed') {
                    instructionTopElem.innerText = `角色 A：依提示說出提問`;
                    // 提示詞直接放進對話框，取代原本的指示文字
                    byId('lbl-chat-bubble-a-text').innerText = getChatHintText() || "請依提示唸出提問句子";
                    hintBubble.style.display = 'none';
                } else {
                    instructionTopElem.innerText = `角色 A：說出提問句子`;
                    hintBubble.style.display = 'none';
                    byId('lbl-chat-bubble-a-text').innerText = curRound.aText || curRound.axText;
                }
            } else {
                if (avatarA) avatarA.style.display = 'none';
                if (avatarB) avatarB.style.display = 'flex';

                rowBubbleA.style.display = 'flex';
                renderSpeakerABubbleContent();

                rowBubbleB.style.display = 'flex';
                renderSpeakerBBubbleContent();

                if (activeChallengeType === 'entry' || activeChallengeType === 'timed') {
                    instructionTopElem.innerText = `角色 B：聽提問，依提示回答`;
                    hintBubble.style.display = 'none';
                } else {
                    instructionTopElem.innerText = `角色 B：念出你的回答`;
                    hintBubble.style.display = 'none';
                }

            }
            if (autoPlayOpponent) autoPlayChatQuestionAudio();
        }

        function autoPlayChatQuestionAudio() {
            const curRound = chatRounds[chatRoundIndex];
            if (!curRound) return;
            if (activeChallengeType === 'practice') return;   // 練習模式不主動播放音檔
            if (chatRole === 'B') playAudioOrTTS(curRound.aAudio, curRound.aText, 0.85);
        }

        function playChatTargetAudio() {
            const curRound = chatRounds[chatRoundIndex];
            if (!curRound) return;
            playAudioOrTTS(chatRole === 'A' ? curRound.aAudio : curRound.bAudio, chatRole === 'A' ? curRound.aText : curRound.bText, 0.85);
        }

        function handleChatSpeechSuccess(userSpeech) {
            chatRoundPassed = true;
            hideRecordingControls();

            const globalIndex = (chatRole === 'A') ? chatRoundIndex : (chatRounds.length + chatRoundIndex);
            markQuestionAnswered(globalIndex);

            const curRound = chatRounds[chatRoundIndex];
            const lblBubbleAText = byId('lbl-chat-bubble-a-text');
            const lblBubbleBText = byId('lbl-chat-bubble-b-text');
            const rowBubbleB = byId('row-chat-bubble-b');
            const btnPlayB = byId('btn-bubble-play-b');

            if (chatRole === 'A') {
                byId('lbl-chat-score').innerText = getRandomPassPraise();
                byId('lbl-chat-score').style.color = "#58cc02";
                lblBubbleAText.innerText = curRound.aText;
                
                rowBubbleB.style.display = 'flex';
                isBubbleBRevealed = false;
                renderSpeakerBBubbleContent();   // 角色 A 答題後：先顯示聲波，點聲波才顯示句子
                if (btnPlayB) btnPlayB.style.display = 'inline-flex';
                
                setTimeout(() => {
                    playAudioOrTTS(curRound.bAudio, curRound.bText, 0.85);
                }, 400);
            } else {
                byId('lbl-chat-score').innerText = getRandomPassPraise();
                byId('lbl-chat-score').style.color = "#58cc02";
                
                renderSpeakerABubbleContent();
                renderSpeakerBBubbleContent();
            }
        }

        function triggerRoleSwitchAnimation() {
            const modal = byId('role-switch-modal');
            if (modal) {
                modal.classList.add('show');
            }
        }

        function proceedToRoleB() {
            const modal = byId('role-switch-modal');
            if (modal) {
                modal.classList.remove('show');
            }
            chatRole = 'B';
            chatRoundIndex = 0;
            chatRounds = shuffleArray(chatRounds);
            displayChatRound();
        }

        function nextChatRound() { 
            if (typeof prepareTypingBoxForNext === 'function') prepareTypingBoxForNext();
            else if (typeof keepTypingFocus === 'function') keepTypingFocus();
            if (typeof isSettlementOpen === 'function' && isSettlementOpen()) return;
            if (typeof lockNextButtonsForAdvance === 'function' && !lockNextButtonsForAdvance()) return;
            const go = () => {
                if (typeof unlockNextButtonsAfterAdvance === 'function') unlockNextButtonsAfterAdvance();
                if (typeof isSettlementOpen === 'function' && isSettlementOpen()) return;
                if (chatRoundIndex < chatRounds.length - 1) { 
                    chatRoundIndex++; 
                    displayChatRound();
                    if (typeof clearTypingInputKeepFocus === 'function') clearTypingInputKeepFocus();
                } else if (chatRole === 'A') {
                    triggerRoleSwitchAnimation();
                }
            };
            if (typeof waitForAnswerSfx === 'function') waitForAnswerSfx(1500).then(go);
            else go();
        }
