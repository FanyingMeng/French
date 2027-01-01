// ═══════════════════════════════════════════════════════════════
//  TCF Task 3 观点卡
//
//  · 数据：t3.json
//      essays    话题（篇）
//      questions 每种问法：法语问法、立场、开头卡、观点顺序（带连接词）、结尾卡
//      cards     一行一张卡：open 开头 / point 观点+例子 / close 结尾
//  · 背卡片：和背句子完全一样，走 app.js 的同一套流程（currentMode = 't3'）。
//    卡片 id = 学习顺序；加新话题时接着往后编，不要改旧 id（进度按 id 记）。
//  · 连起来说：某种问法的卡片都学过以后，当天卡片做完会抽这道原题，
//    看着思路把卡片连成一段回答（计时，可录音回放）。次数记在 fr_combo_t3。
//  依赖 app.js 里的全局变量 / 函数：currentMode / currentWord / dom / loadSRS /
//  todayDateSeed / speak / playMp3 / fallbackTTS / escapeHtml / goHome
// ═══════════════════════════════════════════════════════════════

(function() {
    const COMBO_KEY = 'fr_combo_t3';
    const TYPE_CN   = { open: '开头', point: '观点', close: '结尾' };

    let data  = null;
    let byId  = new Map();
    let qOf   = new Map();
    let essay = new Map();
    let pos   = new Map();   // 卡片 id -> [本篇第几张, 本篇共几张]

    let step   = null;       // null | 'done'（今天的卡片做完了）| 'speak' | 'reveal'
    let curQ   = null;
    let timer  = null, timerStart = 0, usedSec = 0;
    let rec    = null, recChunks = [], recUrl = null;
    let playSeq = 0;         // 连续播放用：换页 / 重播时让旧的播放链作废

    const $ = id => document.getElementById(id);
    // 显示法语：? ! : ; 前面换成不换行空格，标点不会单独掉到下一行
    const fr = s => escapeHtml(s).replace(/ (?=[?!:;%])/g, '\u00a0');

    // ─── 数据 ──────────────────────────────────────────────────
    function load(json) {
        data  = json;
        byId  = new Map(); pos = new Map();
        qOf   = new Map(json.questions.map(q => [q.key, q]));
        essay = new Map(json.essays.map(e => [e.id, e]));
        const count = {}, seen = {};
        json.cards.forEach(c => { count[c.essay] = (count[c.essay] || 0) + 1; });
        const cards = json.cards.map(function(c) {
            seen[c.essay] = (seen[c.essay] || 0) + 1;
            pos.set(c.id, [seen[c.essay], count[c.essay]]);
            // fr = 整张卡的法语（发音、录音都按这个文本）
            const card = Object.assign({}, c, { point: c.fr, fr: c.ex ? c.fr + ' ' + c.ex : c.fr });
            byId.set(c.id, card);
            return card;
        });
        return cards;
    }

    function tagHTML(essayId, extra) {
        const e = essay.get(essayId);
        return '<div class="sentence-tag">Task 3 · ' + escapeHtml(e.cat_cn) + ' · 第 ' + e.id + ' 篇 · ' +
            escapeHtml(e.title_cn) + (extra || '') + '</div>';
    }

    // ─── 卡片正反面（app.js 的 cardHTML / revealSentence 调用）──
    function cardFront(c) {
        const p = pos.get(c.id);
        let html = tagHTML(c.essay, ' · ' + p[0] + '/' + p[1]);
        if (c.type === 'point') {
            html += '<div class="t3-label">观点 · ' + escapeHtml(c.label) + '<span>' + escapeHtml(c.group) + '</span></div>' +
                escapeHtml(c.cn) + '<div class="t3-ex"><b>例子</b>' + escapeHtml(c.ex_cn) + '</div>';
        } else {
            const q = qOf.get(c.q);
            html += '<div class="t3-q">' + fr(q.fr[0]) + '<small>' + escapeHtml(q.cn) + '</small></div>' +
                '<div class="t3-label">' + TYPE_CN[c.type] + '</div>' + escapeHtml(c.cn);
        }
        return html;
    }

    function cardBack(c) {
        return fr(c.point) + (c.ex ? '<div class="t3-ex">' + fr(c.ex) + '</div>' : '');
    }

    // ─── 连起来说：选题 ────────────────────────────────────────
    function loadCombo() {
        try {
            const o = JSON.parse(localStorage.getItem(COMBO_KEY));
            return (o && typeof o === 'object') ? o : {};
        } catch (e) {
            return {};
        }
    }

    function cardIds(q) {
        return [q.open].concat(q.plan.map(p => p[1]), [q.close]);
    }

    // 所有卡片都学过的问法；练得最少、最久没练的排前面
    function readyQuestions() {
        const srs = loadSRS('t3'), combo = loadCombo();
        return data.questions
            .filter(q => cardIds(q).every(id => srs[id]))
            .map((q, i) => ({ q: q, i: i, c: combo[q.key] || { n: 0, last: 0 } }))
            .sort((a, b) => (a.c.n - b.c.n) || (a.c.last - b.c.last) || (a.i - b.i))
            .map(x => x.q);
    }

    // ─── 发音 / 计时 / 录音 ────────────────────────────────────
    function stopAudio() {
        playSeq++;
        if (window.currentAudio) { window.currentAudio.onended = null; window.currentAudio.pause(); }
        if (window.speechSynthesis) window.speechSynthesis.cancel();
    }

    function say(text) {
        stopAudio();
        if (!playMp3(text)) fallbackTTS(text);
    }

    function sayAll() {
        stopAudio();
        const list = cardIds(curQ).map(id => byId.get(id).fr), my = playSeq;
        let n = 0;
        (function next() {
            if (my !== playSeq || n >= list.length) return;
            if (!playMp3(list[n++])) { fallbackTTS(list[n - 1]); return; }
            window.currentAudio.onended = next;
        })();
    }

    function fmt(sec) {
        return Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0');
    }

    function stopTimer() {
        if (timer) clearInterval(timer);
        timer = null;
    }

    function startTimer() {
        stopTimer();
        timerStart = Date.now();
        const tick = function() {
            const sec = Math.floor((Date.now() - timerStart) / 1000), el = $('essay-timer');
            if (!el) { stopTimer(); return; }
            el.textContent = fmt(sec);
            el.className = 'essay-timer' + (sec > 270 ? ' over' : sec >= 120 ? ' good' : '');
        };
        tick();
        timer = setInterval(tick, 500);
    }

    function stopRecording() {
        if (rec && rec.state === 'recording') rec.stop();
    }

    function clearRecording() {
        if (rec) rec.onstop = function() { rec_stopTracks(this); };
        stopRecording();
        if (recUrl) URL.revokeObjectURL(recUrl);
        rec = null; recUrl = null;
    }

    function rec_stopTracks(r) {
        r.stream.getTracks().forEach(t => t.stop());
    }

    async function toggleRecord() {
        const btn = $('essay-rec-btn');
        if (rec && rec.state === 'recording') { rec.stop(); return; }
        if (!navigator.mediaDevices || !window.MediaRecorder) {
            btn.textContent = '此浏览器不支持录音';
            btn.disabled = true;
            return;
        }
        try {
            const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
            if (step !== 'speak') { stream.getTracks().forEach(t => t.stop()); return; }
            recChunks = [];
            rec = new MediaRecorder(stream);
            rec.ondataavailable = e => { if (e.data.size) recChunks.push(e.data); };
            rec.onstop = function() {
                rec_stopTracks(this);
                if (recUrl) URL.revokeObjectURL(recUrl);
                recUrl = URL.createObjectURL(new Blob(recChunks, { type: this.mimeType || 'audio/webm' }));
                const b = $('essay-rec-btn'), play = $('essay-play-rec');
                if (b) { b.textContent = '🎙 重新录音'; b.classList.remove('recording'); }
                if (play) play.style.display = '';
            };
            rec.start();
            btn.textContent = '⏹ 停止录音';
            btn.classList.add('recording');
        } catch (e) {
            btn.textContent = '没有麦克风权限';
        }
    }

    function playRecording() {
        if (!recUrl) return;
        stopAudio();
        window.currentAudio = new Audio(recUrl);
        window.currentAudio.play();
    }

    // ─── 今天的卡片做完了（app.js 的 render 调用）──────────────
    function finish() {
        step = 'done';
        curQ = readyQuestions()[0] || null;
        const today = todayDateSeed(), combo = loadCombo();
        const n = Object.keys(combo).filter(k => combo[k].last === today).length;
        $('t3-finish').style.display = 'block';
        $('t3-finish').innerHTML = curQ
            ? '<p class="essay-note">' + (n ? '今天已经连起来说了 ' + n + ' 道题，可以再来一道。' : '最后一步：抽一道原题，把背过的卡片连起来说一遍。') + '</p>' +
              '<div class="essay-q">' + fr(curQ.fr[0]) + '</div><div class="essay-qcn">' + escapeHtml(curQ.cn) + '</div>' +
              '<button class="action-btn" id="t3-start" onclick="t3Speak()">开始连起来说 <small>Enter</small></button>'
            : '<p class="essay-note">一种问法的卡片全部学过以后，这里会出现原题，让你把卡片连起来说。</p>';
    }

    // ─── 连起来说 ──────────────────────────────────────────────
    function questionHTML(q) {
        return tagHTML(q.essay) +
            '<div class="essay-q" onclick="t3Say(0)" title="点击听">🔊 ' + fr(q.fr[0]) + '</div>' +
            '<div class="essay-qcn">' + escapeHtml(q.cn) +
            (q.fr.length > 1 ? '<br>同一类问法：' + q.fr.slice(1).map(fr).join(' / ') : '') + '</div>';
    }

    function showSpeak() {
        if (!curQ) return;
        stopAudio();
        clearRecording();
        step = 'speak';
        currentWord = null;
        $('learning-ui').style.display = 'none';
        $('essay-area').style.display  = 'block';
        const q = curQ, first = !(loadCombo()[q.key] || {}).n;
        const row = (con, label) => '<li>' + (con ? '<i>' + fr(con) + '</i> ' : '') + escapeHtml(label) + '</li>';
        $('essay-area').innerHTML = questionHTML(q) +
            '<details class="t3-plan"' + (first ? ' open' : '') + '><summary>思路（立场：' + escapeHtml(q.stance) + '）</summary><ol>' +
            row('', '开头') + q.plan.map(p => row(p[0], byId.get(p[1]).label)).join('') + row('', '结尾') + '</ol></details>' +
            '<div id="essay-timer" class="essay-timer">0:00</div>' +
            '<p class="essay-note">看着思路开口说，不用一字不差。' + (first ? '' : '练过的题，先试试不看思路。') + '</p>' +
            '<div class="essay-row">' +
            '<button class="action-btn sub-btn" id="essay-rec-btn" onclick="t3Record()">🎙 录音</button>' +
            '<button class="action-btn sub-btn" onclick="t3Other()">换一题</button>' +
            '<button class="action-btn" onclick="t3Reveal()">说完了，看参考 <small>Enter</small></button></div>';
        startTimer();
        window.scrollTo(0, 0);
    }

    // 连接词后面接句子：逗号后面首字母小写，句号后面保持大写
    function joined(con, text) {
        if (!con) return text;
        return con + ' ' + (/,$/.test(con) ? text.charAt(0).toLowerCase() + text.slice(1) : text);
    }

    function showReveal() {
        if (step !== 'speak') return;
        usedSec = Math.floor((Date.now() - timerStart) / 1000);
        stopTimer();
        stopRecording();
        stopAudio();
        step = 'reveal';
        const q = curQ;
        const part = (id, label, con) => '<div class="essay-full-part"><b onclick="t3Say(' + id + ')">' + escapeHtml(label) + ' 🔊</b> ' +
            fr(joined(con, byId.get(id).fr)) + '</div>';
        $('essay-area').innerHTML = questionHTML(q) +
            '<div class="essay-note">用时 ' + fmt(usedSec) +
            (usedSec < 120 ? '，有点短：可以再加一个观点，或者把例子讲细一点' : usedSec > 270 ? '，超过 4 分 30 秒了，考试时要收短一点' : '，时长合适') + '</div>' +
            '<div class="essay-row">' +
            '<button class="action-btn sub-btn" id="essay-play-rec" onclick="t3PlayRec()" style="' + (recUrl ? '' : 'display:none') + '">▶️ 听我的录音</button>' +
            '<button class="action-btn sub-btn" onclick="t3Say(\'all\')">🔊 听参考 <small>空格</small></button></div>' +
            part(q.open, '开头') + q.plan.map(p => part(p[1], byId.get(p[1]).label, p[0])).join('') + part(q.close, '结尾') +
            '<div class="sentence-judge-row" style="display:flex">' +
            '<button class="btn-remembered" onclick="t3Judge(true)">✅ 说下来了 <small>←</small></button>' +
            '<button class="btn-forgotten" onclick="t3Judge(false)">❌ 还不熟 <small>→</small></button></div>';
        window.scrollTo(0, 0);
    }

    // 说下来了：次数 +1，以后轮到别的题；还不熟：次数不加，很快会再抽到它
    function judge(ok) {
        if (step !== 'reveal') return;
        const combo = loadCombo(), c = combo[curQ.key] || { n: 0, last: 0 };
        combo[curQ.key] = { n: c.n + (ok ? 1 : 0), last: todayDateSeed() };
        localStorage.setItem(COMBO_KEY, JSON.stringify(combo));
        backToCards();
        finish();
    }

    function other() {
        const list = readyQuestions();
        if (list.length > 1) curQ = list[(list.findIndex(q => q.key === curQ.key) + 1) % list.length];
        showSpeak();
    }

    function backToCards() {
        stopTimer();
        stopAudio();
        clearRecording();
        $('essay-area').style.display  = 'none';
        $('essay-area').innerHTML      = '';
        $('learning-ui').style.display = 'flex';
    }

    // 离开完成页：开始背卡片、改设置、回主页时都会调用
    function exit() {
        if (step === 'speak' || step === 'reveal') backToCards();
        step = null;
        $('t3-finish').style.display = 'none';
        $('t3-finish').innerHTML     = '';
    }

    function sayId(x) {
        if (x === 'all') { sayAll(); return; }
        say(x === 0 ? curQ.fr[0] : byId.get(x).fr);
    }

    // ─── 键盘（背卡片时的按键在 app.js 里）────────────────────
    document.addEventListener('keydown', function(e) {
        if (currentMode !== 't3' || !step || $('modal').style.display === 'block' || e.repeat) return;
        if (e.key === 'Enter') {
            if (step === 'reveal') return;
            e.preventDefault();
            if (step === 'done') { if (curQ) showSpeak(); } else showReveal();
        } else if (e.key === ' ' && step !== 'done') {
            e.preventDefault();
            if (document.activeElement && document.activeElement.tagName === 'BUTTON') document.activeElement.blur();
            if (step === 'speak') { say(curQ.fr[0]); return; }
            if (window.currentAudio && !window.currentAudio.paused) stopAudio(); else sayAll();
        } else if (step === 'reveal' && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
            e.preventDefault();
            judge(e.key === 'ArrowLeft');
        }
    });

    window.t3Load      = load;
    window.t3CardFront = cardFront;
    window.t3CardBack  = cardBack;
    window.t3Finish    = finish;
    window.t3Exit      = exit;
    window.t3Speak     = showSpeak;
    window.t3Other     = other;
    window.t3Reveal    = showReveal;
    window.t3Judge     = judge;
    window.t3Record    = toggleRecord;
    window.t3PlayRec   = playRecording;
    window.t3Say       = sayId;
})();
