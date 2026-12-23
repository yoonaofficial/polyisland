/* 請用此函式「整段取代」 js/features/answer-layout.js 內的 async function toggleRecording() { ... } */

        async function toggleRecording() {
            if (isToggling || isStartingRecording) return;
            isToggling = true;

            try {
                if (isRecording) {
                    stopSpeechRecognition();
                } else {
                    // Safari：停止後需冷卻，否則下一題／連點會無聲
                    if (typeof ensureMicReadyForRecording === 'function') {
                        await ensureMicReadyForRecording();
                    }

                    isStartingRecording = true;
                    micGraceUntil = Date.now() + 10000;
                    lastRecognizedSpeechText = "";
                    if (typeof revokeUserAudioUrl === 'function') revokeUserAudioUrl();
                    if (typeof resetSpeechEvalButtons === 'function') resetSpeechEvalButtons();
                    setMicTroubleState(false);

                    const activeLbl = getActiveRecognizedLbl();
                    if (activeLbl) activeLbl.innerText = "正在啟動麥克風...";

                    // 先確認 getUserMedia 硬體音訊軌道真正 live
                    if (navigator.mediaDevices && typeof navigator.mediaDevices.getUserMedia === 'function') {
                        try {
                            releaseActiveMicStream();
                            const stream = await navigator.mediaDevices.getUserMedia({
                                audio: {
                                    echoCancellation: true,
                                    noiseSuppression: true,
                                    autoGainControl: true
                                }
                            });
                            const audioTrack = stream.getAudioTracks()[0];
                            if (!audioTrack || audioTrack.readyState !== 'live') {
                                stream.getTracks().forEach(t => t.stop());
                                isStartingRecording = false;
                                setMicTroubleState(true);
                                if (activeLbl) activeLbl.innerText = "麥克風未能正常啟動，請點重置鍵重試或改用打字作答";
                                return;
                            }
                            micStreamActive = stream;
                            micTrackLive = !audioTrack.muted && audioTrack.readyState === 'live';
                            audioTrack.onmute = () => {
                                micTrackLive = false;
                                if (isRecording) setMicTroubleState(true);
                            };
                            audioTrack.onunmute = () => {
                                micTrackLive = audioTrack.readyState === 'live';
                                if (micTrackLive) setMicTroubleState(false);
                            };
                            audioTrack.onended = () => {
                                micTrackLive = false;
                                if (isRecording) {
                                    setMicTroubleState(true);
                                    stopSpeechRecognition();
                                }
                            };
                        } catch (permErr) {
                            console.warn("getUserMedia 取得麥克風失敗:", permErr);
                            isStartingRecording = false;
                            setMicTroubleState(true);
                            if (activeLbl) {
                                activeLbl.innerText = (permErr && permErr.name === 'NotAllowedError')
                                    ? "麥克風權限未開啟，請允許權限後點重置鍵重試或改用打字"
                                    : "無法開啟麥克風裝置，請點重置鍵重試或改用打字作答";
                            }
                            return;
                        }
                    }

                    const ok = initSpeechRecognition();
                    if (ok && recognition) {
                        if (micTrackLive) {
                            setRecordingVisualState(true);
                            if (activeLbl) activeLbl.innerText = "麥克風已啟動，請開始發音...";
                        } else {
                            // init 可能已釋放診斷 stream，但權限已確認
                            setRecordingVisualState(true);
                            micTrackLive = true;
                            if (activeLbl) activeLbl.innerText = "麥克風已啟動，請開始發音...";
                        }
                        try {
                            recognition.start();
                        } catch (startErr) {
                            console.warn("recognition.start 失敗:", startErr);
                            setMicTroubleState(true);
                            stopSpeechRecognition();
                            if (activeLbl) activeLbl.innerText = "無法開始辨識，請稍候再點一次錄音";
                            return;
                        }

                        const startedRec = recognition;
                        const startTimeout = (typeof isSafariLike === 'function' && isSafariLike()) ? 10000 : 8000;
                        setTimeout(() => {
                            if (recognition === startedRec && isStartingRecording) {
                                setMicTroubleState(true);
                                stopSpeechRecognition();
                                const l = getActiveRecognizedLbl();
                                if (l) l.innerText = "麥克風啟動逾時，請確認已允許麥克風權限後再試一次";
                            }
                        }, startTimeout);
                    } else {
                        isStartingRecording = false;
                        releaseActiveMicStream();
                        setMicTroubleState(true);
                    }
                }
            } catch (err) {
                console.warn("切換錄音異常:", err);
                setMicTroubleState(true);
                stopSpeechRecognition();
                const activeLbl = getActiveRecognizedLbl();
                if (activeLbl) activeLbl.innerText = "無法啟動麥克風，請點擊右側重置鍵後再試";
            } finally {
                const unlockMs = (typeof isSafariLike === 'function' && isSafariLike()) ? 600 : 300;
                setTimeout(() => { isToggling = false; }, unlockMs);
            }
        }
