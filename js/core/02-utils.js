/*
 * 02-utils.js — 文字/語言處理、格式化與共用小工具（首屏載入）
 * 只放不依賴單一畫面的純工具；畫面渲染請放到 features/。
 */

            function katakanaToHiragana(str) {
                return (str || '').replace(/[\u30A1-\u30F6]/g, function(match) {
                    return String.fromCharCode(match.charCodeAt(0) - 0x60);
                });
            }

            function containsKorean(str) {
                return /[\uAC00-\uD7AF\u1100-\u11FF\u3130-\u318F]/.test(str || '');
            }

            function containsJapanese(str) {
                return /[\u3040-\u309F\u30A0-\u30FF\u4E00-\u9FAF]/.test(str || '');
            }

            const KO_COMMON_ENG_MISHEAR_MAP = {
                'eu': '이유', 'iu': '이유', 'iyou': '이유', 'e u': '이유', 'e.u.': '이유', 'e.u': '이유', 'eyou': '이유',
                'an': '안', 'ne': '네', 'ye': '예', 'no': '노'
            };

            function correctKoreanEnglishMishear(text) {
                let clean = (text || '').toLowerCase().replace(/[^a-z0-9\s]/g, '').trim();
                if (KO_COMMON_ENG_MISHEAR_MAP[clean]) {
                    return KO_COMMON_ENG_MISHEAR_MAP[clean];
                }
                return text;
            }

            const ROMAJI_TO_HIRAGANA_MAP = {
                'kya':'きゃ','kyu':'きゅ','kyo':'きょ','sha':'しゃ','shu':'しゅ','sho':'しょ',
                'cha':'ちゃ','chu':'ちゅ','cho':'ちょ','nya':'にゃ','nyu':'にゅ','nyo':'にょ',
                'hya':'ひゃ','hyu':'ひゅ','hyo':'ひょ','mya':'みゃ','myu':'みゅ','myo':'みょ',
                'rya':'りゃ','ryu':'りゅ','ryo':'りょ','gya':'ぎゃ','gyu':'ぎゅ','gyo':'ぎょ',
                'ja':'じゃ','ju':'じゅ','jo':'じょ','bya':'びゃ','byu':'びゅ','byo':'びょ',
                'pya':'ぴゃ','pyu':'ぴゅ','pyo':'ぴょ','ka':'か','ki':'き','ku':'く','ke':'け','ko':'こ',
                'sa':'さ','shi':'し','su':'す','se':'せ','so':'そ','ta':'た','chi':'ち','tsu':'つ','te':'て','to':'と',
                'na':'な','ni':'に','nu':'ぬ','ne':'ね','no':'の','ha':'は','hi':'ひ','fu':'ふ','he':'へ','ho':'ほ',
                'ma':'ま','mi':'み','mu':'む','me':'め','mo':'モ','ya':'や','yu':'ゆ','yo':'よ',
                'ra':'ら','ri':'り','ru':'る','re':'れ','ro':'ろ','wa':'わ','wo':'を','nn':'ん',
                'ga':'が','gi':'ぎ','gu':'ぐ','ge':'げ','go':'ご','za':'ざ','ji':'じ','zu':'ず','ze':'ぜ','zo':'ぞ',
                'da':'だ','di':'ぢ','du':'づ','de':'де','do':'ど','ba':'ば','bi':'び','bu':'ぶ','be':'べ','bo':'ぼ',
                'pa':'ぱ','pi':'ぴ','pu':'ぷ','pe':'ぺ','po':'ぽ','a':'あ','i':'い','u':'う','e':'え','o':'お'
            };

            function romajiToHiragana(text) {
                let s = (text || '').toLowerCase().replace(/[^a-z]/g, '');
                for (const [rom, hira] of Object.entries(ROMAJI_TO_HIRAGANA_MAP)) {
                    s = s.replaceAll(rom, hira);
                }
                return s;
            }

            const JP_CORE_KANA_MAP = {
                'あお': ['青', '蒼'], 'あおい': ['青い', '葵', '蒼い'], 'あか': ['赤', '紅'], 'あかい': ['赤い', '紅い'],
                'あう': ['会う', '合う', '遭う'], 'あさ': ['朝', '麻'], 'あし': ['足', '腳'], 'あたま': ['頭'],
                'あめ': ['雨', '飴'], 'いい': ['良い', 'いい'], 'いえ': ['家'], 'いく': ['行く'], 'いぬ': ['犬'],
                'いま': ['今'], 'うえ': ['上', '大江'], 'おおえ': ['大江'], 'うみ': ['海'], 'えき': ['駅'],
                'おいしい': ['美味しい'], 'おおきい': ['大きい'], 'おちゃ': ['お茶'], 'おとこ': ['男'], 'おとな': ['大人'],
                'おんな': ['女'], 'かいしゃ': ['会社'], 'かう': ['買う', '飼う'], 'かお': ['顔'],
                'かく': ['書く', '描く', '畫く', '掻く'], 'がくせい': ['學生', '学生'], 'がっこう': ['學校', '学校'],
                'かわ': ['川', '皮'], 'きく': ['聞く', '聴く', '菊'], 'きょう': ['今日'], 'くるま': ['車'],
                'くち': ['口'], 'さかな': ['魚'], 'した': ['下', '舌'], 'じかん': ['時間'], 'しろ': ['白'],
                'しろい': ['白い'], 'せんせい': ['先生'], 'そら': ['空'], 'たべる': ['食べる'], 'ちいさい': ['小さい'],
                'て': ['手'], 'ともだち': ['友達'], 'なまえ': ['名前'], 'にほん': ['日本'], 'にほんじん': ['日本人'],
                'ねこ': ['猫'], 'のむ': ['飲む'], 'はな': ['花', '鼻'], 'は那す': ['話す'], 'ひと': ['人'],
                'ほん': ['本'], 'みず': ['水'], 'みみ': ['耳'], 'みる': ['見る', '觀る', '観る'], 'め': ['目'],
                'やま': ['山'], 'よむ': ['読む'], 'わたし': ['私'], 'ぼく': ['僕']
            };

            const JP_CORE_KANJI_LOOKUP = {};
            for (const [kana, list] of Object.entries(JP_CORE_KANA_MAP)) {
                list.forEach(k => { JP_CORE_KANJI_LOOKUP[k] = kana; });
            }

            function normalizeToHiragana(text) {
                if (!text) return '';
                let res = katakanaToHiragana(text);
                for (const [kanji, kana] of Object.entries(JP_CORE_KANJI_LOOKUP)) {
                    res = res.replaceAll(kanji, kana);
                }
                if (/[a-zA-Z]/.test(res)) {
                    res = romajiToHiragana(res);
                }
                return res;
            }

            function buildJapaneseMatchCandidates(text, currentItem = null) {
                let candidates = new Set();
                if (!text) return Array.from(candidates);

                const rawList = String(text).split('/').map(s => s.trim()).filter(Boolean);
                rawList.forEach(itemStr => {
                    candidates.add(itemStr);
                    const hira = katakanaToHiragana(itemStr);
                    candidates.add(hira);

                    if (JP_CORE_KANA_MAP[hira]) {
                        JP_CORE_KANA_MAP[hira].forEach(k => candidates.add(k));
                    }
                    if (JP_CORE_KANJI_LOOKUP[itemStr]) {
                        candidates.add(JP_CORE_KANJI_LOOKUP[itemStr]);
                    }
                });

                if (currentItem) {
                    const checkFields = [currentItem.zh_tw, currentItem.zh, currentItem.hint, currentItem.kr_pron, currentItem.romanization];
                    checkFields.forEach(val => {
                        if (val && typeof val === 'string') {
                            const noBrackets = val.replace(/\([^)]*\)|（[^）]*）/g, '').trim();
                            if (noBrackets) candidates.add(noBrackets);

                            const matches = val.match(/\(([^)]+)\)|（([^）]+)）/g);
                            if (matches) {
                                matches.forEach(m => {
                                    const clean = m.replace(/[()（）]/g, '').trim();
                                    if (clean) {
                                        candidates.add(clean);
                                        const cleanHira = katakanaToHiragana(clean);
                                        candidates.add(cleanHira);
                                        if (JP_CORE_KANA_MAP[cleanHira]) {
                                            JP_CORE_KANA_MAP[cleanHira].forEach(k => candidates.add(k));
                                        }
                                    }
                                });
                            }
                        }
                    });
                }
                return Array.from(candidates);
            }

            const LANG_MUTUAL_MAP = {
                'zh': 'chinese',
                'en': 'english',
                'ja': 'japanese',
                'ko': 'korean'
            };
            const LEARN_TO_NATIVE_MAP = {
                'english': 'en',
                'japanese': 'ja',
                'korean': 'ko'
            };

            function syncMutualExclusiveLangs(scope = 'setup') {
                const nativeSelect = (scope === 'setup') ? byId('select-native-language') : byId('select-account-language');
                const learnSelect = (scope === 'setup') ? byId('select-setup-learn-lang') : byId('select-account-learn-language');

                if (!nativeSelect || !learnSelect) return;

                const selectedNative = nativeSelect.value;
                const conflictLearnCategory = LANG_MUTUAL_MAP[selectedNative] || '';

                Array.from(learnSelect.options).forEach(opt => {
                    if (opt.value === conflictLearnCategory) {
                        opt.disabled = true;
                        opt.style.display = 'none';
                    } else {
                        opt.disabled = false;
                        opt.style.display = 'block';
                    }
                });

                if (learnSelect.value === conflictLearnCategory) {
                    const availableOpt = Array.from(learnSelect.options).find(o => !o.disabled);
                    if (availableOpt) learnSelect.value = availableOpt.value;
                }

                const selectedLearn = learnSelect.value;
                const conflictNativeLang = LEARN_TO_NATIVE_MAP[selectedLearn] || '';

                Array.from(nativeSelect.options).forEach(opt => {
                    if (opt.value === conflictNativeLang) {
                        opt.disabled = true;
                        opt.style.display = 'none';
                    } else {
                        opt.disabled = false;
                        opt.style.display = 'block';
                    }
                });

                if (nativeSelect.value === conflictNativeLang) {
                    const availableNative = Array.from(nativeSelect.options).find(o => !o.disabled);
                    if (availableNative) nativeSelect.value = availableNative.value;
                }
            }

            function formatFocusDurationText(totalSeconds) {
                const secNum = Math.max(0, Math.floor(totalSeconds || 0));
                const hours = Math.floor(secNum / 3600);
                const minutes = Math.floor((secNum % 3600) / 60);
                const seconds = secNum % 60;
                if (hours > 0) return `${hours}時 ${minutes}分 ${seconds}秒`;
                if (minutes > 0) return `${minutes}分 ${seconds}秒`;
                return `${seconds}秒`;
            }

            function getRandomPassPraise() {
                playSfx('correct');   // 答對音效
                return PRAISE_PASS_MESSAGES[Math.floor(Math.random() * PRAISE_PASS_MESSAGES.length)];
            }

            function getRandomFailNotice() {
                playSfx('warning');   // 答錯音效
                return RETRY_FAIL_MESSAGES[Math.floor(Math.random() * RETRY_FAIL_MESSAGES.length)];
            }

            function getRandomPraise() {
                return getRandomPassPraise();
            }

            function shuffleArray(arr) {
                const array = [...arr];
                for (let i = array.length - 1; i > 0; i--) {
                    const j = Math.floor(Math.random() * (i + 1));
                    [array[i], array[j]] = [array[j], array[i]];
                }
                return array;
            }

            function formatDurationMMSS(totalSeconds) {
                if (!totalSeconds || totalSeconds < 0) return "--:--";
                const m = Math.floor(totalSeconds / 60);
                const s = Math.floor(totalSeconds % 60);
                return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
            }

            function normalizeLevelStr(val) {
                if (!val) return "";
                let s = String(val).trim().toUpperCase().replace(/[\s_\-\/]/g, '');
                return (s === 'JLPT' || s === 'TOPIK' || s === 'JLPTTOPIK') ? 'JLPTTOPIK' : s;
            }

            function getItemField(item, fieldName) {
                if (!item) return '';
                const f = String(fieldName).toLowerCase().replace(/[\s_\-]/g, '');

                if (Array.isArray(item)) {
                    // 單字表格式：category, level, unit_id, lesson, id, text...（比句子表多 category 一欄）
                    const hasCategory = /^(korean|japanese|english|chinese)$/i.test(String(item[0] || '').trim()) &&
                        /^[0-9][A-Z]$/i.test(String(item[1] || '').trim());
                    const o = hasCategory ? 1 : 0;
                    if (f === 'category') return hasCategory ? String(item[0] || '') : '';
                    if (f === 'id') return item[0 + o + (hasCategory ? 3 : 0)] !== undefined ? String(item[hasCategory ? 4 : 0]) : '';
                    if (f === 'level' || f === 'lvl') return String(item[1] || '');
                    if (f === 'unitid' || f === 'unit') return String(item[2] || '');
                    if (f === 'lesson' || f === 'stage') return String(item[3] || '');
                    if (f === 'text' || f === 'fulltext') return String(item[hasCategory ? 5 : 4] || '');
                    if (f === 'voice') return String(item[hasCategory ? 11 : 10] || '');
                    return '';
                }

                if (f === 'lesson' || f === 'stage') return String(item.lesson || item.stage || '');
                if (f === 'unitid' || f === 'unit') return String(item.unit_id || item.unitid || item.unit || '');
                if (f === 'level' || f === 'lvl') return String(item.level || item.lvl || '');
                if (item[fieldName] !== undefined) return String(item[fieldName]);
                if (item[f] !== undefined) return String(item[f]);
                // Apps Script 欄名大小寫可能與前端預期不同（例如 ID / Id），避免因此誤判題目沒有 ID。
                const key = Object.keys(item).find(k => String(k).toLowerCase().replace(/[\s_\-]/g, '') === f);
                return key !== undefined && item[key] !== undefined && item[key] !== null ? String(item[key]) : '';
            }

            function calculateStars(score) {
                if (score >= 90) return { stars: 3, label: '⭐⭐⭐' };
                if (score >= 71) return { stars: 2, label: '⭐⭐' };
                if (score >= 51) return { stars: 1, label: '⭐' };
                return { stars: 0, label: '未達成' };
            }

        // 秒數 → 「X 分 Y 秒」（無效或未記錄時回傳 fallback）
        function formatDurationCN(totalSeconds, fallback = '--') {
            const t = Number(totalSeconds);
            if (!t || t < 0) return fallback;
            const m = Math.floor(t / 60);
            const sec = Math.floor(t % 60);
            return `${m} 分 ${sec} 秒`;
        }

        function cleanInitialWhitespace(str) {
            return (str || '').replace(/^[\s\r\n\t\u3000\u00A0\uFEFF]+/g, '').trimEnd();
        }

            // 單字卡與單字模式共用；放在 utils，避免單字卡為了這個小函式載入整個 word.js。
            function getWordTranslation(item) {
                if (!item) return "";
                return (currentConfig.lang === 'en') ? (item.en || item.zh_tw || "") :
                       (currentConfig.lang === 'ja') ? (item.ja || item.zh_tw || "") : (item.zh_tw || "");
            }
