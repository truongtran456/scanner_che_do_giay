'use strict';

/* ============================================================
   RUNG CHUÔNG VÀNG v3.0
   3 chế độ: Quét thẻ (paper) | Phòng máy (online) | Màn hình tương tác (touch)
   ============================================================ */

const SESSION_STATUS = {
    WAITING: 'WAITING',
    CONNECTED: 'CONNECTED',
    QUESTION_ACTIVE: 'QUESTION_ACTIVE',
    QUESTION_LOCKED: 'QUESTION_LOCKED',
    QUESTION_RESULT: 'QUESTION_RESULT',
    COMPLETED: 'COMPLETED',
    RANKING: 'RANKING'
};

const appState = {
    role: null,
    currentClassId: null,
    currentQSetId: null,
    editingClassId: null,
    editingQSetId: null,
    session: null,
    soundEnabled: true,
    analyticsSession: null,
    presenterFontSize: 32,
    lastScannedStudentId: null,
    printClassId: null,
    gameMode: 'paper',          // 'paper' | 'online' | 'touch'
    touchStudentId: null,       // thí sinh đang chơi ở chế độ touch
    onlineTimer: null,
    onlineTimerLeft: 0,
    onlinePaused: false,
    showStudentNames: true
};

/* ===== UTILS ===== */
function uid(prefix = 'id') {
    return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}
function genSessionId() {
    return Math.random().toString(36).slice(2, 7).toUpperCase();
}
function genCardId() {
    return 'CARD-' + Math.random().toString(36).slice(2, 7).toUpperCase();
}
function getSettings() { return IDBStore.cache.settings; }
function saveSettings(s) { IDBStore.cache.settings = { ...IDBStore.cache.settings, ...s }; IDBStore.persist('settings'); }
function $(sel) { return document.querySelector(sel); }
function $$(sel) { return document.querySelectorAll(sel); }
function esc(s) { return String(s ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }

function showToast(msg, ms = 2500) {
    const c = $('#toast-container');
    if (!c) return;
    const t = document.createElement('div');
    t.className = 'toast'; t.textContent = msg;
    c.appendChild(t); setTimeout(() => t.remove(), ms);
}
function showModal(html) {
    $('#modal-box').innerHTML = html;
    $('#modal-overlay').classList.remove('hidden');
}
function hideModal() {
    $('#modal-overlay').classList.add('hidden');
    $('#modal-box').innerHTML = '';
}
function getShortCode(sessionId) {
    if (!sessionId) return '';
    return sessionId.slice(0, 6).toUpperCase();
}

/* ===== SOUND — Web Audio chuẩn game show ===== */
function playSound(type) {
    if (!appState.soundEnabled) return;
    try {
        const ctx = playSound._ctx || (playSound._ctx = new (window.AudioContext || window.webkitAudioContext)());
        if (ctx.state === 'suspended') ctx.resume();

        const now = ctx.currentTime;
        const gain = ctx.createGain();
        gain.connect(ctx.destination);

        const sounds = {
            bell: () => {
                // Tiếng chuông vàng — 3 nốt
                [[783, 0, 0.3], [1046, 0.15, 0.3], [1318, 0.3, 0.6]].forEach(([f, t, d]) => {
                    const o = ctx.createOscillator(); const g = ctx.createGain();
                    o.connect(g); g.connect(ctx.destination);
                    o.type = 'sine'; o.frequency.value = f;
                    g.gain.setValueAtTime(0.25, now + t);
                    g.gain.exponentialRampToValueAtTime(0.001, now + t + d);
                    o.start(now + t); o.stop(now + t + d);
                });
            },
            correct: () => {
                // Đúng rồi — đi lên vui
                [[523, 0, 0.1], [659, 0.08, 0.1], [784, 0.16, 0.2], [1047, 0.26, 0.4]].forEach(([f, t, d]) => {
                    const o = ctx.createOscillator(); const g = ctx.createGain();
                    o.connect(g); g.connect(ctx.destination);
                    o.type = 'triangle'; o.frequency.value = f;
                    g.gain.setValueAtTime(0.2, now + t);
                    g.gain.exponentialRampToValueAtTime(0.001, now + t + d);
                    o.start(now + t); o.stop(now + t + d);
                });
            },
            wrong: () => {
                // Sai — đi xuống buồn
                [[400, 0, 0.15], [300, 0.1, 0.15], [200, 0.2, 0.3]].forEach(([f, t, d]) => {
                    const o = ctx.createOscillator(); const g = ctx.createGain();
                    o.connect(g); g.connect(ctx.destination);
                    o.type = 'sawtooth'; o.frequency.value = f;
                    g.gain.setValueAtTime(0.15, now + t);
                    g.gain.exponentialRampToValueAtTime(0.001, now + t + d);
                    o.start(now + t); o.stop(now + t + d);
                });
            },
            scan: () => {
                const o = ctx.createOscillator(); const g = ctx.createGain();
                o.connect(g); g.connect(ctx.destination);
                o.type = 'sine'; o.frequency.setValueAtTime(880, now);
                o.frequency.exponentialRampToValueAtTime(1200, now + 0.1);
                g.gain.setValueAtTime(0.15, now);
                g.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
                o.start(now); o.stop(now + 0.15);
            },
            lock: () => {
                // Chốt câu — dứt khoát
                [[440, 0, 0.1], [440, 0.12, 0.1], [660, 0.24, 0.3]].forEach(([f, t, d]) => {
                    const o = ctx.createOscillator(); const g = ctx.createGain();
                    o.connect(g); g.connect(ctx.destination);
                    o.type = 'square'; o.frequency.value = f;
                    g.gain.setValueAtTime(0.1, now + t);
                    g.gain.exponentialRampToValueAtTime(0.001, now + t + d);
                    o.start(now + t); o.stop(now + t + d);
                });
            },
            next: () => {
                const o = ctx.createOscillator(); const g = ctx.createGain();
                o.connect(g); g.connect(ctx.destination);
                o.type = 'sine'; o.frequency.setValueAtTime(550, now);
                o.frequency.exponentialRampToValueAtTime(880, now + 0.2);
                g.gain.setValueAtTime(0.15, now);
                g.gain.exponentialRampToValueAtTime(0.001, now + 0.25);
                o.start(now); o.stop(now + 0.25);
            },
            complete: () => {
                // Kết thúc — fanfare nhỏ
                [[523,0,.15],[659,.12,.15],[784,.24,.15],[1047,.36,.5],[784,.5,.15],[1047,.6,.6]]
                .forEach(([f,t,d]) => {
                    const o = ctx.createOscillator(); const g = ctx.createGain();
                    o.connect(g); g.connect(ctx.destination);
                    o.type = 'triangle'; o.frequency.value = f;
                    g.gain.setValueAtTime(0.18, now+t);
                    g.gain.exponentialRampToValueAtTime(0.001, now+t+d);
                    o.start(now+t); o.stop(now+t+d);
                });
            },
            tick: () => {
                // Đếm ngược tick
                const o = ctx.createOscillator(); const g = ctx.createGain();
                o.connect(g); g.connect(ctx.destination);
                o.type = 'sine'; o.frequency.value = 1200;
                g.gain.setValueAtTime(0.08, now);
                g.gain.exponentialRampToValueAtTime(0.001, now + 0.05);
                o.start(now); o.stop(now + 0.05);
            },
            urgent: () => {
                // 3 giây cuối — khẩn cấp
                [0, 0.15, 0.3].forEach(t => {
                    const o = ctx.createOscillator(); const g = ctx.createGain();
                    o.connect(g); g.connect(ctx.destination);
                    o.type = 'square'; o.frequency.value = 880;
                    g.gain.setValueAtTime(0.1, now+t);
                    g.gain.exponentialRampToValueAtTime(0.001, now+t+0.1);
                    o.start(now+t); o.stop(now+t+0.1);
                });
            }
        };

        sounds[type]?.();
    } catch (_) {}
}

/* ===== KaTeX / MATH ===== */
function _normalizeLatex(latex) {
    if (!latex) return '';
    let s = latex.trim().replace(/\\\\/g, '\\');
    if (s.startsWith('$') && s.endsWith('$')) s = s.slice(1, -1);
    return s.trim();
}
function _splitMathContent(text) {
    if (!text) return [{ type: 'text', value: '' }];
    const parts = []; const re = /\$([^$]+)\$/g; let last = 0, m;
    while ((m = re.exec(text)) !== null) {
        if (m.index > last) parts.push({ type: 'text', value: text.slice(last, m.index) });
        parts.push({ type: 'math', value: m[1] }); last = m.index + m[0].length;
    }
    if (last < text.length) parts.push({ type: 'text', value: text.slice(last) });
    if (!parts.length) parts.push({ type: 'text', value: text });
    return parts;
}
function _latexToHtml(latex) {
    const n = _normalizeLatex(latex);
    if (!n || !window.katex) return n;
    try { return katex.renderToString(n, { throwOnError: false }); } catch { return n; }
}
function _renderTextOrLatex(text, element) {
    if (!element) return;
    const raw = text || '';
    const parts = _splitMathContent(raw);
    element.innerHTML = parts.map(p => {
        if (p.type === 'math') return _latexToHtml(p.value);
        return p.value.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/\n/g,'<br>');
    }).join('');
}
function updateLivePreview(textarea) {
    const preview = textarea.parentElement.querySelector('.qm-live-preview');
    if (preview) _renderTextOrLatex(textarea.value, preview);
}

/* ===== ẢNH: resize trước khi lưu ===== */
function resizeImageFile(file, maxW = 960) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = reject;
        reader.onload = ev => {
            const img = new Image();
            img.onerror = reject;
            img.onload = () => {
                const scale = Math.min(1, maxW / img.width);
                const canvas = document.createElement('canvas');
                canvas.width  = Math.round(img.width  * scale);
                canvas.height = Math.round(img.height * scale);
                canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
                resolve(canvas.toDataURL('image/jpeg', 0.82));
            };
            img.src = ev.target.result;
        };
        reader.readAsDataURL(file);
    });
}

/* ===== LATEX BUILDER ===== */
function openLatexBuilder(qidx) {
    const item = document.querySelector(`.question-item[data-qidx="${qidx}"]`);
    const ta = item?.querySelector('[data-qfield="question"]');
    showModal(`
        <h3>∑ Chèn công thức LaTeX</h3>
        <p style="font-size:.82rem;color:var(--text-muted);margin-bottom:.8rem">Viết LaTeX (không cần dấu $) → bấm Chèn</p>
        <div class="latex-shortcuts">
            ${[['Phân số','\\\\frac{a}{b}'],['Lũy thừa','x^{2}'],['Căn','\\\\sqrt{x}'],['Tổng','\\\\sum_{i=1}^{n}'],['Tích phân','\\\\int_{a}^{b}'],['Giới hạn','\\\\lim_{x \\\\to \\\\infty}']].map(([label,val])=>`<button class="latex-shortcut-btn" data-val="${val}">${label}</button>`).join('')}
        </div>
        <input type="text" id="latex-input" class="form-input" placeholder="\\\\frac{1}{2}" style="font-family:monospace;margin-top:.5rem">
        <div id="latex-preview" style="min-height:40px;padding:.5rem;border:1px solid #e5e7eb;border-radius:8px;margin-top:.5rem;background:#f9fafb"></div>
        <div class="modal-actions">
            <button class="btn btn-ghost" id="latex-cancel">Hủy</button>
            <button class="btn btn-primary" id="latex-insert">Chèn vào câu hỏi</button>
        </div>
    `);
    const input = $('#latex-input');
    const preview = $('#latex-preview');
    input?.addEventListener('input', () => { _renderTextOrLatex('$' + input.value + '$', preview); });
    $$('.latex-shortcut-btn').forEach(btn => {
        btn.addEventListener('click', () => { input.value = btn.dataset.val; _renderTextOrLatex('$' + input.value + '$', preview); });
    });
    $('#latex-cancel').onclick = hideModal;
    $('#latex-insert').onclick = () => {
        const formula = '$' + input.value.trim() + '$';
        if (ta) { ta.value += (ta.value ? ' ' : '') + formula; updateLivePreview(ta); }
        hideModal(); showToast('Đã chèn công thức');
    };
}

/* ===== AI IMPORT DIALOG ===== */
function openAIImportDialog(qidx) {
    const SAMPLE_PROMPT = `Tạo 5 câu hỏi trắc nghiệm về [CHỦ ĐỀ] theo định dạng sau (mỗi câu trên 1 khối):

Câu hỏi đầy đủ ở đây?
A. Đáp án A
B. Đáp án B
C. Đáp án C
D. Đáp án D
Đáp án: B

Lưu ý: chỉ trả về đúng định dạng trên, không giải thích thêm.`;

    showModal(`
        <h3>🤖 Nhập câu hỏi bằng AI</h3>
        <div class="ai-steps">
            <div class="ai-step">
                <span class="ai-step-num">1</span>
                <div>
                    <strong>Copy prompt mẫu này</strong> rồi dán vào ChatGPT / Gemini / Claude:
                    <div class="ai-prompt-box" id="ai-prompt-box">${esc(SAMPLE_PROMPT)}</div>
                    <button class="btn btn-secondary btn-sm" id="btn-copy-prompt" style="margin-top:.4rem">📋 Copy prompt</button>
                </div>
            </div>
            <div class="ai-step">
                <span class="ai-step-num">2</span>
                <div>
                    <strong>Dán kết quả AI trả về</strong> vào đây:
                    <textarea id="ai-result-input" class="form-textarea" rows="10" placeholder="Dán nội dung từ AI vào đây..."></textarea>
                </div>
            </div>
        </div>
        <div class="modal-actions">
            <button class="btn btn-ghost" id="ai-cancel">Hủy</button>
            <button class="btn btn-primary" id="ai-import-btn">✅ Nhập câu hỏi</button>
        </div>
    `);
    $('#btn-copy-prompt').onclick = () => {
        navigator.clipboard?.writeText(SAMPLE_PROMPT).then(() => showToast('Đã copy prompt!')).catch(() => {});
    };
    $('#ai-cancel').onclick = hideModal;
    $('#ai-import-btn').onclick = () => {
        const text = $('#ai-result-input').value.trim();
        if (!text) { showToast('Dán nội dung AI trả về trước'); return; }
        // Parse nhiều câu: tách bởi dòng trống
        const blocks = text.split(/\n\s*\n/).map(b => b.trim()).filter(Boolean);
        const { name, questions } = collectQSetFromDOM();
        let added = 0;
        for (const block of blocks) {
            const q = parseQuickImport(block);
            if (q.question) { questions.push(q); added++; }
        }
        if (!added) { showToast('Không nhận ra định dạng — kiểm tra lại'); return; }
        renderQuestionsList(questions);
        hideModal();
        showToast(`✅ Đã nhập ${added} câu hỏi từ AI!`);
        setTimeout(() => {
            const items = $$('.question-item');
            if (items.length) items[items.length-1].scrollIntoView({ behavior: 'smooth' });
        }, 150);
    };
}

/* ===== DATA STORE (IndexedDB) ===== */
const DataStore = {
    getClasses() { return IDBStore.cache.classes; },
    saveClasses(list) { IDBStore.cache.classes = list; IDBStore.persist('classes'); },
    getClass(id) { return this.getClasses().find(c => c.id === id); },
    createClass(name, studentNames) {
        const classId = uid('class');
        const students = studentNames.filter(n => n.trim()).map((name, i) => ({
            id: uid('student'), name: name.trim(), classId,
            cardId: genCardId(), cardNumber: i + 1
        }));
        const cls = { id: classId, name, createdAt: Date.now(), students };
        const list = this.getClasses(); list.push(cls); this.saveClasses(list); return cls;
    },
    updateClass(id, name, studentNames) {
        const list = this.getClasses(); const idx = list.findIndex(c => c.id === id);
        if (idx < 0) return null;
        const old = list[idx];
        const students = studentNames.filter(n => n.trim()).map((name, i) => {
            const trimmed = name.trim();
            const existing = old.students.find(s => s.name === trimmed) || old.students[i];
            if (existing && existing.name === trimmed) return { ...existing, cardNumber: i + 1 };
            return { id: uid('student'), name: trimmed, classId: id, cardId: genCardId(), cardNumber: i + 1 };
        });
        list[idx] = { ...old, name, students }; this.saveClasses(list); return list[idx];
    },
    deleteClass(id) { this.saveClasses(this.getClasses().filter(c => c.id !== id)); },
    getClassStudentList(cls) { return cls?.students || []; },

    getQuestionSets() { return IDBStore.cache.questionSets; },
    saveQuestionSets(list) { IDBStore.cache.questionSets = list; IDBStore.persist('questionSets'); },
    getQuestionSet(id) { return this.getQuestionSets().find(q => q.id === id); },
    createQuestionSet(name) {
        const qs = { id: uid('qset'), name, createdAt: Date.now(), questions: [] };
        const list = this.getQuestionSets(); list.push(qs); this.saveQuestionSets(list); return qs;
    },
    updateQuestionSet(id, data) {
        const list = this.getQuestionSets(); const idx = list.findIndex(q => q.id === id);
        if (idx < 0) return; list[idx] = { ...list[idx], ...data }; this.saveQuestionSets(list);
    },
    deleteQuestionSet(id) { this.saveQuestionSets(this.getQuestionSets().filter(q => q.id !== id)); },
    duplicateQuestionSet(id) {
        const src = this.getQuestionSet(id); if (!src) return;
        const copy = { id: uid('qset'), name: src.name + ' (bản sao)', createdAt: Date.now(), questions: JSON.parse(JSON.stringify(src.questions)) };
        const list = this.getQuestionSets(); list.push(copy); this.saveQuestionSets(list); return copy;
    },

    getHistory() { return IDBStore.cache.history; },
    saveHistory(list) { IDBStore.cache.history = list; IDBStore.persist('history'); },
    saveSessionToHistory(session) {
        if (!session.results) computeRanking(session);
        const avgScore = session.results?.length ? Math.round(session.results.reduce((s, r) => s + r.score, 0) / session.results.length) : 0;
        const list = this.getHistory();
        list.unshift({
            id: session.id, classId: session.classId, questionSetId: session.questionSetId,
            className: session.className, qsetName: session.qsetName,
            startedAt: session.startedAt, completedAt: session.completedAt,
            studentCount: session.students.length, questionCount: session.questions.length,
            avgScore, students: session.students.map(s => ({ id: s.id, name: s.name, cardNumber: s.cardNumber })),
            questions: session.questions.map(q => ({ id: q.id, question: q.question, correctAnswer: q.correctAnswer })),
            results: session.results, answers: session.answers,
            gameMode: session.gameMode || 'paper'
        });
        this.saveHistory(list.slice(0, 200));
    }
};

/* ===== QUESTION PARSER ===== */
function parseQuickImport(text) {
    const lines = text.split('\n').map(l => l.trim()).filter(Boolean);
    let question = ''; const answers = []; let correctAnswer = 'A';
    for (const line of lines) {
        const ansMatch = line.match(/^([A-Da-d])[.)]\s*(.+)/);
        const correctMatch = line.match(/^(?:đáp án|dap an|answer|correct)[:\s]+([A-Da-d])/i);
        if (correctMatch) { correctAnswer = correctMatch[1].toUpperCase(); }
        else if (ansMatch) { answers.push({ id: ansMatch[1].toUpperCase(), text: ansMatch[2], image: null }); }
        else if (!question) { question = line; }
        else { question += ' ' + line; }
    }
    while (answers.length < 4) {
        const id = ['A','B','C','D'][answers.length];
        answers.push({ id, text: '', image: null });
    }
    return { id: uid('q'), question, questionImage: null, answers: answers.slice(0, 4), correctAnswer: correctAnswer.toUpperCase() };
}

/* ===== SYNC ENGINE (PeerJS) — multi-client support ===== */
const SyncEngine = {
    peer: null,
    conn: null,          // backward compat (conn cuối cùng)
    connections: [],     // TẤT CẢ connections đang mở
    channel: null, isHost: false, peerReady: false,
    onMessage: null, reconnectTimer: null,

    init() {
        this.channel = new BroadcastChannel('rcv-sync');
        this.channel.onmessage = (e) => { if (e.data?.type !== 'ping') this._handle(e.data); };
        window.addEventListener('storage', (e) => {
            if (e.key?.startsWith('rcvLive_')) {
                try { const d = JSON.parse(e.newValue); if (d) this._handle(d); } catch (_) {}
            }
        });
    },

    _handle(msg) { if (this.onMessage) this.onMessage(msg); },

    // Gửi tới TẤT CẢ clients đang kết nối
    _sendAll(msg) {
        for (const c of this.connections) {
            try { if (c?.open) c.send(msg); } catch (_) {}
        }
    },

    broadcast(msg) {
        msg.timestamp = Date.now();
        this._sendAll(msg);
        try {
            this.channel?.postMessage(msg);
            if (appState.session?.id) localStorage.setItem('rcvLive_' + appState.session.id, JSON.stringify(msg));
        } catch (_) {}
    },

    pushToScanner(msg) {
        msg.timestamp = Date.now();
        this._sendAll(msg);
    },

    startHost(sessionId, onConnect) {
        this.isHost = true; this.peerReady = false; this.onConnectCb = onConnect;
        this.connections = [];
        return new Promise((resolve) => {
            let settled = false;
            const done = (ok) => { if (settled) return; settled = true; resolve(ok); };
            try {
                this.peer?.destroy();
                this.peer = new Peer('pm-' + sessionId, { debug: 1, config: { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] } });
                this.peer.on('open', () => { this.peerReady = true; done(true); });
                this.peer.on('error', err => { console.warn('PeerJS host error', err); done(false); });
                this.peer.on('connection', (conn) => {
                    this.connections.push(conn);
                    this.conn = conn; // backward compat
                    conn.on('data', (data) => this._handle(data));
                    conn.on('open', () => {
                        if (this.onConnectCb) this.onConnectCb();
                        pushStateToScanner(); // gửi state cho tất cả
                    });
                    conn.on('close', () => {
                        this.connections = this.connections.filter(c => c !== conn);
                        if (this.conn === conn) this.conn = this.connections[this.connections.length - 1] || null;
                        if (appState.session) { appState.session.scannerConnected = false; $('#presenter-disconnect')?.classList.remove('hidden'); }
                    });
                });
                setTimeout(() => done(this.peerReady), 12000);
            } catch (e) { done(false); }
        });
    },

    connectScanner(sessionId) {
        this.isHost = false;
        return new Promise((resolve) => {
            const hostId = 'pm-' + sessionId;
            try {
                this.peer = new Peer(undefined, { debug: 1 });
                this.peer.on('open', () => {
                    const conn = this.peer.connect(hostId, { reliable: true });
                    conn.on('open', () => { this.conn = conn; conn.on('data', (d) => this._handle(d)); resolve(true); });
                    conn.on('error', () => resolve(false));
                    setTimeout(() => resolve(false), 8000);
                });
                this.peer.on('error', () => resolve(false));
            } catch { resolve(false); }
        });
    },

    setHandler(fn) { this.onMessage = fn; },
    send(msg) {
        if (this.isHost) this.broadcast(msg);
        else if (this.conn?.open) this.conn.send(msg);
        else this.broadcast(msg);
    },
    destroy() {
        clearInterval(this.reconnectTimer);
        for (const c of this.connections) { try { c?.close(); } catch (_) {} }
        this.connections = [];
        this.conn = null;
        this.peer?.destroy(); this.peer = null;
    }
};

/* ===== SESSION ===== */
function createSession(classId, qsetId, gameMode, gameSettings) {
    const cls = DataStore.getClass(classId);
    const qset = DataStore.getQuestionSet(qsetId);
    if (!cls || !qset || !qset.questions.length) return null;

    const cfg = gameSettings || RCVConfig.getGameSettings();
    let questions = qset.questions.map(q => ({ ...q }));
    if (cfg.shuffleQuestions) questions = shuffleArray(questions);

    return {
        id: genSessionId(),
        classId, questionSetId: qsetId,
        className: cls.name, qsetName: qset.name,
        students: cls.students.map(s => ({ ...s })),
        questions,
        currentQuestionIndex: 0,
        status: SESSION_STATUS.WAITING,
        startedAt: Date.now(), completedAt: null,
        answers: [], scannerConnected: false, results: null,
        gameMode: gameMode || 'paper',
        gameSettings: cfg,
        onlineStudents: {}   // { studentId: { joinedAt, name } } cho chế độ online
    };
}

function shuffleArray(arr) {
    const a = [...arr];
    for (let i = a.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
}

function getCurrentQuestion(session) { return session?.questions?.[session.currentQuestionIndex] || null; }
function getAnswersForQuestion(session, questionId) { return (session?.answers || []).filter(a => a.questionId === questionId); }

function recordAnswer(session, studentId, cardId, answer, submittedAt) {
    const q = getCurrentQuestion(session);
    if (!q || session.status === SESSION_STATUS.QUESTION_LOCKED ||
        session.status === SESSION_STATUS.QUESTION_RESULT) return { ok: false, reason: 'locked' };
    if (!session.answers) session.answers = [];
    const existingIdx = session.answers.findIndex(
        a => a.sessionId === session.id && a.questionId === q.id && a.studentId === studentId
    );
    const ts = submittedAt || Date.now();
    const record = {
        id: uid('ans'), sessionId: session.id, questionId: q.id,
        studentId, cardId, answer, isCorrect: null, submittedAt: ts, lockedAt: null
    };
    let updated = false;
    if (existingIdx >= 0) {
        session.answers[existingIdx] = { ...session.answers[existingIdx], answer, submittedAt: ts };
        updated = true;
    } else {
        session.answers.push(record);
    }
    return { ok: true, updated };
}

function lockQuestion(session) {
    const q = getCurrentQuestion(session);
    if (!q) return;
    session.status = SESSION_STATUS.QUESTION_LOCKED;
    session.answers.forEach(a => {
        if (a.questionId === q.id) { a.isCorrect = a.answer === q.correctAnswer; a.lockedAt = Date.now(); }
    });
    session.students.forEach(st => {
        const has = session.answers.some(a => a.questionId === q.id && a.studentId === st.id);
        if (!has) {
            session.answers.push({ id: uid('ans'), sessionId: session.id, questionId: q.id, studentId: st.id, cardId: st.cardId, answer: null, isCorrect: false, status: 'NO_ANSWER', submittedAt: null, lockedAt: Date.now() });
        }
    });
    session.status = SESSION_STATUS.QUESTION_RESULT;
}

function getQuestionStats(session, questionId) {
    const q = session.questions.find(x => x.id === questionId);
    const ans = getAnswersForQuestion(session, questionId);
    const counts = { A: 0, B: 0, C: 0, D: 0, none: 0 };
    ans.forEach(a => { if (a.answer && counts[a.answer] !== undefined) counts[a.answer]++; else counts.none++; });
    return { question: q, counts, answers: ans, total: session.students.length };
}

function finalizeSessionAnswers(session) {
    if (!session?.questions?.length) return;
    if (!session.answers) session.answers = [];
    session.questions.forEach(q => {
        session.students.forEach(st => {
            let a = session.answers.find(x => x.questionId === q.id && x.studentId === st.id);
            if (!a) { session.answers.push({ id: uid('ans'), sessionId: session.id, questionId: q.id, studentId: st.id, cardId: st.cardId, answer: null, isCorrect: false, status: 'NO_ANSWER', submittedAt: null }); return; }
            if (a.answer) { a.isCorrect = a.answer === q.correctAnswer; }
            else { a.isCorrect = false; a.status = 'NO_ANSWER'; }
        });
    });
}

function computeRanking(session) {
    const cfg = session.gameSettings || RCVConfig.getGameSettings();
    const isTimeScoring = cfg.scoringMode === 'by_time';
    const maxPoints = cfg.maxPoints || 1000;
    const basePoints = cfg.basePoints || 500;
    const totalTime = (cfg.timePerQuestion || 15) * 1000;

    const rows = session.students.map(st => {
        let correct = 0, wrong = 0, noAnswer = 0, totalScore = 0;
        let fastestTime = Infinity;
        session.questions.forEach(q => {
            const a = session.answers.find(x => x.questionId === q.id && x.studentId === st.id);
            if (!a || a.status === 'NO_ANSWER' || !a.answer) { noAnswer++; }
            else if (a.isCorrect) {
                correct++;
                if (isTimeScoring) {
                    const elapsed = (a.lockedAt || a.submittedAt) - (a.submittedAt || 0);
                    // Điểm theo thời gian: trả lời càng nhanh thì điểm càng cao
                    const questionStartTs = a.questionStartedAt || 0;
                    const responseTime = questionStartTs ? (a.submittedAt - questionStartTs) : totalTime / 2;
                    const timeFraction = Math.max(0, Math.min(1, 1 - responseTime / totalTime));
                    totalScore += Math.round(basePoints + (maxPoints - basePoints) * timeFraction);
                } else {
                    totalScore += basePoints;
                }
                if (a.submittedAt && a.submittedAt < fastestTime) fastestTime = a.submittedAt;
            } else { wrong++; }
        });
        const pct = session.questions.length ? Math.round((correct / session.questions.length) * 100) : 0;
        return { studentId: st.id, name: st.name, cardNumber: st.cardNumber, correct, wrong, noAnswer, total: session.questions.length, score: isTimeScoring ? totalScore : pct, pct, avgTime: fastestTime };
    });

    rows.sort((a, b) => {
        if (b.score !== a.score) return b.score - a.score;
        if (b.correct !== a.correct) return b.correct - a.correct;
        return a.avgTime - b.avgTime;
    });
    rows.forEach((r, i) => r.rank = i + 1);
    session.results = rows;
    return rows;
}

function getSessionSnapshot() {
    const s = appState.session; if (!s) return null;
    return JSON.parse(JSON.stringify({
        id: s.id, classId: s.classId, questionSetId: s.questionSetId,
        className: s.className, qsetName: s.qsetName,
        students: s.students, questions: s.questions,
        currentQuestionIndex: s.currentQuestionIndex,
        status: s.status, answers: s.answers, results: s.results,
        scannerConnected: s.scannerConnected, startedAt: s.startedAt, completedAt: s.completedAt,
        gameMode: s.gameMode, gameSettings: s.gameSettings, onlineStudents: s.onlineStudents,
        _qStartedAt: s._qStartedAt || null
    }));
}

function pushStateToScanner() {
    if (!appState.session) return;
    SyncEngine.pushToScanner({ type: 'STATE_SYNC', session: getSessionSnapshot() });
}

/* ===== ROUTER ===== */
function showAdminShell(show) { $('#admin-shell')?.classList.toggle('hidden', !show); }

function navigateAdmin(viewId) {
    showAdminShell(true);
    $$('.view-full').forEach(v => v.classList.remove('active'));
    $$('.admin-view').forEach(v => v.classList.remove('active'));
    document.getElementById('view-' + viewId)?.classList.add('active');
    $$('.sidebar-item').forEach(b => {
        const nav = b.dataset.nav;
        b.classList.toggle('active', nav === viewId ||
            (viewId === 'class-form' && nav === 'classes') ||
            (viewId === 'qset-form' && nav === 'question-sets') ||
            (viewId === 'dashboard' && nav === 'dashboard'));
    });
    const renderers = {
        dashboard: renderDashboard,
        classes: renderClasses,
        'question-sets': renderQuestionSets,
        history: renderHistory,
        statistics: renderStatistics,
        'print-cards': loadPrintCardsStandalone
    };
    renderers[viewId]?.();
}

function navigateFull(viewId) {
    showAdminShell(false);
    $$('.view').forEach(v => v.classList.remove('active'));
    $$('.admin-view').forEach(v => v.classList.remove('active'));
    document.getElementById('view-' + viewId)?.classList.add('active');
}

function navigate(viewId) {
    if (['lobby', 'presenter', 'game-online', 'game-touch', 'ranking', 'splash'].includes(viewId)) navigateFull(viewId);
    else navigateAdmin(viewId);
}

/* ===== DASHBOARD ===== */
function renderDashboard() {
    renderDashQsets();
    renderDashClasses();
    // Restore selections
    const cfg = RCVConfig.getGameSettings();
    $('#config-time-val').textContent = cfg.timePerQuestion;
    $('#config-scoring').value = cfg.scoringMode;
    $('#config-shuffle').checked = cfg.shuffleQuestions;
    // Unlock steps nếu đã có lựa chọn
    updateWizardState();
}

function renderDashQsets() {
    const list = DataStore.getQuestionSets();
    const el = $('#dash-qset-list');
    if (!el) return;
    if (!list.length) {
        el.innerHTML = `<div class="dash-qset-empty">Chưa có bộ câu hỏi nào. <a href="#" id="dash-create-qset" style="color:var(--gold-dark);font-weight:700">Tạo ngay</a></div>`;
        el.querySelector('#dash-create-qset')?.addEventListener('click', e => { e.preventDefault(); renderQSetForm(null); });
        return;
    }
    el.innerHTML = list.map(q => `
        <div class="dash-qset-item${appState.currentQSetId === q.id ? ' selected' : ''}" data-qset-id="${q.id}">
            <span class="dash-qset-icon">📋</span>
            <div style="flex:1;min-width:0">
                <div class="dash-qset-name">${esc(q.name)}</div>
                <div class="dash-qset-meta">${(q.questions||[]).length} câu hỏi</div>
            </div>
            <div class="dash-qset-actions">
                <button class="dash-qset-btn" data-action="edit-qset" data-id="${q.id}">✏️ Sửa</button>
                <button class="dash-qset-btn danger" data-action="delete-qset" data-id="${q.id}">🗑</button>
            </div>
        </div>`).join('');
    el.querySelectorAll('.dash-qset-item').forEach(item => {
        item.addEventListener('click', e => {
            if (e.target.closest('[data-action]')) return;
            const id = item.dataset.qsetId;
            appState.currentQSetId = id;
            el.querySelectorAll('.dash-qset-item').forEach(x => x.classList.remove('selected'));
            item.classList.add('selected');
            updateWizardState();
        });
    });
    el.addEventListener('click', e => {
        const btn = e.target.closest('[data-action]'); if (!btn) return;
        const { action, id } = btn.dataset;
        if (action === 'edit-qset') renderQSetForm(id);
        else if (action === 'delete-qset') {
            showModal(`<h3>Xóa bộ câu hỏi?</h3><p>Không thể hoàn tác.</p><div class="modal-actions"><button class="btn btn-ghost" id="mc">Hủy</button><button class="btn btn-danger" id="md">Xóa</button></div>`);
            $('#mc').onclick = hideModal;
            $('#md').onclick = () => { DataStore.deleteQuestionSet(id); hideModal(); renderDashQsets(); if (appState.currentQSetId === id) { appState.currentQSetId = null; updateWizardState(); } };
        }
    });
}

function renderDashClasses() {
    const list = DataStore.getClasses();
    const el = $('#dash-class-list');
    if (!el) return;
    if (!list.length) {
        el.innerHTML = `<div class="dash-qset-empty">Chưa có lớp nào. <a href="#" id="dash-create-class" style="color:var(--gold-dark);font-weight:700">Tạo lớp</a></div>`;
        el.querySelector('#dash-create-class')?.addEventListener('click', e => { e.preventDefault(); renderClassForm(null); });
        return;
    }
    el.innerHTML = list.map(c => `
        <div class="dash-class-item${appState.currentClassId === c.id ? ' selected' : ''}" data-class-id="${c.id}">
            <div class="dash-class-check">${appState.currentClassId === c.id ? '✓' : ''}</div>
            <div style="flex:1;min-width:0">
                <div class="dash-class-name">${esc(c.name)}</div>
                <div class="dash-class-count">${(c.students||[]).length} học sinh</div>
            </div>
        </div>`).join('');
    el.querySelectorAll('.dash-class-item').forEach(item => {
        item.addEventListener('click', () => {
            const id = item.dataset.classId;
            appState.currentClassId = id;
            el.querySelectorAll('.dash-class-item').forEach(x => { x.classList.remove('selected'); x.querySelector('.dash-class-check').textContent = ''; });
            item.classList.add('selected');
            item.querySelector('.dash-class-check').textContent = '✓';
            updateWizardState();
        });
    });
}

function updateWizardState() {
    // Bỏ lock — tất cả luôn hiển thị, chỉ highlight khi chọn
    // Chỉ show summary + toast khi mở sàn

    // Highlight step 1 nếu đã chọn
    const s1 = $('#wizard-step-1');
    if (s1) s1.classList.toggle('step-done', !!appState.currentQSetId);

    // Highlight step 2 nếu đã chọn
    const s2 = $('#wizard-step-2');
    if (s2) {
        s2.classList.remove('wizard-step-locked');
        s2.classList.add('unlocked');
        s2.classList.toggle('step-done', !!appState.currentClassId);
    }

    // Step 3 luôn hiện
    const s3 = $('#wizard-step-3');
    if (s3) { s3.classList.remove('wizard-step-locked'); s3.classList.add('unlocked'); }

    // Summary
    const summaryEl = $('#dash-selection-summary');
    if (summaryEl) {
        const qs = DataStore.getQuestionSet(appState.currentQSetId);
        const cls = DataStore.getClass(appState.currentClassId);
        if (qs && cls) {
            summaryEl.textContent = `✅ "${esc(qs.name)}" · ${esc(cls.name)} · ${(cls.students||[]).length} HS · ${(qs.questions||[]).length} câu`;
            summaryEl.className = 'dash-summary ready';
        } else if (qs) {
            summaryEl.textContent = `📋 "${esc(qs.name)}" đã chọn — cần chọn lớp`;
            summaryEl.className = 'dash-summary';
        } else {
            summaryEl.textContent = 'Chọn bộ câu hỏi và lớp để bắt đầu';
            summaryEl.className = 'dash-summary';
        }
    }

    updateDashPrintSection();
}

function updateDashPrintSection() {
    const printSection = $('#dash-print-section');
    if (!printSection) return;
    const mode = appState.gameMode || 'paper';
    const classId = appState.currentClassId;
    if (mode === 'paper' && classId) {
        printSection.classList.remove('hidden');
        renderPrintCards(classId);
    } else {
        printSection.classList.add('hidden');
    }
}

// Standalone in thẻ (từ sidebar)
function loadPrintCardsStandalone() {
    // Dùng elements riêng trong view-print-cards
    const sel = $('#print-class-select');
    const classes = DataStore.getClasses();
    if (!sel) return;
    sel.innerHTML = classes.length
        ? classes.map(c => `<option value="${c.id}">${esc(c.name)} (${(c.students||[]).length} HS)</option>`).join('')
        : '<option value="">— Chưa có lớp —</option>';
    const id = appState.printClassId || appState.currentClassId || classes[0]?.id;
    if (id && classes.some(c => c.id === id)) sel.value = id;
    if (sel.value) renderPrintCardsStandalone(sel.value);
}

async function renderPrintCardsStandalone(classId) {
    const loadId = ++printCardsLoadId;
    const cls = DataStore.getClass(classId);
    if (!cls) return;
    appState.printClassId = classId;
    const students = cls.students || [];
    const nameEl = $('#print-class-name');
    if (nameEl) nameEl.textContent = `${cls.name} — ${students.length} thẻ`;
    const loading = $('#cards-loading-standalone');
    const container = $('#cards-preview-standalone');
    if (!container) return;
    loading?.classList.remove('hidden');
    container.innerHTML = '';
    const fragment = document.createDocumentFragment();
    for (const st of students) {
        if (loadId !== printCardsLoadId) return;
        const card = document.createElement('div');
        card.className = 'answer-card answer-card-preview';
        card.innerHTML = `
            <div class="card-num-label">Thẻ ${st.cardNumber}</div>
            <div class="card-dir-top">A</div>
            <div class="card-middle-row">
                <span class="card-dir-side card-rot-d">D</span>
                <div class="card-marker"></div>
                <span class="card-dir-side card-rot-b">B</span>
            </div>
            <div class="card-dir-bottom card-rot-c">C</div>
            <div class="card-name">${esc(st.name)}</div>
            <button type="button" class="btn-print-card-pdf" data-action="print-card-pdf"
                data-class-id="${classId}" data-student-id="${st.id}">📄 In PDF</button>`;
        const cv = document.createElement('canvas');
        card.querySelector('.card-marker').appendChild(cv);
        MarkerUtil.drawPreview(cv, st.cardNumber);
        fragment.appendChild(card);
    }
    if (loadId !== printCardsLoadId) return;
    container.appendChild(fragment);
    loading?.classList.add('hidden');
}

/* ===== VIEWS: CLASSES ===== */
function renderClasses() {
    const list = DataStore.getClasses(); const el = $('#class-list');
    if (!list.length) { el.innerHTML = '<p class="subtitle">Chưa có lớp nào. Bấm "+ Tạo lớp mới" để bắt đầu.</p>'; return; }
    el.innerHTML = list.map(c => `
        <div class="class-card">
            <h3>${esc(c.name)}</h3>
            <p class="student-count">${(c.students||[]).length} học sinh</p>
            <div class="class-card-footer">
                <button data-action="edit-class" data-id="${c.id}">✏️ Sửa</button>
                <button class="btn-delete" data-action="delete-class" data-id="${c.id}">🗑 Xóa</button>
            </div>
        </div>`).join('');
}

function renderClassForm(classId) {
    appState.editingClassId = classId || null;
    const cls = classId ? DataStore.getClass(classId) : null;
    $('#class-form-title').textContent = cls ? '✏️ Sửa lớp' : '🏫 Tạo lớp mới';
    $('#class-name').value = cls?.name || '';
    $('#class-students').value = (cls?.students || []).map(s => s.name).join('\n');
    syncCardLabels();
    bindStudentEditorScroll();
    navigateAdmin('class-form');
}

function syncCardLabels() {
    const ta = $('#class-students'); const col = $('#card-labels-col');
    if (!ta || !col) return;
    const lines = ta.value.split('\n');
    let cardNum = 0;
    col.innerHTML = lines.map(line => {
        const trimmed = line.trim();
        let label = '';
        if (trimmed) { cardNum++; label = `Thẻ ${cardNum}`; }
        return `<div class="card-label-row${trimmed ? '' : ' empty'}">${label}</div>`;
    }).join('');
}

function bindStudentEditorScroll() {
    const ta = $('#class-students'); const col = $('#card-labels-col');
    if (!ta || !col || ta.dataset.scrollBound) return;
    ta.dataset.scrollBound = '1';
    ta.addEventListener('scroll', () => { col.scrollTop = ta.scrollTop; });
}

function saveClass() {
    const name = $('#class-name').value.trim();
    const studentNames = ($('#class-students').value || '').split('\n').filter(n => n.trim());
    if (!name) { showToast('Nhập tên lớp'); return; }
    if (!studentNames.length) { showToast('Nhập ít nhất 1 học sinh'); return; }
    if (appState.editingClassId) DataStore.updateClass(appState.editingClassId, name, studentNames);
    else DataStore.createClass(name, studentNames);
    navigateAdmin('classes');
    showToast('Đã lưu lớp');
}

/* ===== VIEWS: QUESTION SETS ===== */
function renderQuestionSets() {
    const list = DataStore.getQuestionSets(); const el = $('#qset-list');
    if (!list.length) { el.innerHTML = '<p class="subtitle">Chưa có bộ câu hỏi nào.</p>'; return; }
    el.innerHTML = list.map(q => `
        <div class="class-card">
            <h3>${esc(q.name)}</h3>
            <p class="student-count">${(q.questions||[]).length} câu hỏi</p>
            <button class="btn-scan" data-action="play-qset" data-id="${q.id}">▶ Mở sàn thi</button>
            <div class="class-card-footer">
                <button data-action="edit-qset" data-id="${q.id}">✏️ Sửa</button>
                <button data-action="dup-qset" data-id="${q.id}">📋 Nhân đôi</button>
                <button class="btn-delete" data-action="delete-qset" data-id="${q.id}">🗑 Xóa</button>
            </div>
        </div>`).join('');
}

function renderQSetForm(qsetId) {
    appState.editingQSetId = qsetId || null;
    const qs = qsetId ? DataStore.getQuestionSet(qsetId) : null;
    $('#qset-form-title').textContent = qs ? '✏️ Sửa bộ câu hỏi' : '📋 Tạo bộ câu hỏi';
    $('#qset-name').value = qs?.name || '';
    renderQuestionsList(qs?.questions || []);
    navigateAdmin('qset-form');
}

function renderQuestionsList(questions) {
    const container = $('#questions-list');
    if (!questions.length) { container.innerHTML = '<p class="subtitle">Chưa có câu nào. Bấm "+ Thêm câu".</p>'; return; }
    container.innerHTML = questions.map((q, i) => buildQuestionItemHTML(q, i)).join('');
    container.querySelectorAll('textarea[data-preview]').forEach(ta => updateLivePreview(ta));
}

function buildQuestionItemHTML(q, idx) {
    const letters = ['A','B','C','D'];
    const qImgHtml = q.questionImage
        ? `<div class="q-img-preview"><img src="${q.questionImage}" alt=""><button class="q-img-remove" data-action="remove-q-img" data-qidx="${idx}">✕ Xóa ảnh</button></div>`
        : '';
    return `
    <div class="question-item" data-qidx="${idx}">
        <div class="question-item-header">
            <span class="q-num-badge">${idx+1}</span>
            <span style="font-weight:700;flex:1">Câu ${idx+1}</span>
            <button class="q-ai-btn" data-action="ai-import" data-qidx="${idx}" title="Nhập bằng AI">🤖 AI</button>
            <button class="q-delete-btn" data-action="del-q" data-idx="${idx}" title="Xóa câu">✕</button>
        </div>
        <div class="q-field">
            <label>Câu hỏi
                <button class="q-inline-btn" data-action="latex-q" data-qidx="${idx}">∑ LaTeX</button>
                <label class="q-inline-btn q-upload-label">
                    🖼 Ảnh<input type="file" accept="image/*" data-action="upload-q-img" data-qidx="${idx}" class="hidden">
                </label>
            </label>
            <textarea class="form-textarea" rows="2" data-qfield="question" data-qidx="${idx}" data-preview="1">${esc(q.question||'')}</textarea>
            <div class="qm-live-preview"></div>
            ${qImgHtml}
        </div>
        <div class="q-answers-grid">
            ${letters.map(letter => {
                const ans = q.answers?.find(a => a.id === letter) || { id: letter, text: '' };
                const ansImgHtml = ans.image
                    ? `<img src="${ans.image}" class="q-ans-img" alt="">`
                    : '';
                return `<div class="q-ans-item q-ans-item-col">
                    <div class="q-ans-row">
                        <span class="q-ans-badge ${letter}">${letter}</span>
                        <input type="text" placeholder="Đáp án ${letter}" data-qfield="ans-${letter}" data-qidx="${idx}" value="${esc(ans.text||'')}">
                        <label class="q-ans-img-label" title="Thêm ảnh đáp án">
                            🖼<input type="file" accept="image/*" data-action="upload-ans-img" data-qidx="${idx}" data-letter="${letter}" class="hidden">
                        </label>
                        <input type="radio" class="correct-radio" name="correct-${idx}" value="${letter}" title="Đáp án đúng" ${q.correctAnswer===letter?'checked':''}>
                    </div>
                    ${ansImgHtml ? `<div class="q-ans-img-wrap">${ansImgHtml}<button class="q-img-remove-sm" data-action="remove-ans-img" data-qidx="${idx}" data-letter="${letter}">✕</button></div>` : ''}
                </div>`;
            }).join('')}
        </div>
    </div>`;
}

function getCurrentQSetQuestions() {
    const qs = appState.editingQSetId ? DataStore.getQuestionSet(appState.editingQSetId) : null;
    if (qs) return JSON.parse(JSON.stringify(qs.questions));
    // Build from DOM
    const items = $$('.question-item'); const result = [];
    items.forEach(item => {
        const idx = parseInt(item.dataset.qidx);
        const q = { id: uid('q'), question: '', questionImage: null, answers: [], correctAnswer: 'A' };
        const qTA = item.querySelector('[data-qfield="question"]');
        if (qTA) q.question = qTA.value.trim();
        ['A','B','C','D'].forEach(letter => {
            const inp = item.querySelector(`[data-qfield="ans-${letter}"]`);
            q.answers.push({ id: letter, text: inp ? inp.value.trim() : '', image: null });
        });
        const checked = item.querySelector(`input[name="correct-${idx}"]:checked`);
        if (checked) q.correctAnswer = checked.value;
        result.push(q);
    });
    return result;
}

function collectQSetFromDOM() {
    const name = $('#qset-name').value.trim();
    const items = $$('.question-item'); const questions = [];
    items.forEach(item => {
        const idx = parseInt(item.dataset.qidx);
        const existing = appState.editingQSetId ? DataStore.getQuestionSet(appState.editingQSetId)?.questions?.[idx] : null;
        // Ảnh câu hỏi: từ data-img hoặc existing
        const qImgEl = item.querySelector('[data-q-img]');
        const qImg = qImgEl?.dataset.qImg || existing?.questionImage || null;
        const q = { id: existing?.id || uid('q'), question: '', questionImage: qImg, answers: [], correctAnswer: 'A' };
        const qTA = item.querySelector('[data-qfield="question"]');
        if (qTA) q.question = qTA.value.trim();
        ['A','B','C','D'].forEach(letter => {
            const inp = item.querySelector(`[data-qfield="ans-${letter}"]`);
            // Ảnh đáp án: từ data-img hoặc existing
            const ansImgEl = item.querySelector(`[data-ans-img="${letter}"]`);
            const ansImg = ansImgEl?.dataset.ansImg || existing?.answers?.find(a=>a.id===letter)?.image || null;
            q.answers.push({ id: letter, text: inp ? inp.value.trim() : '', image: ansImg });
        });
        const checked = item.querySelector(`input[name="correct-${idx}"]:checked`);
        if (checked) q.correctAnswer = checked.value;
        questions.push(q);
    });
    return { name, questions };
}

function saveQSet() {
    const { name, questions } = collectQSetFromDOM();
    if (!name) { showToast('Nhập tên bộ câu hỏi'); return; }
    if (appState.editingQSetId) DataStore.updateQuestionSet(appState.editingQSetId, { name, questions });
    else { const qs = DataStore.createQuestionSet(name); DataStore.updateQuestionSet(qs.id, { questions }); }
    navigateAdmin('question-sets');
    showToast('Đã lưu bộ câu hỏi');
}

function addQuestion() {
    const { name, questions } = collectQSetFromDOM();
    questions.push({ id: uid('q'), question: '', questionImage: null, answers: [{ id:'A',text:'',image:null},{id:'B',text:'',image:null},{id:'C',text:'',image:null},{id:'D',text:'',image:null}], correctAnswer: 'A' });
    renderQuestionsList(questions);
    setTimeout(() => {
        const items = $$('.question-item'); if (items.length) items[items.length-1].scrollIntoView({ behavior: 'smooth' });
    }, 100);
}

/* ===== SESSION START / LOBBY ===== */
// openSessionStart không còn dùng (đã tích hợp vào Dashboard wizard)
// Giữ lại để tương thích với nút "Mở sàn thi" từ qset-list
function openSessionStart(qsetId) {
    appState.currentQSetId = qsetId;
    navigateAdmin('dashboard');
}

function openArena() {
    if (!appState.currentQSetId) { showToast('⚠ Vui lòng chọn bộ câu hỏi (Bước 1)'); return; }
    if (!appState.currentClassId) { showToast('⚠ Vui lòng chọn lớp tham gia (Bước 2)'); return; }

    // Đọc config từ dashboard
    const cfg = {
        timePerQuestion: parseInt($('#config-time-val')?.textContent) || 15,
        scoringMode: $('#config-scoring')?.value || 'per_question',
        shuffleQuestions: $('#config-shuffle')?.checked || false
    };
    RCVConfig.saveGameSettings(cfg);

    const session = createSession(appState.currentClassId, appState.currentQSetId, appState.gameMode, cfg);
    if (!session) { showToast('Không tạo được phiên — kiểm tra lớp và bộ câu hỏi'); return; }

    appState.session = session;
    appState.role = 'presenter';

    if (appState.gameMode === 'paper') openPaperLobby(session);
    else if (appState.gameMode === 'online') openOnlineLobby(session);
    else if (appState.gameMode === 'touch') openTouchGame(session);
}

/* ===== LOBBY (tất cả chế độ đều qua màn lobby) ===== */
function openPaperLobby(session) {
    SyncEngine.setHandler(handleSyncMessage);
    showPaperLobby(session);
    SyncEngine.startHost(session.id, () => {
        session.scannerConnected = true;
        const hint = $('#lobby-waiting-hint');
        if (hint) hint.textContent = '📱 Scanner điện thoại đã kết nối!';
    }).then(ok => {
        if (!ok) showToast('Chưa kết nối PeerJS — dùng Chrome + internet');
    });
}

function showPaperLobby(session) {
    const cfg = session.gameSettings;
    $('#lobby-mode-badge').textContent = 'QUÉT THẺ';
    $('#lobby-room-pill').textContent = '📌 ' + session.id;
    $('#lobby-student-count-pill').textContent = '👥 ' + session.students.length + ' Thí sinh';
    $('#lobby-q-count-pill').textContent = '📋 Câu 1/' + session.questions.length;
    $('#lobby-room-code').textContent = session.id;
    $('#lobby-total-q').textContent = '📋 Tổng số: ' + session.questions.length + ' câu hỏi';
    $('#lobby-joined-count').textContent = '👥 ' + session.students.length + ' Thí sinh';
    $('#lobby-mode-info').textContent = 'Quét thẻ';
    $('#lobby-waiting-hint').classList.remove('hidden');
    $('#lobby-waiting-hint').textContent = 'Thầy/Cô quét mã QR dưới đây để mở camera. Camera sẽ quét thẻ học sinh giơ lên!';

    const scannerUrl = RCVConfig.getScannerJoinUrl(session.id);
    $('#lobby-join-link').value = scannerUrl;

    renderLobbyStudents(session);

    const desc = $('#lobby-desc');
    if (desc) desc.textContent = 'Thầy/Cô quét QR bên dưới để mở camera scanner trên điện thoại. Camera đó sẽ quét thẻ giấy học sinh giơ lên theo hướng A/B/C/D.';

    renderLobbyQr(scannerUrl);
    navigateFull('lobby');
}

function openOnlineLobby(session) {
    SyncEngine.setHandler(handleOnlineMessage);
    const joinUrl = RCVConfig.getOnlineJoinUrl(session.id);

    $('#lobby-mode-badge').textContent = 'PHÒNG MÁY';
    $('#lobby-room-pill').textContent = '📌 ' + session.id;
    $('#lobby-student-count-pill').textContent = '👥 ' + session.students.length + ' Thí sinh';
    $('#lobby-q-count-pill').textContent = '📋 Câu 1/' + session.questions.length;
    $('#lobby-room-code').textContent = session.id;
    $('#lobby-total-q').textContent = '📋 Tổng số: ' + session.questions.length + ' câu hỏi';
    $('#lobby-joined-count').textContent = '👥 Đã vào: 0/' + session.students.length;
    $('#lobby-mode-info').textContent = 'Phòng máy';
    $('#lobby-waiting-hint').classList.remove('hidden');
    $('#lobby-waiting-hint').textContent = 'Đang chờ học sinh quét QR / mã link và chọn tên...';
    $('#lobby-join-link').value = joinUrl;

    const desc = $('#lobby-desc');
    if (desc) desc.textContent = 'Học sinh vào bằng mã/QR, chọn tên rồi trả lời A–D trên máy. Hết giờ tự chấm và sang câu tiếp — giáo viên chỉ cần bấm Bắt đầu.';

    renderLobbyQr(joinUrl);
    renderLobbyStudents(session);

    // Khởi tạo PeerJS host cho online mode
    SyncEngine.startHost(session.id, () => {}).then(() => {});

    navigateFull('lobby');
}

function renderLobbyQr(url) {
    const box = $('#lobby-qr-canvas');
    if (!box) return;
    box.innerHTML = '';
    if (!url) return;
    const img = document.createElement('img');
    img.width = 180; img.height = 180;
    img.alt = 'QR Code';
    img.src = `https://api.qrserver.com/v1/create-qr-code/?size=180x180&data=${encodeURIComponent(url)}`;
    box.appendChild(img);
    // Auto-show QR area ngay không cần bấm nút
    $('#lobby-qr-area')?.classList.remove('hidden');
    // Đổi text nút
    const toggleBtn = $('#btn-toggle-qr');
    if (toggleBtn) toggleBtn.textContent = '⠿ Ẩn mã QR / link';
}

function renderLobbyStudents(session) {
    const list = $('#lobby-students-list');
    const title = $('#lobby-students-title');
    if (!list) return;

    const isOnline = session.gameMode === 'online';
    const onlineIds = new Set(Object.keys(session.onlineStudents || {}));

    list.innerHTML = session.students.map((st, i) => {
        const isJoined = isOnline && onlineIds.has(st.id);
        return `<span class="lobby-chip${isJoined ? ' online' : ''}" title="${esc(st.name)}">
            ${i + 1} ${esc(st.name)}${isJoined ? ' ✓' : ''}
        </span>`;
    }).join('');

    if (title) {
        const joined = isOnline ? Object.keys(session.onlineStudents || {}).length : session.students.length;
        title.textContent = `DANH SÁCH SĨ TỬ ĐÃ GHI DANH (${joined})`;
    }
    if (isOnline) {
        const countPill = $('#lobby-joined-count');
        const joined2 = Object.keys(session.onlineStudents || {}).length;
        if (countPill) countPill.textContent = `👥 Đã vào: ${joined2}/${session.students.length}`;
    }
}

/* ===== PAPER MODE ===== */
function startPaperGame() {
    const session = appState.session;
    if (!session) return;
    session.status = SESSION_STATUS.QUESTION_ACTIVE;
    renderPresenterView();
    SyncEngine.broadcast({ type: 'QUESTION_CHANGED', session: getSessionSnapshot() });
    playSound('bell');
}

function renderPresenterView() {
    const s = appState.session; if (!s) return;
    navigateFull('presenter');
    const q = getCurrentQuestion(s);
    if (!q) return;

    const cfg = s.gameSettings;
    const qIdx = s.currentQuestionIndex;
    const qTotal = s.questions.length;

    // Header pills
    $('#pres-room-pill').textContent = '📌 ' + s.id;
    $('#pres-student-pill').textContent = '👥 ' + s.students.length;
    $('#pres-q-pill').textContent = `Câu ${qIdx+1}/${qTotal}`;
    $('#pres-timer-label').textContent = (cfg?.timePerQuestion || 15) + 's / câu';

    // Status bar
    const answered = getAnswersForQuestion(s, q.id).filter(a => a.answer).length;
    const total = s.students.length;
    const pct = total ? Math.round(answered/total*100) : 0;
    const isResult = s.status === SESSION_STATUS.QUESTION_RESULT;

    $('#pres-q-status-pill').textContent = `🎯 CÂU HỎI ${qIdx+1} / ${qTotal}`;
    $('#pres-q-status-pill').className = 'pres-status-pill active-pill';
    $('#pres-answer-status-pill').textContent = isResult ? '✅ CÔNG BỐ KẾT QUẢ' : `⏳ ĐANG NHẬN ĐÁP ÁN (${answered}/${total})`;
    $('#pres-answer-status-pill').className = isResult ? 'pres-status-pill result-pill' : 'pres-status-pill waiting-pill';
    $('#pres-submitted-count').textContent = `Đã nộp: ${answered} / ${total}`;
    $('#pres-pct-label').textContent = pct + '%';
    $('#pres-mini-fill').style.width = pct + '%';
    $('#pres-progress-fill').style.width = pct + '%';
    $('#pres-answered').textContent = `${answered}/${total} đã quét`;

    // Font size
    const fz = appState.presenterFontSize || 32;
    $('#pres-font-size').textContent = fz;
    $('#pres-question-text').style.fontSize = fz + 'px';

    // Question text
    _renderTextOrLatex(q.question, $('#pres-question-text'));

    // Question image
    const qImg = $('#pres-question-image');
    if (qImg) qImg.innerHTML = q.questionImage ? `<img src="${q.questionImage}" alt="">` : '';

    // Answer cards
    const answersEl = $('#pres-answers');
    if (answersEl) {
        const ansMap = {};
        getAnswersForQuestion(s, q.id).forEach(a => { if (a.answer) ansMap[a.answer] = (ansMap[a.answer]||0)+1; });
        answersEl.innerHTML = ['A','B','C','D'].map(letter => {
            const ans = q.answers?.find(a => a.id === letter) || { text: letter };
            const isCorrect = isResult && letter === q.correctAnswer;
            const cnt = ansMap[letter] || 0;
            return `<div class="pres-ans-btn ${letter}${isCorrect?' correct':''}">
                <span class="pres-ans-badge">${letter}</span>
                <span class="pres-ans-text">${renderAnswerText(ans.text)}</span>
                ${isResult ? `<span class="pres-ans-count">${cnt}</span>` : ''}
                ${isCorrect ? '<span class="result-correct-badge">✅ ĐÁP ÁN ĐÚNG</span>' : ''}
            </div>`;
        }).join('');
    }

    // Show/hide result
    const resultEl = $('#presenter-result');
    const presAnswersEl = $('#pres-answers');
    if (resultEl) {
        resultEl.classList.toggle('hidden', !isResult);
        if (presAnswersEl) presAnswersEl.classList.toggle('hidden', isResult);
        if (isResult) renderPresenterResult(s, q);
    }

    // Student list sidebar
    renderPresenterStudentList(s, q);

    // Nav buttons
    const prevBtn = $('#btn-pres-prev'); const nextBtn = $('#btn-pres-next');
    if (prevBtn) prevBtn.disabled = qIdx === 0 || isResult;
    if (nextBtn) nextBtn.textContent = isResult ? (qIdx < qTotal-1 ? 'Câu tiếp ›' : '🏆 Kết quả') : '🔒 Chốt câu';
}

function renderPresenterResult(session, q) {
    const stats = getQuestionStats(session, q.id);
    const total = session.students.length;
    const bars = $('#pres-result-bars');
    if (bars) {
        bars.innerHTML = ['A','B','C','D'].map((letter, li) => {
            const cnt = stats.counts[letter] || 0;
            const pct = total ? Math.round(cnt/total*100) : 0;
            const isCorrect = letter === q.correctAnswer;
            const ans = q.answers?.find(a => a.id === letter) || { text: letter };
            return `<div class="result-bar-item${isCorrect?' correct-answer':''}" style="animation:fadeSlideUp .4s ease both;animation-delay:${li*0.08}s">
                <div class="result-bar-top">
                    <span class="pres-ans-badge ${letter}" style="width:28px;height:28px;font-size:.85rem">${letter}</span>
                    <span class="result-bar-label">${esc(ans.text)}</span>
                    <span class="result-bar-pct">${pct}%</span>
                    ${isCorrect ? '<span class="result-correct-badge">✅ ĐÚNG</span>' : ''}
                </div>
                <div class="result-bar-bg"><div class="result-bar-fill ${letter}" style="width:0%;transition:width .8s cubic-bezier(.4,0,.2,1) .3s" data-target="${pct}"></div></div>
                <div class="result-bar-info">${cnt} bạn · ${pct}%</div>
            </div>`;
        }).join('');
        requestAnimationFrame(() => bars.querySelectorAll('.result-bar-fill').forEach(el => { el.style.width = el.dataset.target + '%'; }));
    }

    const correctAnswers = stats.answers.filter(a => a.isCorrect);
    const wrongAnswers = stats.answers.filter(a => !a.isCorrect && a.answer);
    const noAns = stats.answers.filter(a => !a.answer || a.status === 'NO_ANSWER');

    const renderNames = (arr) => arr.map(a => {
        const st = session.students.find(s => s.id === a.studentId);
        return `<span class="detail-name-chip">${esc(st?.name || '?')}</span>`;
    }).join('');

    if (appState.showStudentNames) {
        $('#pres-correct-count').textContent = correctAnswers.length;
        $('#pres-correct-list').innerHTML = renderNames(correctAnswers);
        $('#pres-wrong-count').textContent = wrongAnswers.length;
        $('#pres-wrong-list').innerHTML = renderNames(wrongAnswers);
        $('#pres-noans-count').textContent = noAns.length;
        $('#pres-noans-list').innerHTML = renderNames(noAns);
    }
    if (window.confetti && correctAnswers.length > total / 2) {
        confetti({ particleCount: 60, spread: 60, origin: { y: 0.5 }, colors: ['#f5a623','#ffd060','#fff'] });
    }
}

function renderPresenterStudentList(session, q) {
    const listEl = $('#pres-student-list');
    if (!listEl) return;
    const ansMap = {};
    getAnswersForQuestion(session, q.id).filter(a => a.answer).forEach(a => { ansMap[a.studentId] = a.answer; });
    listEl.innerHTML = session.students.map(st => {
        const ans = ansMap[st.id];
        const isFlash = appState.lastScannedStudentId === st.id;
        return `<div class="pres-student-row${ans?' scanned':''}${isFlash?' flash':''}">
            <span class="pres-student-num">${st.cardNumber}</span>
            <span class="pres-student-name">${esc(st.name)}</span>
            ${ans ? `<span class="pres-student-ans ${ans}">${ans}</span>` : ''}
        </div>`;
    }).join('');
}

function handleSyncMessage(msg) {
    if (!msg?.type) return;
    if (appState.role !== 'presenter') return;

    if (msg.type === 'SCANNER_CONNECTED') {
        appState.session.scannerConnected = true;
        pushStateToScanner();
    } else if (msg.type === 'ANSWER_SCANNED' || msg.type === 'ANSWER_UPDATED') {
        if (msg.session) Object.assign(appState.session, msg.session);
        else applyRemoteAnswer(msg);
        appState.lastScannedStudentId = msg.studentId;
        clearTimeout(handleSyncMessage._ft);
        handleSyncMessage._ft = setTimeout(() => { appState.lastScannedStudentId = null; }, 800);
        renderPresenterView();
        playSound('scan');
    } else if (msg.type === 'LOCK_QUESTION') {
        doLockQuestion();
    } else if (msg.type === 'NEXT_QUESTION') {
        doNextQuestion();
    } else if (msg.type === 'END_SESSION') {
        endSession();
    } else if (msg.type === 'REQUEST_STATE') {
        pushStateToScanner();
    } else if (msg.type === 'SESSION_COMPLETED') {
        endSession(true);
    }
}

function applyRemoteAnswer(msg) {
    const s = appState.session; if (!s || !msg.studentId || !msg.answer) return;
    const q = getCurrentQuestion(s); if (!q) return;
    const st = s.students.find(x => x.id === msg.studentId);
    recordAnswer(s, msg.studentId, st?.cardId || msg.cardId, msg.answer);
}

function doLockQuestion() {
    const s = appState.session; if (!s) return;
    lockQuestion(s);
    SyncEngine.broadcast({ type: 'QUESTION_RESULT', session: getSessionSnapshot() });
    renderPresenterView();
    playSound('lock');
}

function doNextQuestion() {
    const s = appState.session; if (!s) return;
    if (s.currentQuestionIndex >= s.questions.length - 1) { endSession(); return; }
    s.currentQuestionIndex++;
    s.status = SESSION_STATUS.QUESTION_ACTIVE;
    SyncEngine.broadcast({ type: 'QUESTION_CHANGED', session: getSessionSnapshot() });
    renderPresenterView();
    playSound('next');
}

function endSession(fromSync = false) {
    const s = appState.session; if (!s || s._ended) { renderRanking(s); return; }
    s._ended = true;
    stopOnlineTimer();
    finalizeSessionAnswers(s);
    s.status = SESSION_STATUS.COMPLETED; s.completedAt = Date.now();
    computeRanking(s);
    DataStore.saveSessionToHistory(s);
    if (!fromSync) SyncEngine.broadcast({ type: 'SESSION_COMPLETED', session: getSessionSnapshot() });
    setTimeout(() => SyncEngine.destroy(), 600);
    renderRanking(s);
    playSound('complete');
}

/* ===== ONLINE MODE ===== */
function startOnlineGame() {
    const session = appState.session; if (!session) return;
    session.status = SESSION_STATUS.QUESTION_ACTIVE;
    // Set question start timestamp
    const q = getCurrentQuestion(session);
    if (q) session._qStartedAt = Date.now();
    renderOnlineGameView();
    SyncEngine.broadcast({ type: 'QUESTION_CHANGED', session: getSessionSnapshot() });
    startOnlineTimer();
    playSound('bell');
}

function startOnlineTimer() {
    stopOnlineTimer();
    const session = appState.session; if (!session) return;
    const cfg = session.gameSettings;
    appState.onlineTimerLeft = cfg.timePerQuestion || 15;
    appState.onlinePaused = false;
    updateOnlineTimerUI();
    appState.onlineTimer = setInterval(() => {
        if (appState.onlinePaused) return;
        appState.onlineTimerLeft--;
        updateOnlineTimerUI();
        // tick âm thanh đếm ngược
        if (appState.onlineTimerLeft <= 3 && appState.onlineTimerLeft > 0) playSound('urgent');
        else if (appState.onlineTimerLeft <= 10) playSound('tick');
        if (appState.onlineTimerLeft <= 0) { stopOnlineTimer(); onOnlineTimerEnd(); }
    }, 1000);
}

function stopOnlineTimer() {
    if (appState.onlineTimer) { clearInterval(appState.onlineTimer); appState.onlineTimer = null; }
}

function updateOnlineTimerUI() {
    const left = appState.onlineTimerLeft;
    const cfg = appState.session?.gameSettings;
    const total = cfg?.timePerQuestion || 15;
    const circumference = 2 * Math.PI * 18; // r=18
    const offset = circumference * (1 - left / total);

    const numEl = $('#go-countdown-num'); const ringEl = $('#go-ring-fill');
    if (numEl) {
        numEl.textContent = left;
        numEl.classList.toggle('urgent-pulse', left <= 5);
    }
    if (ringEl) {
        ringEl.style.strokeDashoffset = offset;
        ringEl.classList.toggle('urgent', left <= 5);
    }
    const timerDisplay = $('#go-timer-display');
    if (timerDisplay) timerDisplay.textContent = left + 's / câu';
    // Timer button đổi màu khi khẩn
    $('#go-timer-btn')?.classList.toggle('urgent', left <= 5);
}

function onOnlineTimerEnd() {
    const s = appState.session; if (!s) return;
    doLockOnlineQuestion();
}

function doLockOnlineQuestion() {
    const s = appState.session; if (!s) return;
    if (s.status === SESSION_STATUS.QUESTION_RESULT) return;
    lockQuestion(s);
    SyncEngine.broadcast({ type: 'QUESTION_RESULT', session: getSessionSnapshot() });
    renderOnlineGameView();
    playSound('lock');

    // Auto-advance: sau 4s tự sang câu tiếp (không cần GV bấm)
    clearTimeout(doLockOnlineQuestion._autoT);
    doLockOnlineQuestion._autoT = setTimeout(() => {
        const sess = appState.session;
        if (!sess || sess.status !== SESSION_STATUS.QUESTION_RESULT) return;
        doNextOnlineQuestion();
    }, 4000);
}

function doNextOnlineQuestion() {
    const s = appState.session; if (!s) return;
    if (s.currentQuestionIndex >= s.questions.length - 1) { endSession(); return; }
    s.currentQuestionIndex++;
    s.status = SESSION_STATUS.QUESTION_ACTIVE;
    s._qStartedAt = Date.now();
    SyncEngine.broadcast({ type: 'QUESTION_CHANGED', session: getSessionSnapshot() });
    renderOnlineGameView();
    startOnlineTimer();
    playSound('next');
}

function renderOnlineGameView() {
    const s = appState.session; if (!s) return;
    navigateFull('game-online');
    const q = getCurrentQuestion(s);
    if (!q) return;

    const cfg = s.gameSettings;
    const qIdx = s.currentQuestionIndex; const qTotal = s.questions.length;
    const answered = getAnswersForQuestion(s, q.id).filter(a => a.answer).length;
    const total = s.students.length;
    const pct = total ? Math.round(answered/total*100) : 0;
    const isResult = s.status === SESSION_STATUS.QUESTION_RESULT;

    $('#go-room-pill').textContent = '📌 ' + s.id;
    $('#go-student-pill').textContent = '👥 ' + total;
    $('#go-q-pill').textContent = `Câu ${qIdx+1}/${qTotal}`;
    $('#go-timer-display').textContent = (cfg?.timePerQuestion || 15) + 's / câu';
    $('#go-q-status-pill').textContent = `🎯 CÂU HỎI ${qIdx+1} / ${qTotal}`;
    $('#go-q-status-pill').className = 'pres-status-pill active-pill';
    $('#go-answer-status-pill').textContent = isResult ? '✅ CÔNG BỐ KẾT QUẢ' : `⏳ ĐANG NHẬN ĐÁP ÁN (${answered}/${total})`;
    $('#go-answer-status-pill').className = isResult ? 'pres-status-pill result-pill' : 'pres-status-pill waiting-pill';
    $('#go-submitted-count').textContent = `Đã nộp: ${answered} / ${total}`;
    $('#go-pct-label').textContent = pct + '%';
    $('#go-mini-fill').style.width = pct + '%';

    _renderTextOrLatex(q.question, $('#go-question-text'));
    const goImg = $('#go-question-image');
    if (goImg) goImg.innerHTML = q.questionImage ? `<img src="${q.questionImage}" alt="">` : '';

    // Answers
    const answersEl = $('#go-answers');
    if (answersEl) {
        const ansMap = {};
        getAnswersForQuestion(s, q.id).forEach(a => { if (a.answer) ansMap[a.answer] = (ansMap[a.answer]||0)+1; });
        answersEl.innerHTML = ['A','B','C','D'].map(letter => {
            const ans = q.answers?.find(a => a.id === letter) || { text: letter };
            const cnt = ansMap[letter] || 0;
            const pctBar = total ? Math.round(cnt/total*100) : 0;
            const isCorrect = isResult && letter === q.correctAnswer;
            const isDimmed = isResult && !isCorrect;
            return `<div class="go-ans-btn ${letter}${isCorrect?' correct':''}${isDimmed?' wrong-dimmed':''}">
                <span class="go-ans-badge">${letter}</span>
                <span class="go-ans-text">${renderAnswerText(ans.text)}</span>
                ${isResult ? `<span class="go-ans-pct">${pctBar}%</span>` : ''}
                ${isCorrect ? '<span class="result-correct-badge">✅ ĐÚNG</span>' : ''}
            </div>`;
        }).join('');
    }

    // Show/hide question area vs result panel
    const questionWrap = $('#go-question-wrap');
    if (questionWrap) questionWrap.classList.toggle('hidden', isResult);
    const resultPanel = $('#go-result-panel');
    if (resultPanel) {
        resultPanel.classList.toggle('hidden', !isResult);
        if (isResult) renderOnlineResult(s, q);
    }

    // Start/End buttons
    const startBtn = $('#go-btn-start'); const endBtn = $('#go-btn-end');
    if (startBtn) {
        if (s.status === SESSION_STATUS.WAITING) {
            startBtn.textContent = '✨ Bắt đầu cuộc thi'; startBtn.classList.remove('hidden');
        } else if (isResult) {
            startBtn.textContent = qIdx < qTotal-1 ? '▶ Câu tiếp theo' : '🏆 Xem kết quả'; startBtn.classList.remove('hidden');
        } else {
            startBtn.textContent = '🔒 Chốt câu ngay'; startBtn.classList.remove('hidden');
        }
    }
}

function renderOnlineResult(session, q) {
    const stats = getQuestionStats(session, q.id);
    const total = session.students.length;
    const bars = $('#go-result-bars');
    if (bars) {
        bars.innerHTML = ['A','B','C','D'].map(letter => {
            const cnt = stats.counts[letter] || 0;
            const pct = total ? Math.round(cnt/total*100) : 0;
            const isCorrect = letter === q.correctAnswer;
            const ans = q.answers?.find(a => a.id === letter) || { text: letter };
            return `<div class="result-bar-item${isCorrect?' correct-answer':''}">
                <div class="result-bar-top">
                    <span class="pres-ans-badge ${letter}" style="width:28px;height:28px;font-size:.85rem">${letter}</span>
                    <span class="result-bar-label">${esc(ans.text)}</span>
                    <span class="result-bar-pct">${pct}%</span>
                    ${isCorrect?'<span class="result-correct-badge">✅ ĐÚNG</span>':''}
                </div>
                <div class="result-bar-bg"><div class="result-bar-fill ${letter}" style="width:${pct}%"></div></div>
                <div class="result-bar-info">${cnt} bạn · ${pct}%</div>
            </div>`;
        }).join('');
    }
    const correctAnswers = stats.answers.filter(a => a.isCorrect);
    const wrongAnswers = stats.answers.filter(a => !a.isCorrect && a.answer);
    const noAns = stats.answers.filter(a => !a.answer || a.status === 'NO_ANSWER');
    const renderNames = (arr) => arr.map(a => { const st = session.students.find(s => s.id === a.studentId); return `<span class="detail-name-chip">${esc(st?.name||'?')}</span>`; }).join('');
    $('#go-correct-count').textContent = correctAnswers.length;
    $('#go-correct-list').innerHTML = renderNames(correctAnswers);
    $('#go-wrong-count').textContent = wrongAnswers.length;
    $('#go-wrong-list').innerHTML = renderNames(wrongAnswers);
    $('#go-noans-count').textContent = noAns.length;
    $('#go-noans-list').innerHTML = renderNames(noAns);
}

function handleOnlineMessage(msg) {
    if (!msg?.type || appState.role !== 'presenter') return;
    if (msg.type === 'STUDENT_JOINED') {
        const s = appState.session; if (!s) return;
        if (msg.studentId && !s.onlineStudents[msg.studentId]) {
            s.onlineStudents[msg.studentId] = { joinedAt: Date.now(), name: msg.name };
            renderLobbyStudents(s);
            pushStateToScanner();
        }
    } else if (msg.type === 'ANSWER_SCANNED' || msg.type === 'ANSWER_UPDATED') {
        const s = appState.session; if (!s) return;
        if (msg.studentId && msg.answer) {
            const st = s.students.find(x => x.id === msg.studentId);
            recordAnswer(s, msg.studentId, st?.cardId || '', msg.answer, msg.submittedAt);
            const q = getCurrentQuestion(s);
            if (q) {
                const answered = getAnswersForQuestion(s, q.id).filter(a => a.answer).length;
                // Auto-lock nếu tất cả đã nộp
                if (answered >= s.students.length && s.status === SESSION_STATUS.QUESTION_ACTIVE) {
                    stopOnlineTimer(); doLockOnlineQuestion();
                } else {
                    renderOnlineGameView();
                }
            }
        }
        pushStateToScanner();
    } else if (msg.type === 'REQUEST_STATE') {
        pushStateToScanner();
    }
}

/* ===== TOUCH MODE — 2 chế độ: Nhiều người lần lượt | 2 Đội song song ===== */

const touchState = {
    mode: 'queue',        // 'queue' | '2teams'
    teamA: [], teamB: [],
    scoreA: 0, scoreB: 0,
    // Chế độ queue
    queue: [],
    currentPlayerIdx: 0,
    scores: {},
    // 2 đội song song
    answerA: null,        // đáp án đội A cho câu hiện tại
    answerB: null,        // đáp án đội B
    lockedA: false,
    lockedB: false
};

function openTouchGame(session) {
    navigateFull('game-touch');
    // Reset state
    Object.assign(touchState, { mode:'queue', teamA:[], teamB:[], scoreA:0, scoreB:0, queue:[], currentPlayerIdx:0, scores:{}, answerA:null, answerB:null, lockedA:false, lockedB:false });
    renderTouchModeSelect(session);
}

function renderTouchModeSelect(session) {
    const pickEl = $('#touch-pick-student');
    if (!pickEl) return;
    pickEl.classList.remove('hidden');
    $('#touch-game-area').classList.add('hidden');
    $('#touch-result-area').classList.add('hidden');
    $('#touch-duel-area')?.classList.add('hidden');

    pickEl.innerHTML = `
        <h2 class="touch-pick-title">🎮 Chọn chế độ</h2>
        <div class="touch-mode-grid">
            <button class="touch-mode-btn" data-tmode="queue">
                <span class="touch-mode-icon">🔄</span>
                <strong>Lần lượt</strong>
                <span>Nhiều HS xếp hàng, lần lượt lên trả lời từng câu</span>
            </button>
            <button class="touch-mode-btn" data-tmode="2teams">
                <span class="touch-mode-icon">⚔️</span>
                <strong>2 Đội đối kháng</strong>
                <span>Màn hình chia đôi — 2 đội bấm đồng thời, nhanh hơn thắng</span>
            </button>
        </div>`;

    pickEl.querySelectorAll('.touch-mode-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            touchState.mode = btn.dataset.tmode;
            if (touchState.mode === '2teams') renderTouchTeamSetup(session);
            else renderTouchStudentPick(session);
        });
    });
}

function renderTouchStudentPick(session) {
    const pickEl = $('#touch-pick-student');
    if (!pickEl) return;
    pickEl.classList.remove('hidden');
    $('#touch-game-area').classList.add('hidden');
    $('#touch-result-area').classList.add('hidden');

    pickEl.innerHTML = `
        <div class="touch-pick-header">
            <button class="touch-back-btn" id="touch-back-mode">← Chế độ</button>
            <h2 class="touch-pick-title">🔄 Xếp hàng lần lượt</h2>
        </div>
        <p class="touch-select-hint">Chọn các học sinh theo thứ tự sẽ lên chơi:</p>
        <div id="touch-queue-preview" class="touch-queue-preview"></div>
        <div id="touch-student-grid" class="touch-student-grid"></div>
        <div class="touch-start-row">
            <button class="btn btn-secondary" id="touch-clear-queue">🗑 Xóa hàng</button>
            <button class="btn btn-gold" id="touch-start-queue" disabled>▶ Bắt đầu</button>
        </div>`;

    pickEl.querySelector('#touch-back-mode')?.addEventListener('click', () => renderTouchModeSelect(session));

    touchState.queue = [];
    const renderQueueUI = () => {
        const grid = pickEl.querySelector('#touch-student-grid');
        const preview = pickEl.querySelector('#touch-queue-preview');
        const startBtn = pickEl.querySelector('#touch-start-queue');
        const inQueue = new Set(touchState.queue);

        grid.innerHTML = session.students.map(st => `
            <button class="touch-student-btn${inQueue.has(st.id) ? ' queued' : ''}" data-student-id="${st.id}">
                ${esc(st.name)}
                ${inQueue.has(st.id) ? `<span class="queue-badge">${touchState.queue.indexOf(st.id)+1}</span>` : ''}
            </button>`).join('');

        preview.innerHTML = touchState.queue.length
            ? `<span style="font-size:.78rem;color:rgba(255,255,255,.4);margin-right:.4rem">Thứ tự:</span>`
              + touchState.queue.map((id,i) => {
                    const st = session.students.find(s=>s.id===id);
                    return `<span class="queue-chip">${i+1}. ${esc(st?.name||'?')}</span>`;
                }).join('')
            : '<span style="color:rgba(255,255,255,.35);font-size:.82rem">Chưa chọn ai — click vào tên để xếp hàng</span>';

        if (startBtn) startBtn.disabled = touchState.queue.length === 0;
        if (startBtn) startBtn.textContent = `▶ Bắt đầu (${touchState.queue.length} người)`;

        grid.querySelectorAll('.touch-student-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                const id = btn.dataset.studentId;
                const idx = touchState.queue.indexOf(id);
                if (idx >= 0) touchState.queue.splice(idx, 1);
                else touchState.queue.push(id);
                renderQueueUI();
            });
        });
    };
    renderQueueUI();

    pickEl.querySelector('#touch-clear-queue')?.addEventListener('click', () => { touchState.queue = []; renderQueueUI(); });
    pickEl.querySelector('#touch-start-queue')?.addEventListener('click', () => {
        if (!touchState.queue.length) return;
        touchState.scores = {}; touchState.currentPlayerIdx = 0;
        session.currentQuestionIndex = 0; session.answers = [];
        startTouchRound(session);
    });
}

function renderTouchTeamSetup(session) {
    const pickEl = $('#touch-pick-student');
    if (!pickEl) return;
    touchState.teamA = []; touchState.teamB = [];
    // Mặc định 1 bộ câu hỏi chung
    touchState.duelQSetB = null;

    pickEl.innerHTML = `
        <div class="touch-pick-header">
            <button class="touch-back-btn" id="touch-back-mode2">← Chế độ</button>
            <h2 class="touch-pick-title">⚔️ Chia 2 đội đối kháng</h2>
        </div>

        <div class="team-setup-wrap">
            <!-- Cột Đội A -->
            <div class="team-col">
                <div class="team-header team-a-hdr">🔴 Đội A</div>
                <div id="team-a-list" class="team-member-list"></div>
            </div>

            <!-- Cột giữa: pool học sinh + config -->
            <div class="team-center-col">
                <div class="team-pool-title">📌 Chọn học sinh → vào đội</div>
                <div id="team-pool" class="team-pool-grid"></div>
                <div class="duel-qset-option">
                    <div class="duel-qset-label">📋 Bộ câu hỏi</div>
                    <label class="toggle-switch" title="Bật để 2 đội dùng bộ câu hỏi riêng">
                        <input type="checkbox" id="duel-two-qsets">
                        <span class="toggle-slider"></span>
                    </label>
                    <span id="duel-qset-label2" style="font-size:.8rem;color:var(--text-muted)">1 bộ chung</span>
                </div>
                <div id="duel-qset-b-wrap" class="hidden" style="margin-top:.4rem">
                    <label style="font-size:.8rem;font-weight:600">Bộ câu hỏi Đội B:</label>
                    <select id="duel-qset-b-select" class="config-select" style="width:100%;margin-top:.3rem"></select>
                </div>
            </div>

            <!-- Cột Đội B -->
            <div class="team-col">
                <div class="team-header team-b-hdr">🔵 Đội B</div>
                <div id="team-b-list" class="team-member-list"></div>
            </div>
        </div>

        <div style="display:flex;justify-content:center;gap:1rem;margin-top:1rem">
            <button class="btn btn-secondary" id="touch-auto-split">🔀 Tự chia đều</button>
            <button class="btn btn-gold" id="touch-start-teams">▶ Bắt đầu đối kháng</button>
        </div>`;

    pickEl.querySelector('#touch-back-mode2')?.addEventListener('click', () => renderTouchModeSelect(session));

    // Toggle 2 bộ câu hỏi
    const twoQsetsChk = pickEl.querySelector('#duel-two-qsets');
    const qsetBWrap   = pickEl.querySelector('#duel-qset-b-wrap');
    const qsetLabel   = pickEl.querySelector('#duel-qset-label2');
    const qsetBSel    = pickEl.querySelector('#duel-qset-b-select');
    // Điền danh sách bộ câu hỏi
    const allQsets = DataStore.getQuestionSets();
    if (qsetBSel) {
        qsetBSel.innerHTML = allQsets.map(q => `<option value="${q.id}">${esc(q.name)} (${q.questions.length} câu)</option>`).join('');
    }
    twoQsetsChk?.addEventListener('change', () => {
        const on = twoQsetsChk.checked;
        qsetBWrap?.classList.toggle('hidden', !on);
        if (qsetLabel) qsetLabel.textContent = on ? '2 bộ riêng' : '1 bộ chung';
        touchState.duelQSetB = on ? (qsetBSel?.value || null) : null;
    });
    qsetBSel?.addEventListener('change', () => { touchState.duelQSetB = qsetBSel.value; });

    const renderTeamUI = () => {
        const pool  = pickEl.querySelector('#team-pool');
        const listA = pickEl.querySelector('#team-a-list');
        const listB = pickEl.querySelector('#team-b-list');
        const inA = new Set(touchState.teamA), inB = new Set(touchState.teamB);

        // Pool: học sinh chưa vào đội → hiện 2 nút A/B
        pool.innerHTML = session.students.map(st => {
            const side = inA.has(st.id) ? 'A' : inB.has(st.id) ? 'B' : null;
            return `<div class="team-pool-student">
                <span class="team-pool-name${side ? ' assigned-'+side : ''}">${esc(st.name)}</span>
                ${!side ? `
                    <button class="team-assign-btn btn-a" data-id="${st.id}" data-to="A" title="Vào Đội A">🔴</button>
                    <button class="team-assign-btn btn-b" data-id="${st.id}" data-to="B" title="Vào Đội B">🔵</button>
                ` : `<button class="team-remove-assign" data-id="${st.id}" title="Bỏ">✕</button>`}
            </div>`;
        }).join('');

        pool.querySelectorAll('.team-assign-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                const id = btn.dataset.id;
                // Xóa khỏi đội cũ nếu có
                touchState.teamA = touchState.teamA.filter(x=>x!==id);
                touchState.teamB = touchState.teamB.filter(x=>x!==id);
                if (btn.dataset.to==='A') touchState.teamA.push(id);
                else touchState.teamB.push(id);
                renderTeamUI();
            });
        });
        pool.querySelectorAll('.team-remove-assign').forEach(btn => {
            btn.addEventListener('click', () => {
                const id = btn.dataset.id;
                touchState.teamA = touchState.teamA.filter(x=>x!==id);
                touchState.teamB = touchState.teamB.filter(x=>x!==id);
                renderTeamUI();
            });
        });

        const chip = (id, team) => {
            const st = session.students.find(s=>s.id===id);
            return `<div class="team-member">${esc(st?.name||'?')}
                <button class="team-remove-btn" data-id="${id}" data-team="${team}">✕</button></div>`;
        };
        listA.innerHTML = touchState.teamA.map(id=>chip(id,'A')).join('') || '<div class="team-empty">Chưa có</div>';
        listB.innerHTML = touchState.teamB.map(id=>chip(id,'B')).join('') || '<div class="team-empty">Chưa có</div>';

        pickEl.querySelectorAll('.team-remove-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                const id = btn.dataset.id;
                if (btn.dataset.team==='A') touchState.teamA = touchState.teamA.filter(x=>x!==id);
                else touchState.teamB = touchState.teamB.filter(x=>x!==id);
                renderTeamUI();
            });
        });
    };
    renderTeamUI();

    // Tự chia đều ngẫu nhiên
    pickEl.querySelector('#touch-auto-split')?.addEventListener('click', () => {
        const shuffled = [...session.students].sort(() => Math.random() - 0.5);
        touchState.teamA = shuffled.slice(0, Math.ceil(shuffled.length/2)).map(s=>s.id);
        touchState.teamB = shuffled.slice(Math.ceil(shuffled.length/2)).map(s=>s.id);
        renderTeamUI();
    });

    pickEl.querySelector('#touch-start-teams')?.addEventListener('click', () => {
        if (!touchState.teamA.length && !touchState.teamB.length) { showToast('Thêm học sinh vào ít nhất 1 đội'); return; }
        touchState.scoreA = 0; touchState.scoreB = 0; touchState.scores = {};
        session.currentQuestionIndex = 0; session.answers = [];
        // Nếu có 2 bộ câu hỏi riêng, tải questions cho đội B
        if (touchState.duelQSetB) {
            const qsB = DataStore.getQuestionSet(touchState.duelQSetB);
            touchState.questionsB = qsB?.questions ? [...qsB.questions] : null;
        } else {
            touchState.questionsB = null;
        }
        session.status = SESSION_STATUS.QUESTION_ACTIVE;
        startTouchDuel(session);
    });
}

/* ===== TOUCH QUEUE MODE ===== */
function startTouchRound(session) {
    const studentId = touchState.queue[touchState.currentPlayerIdx % touchState.queue.length];
    appState.touchStudentId = studentId;
    // Mỗi người 1 câu — xoay vòng câu hỏi
    session.currentQuestionIndex = touchState.currentPlayerIdx % session.questions.length;
    session.status = SESSION_STATUS.QUESTION_ACTIVE;
    renderTouchQuestion(session);
    playSound('bell');
}

function renderTouchQuestion(session) {
    const q = getCurrentQuestion(session); if (!q) return;
    const qIdx = session.currentQuestionIndex, qTotal = session.questions.length;
    const st = session.students.find(s => s.id === appState.touchStudentId);

    $('#touch-pick-student').classList.add('hidden');
    $('#touch-game-area').classList.remove('hidden');
    $('#touch-result-area').classList.add('hidden');
    $('#touch-duel-area')?.classList.add('hidden');

    $('#touch-q-num').textContent = `Câu ${qIdx+1} / ${qTotal}`;
    $('#touch-q-pill').textContent = `Câu ${qIdx+1}/${qTotal}`;
    $('#touch-student-pill').textContent = st ? `👤 ${st.name}` : '👤 —';

    _renderTextOrLatex(q.question, $('#touch-question-text'));
    const imgEl = $('#touch-question-image');
    if (imgEl) imgEl.innerHTML = q.questionImage ? `<img src="${q.questionImage}" alt="">` : '';

    const answersEl = $('#touch-answers');
    if (answersEl) {
        answersEl.innerHTML = ['A','B','C','D'].map(letter => {
            const ans = q.answers?.find(a => a.id === letter) || { text: letter };
            const ansHtml = renderAnswerText(ans.text);
            return `<button class="touch-ans-btn ${letter}" data-letter="${letter}">
                <span class="touch-ans-badge">${letter}</span>
                <span class="touch-ans-label">${ansHtml}</span>
            </button>`;
        }).join('');
        answersEl.querySelectorAll('.touch-ans-btn').forEach(btn => {
            btn.addEventListener('click', () => onTouchAnswer(btn.dataset.letter, session));
        });
    }
    startTouchTimer(session);
}

/* Render text có thể chứa LaTeX */
function renderAnswerText(text) {
    if (!text) return '';
    if (!window.katex || !text.includes('$')) return esc(text);
    const parts = text.split(/(\$[^$]+\$)/g);
    return parts.map(p => {
        if (p.startsWith('$') && p.endsWith('$')) {
            try { return katex.renderToString(p.slice(1,-1), { throwOnError: false }); }
            catch { return esc(p); }
        }
        return esc(p);
    }).join('');
}

function startTouchTimer(session) {
    clearInterval(appState.touchTimerInterval);
    const cfg = session.gameSettings, total = cfg?.timePerQuestion || 15;
    let left = total;
    const circumference = 2 * Math.PI * 18;
    const update = () => {
        const numEl = $('#touch-countdown-num'), ringEl = $('#touch-ring-fill');
        if (numEl) numEl.textContent = left;
        if (ringEl) {
            ringEl.style.strokeDashoffset = circumference * (1 - left/total);
            ringEl.classList.toggle('urgent', left <= 5);
        }
        if (left <= 3 && left > 0) playSound('urgent');
    };
    update();
    appState.touchTimerInterval = setInterval(() => {
        left--; update();
        if (left <= 0) { clearInterval(appState.touchTimerInterval); onTouchTimeout(session); }
    }, 1000);
}

function onTouchAnswer(letter, session) {
    clearInterval(appState.touchTimerInterval);
    const st = session.students.find(s => s.id === appState.touchStudentId);
    if (!st) return;

    // Animate nút được chọn
    $$('#touch-answers .touch-ans-btn').forEach(b => { b.disabled = true; b.classList.toggle('touch-selected', b.dataset.letter === letter); });

    recordAnswer(session, st.id, st.cardId, letter);
    const q = getCurrentQuestion(session);
    const isCorrect = letter === q?.correctAnswer;
    if (!touchState.scores[st.id]) touchState.scores[st.id] = 0;
    if (isCorrect) touchState.scores[st.id]++;

    lockQuestion(session);

    // Delay nhỏ để thấy animation rồi mới show kết quả
    setTimeout(() => showTouchResult(session, letter), 600);
}

function onTouchTimeout(session) {
    lockQuestion(session);
    setTimeout(() => showTouchResult(session, null), 300);
}

function showTouchResult(session, chosen) {
    const q = getCurrentQuestion(session); if (!q) return;
    const isCorrect = chosen === q.correctAnswer;

    $('#touch-game-area').classList.add('hidden');
    $('#touch-result-area').classList.remove('hidden');

    const banner = $('#touch-result-banner');
    if (!chosen)        { banner.textContent = '⏰ Hết giờ!';                       banner.className = 'touch-result-banner timeout'; }
    else if (isCorrect) { banner.textContent = '✅ CHÍNH XÁC!';                      banner.className = 'touch-result-banner correct'; }
    else                { banner.textContent = `❌ Sai! Đúng là: ${q.correctAnswer}`; banner.className = 'touch-result-banner wrong'; }

    if (isCorrect)   { playSound('correct'); if (window.confetti) confetti({ particleCount: 80, spread: 70, origin: { y: 0.5 } }); }
    else if (chosen) { playSound('wrong'); }

    // Hiện đáp án đúng
    const correctEl = document.createElement('div');
    correctEl.className = 'touch-correct-ans';
    const correctAns = q.answers?.find(a => a.id === q.correctAnswer);
    correctEl.innerHTML = `<span class="touch-ans-badge ${q.correctAnswer}" style="margin-right:.5rem">${q.correctAnswer}</span>${renderAnswerText(correctAns?.text||'')}`;
    const extra = $('#touch-result-extra');
    if (extra) { extra.innerHTML = ''; extra.appendChild(correctEl); extra.classList.remove('hidden'); }

    const nextBtn = $('#touch-btn-next');
    const nextPlayerIdx = touchState.currentPlayerIdx + 1;
    const hasMore = nextPlayerIdx < touchState.queue.length;
    if (nextBtn) nextBtn.textContent = hasMore ? `▶ ${session.students.find(s=>s.id===touchState.queue[nextPlayerIdx])?.name||'Tiếp'} lên nào!` : '🏆 Xem kết quả';

    // Auto-advance sau 3s nếu setting
    if (session.gameSettings?.autoAdvance) {
        clearTimeout(showTouchResult._autoT);
        showTouchResult._autoT = setTimeout(() => $('#touch-btn-next')?.click(), 3000);
    }
}

function showTouchFinalScore(session) {
    playSound('complete');
    if (window.confetti) { setTimeout(() => confetti({ particleCount: 120, spread: 90, origin: { y: 0.3 } }), 100); }
    const scores = touchState.scores;
    const sorted = Object.entries(scores)
        .map(([id, pts]) => ({ id, pts, name: session.students.find(s=>s.id===id)?.name||'?' }))
        .sort((a,b) => b.pts - a.pts);
    const rows = sorted.map((s,i) => `<tr><td>${['🥇','🥈','🥉'][i]||i+1}</td><td>${esc(s.name)}</td><td><strong>${s.pts}</strong></td></tr>`).join('');
    showModal(`
        <h3 style="text-align:center;margin-bottom:1rem">🏆 Kết quả</h3>
        <table style="width:100%;border-collapse:collapse;margin:.5rem 0">
            <thead><tr style="background:#f9fafb"><th>Hạng</th><th style="text-align:left;padding:.4rem">Tên</th><th>Đúng</th></tr></thead>
            <tbody>${rows}</tbody>
        </table>
        <div class="modal-actions">
            <button class="btn btn-secondary" id="tf-again">Chơi lại</button>
            <button class="btn btn-primary" id="tf-close">Đóng</button>
        </div>`);
    $('#tf-again').onclick = () => { hideModal(); openTouchGame(session); };
    $('#tf-close').onclick  = () => { hideModal(); endSession(); };
}

/* ===== TOUCH DUEL MODE (2 đội song song, màn hình chia đôi) ===== */
function startTouchDuel(session) {
    Object.assign(touchState, { answerA: null, answerB: null, lockedA: false, lockedB: false });
    session.status = SESSION_STATUS.QUESTION_ACTIVE;
    renderTouchDuel(session);
    playSound('bell');
}

function renderTouchDuel(session) {
    const q = getCurrentQuestion(session); if (!q) return;
    // Lấy câu hỏi đội B (nếu có bộ riêng)
    const qB = touchState.questionsB
        ? (touchState.questionsB[session.currentQuestionIndex] || touchState.questionsB[0])
        : q;
    const qIdx = session.currentQuestionIndex, qTotal = session.questions.length;
    Object.assign(touchState, { answerA: null, answerB: null, lockedA: false, lockedB: false });

    $('#touch-pick-student').classList.add('hidden');
    $('#touch-game-area').classList.add('hidden');
    $('#touch-result-area').classList.add('hidden');

    let duelEl = $('#touch-duel-area');
    if (!duelEl) {
        duelEl = document.createElement('div');
        duelEl.id = 'touch-duel-area';
        duelEl.className = 'touch-duel-area';
        $('#view-game-touch').insertBefore(duelEl, $('#view-game-touch .rcv-footer'));
    }
    duelEl.classList.remove('hidden');

    const qHtml = `<div class="duel-question-wrap">
        <div class="duel-q-num">Câu ${qIdx+1} / ${qTotal}</div>
        <div class="duel-q-text">${renderAnswerText(q.question)}</div>
        ${q.questionImage ? `<img src="${q.questionImage}" class="duel-q-img" alt="">` : ''}
    </div>`;

    const teamPanel = (team, label) => {
        const qCurr = team === 'b' && touchState.questionsB ? qB : q;
        return `
        <div class="duel-team-panel duel-${team}" id="duel-panel-${team}">
            <div class="duel-team-header duel-${team}-hdr">
                <span class="duel-team-name">${label}</span>
                <span class="duel-team-score" id="duel-score-${team}">${touchState['score'+team.toUpperCase()]}</span>
            </div>
            <!-- Câu hỏi nằm ngay trên 4 đáp án của đội -->
            <div class="duel-q-box">
                <div class="duel-q-num">Câu ${qIdx+1} / ${qTotal}</div>
                <div class="duel-q-text">${renderAnswerText(qCurr.question)}</div>
                ${qCurr.questionImage ? `<img src="${qCurr.questionImage}" class="duel-q-img" alt="">` : ''}
            </div>
            <div class="duel-answers" id="duel-answers-${team}">
                ${['A','B','C','D'].map(letter => {
                    const ans = qCurr.answers?.find(a => a.id === letter) || { text: letter };
                    return `<button class="duel-ans-btn duel-ans-${letter}" data-letter="${letter}" data-team="${team}">
                        <span class="duel-ans-badge">${letter}</span>
                        <span class="duel-ans-label">${renderAnswerText(ans.text)}</span>
                    </button>`;
                }).join('')}
            </div>
            <div class="duel-status" id="duel-status-${team}">Chạm để chọn đáp án</div>
        </div>`;
    };

    duelEl.innerHTML = `
        <div class="duel-score-banner">
            <div class="duel-score-team team-a-score">🔴 Đội A <strong id="duel-top-a">${touchState.scoreA}</strong></div>
            <div class="duel-timer-wrap">
                <svg class="go-countdown-ring" viewBox="0 0 44 44">
                    <circle cx="22" cy="22" r="18" class="go-ring-bg"/>
                    <circle cx="22" cy="22" r="18" class="go-ring-fill" id="duel-ring-fill"/>
                </svg>
                <span id="duel-countdown" class="go-countdown-num">${session.gameSettings?.timePerQuestion||15}</span>
            </div>
            <div class="duel-score-team team-b-score"><strong id="duel-top-b">${touchState.scoreB}</strong> Đội B 🔵</div>
        </div>
        <div class="duel-main">
            ${teamPanel('a','🔴 Đội A')}
            <div class="duel-divider"></div>
            ${teamPanel('b','🔵 Đội B')}
        </div>`;

    // Bind click cho cả 2 panel
    duelEl.querySelectorAll('.duel-ans-btn').forEach(btn => {
        btn.addEventListener('click', () => onDuelAnswer(btn.dataset.team, btn.dataset.letter, session));
    });

    // Khởi động timer
    startDuelTimer(session);
}

function onDuelAnswer(team, letter, session) {
    const lockKey = 'locked' + team.toUpperCase();
    if (touchState[lockKey]) return;
    touchState[lockKey] = true;
    touchState['answer' + team.toUpperCase()] = letter;

    // Disable buttons của team đó + highlight lựa chọn
    const panel = document.getElementById('duel-answers-' + team);
    if (panel) {
        panel.querySelectorAll('.duel-ans-btn').forEach(b => {
            b.disabled = true;
            b.classList.toggle('duel-selected', b.dataset.letter === letter);
        });
    }
    const statusEl = document.getElementById('duel-status-' + team);
    if (statusEl) statusEl.textContent = `✅ Đã chọn: ${letter}`;

    playSound('scan');
    // Nếu cả 2 đã chọn → kết thúc sớm
    if (touchState.lockedA && touchState.lockedB) {
        clearInterval(appState.touchTimerInterval);
        setTimeout(() => showDuelResult(session), 500);
    }
}

function startDuelTimer(session) {
    clearInterval(appState.touchTimerInterval);
    const cfg = session.gameSettings, total = cfg?.timePerQuestion || 15;
    let left = total;
    const circumference = 2 * Math.PI * 18;
    const update = () => {
        const numEl = $('#duel-countdown'), ringEl = $('#duel-ring-fill');
        if (numEl) numEl.textContent = left;
        if (ringEl) {
            ringEl.style.strokeDashoffset = circumference * (1 - left/total);
            ringEl.classList.toggle('urgent', left <= 5);
        }
        if (left <= 3 && left > 0) playSound('urgent');
    };
    update();
    appState.touchTimerInterval = setInterval(() => {
        left--; update();
        if (left <= 0) { clearInterval(appState.touchTimerInterval); showDuelResult(session); }
    }, 1000);
}

function showDuelResult(session) {
    clearInterval(appState.touchTimerInterval);
    const q = getCurrentQuestion(session); if (!q) return;
    // Nếu đội B có bộ câu hỏi riêng, lấy đáp án đúng riêng
    const qB = touchState.questionsB
        ? (touchState.questionsB[session.currentQuestionIndex] || touchState.questionsB[0])
        : q;
    const correctA = q.correctAnswer;
    const correctB = qB.correctAnswer;
    const aCorrect = touchState.answerA === correctA;
    const bCorrect = touchState.answerB === correctB;

    if (aCorrect) touchState.scoreA++;
    if (bCorrect) touchState.scoreB++;

    // Cập nhật điểm
    $('#duel-top-a').textContent = touchState.scoreA;
    $('#duel-top-b').textContent = touchState.scoreB;

    // Flash kết quả lên từng panel
    ['a','b'].forEach(team => {
        const ans     = touchState['answer' + team.toUpperCase()];
        const correct = team === 'b' && touchState.questionsB ? correctB : correctA;
        const isCorrect = ans === correct;
        const panel   = document.getElementById('duel-panel-' + team);
        const statusEl = document.getElementById('duel-status-' + team);
        if (panel) panel.classList.add(isCorrect ? 'duel-correct' : (ans ? 'duel-wrong' : 'duel-timeout'));
        if (statusEl) {
            if (!ans)           statusEl.textContent = `⏰ Hết giờ! Đúng là: ${correct}`;
            else if (isCorrect) { statusEl.textContent = '✅ CHÍNH XÁC! +1 điểm'; statusEl.style.color = '#5ef0a0'; }
            else                { statusEl.textContent = `❌ Sai! Đúng là: ${correct}`; statusEl.style.color = '#ff8080'; }
        }
        document.querySelectorAll(`#duel-answers-${team} .duel-ans-${correct}`)?.forEach(b => b.classList.add('duel-reveal-correct'));
    });

    if (aCorrect || bCorrect) { playSound('correct'); if (window.confetti) confetti({ particleCount: 50, spread: 50, origin: { y: 0.5 } }); }
    else playSound('wrong');

    // Nút tiếp theo
    const footer = $('#view-game-touch .rcv-footer');
    if (footer) {
        const qIdx = session.currentQuestionIndex;
        const hasMore = qIdx < session.questions.length - 1;
        footer.innerHTML = `
            <button class="btn btn-gold btn-xl" id="duel-btn-next">${hasMore ? '▶ Câu tiếp theo' : '🏆 Kết quả'}</button>
            <button class="btn btn-dark" id="touch-btn-end-duel">🛑 Kết thúc</button>`;
        footer.querySelector('#duel-btn-next')?.addEventListener('click', () => {
            if (hasMore) {
                session.currentQuestionIndex++;
                session.status = SESSION_STATUS.QUESTION_ACTIVE;
                startTouchDuel(session);
            } else {
                showDuelFinalScore(session);
            }
        });
        footer.querySelector('#touch-btn-end-duel')?.addEventListener('click', () => confirmEndSession());
    }
}

function showDuelFinalScore(session) {
    playSound('complete');
    if (window.confetti) setTimeout(() => confetti({ particleCount: 150, spread: 100, origin: { y: 0.3 } }), 100);
    const winner = touchState.scoreA > touchState.scoreB ? '🔴 Đội A' :
                   touchState.scoreB > touchState.scoreA ? '🔵 Đội B' : null;
    showModal(`
        <div style="text-align:center">
            <div style="font-size:2.5rem;margin-bottom:.5rem">🏆</div>
            <h3 style="font-size:1.3rem;margin-bottom:1rem">${winner ? `${winner} chiến thắng!` : '🤝 Hòa nhau!'}</h3>
            <div style="display:flex;gap:1.5rem;justify-content:center;margin-bottom:1rem">
                <div style="text-align:center;padding:1rem 2rem;background:#fee2e2;border-radius:12px${touchState.scoreA>=touchState.scoreB?';border:2px solid #ef4444':''}">
                    <div style="font-size:1.5rem">🔴</div>
                    <div style="font-weight:800;font-size:2rem;color:#dc2626">${touchState.scoreA}</div>
                    <div style="font-size:.8rem;color:#666">Đội A</div>
                </div>
                <div style="display:flex;align-items:center;font-weight:800;color:#9ca3af;font-size:1.2rem">VS</div>
                <div style="text-align:center;padding:1rem 2rem;background:#dbeafe;border-radius:12px${touchState.scoreB>=touchState.scoreA?';border:2px solid #3b82f6':''}">
                    <div style="font-size:1.5rem">🔵</div>
                    <div style="font-weight:800;font-size:2rem;color:#2563eb">${touchState.scoreB}</div>
                    <div style="font-size:.8rem;color:#666">Đội B</div>
                </div>
            </div>
        </div>
        <div class="modal-actions">
            <button class="btn btn-secondary" id="duel-again">Chơi lại</button>
            <button class="btn btn-gold" id="duel-done">Về trang chủ</button>
        </div>`);
    $('#duel-again').onclick = () => { hideModal(); openTouchGame(session); };
    $('#duel-done').onclick  = () => { hideModal(); navigateAdmin('dashboard'); };
}

function startTouchSession(session, studentId) {
    // Backward compat
    touchState.mode = 'queue';
    touchState.queue = [studentId];
    touchState.currentPlayerIdx = 0;
    session.currentQuestionIndex = 0;
    appState.touchStudentId = studentId;
    renderTouchQuestion(session);
    playSound('bell');
}

/* ===== NHẠC NỀN ===== */
const BgMusic = {
    audio: null, playing: false,
    load(file) {
        if (this.audio) { this.audio.pause(); this.audio = null; }
        const url = URL.createObjectURL(file);
        this.audio = new Audio(url);
        this.audio.loop = true;
        this.audio.volume = 0.35;
    },
    play()  { if (this.audio && !this.playing) { this.audio.play().catch(()=>{}); this.playing = true; } },
    pause() { if (this.audio) { this.audio.pause(); this.playing = false; } },
    toggle(){ this.playing ? this.pause() : this.play(); return this.playing; },
    setVol(v){ if (this.audio) this.audio.volume = v; }
};

/* ===== RANKING XỊN ===== */
function renderRanking(session) {
    const rows = session.results || computeRanking(session);
    navigateFull('ranking');
    appState.analyticsSession = session;

    const isTimeScoring = session.gameSettings?.scoringMode === 'by_time';
    const avgPct = rows.length ? Math.round(rows.reduce((s,r)=>s+(r.pct||0),0)/rows.length) : 0;
    const qCount = session.questions?.length || 0;
    const stCount = session.students?.length || rows.length;

    $('#rank-meta').textContent = `${esc(session.className)} · ${esc(session.qsetName)} · ${qCount} câu · ${stCount} HS`;
    $('#rank-cheer').textContent = getRankingCheer(avgPct);

    // Podium 3D với animation staggered
    const podium = rows.slice(0, 3);
    const medals = ['gold','silver','bronze'];
    const icons  = ['🥇','🥈','🥉'];
    const podiumOrder = [1, 0, 2]; // hiện 2nd trước → 1st → 3rd (classic podium reveal)
    const podiumEl = $('#rank-podium');
    podiumEl.innerHTML = podium.map((r, i) => `
        <div class="podium-item ${medals[i]}" style="animation:podiumRise .6s cubic-bezier(.34,1.56,.64,1) both;animation-delay:${[0.4,0.1,0.7][i]}s">
            <div class="podium-avatar">${icons[i]}${i===0?'<span class="mvp-crown">👑</span>':''}</div>
            <div class="podium-name">${esc(r.name)}</div>
            <div class="podium-score">${r.correct}/${r.total}</div>
            <div class="podium-pct">${r.pct||r.score}%</div>
            <div class="podium-base podium-base-${medals[i]}"></div>
        </div>`).join('');

    // Bảng xếp hạng với animation row-by-row
    $('#rank-table tbody').innerHTML = rows.map((r, ri) => `
        <tr class="${r.rank<=3?'rank-top-'+r.rank:''}" style="animation:fadeSlideUp .4s ease both;animation-delay:${0.8 + ri*0.04}s">
            <td>${r.rank<=3?icons[r.rank-1]:'<span class="rank-num">'+r.rank+'</span>'}</td>
            <td style="text-align:left;padding-left:.8rem">${esc(r.name)}</td>
            <td style="color:#5ef0a0;font-weight:700">${r.correct}</td>
            <td style="color:#ff8080">${r.wrong}</td>
            <td style="color:rgba(255,255,255,.4)">${r.noAnswer}</td>
            <td>${isTimeScoring?r.score:r.correct+'/'+r.total}</td>
            <td><strong>${r.pct||r.score}%</strong></td>
        </tr>`).join('');

    // Confetti burst theo màn hình
    if (window.confetti) {
        setTimeout(() => {
            confetti({ particleCount: 80, angle: 60,  spread: 55, origin: { x: 0, y: 0.6 }, colors: ['#f5a623','#ffd060','#fff','#22a06b'] });
            confetti({ particleCount: 80, angle: 120, spread: 55, origin: { x: 1, y: 0.6 }, colors: ['#f5a623','#ffd060','#fff','#2563eb'] });
        }, 500);
        setTimeout(() => confetti({ particleCount: 120, spread: 90, origin: { y: 0.3 }, colors: ['#f5a623','#fff','#ff8080','#5ef0a0'] }), 1200);
    }

    // Nhạc nền tự phát nếu có
    BgMusic.play();

    // Nút nhạc nền trong ranking
    updateRankingMusicBtn();
}

function updateRankingMusicBtn() {
    const btn = $('#btn-ranking-music');
    if (btn) btn.textContent = BgMusic.playing ? '🎵 Tắt nhạc' : '🎵 Bật nhạc';
}

function getRankingCheer(avgScore) {
    if (avgScore >= 90) return '🔥 Xuất sắc! Cả lớp làm rất tốt!';
    if (avgScore >= 70) return '👏 Tốt lắm! Tiếp tục cố gắng!';
    if (avgScore >= 50) return '💪 Khá ổn! Hãy ôn thêm nhé!';
    return '📚 Cần cố gắng thêm! Chúng ta sẽ làm tốt hơn!';
}

/* ===== HISTORY & STATS ===== */
function renderHistory() {
    const list = DataStore.getHistory(); const el = $('#history-list');
    if (!list.length) { el.innerHTML = '<p class="subtitle">Chưa có lịch sử phiên.</p>'; return; }
    const modeLabel = { paper: '📷 Quét thẻ', online: '📱 Phòng máy', touch: '🖐 Tương tác' };
    el.innerHTML = list.map(h => `
        <div class="class-card">
            <h3>${esc(h.className)}</h3>
            <p class="student-count">${esc(h.qsetName)} · ${h.studentCount||0} HS · ${modeLabel[h.gameMode]||''}</p>
            <p class="student-count">Điểm TB: ${h.avgScore||0}% · ${new Date(h.completedAt||h.startedAt).toLocaleDateString('vi-VN')}</p>
            <button class="btn-scan" data-action="view-history" data-id="${h.id}">Xem kết quả</button>
        </div>`).join('');
}

function renderStatistics() {
    const el = $('#stats-content'); if (!el) return;
    const history = DataStore.getHistory();
    if (!history.length) { el.innerHTML = '<p class="subtitle">Chưa có dữ liệu thống kê.</p>'; return; }
    const totalSessions = history.length;
    const avgScore = Math.round(history.reduce((s,h) => s+(h.avgScore||0), 0) / totalSessions);
    el.innerHTML = `
        <div class="form-card">
            <h3>Tổng quan</h3>
            <p>Tổng số phiên: <strong>${totalSessions}</strong></p>
            <p>Điểm trung bình: <strong>${avgScore}%</strong></p>
        </div>`;
}

/* ===== ANALYTICS ===== */
function renderAnalytics(session) {
    if (!session) session = appState.analyticsSession; if (!session) return;
    navigateAdmin('analytics');
    const stPanel = $('#analytics-students');
    stPanel.innerHTML = (session.results || computeRanking(session)).map(r => {
        const details = session.questions.map((q, i) => {
            const a = session.answers.find(x => x.questionId === q.id && x.studentId === r.studentId);
            let cls = 'no-answer', icon = '○';
            if (a?.answer) { cls = a.isCorrect ? 'correct' : 'wrong'; icon = a.isCorrect ? '✓' : '✗'; }
            return `<div class="q-row ${cls}">Câu ${i+1} ${icon}${a?.answer?' → '+a.answer:''}${!a?.isCorrect&&a?.answer?' (đúng: '+q.correctAnswer+')':''}</div>`;
        }).join('');
        return `<div class="student-analytic" data-student="${r.studentId}">
            <strong>${esc(r.name)}</strong> — ${r.correct}/${session.questions.length} (${r.pct||r.score}%)
            <div class="student-detail hidden" id="sd-${r.studentId}">${details}</div>
        </div>`;
    }).join('');
    stPanel.querySelectorAll('.student-analytic').forEach(el => {
        el.onclick = () => document.getElementById('sd-'+el.dataset.student)?.classList.toggle('hidden');
    });
    const qPanel = $('#analytics-questions');
    qPanel.innerHTML = session.questions.map((q, i) => {
        const stats = getQuestionStats(session, q.id);
        const correct = stats.answers.filter(a => a.isCorrect).length;
        return `<div class="question-analytic">
            <strong>Câu ${i+1}</strong> — Đúng: ${correct}/${session.students.length}
            <div class="q-detail">${['A','B','C','D'].map(id=>`<div>${id}${id===q.correctAnswer?' ✓':''}: ${stats.counts[id]||0}</div>`).join('')}</div>
        </div>`;
    }).join('');
}

/* ===== PRINT CARDS ===== */
let printCardsLoadId = 0;

function setupPrintClassSelect() {
    const sel = $('#print-class-select');
    const classes = DataStore.getClasses();
    if (!sel) return null;
    sel.innerHTML = classes.length
        ? classes.map(c => `<option value="${c.id}">${esc(c.name)} (${(c.students||[]).length} HS)</option>`).join('')
        : '<option value="">— Chưa có lớp —</option>';
    const id = appState.printClassId || appState.currentClassId || classes[0]?.id;
    if (id && classes.some(c => c.id === id)) sel.value = id;
    return sel.value || id;
}

function loadPrintCardsView() {
    const classId = setupPrintClassSelect();
    if (classId) renderPrintCards(classId);
    else {
        $('#print-class-name').textContent = 'Chưa có lớp nào';
        $('#cards-preview').innerHTML = '<p class="subtitle">Tạo lớp và thêm học sinh trước.</p>';
        $('#cards-loading')?.classList.add('hidden');
    }
}

async function renderPrintCards(classId) {
    const loadId = ++printCardsLoadId;
    const cls = DataStore.getClass(classId);
    if (!cls) return;

    appState.printClassId = classId;
    const students = cls.students || [];

    const nameEl = $('#print-class-name');
    if (nameEl) nameEl.textContent = `${cls.name} — ${students.length} thẻ / ${students.length} học sinh`;

    $('#cards-loading')?.classList.remove('hidden');
    const container = $('#cards-preview');
    container.innerHTML = '';

    if (!students.length) {
        $('#cards-loading')?.classList.add('hidden');
        container.innerHTML = '<p class="subtitle">Lớp chưa có học sinh — thêm tên trong Quản lý lớp.</p>';
        return;
    }

    const fragment = document.createDocumentFragment();
    for (const st of students) {
        if (loadId !== printCardsLoadId) return;

        const card = document.createElement('div');
        card.className = 'answer-card answer-card-preview';
        card.innerHTML = `
            <div class="card-num-label">Thẻ ${st.cardNumber}</div>
            <div class="card-dir-top">A</div>
            <div class="card-middle-row">
                <span class="card-dir-side card-rot-d">D</span>
                <div class="card-marker"></div>
                <span class="card-dir-side card-rot-b">B</span>
            </div>
            <div class="card-dir-bottom card-rot-c">C</div>
            <div class="card-name">${esc(st.name)}</div>
            <button type="button" class="btn-print-card-pdf" data-action="print-card-pdf"
                data-class-id="${classId}" data-student-id="${st.id}">📄 In PDF</button>
        `;
        const cv = document.createElement('canvas');
        card.querySelector('.card-marker').appendChild(cv);
        MarkerUtil.drawPreview(cv, st.cardNumber);
        fragment.appendChild(card);
    }

    if (loadId !== printCardsLoadId) return;
    container.appendChild(fragment);
    $('#cards-loading')?.classList.add('hidden');
}

function buildCardSheetHtml(st) {
    return `
        <div class="print-sheet-single">
            <div class="card-num-label">Thẻ ${st.cardNumber}</div>
            <div class="card-dir-top">A</div>
            <div class="card-middle-row">
                <span class="card-dir-side card-rot-d">D</span>
                <div class="card-marker"></div>
                <span class="card-dir-side card-rot-b">B</span>
            </div>
            <div class="card-dir-bottom card-rot-c">C</div>
            <div class="card-name">${esc(st.name)}</div>
        </div>`;
}

async function renderPrintCardCanvas(st, scale = 4) {
    const markerPx = 120 * scale;
    const pad = 20 * scale;
    const w = markerPx + pad * 5;
    const h = markerPx + pad * 7;
    const canvas = document.createElement('canvas');
    canvas.width = w; canvas.height = h;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, w, h);

    // Số thẻ
    ctx.fillStyle = '#444';
    ctx.font = `600 ${11 * scale}px Segoe UI, sans-serif`;
    ctx.textAlign = 'left';
    ctx.fillText(`Thẻ ${st.cardNumber}`, pad, pad + 11 * scale);

    // Chữ A trên
    ctx.fillStyle = '#e84040';
    ctx.font = `800 ${22 * scale}px Segoe UI, sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillText('A', w / 2, pad + 36 * scale);

    // Marker
    const mc = document.createElement('canvas');
    MarkerUtil.render(mc, st.cardNumber, markerPx);
    const mx = (w - markerPx) / 2;
    const my = pad + 44 * scale;
    ctx.drawImage(mc, mx, my, markerPx, markerPx);

    // Chữ D trái (xoay -90)
    ctx.fillStyle = '#22a06b';
    ctx.font = `800 ${18 * scale}px Segoe UI, sans-serif`;
    ctx.save();
    ctx.translate(pad + 10 * scale, my + markerPx / 2);
    ctx.rotate(-Math.PI / 2);
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('D', 0, 0);
    ctx.restore();

    // Chữ B phải (xoay +90)
    ctx.fillStyle = '#2563eb';
    ctx.save();
    ctx.translate(w - pad - 10 * scale, my + markerPx / 2);
    ctx.rotate(Math.PI / 2);
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('B', 0, 0);
    ctx.restore();

    // Chữ C dưới (xoay 180)
    ctx.fillStyle = '#d4890a';
    ctx.save();
    ctx.translate(w / 2, my + markerPx + 28 * scale);
    ctx.rotate(Math.PI);
    ctx.textAlign = 'center';
    ctx.fillText('C', 0, 0);
    ctx.restore();

    // Tên học sinh
    ctx.fillStyle = '#000';
    ctx.font = `600 ${10 * scale}px Segoe UI, sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillText(st.name, w / 2, h - pad);

    return canvas;
}

function pdfFileName(st) {
    const num = String(st.cardNumber).padStart(2, '0');
    const name = (st.name || 'hoc-sinh').normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '').replace(/[^\w\s-]/g, '')
        .trim().replace(/\s+/g, '-').slice(0, 40) || 'hoc-sinh';
    return `The-${num}-${name}.pdf`;
}

async function downloadCardPdf(classId, studentId) {
    const cls = DataStore.getClass(classId);
    const st = cls?.students.find(s => s.id === studentId);
    if (!st) { showToast('Không tìm thấy học sinh'); return; }
    try {
        const canvas = await renderPrintCardCanvas(st);
        const img = canvas.toDataURL('image/jpeg', 0.92);
        if (window.jspdf?.jsPDF) {
            const { jsPDF } = window.jspdf;
            const pdf = new jsPDF({ unit: 'mm', format: [70, 90], orientation: 'portrait' });
            pdf.addImage(img, 'JPEG', 0, 0, 70, 90);
            pdf.save(pdfFileName(st));
            showToast(`✅ Đã tải PDF — Thẻ ${st.cardNumber}: ${st.name}`);
            return;
        }
    } catch (e) { console.warn('PDF export', e); }
    await printCardSheet(classId, studentId);
    showToast('Chọn "Lưu thành PDF" trong hộp thoại in');
}

async function printCardSheet(classId, studentId) {
    const cls = DataStore.getClass(classId);
    const st = cls?.students.find(s => s.id === studentId);
    if (!st) return;
    const area = $('#print-area');
    area.innerHTML = buildCardSheetHtml(st);
    const slot = area.querySelector('.card-marker');
    const cv = document.createElement('canvas');
    slot.appendChild(cv);
    MarkerUtil.render(cv, st.cardNumber, 400);
    window.print();
}

/* ===== FULLSCREEN ===== */
function toggleFullscreen() {
    if (!document.fullscreenElement) { document.documentElement.requestFullscreen?.(); }
    else { document.exitFullscreen?.(); }
}

/* ===== MARKER UTIL (Plickers-style — phải khớp hệt scanner/app.js) ===== */
const MarkerUtil = {
    DATA_CELLS: (() => {
        const cells = [];
        for (let r = 1; r <= 5; r++) for (let c = 1; c <= 5; c++) {
            if ((r===1||r===5)&&(c===1||c===5)) continue; cells.push([r, c]);
        }
        return cells;
    })(),
    MIN_CODE_DISTANCE: 7, _book: null, _bookSize: 0,
    buildBook(count) {
        const bits = this.DATA_CELLS.length; const book = [];
        let seed = 0x1f2e3d4c >>> 0;
        const next = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed; };
        let guard = 0;
        while (book.length < count && guard < 500000) {
            guard++;
            const code = new Uint8Array(bits); let ones = 0;
            for (let i = 0; i < bits; i++) { const b = (next()>>>18)&1; code[i]=b; ones+=b; }
            if (ones < 6 || ones > bits-6) continue;
            let ok = true;
            for (const prev of book) { let d=0; for (let i=0;i<bits;i++) if(prev[i]!==code[i])d++; if(d<this.MIN_CODE_DISTANCE){ok=false;break;} }
            if (ok) book.push(code);
        }
        return book;
    },
    getCode(cardNumber) {
        const need = Math.max(60, cardNumber+10);
        if (!this._book || this._bookSize < need) { this._book = this.buildBook(need); this._bookSize = need; }
        return this._book[(Math.max(1, cardNumber)-1) % this._book.length];
    },
    getGrid(cardNumber) {
        const grid = Array.from({length:7},()=>Array(7).fill(0));
        for (let i=0;i<7;i++) { grid[0][i]=grid[6][i]=grid[i][0]=grid[i][6]=1; }
        grid[1][1]=1; grid[1][5]=0; grid[5][1]=0; grid[5][5]=0;
        const code = this.getCode(cardNumber);
        this.DATA_CELLS.forEach(([r,c],i)=>{grid[r][c]=code[i];});
        return grid;
    },
    render(canvas, cardNumber, px=280) {
        const quiet=px/9; const markerSize=px-quiet*2; const cell=markerSize/7;
        canvas.width=px; canvas.height=px;
        const ctx=canvas.getContext('2d');
        ctx.fillStyle='#ffffff'; ctx.fillRect(0,0,px,px);
        ctx.fillStyle='#000000';
        const grid=this.getGrid(cardNumber);
        for (let r=0;r<7;r++) for (let c=0;c<7;c++) {
            if(!grid[r][c])continue;
            ctx.fillRect(Math.floor(quiet+c*cell),Math.floor(quiet+r*cell),Math.ceil(cell)+1,Math.ceil(cell)+1);
        }
    },
    draw(canvas,cardNumber){this.render(canvas,cardNumber);},
    drawPreview(canvas,cardNumber){this.render(canvas,cardNumber);},
    drawAsync(canvas,cardNumber){this.render(canvas,cardNumber,560);return Promise.resolve();}
};

/* ===== IMPORT STUDENTS FROM FILE ===== */
async function parseStudentNamesFromFile(file) {
    return new Promise((resolve) => {
        const name = file.name.toLowerCase();
        if (name.endsWith('.xlsx') || name.endsWith('.xls')) {
            const reader = new FileReader();
            reader.onload = (e) => {
                try {
                    const wb = XLSX.read(e.target.result, { type: 'array' });
                    const ws = wb.Sheets[wb.SheetNames[0]];
                    const rows = XLSX.utils.sheet_to_json(ws, { header: 1 });
                    const names = rows.flat().map(v=>String(v||'').trim()).filter(Boolean);
                    resolve(names);
                } catch { resolve([]); }
            };
            reader.readAsArrayBuffer(file);
        } else {
            const reader = new FileReader();
            reader.onload = (e) => {
                const names = e.target.result.split(/[\n,;]+/).map(v=>v.trim()).filter(Boolean);
                resolve(names);
            };
            reader.readAsText(file, 'UTF-8');
        }
    });
}

/* ===== SEED DEMO DATA ===== */
function seedDemoData() {
    const classes = DataStore.getClasses();
    const qsets = DataStore.getQuestionSets();
    if (classes.length && qsets.length) return;
    if (!classes.length) {
        DataStore.createClass('Lớp Demo', ['Học sinh 1','Học sinh 2','Học sinh 3','Học sinh 4','Học sinh 5']);
    }
    if (!qsets.length) {
        const qs = DataStore.createQuestionSet('Demo – Địa lý Việt Nam');
        DataStore.updateQuestionSet(qs.id, {
            questions: [
                { id: uid('q'), question: 'Thủ đô của Việt Nam là thành phố nào?', questionImage: null,
                    answers: [{id:'A',text:'Hồ Chí Minh',image:null},{id:'B',text:'Hà Nội',image:null},{id:'C',text:'Đà Nẵng',image:null},{id:'D',text:'Huế',image:null}], correctAnswer: 'B' },
                { id: uid('q'), question: 'Sông dài nhất Việt Nam là sông nào?', questionImage: null,
                    answers: [{id:'A',text:'Sông Hồng',image:null},{id:'B',text:'Sông Mã',image:null},{id:'C',text:'Sông Mê Kông',image:null},{id:'D',text:'Sông Đà',image:null}], correctAnswer: 'C' },
                { id: uid('q'), question: 'Việt Nam có bao nhiêu tỉnh thành?', questionImage: null,
                    answers: [{id:'A',text:'58',image:null},{id:'B',text:'61',image:null},{id:'C',text:'63',image:null},{id:'D',text:'65',image:null}], correctAnswer: 'C' }
            ]
        });
    }
}

/* ===== EVENT BINDINGS ===== */
function bindEvents() {
    // Splash → Dashboard
    $('#btn-enter-app')?.addEventListener('click', () => { navigateAdmin('dashboard'); });

    // Sidebar nav (bao gồm cả sidebar-item-sm)
    $$('.sidebar-item, .sidebar-item-sm').forEach(btn => {
        btn.addEventListener('click', () => navigateAdmin(btn.dataset.nav));
    });

    // Back buttons (chỉ chạy khi admin shell visible)
    document.addEventListener('click', e => {
        const backBtn = e.target.closest('[data-nav]');
        if (!backBtn) return;
        if (backBtn.classList.contains('sidebar-item')) return;
        if (backBtn.classList.contains('mode-card')) return;
        if (backBtn.classList.contains('mode-card-dash')) return;
        // Chỉ navigate nếu admin shell đang visible
        if ($('#admin-shell')?.classList.contains('hidden')) return;
        navigateAdmin(backBtn.dataset.nav);
    });

    // Classes
    $('#btn-add-class')?.addEventListener('click', () => renderClassForm(null));
    $('#class-students')?.addEventListener('input', syncCardLabels);
    bindStudentEditorScroll();
    $('#btn-save-class')?.addEventListener('click', saveClass);
    $('#btn-import-students')?.addEventListener('click', () => $('#file-import-students')?.click());
    $('#file-import-students')?.addEventListener('change', async (e) => {
        const file = e.target.files[0]; if (!file) return;
        const names = await parseStudentNamesFromFile(file);
        if (names.length) { const ta = $('#class-students'); ta.value = names.join('\n'); syncCardLabels(); showToast(`Đã nhập ${names.length} học sinh`); }
        e.target.value = '';
    });

    // Class list actions
    $('#class-list')?.addEventListener('click', e => {
        const btn = e.target.closest('[data-action]'); if (!btn) return;
        const { action, id } = btn.dataset;
        if (action === 'edit-class') renderClassForm(id);
        else if (action === 'delete-class') {
            showModal(`<h3>Xóa lớp?</h3><p>Không thể hoàn tác.</p><div class="modal-actions"><button class="btn btn-ghost" id="mc">Hủy</button><button class="btn btn-danger" id="md">Xóa</button></div>`);
            $('#mc').onclick = hideModal; $('#md').onclick = () => { DataStore.deleteClass(id); hideModal(); renderClasses(); };
        }
    });

    // Question sets
    $('#btn-add-qset')?.addEventListener('click', () => renderQSetForm(null));
    $('#qset-list')?.addEventListener('click', e => {
        const btn = e.target.closest('[data-action]'); if (!btn) return;
        const { action, id } = btn.dataset;
        if (action === 'edit-qset') renderQSetForm(id);
        else if (action === 'play-qset') openSessionStart(id);
        else if (action === 'dup-qset') { DataStore.duplicateQuestionSet(id); renderQuestionSets(); showToast('Đã nhân đôi bộ câu hỏi'); }
        else if (action === 'delete-qset') {
            showModal(`<h3>Xóa bộ câu hỏi?</h3><p>Không thể hoàn tác.</p><div class="modal-actions"><button class="btn btn-ghost" id="mc">Hủy</button><button class="btn btn-danger" id="md">Xóa</button></div>`);
            $('#mc').onclick = hideModal; $('#md').onclick = () => { DataStore.deleteQuestionSet(id); hideModal(); renderQuestionSets(); };
        }
    });
    $('#btn-save-qset')?.addEventListener('click', saveQSet);
    $('#btn-add-question')?.addEventListener('click', addQuestion);
    $('#btn-ai-import-all')?.addEventListener('click', () => openAIImportDialog(-1));
    $('#btn-import-json')?.addEventListener('click', () => $('#file-import-json')?.click());
    $('#file-import-json')?.addEventListener('change', (e) => {
        const file = e.target.files[0]; if (!file) return;
        const reader = new FileReader();
        reader.onload = (ev) => {
            try {
                const data = JSON.parse(ev.target.result);
                const qs = Array.isArray(data) ? data : data.questions || [];
                const { name, questions } = collectQSetFromDOM();
                qs.forEach(q => {
                    questions.push({ id: uid('q'), question: q.question||'', questionImage: q.questionImage||null,
                        answers: ['A','B','C','D'].map(l=>{const a=q.answers?.find(x=>x.id===l)||{id:l,text:''};return{id:l,text:a.text||'',image:null};}),
                        correctAnswer: q.correctAnswer||'A' });
                });
                renderQuestionsList(questions); showToast(`Đã nhập ${qs.length} câu`);
            } catch { showToast('File JSON không hợp lệ'); }
        };
        reader.readAsText(file); e.target.value = '';
    });
    $('#btn-export-json')?.addEventListener('click', () => {
        const { name, questions } = collectQSetFromDOM();
        const blob = new Blob([JSON.stringify({ name, questions }, null, 2)], { type: 'application/json' });
        const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = (name||'questions')+'.json'; a.click();
    });

    // Question list actions (delegated)
    $('#questions-list')?.addEventListener('click', e => {
        const btn = e.target.closest('[data-action]'); if (!btn) return;
        if (btn.dataset.action === 'del-q') {
            const idx = parseInt(btn.dataset.idx);
            const { name, questions } = collectQSetFromDOM();
            questions.splice(idx, 1); renderQuestionsList(questions);
        } else if (btn.dataset.action === 'do-quick-import') {
            const idx = parseInt(btn.dataset.idx);
            const item = document.querySelector(`.question-item[data-qidx="${idx}"]`);
            if (!item) return;
            const ta = item.querySelector('[data-action="quick-import"]');
            if (!ta?.value.trim()) return;
            const parsed = parseQuickImport(ta.value);
            const qTA = item.querySelector('[data-qfield="question"]'); if (qTA) { qTA.value = parsed.question; updateLivePreview(qTA); }
            ['A','B','C','D'].forEach(letter => {
                const inp = item.querySelector(`[data-qfield="ans-${letter}"]`);
                const ans = parsed.answers.find(a=>a.id===letter);
                if (inp) inp.value = ans?.text||'';
            });
            const radio = item.querySelector(`input[name="correct-${idx}"][value="${parsed.correctAnswer}"]`);
            if (radio) radio.checked = true;
            ta.value = ''; showToast('Đã nhập nhanh câu hỏi');
        }
    });
    $('#questions-list')?.addEventListener('input', e => {
        const ta = e.target.closest('textarea[data-preview]');
        if (ta) updateLivePreview(ta);
    });
    // Upload ảnh câu hỏi / đáp án
    $('#questions-list')?.addEventListener('change', e => {
        const inp = e.target;
        if (inp.type !== 'file' || !inp.files?.[0]) return;
        const file = inp.files[0];
        const action = inp.dataset.action;
        const idx = parseInt(inp.dataset.qidx);
        const item = document.querySelector(`.question-item[data-qidx="${idx}"]`);
        if (!item) return;
        const reader = new FileReader();
        reader.onload = ev => {
            const dataUrl = ev.target.result;
            if (action === 'upload-q-img') {
                // Hiện preview + lưu vào data attribute
                let previewWrap = item.querySelector('.q-img-preview');
                if (!previewWrap) {
                    previewWrap = document.createElement('div');
                    previewWrap.className = 'q-img-preview';
                    item.querySelector('.q-field').appendChild(previewWrap);
                }
                previewWrap.innerHTML = `<img src="${dataUrl}" data-q-img="${dataUrl}" alt=""><button class="q-img-remove" data-action="remove-q-img" data-qidx="${idx}">✕ Xóa ảnh</button>`;
                // Thêm hidden el để collectQSetFromDOM đọc được
                let hiddenImg = item.querySelector('[data-q-img]');
                if (!hiddenImg) {
                    hiddenImg = previewWrap.querySelector('img');
                }
                hiddenImg.dataset.qImg = dataUrl;
            } else if (action === 'upload-ans-img') {
                const letter = inp.dataset.letter;
                const ansItem = item.querySelector(`.q-ans-item-col:has([data-qfield="ans-${letter}"])`);
                let wrap = item.querySelector(`.q-ans-img-wrap[data-letter="${letter}"]`);
                if (!wrap) {
                    const targetRow = item.querySelector(`[data-qfield="ans-${letter}"]`)?.closest('.q-ans-item-col');
                    if (targetRow) {
                        wrap = document.createElement('div');
                        wrap.className = 'q-ans-img-wrap';
                        wrap.dataset.letter = letter;
                        targetRow.appendChild(wrap);
                    }
                }
                if (wrap) wrap.innerHTML = `<img src="${dataUrl}" data-ans-img="${letter}" alt=""><button class="q-img-remove-sm" data-action="remove-ans-img" data-qidx="${idx}" data-letter="${letter}">✕</button>`;
            }
        };
        // Resize trước khi đọc
        resizeImageFile(file, 960).then(url => { reader.onload({ target: { result: url } }); }).catch(() => reader.readAsDataURL(file));
        inp.value = '';
    });
    // Xóa ảnh
    $('#questions-list')?.addEventListener('click', e => {
        const removeBtn = e.target.closest('[data-action="remove-q-img"]');
        if (removeBtn) { removeBtn.closest('.q-img-preview')?.remove(); return; }
        const removeAnsBtn = e.target.closest('[data-action="remove-ans-img"]');
        if (removeAnsBtn) { removeAnsBtn.closest('.q-ans-img-wrap')?.remove(); return; }
        // LaTeX builder
        const latexBtn = e.target.closest('[data-action="latex-q"]');
        if (latexBtn) { openLatexBuilder(parseInt(latexBtn.dataset.qidx)); return; }
        // AI import
        const aiBtn = e.target.closest('[data-action="ai-import"]');
        if (aiBtn) { openAIImportDialog(parseInt(aiBtn.dataset.qidx)); return; }
    });

    // Session start / config
    $$('.mode-card').forEach(card => {
        card.addEventListener('click', () => {
            $$('.mode-card').forEach(c => c.classList.remove('active'));
            card.classList.add('active');
            appState.gameMode = card.dataset.mode;
        });
    });
    $('#btn-time-down')?.addEventListener('click', () => {
        const el = $('#config-time-val'); let v = parseInt(el.textContent)||15; if (v>5) { el.textContent = v-5; }
    });
    $('#btn-time-up')?.addEventListener('click', () => {
        const el = $('#config-time-val'); let v = parseInt(el.textContent)||15; if (v<120) { el.textContent = v+5; }
    });
    // Dashboard events
    $('#btn-add-qset-dash')?.addEventListener('click', () => renderQSetForm(null));
    $('#btn-add-class-dash')?.addEventListener('click', () => renderClassForm(null));

    // Mode cards dashboard
    $$('.mode-card-dash').forEach(card => {
        card.addEventListener('click', () => {
            $$('.mode-card-dash').forEach(c => c.classList.remove('active'));
            card.classList.add('active');
            appState.gameMode = card.dataset.mode;
            updateDashPrintSection();
        });
    });

    $('#btn-open-arena')?.addEventListener('click', openArena);
    $('#btn-print-all-pdf')?.addEventListener('click', async () => {
        const cls = DataStore.getClass(appState.currentClassId);
        if (!cls?.students?.length) { showToast('Chọn lớp trước'); return; }
        showToast(`Đang xuất ${cls.students.length} thẻ...`);
        for (const st of cls.students) { await downloadCardPdf(cls.id, st.id); await new Promise(r => setTimeout(r, 300)); }
        showToast(`✅ Đã xuất ${cls.students.length} thẻ!`, 3000);
    });
    $('#btn-print-browser-dash')?.addEventListener('click', () => window.print());

    // Lobby
    $('#btn-toggle-qr')?.addEventListener('click', () => $('#lobby-qr-area')?.classList.toggle('hidden'));
    $('#btn-copy-lobby-link')?.addEventListener('click', () => {
        const inp = $('#lobby-join-link'); if (!inp) return;
        navigator.clipboard?.writeText(inp.value).then(() => showToast('Đã chép link!')).catch(() => { inp.select(); document.execCommand('copy'); showToast('Đã chép!'); });
    });
    $('#btn-start-game')?.addEventListener('click', () => {
        const mode = appState.session?.gameMode;
        if (mode === 'paper') startPaperGame();
        else if (mode === 'online') {
            navigateFull('game-online');
            renderOnlineGameView();
            startOnlineGame(); // bắt đầu ngay, broadcast QUESTION_CHANGED cho tất cả client
        }
        else if (mode === 'touch') openTouchGame(appState.session);
    });
    $('#btn-end-lobby')?.addEventListener('click', () => confirmEndSession());
    $('#lobby-btn-fullscreen')?.addEventListener('click', toggleFullscreen);
    $('#lobby-btn-bell')?.addEventListener('click', () => playSound('bell'));
    $('#lobby-btn-sound')?.addEventListener('click', () => {
        appState.soundEnabled = !appState.soundEnabled;
        $('#lobby-btn-sound').textContent = appState.soundEnabled ? '🔊' : '🔇';
        showToast(appState.soundEnabled ? 'Bật âm thanh' : 'Tắt âm thanh');
    });
    $('#lobby-btn-exit')?.addEventListener('click', () => confirmExitSession());
    $('#lobby-btn-timer')?.addEventListener('click', () => {
        const cfg = appState.session?.gameSettings;
        showToast(`⏱ Thời gian mỗi câu: ${cfg?.timePerQuestion || 15}s`);
    });
    $('#lobby-btn-qr')?.addEventListener('click', () => {
        $('#lobby-qr-area')?.classList.toggle('hidden');
    });

    // Presenter (paper mode)
    $('#btn-pres-next')?.addEventListener('click', () => {
        const s = appState.session; if (!s) return;
        if (s.status === SESSION_STATUS.QUESTION_RESULT) doNextQuestion();
        else doLockQuestion();
    });
    $('#btn-pres-prev')?.addEventListener('click', () => {
        const s = appState.session; if (!s) return;
        if (s.currentQuestionIndex > 0 && s.status !== SESSION_STATUS.QUESTION_RESULT) {
            s.currentQuestionIndex--; s.status = SESSION_STATUS.QUESTION_ACTIVE; renderPresenterView();
        }
    });
    $('#btn-pres-end')?.addEventListener('click', () => confirmEndSession());
    $('#pres-btn-fullscreen')?.addEventListener('click', toggleFullscreen);
    $('#pres-btn-bell')?.addEventListener('click', () => playSound('bell'));
    $('#pres-btn-sound')?.addEventListener('click', () => { appState.soundEnabled = !appState.soundEnabled; });
    $('#pres-btn-exit')?.addEventListener('click', () => confirmExitSession());
    $('#btn-reconnect-phone')?.addEventListener('click', () => { pushStateToScanner(); showToast('Đang đồng bộ...'); });
    $('#btn-font-up')?.addEventListener('click', () => { appState.presenterFontSize = Math.min(60, (appState.presenterFontSize||32)+4); renderPresenterView(); });
    $('#btn-font-down')?.addEventListener('click', () => { appState.presenterFontSize = Math.max(16, (appState.presenterFontSize||32)-4); renderPresenterView(); });
    $('#btn-toggle-names')?.addEventListener('click', () => {
        appState.showStudentNames = !appState.showStudentNames;
        $('#btn-toggle-names').textContent = appState.showStudentNames ? '👁 Ẩn tên thí sinh' : '👁 Hiện tên';
        renderPresenterView();
    });
    // Presenter QR (reconnect scanner)
    $('#pres-btn-qr')?.addEventListener('click', () => {
        const s = appState.session; if (!s) return;
        const url = RCVConfig.getScannerJoinUrl(s.id);
        showModal(`<h3>QR Scanner</h3><div style="text-align:center;padding:1rem"><img src="https://api.qrserver.com/v1/create-qr-code/?size=180x180&data=${encodeURIComponent(url)}" width="180" height="180" alt="QR"></div><p style="text-align:center;font-size:.85rem;color:#666">${esc(url)}</p><div class="modal-actions"><button class="btn btn-ghost" id="mc2">Đóng</button></div>`);
        $('#mc2').onclick = hideModal;
    });

    // Online game
    $('#go-btn-start')?.addEventListener('click', () => {
        const s = appState.session; if (!s) return;
        if (s.status === SESSION_STATUS.WAITING) startOnlineGame();
        else if (s.status === SESSION_STATUS.QUESTION_RESULT) doNextOnlineQuestion();
        else doLockOnlineQuestion();
    });
    $('#go-btn-end')?.addEventListener('click', () => confirmEndSession());
    $('#go-btn-fullscreen')?.addEventListener('click', toggleFullscreen);
    $('#go-btn-bell')?.addEventListener('click', () => playSound('bell'));
    $('#go-btn-exit')?.addEventListener('click', () => confirmExitSession());
    $('#go-btn-sound')?.addEventListener('click', () => { appState.soundEnabled = !appState.soundEnabled; });
    $('#go-btn-pause')?.addEventListener('click', () => {
        appState.onlinePaused = !appState.onlinePaused;
        $('#go-btn-pause').textContent = appState.onlinePaused ? '▶' : '⏸';
    });
    $('#go-btn-add-time')?.addEventListener('click', () => {
        appState.onlineTimerLeft = Math.min((appState.session?.gameSettings?.timePerQuestion||15) + 10, appState.onlineTimerLeft + 10);
        updateOnlineTimerUI();
    });
    $('#go-btn-qr')?.addEventListener('click', () => {
        const s = appState.session; if (!s) return;
        const url = RCVConfig.getOnlineJoinUrl(s.id);
        showModal(`<h3>QR Phòng máy</h3><div style="text-align:center;padding:1rem"><img src="https://api.qrserver.com/v1/create-qr-code/?size=180x180&data=${encodeURIComponent(url)}" width="180" height="180" alt="QR"></div><p style="text-align:center;font-size:.85rem;color:#666">Mã phòng: <strong>${s.id}</strong></p><div class="modal-actions"><button class="btn btn-ghost" id="mc3">Đóng</button></div>`);
        $('#mc3').onclick = hideModal;
    });
    $('#go-btn-toggle-names')?.addEventListener('click', () => {
        appState.showStudentNames = !appState.showStudentNames;
        renderOnlineGameView();
    });

    // Touch game
    $('#touch-btn-next')?.addEventListener('click', () => {
        const s = appState.session; if (!s) return;

        touchState.currentPlayerIdx++;

        if (touchState.mode === 'queue') {
            if (touchState.currentPlayerIdx < touchState.queue.length) {
                s.status = SESSION_STATUS.QUESTION_ACTIVE;
                startTouchRound(s);
            } else {
                showTouchFinalScore(s);
            }
        }
    });
    $('#touch-btn-end')?.addEventListener('click', () => confirmEndSession());
    $('#touch-btn-fullscreen')?.addEventListener('click', toggleFullscreen);
    $('#touch-btn-exit')?.addEventListener('click', () => confirmExitSession());
    $('#touch-btn-sound')?.addEventListener('click', () => { appState.soundEnabled = !appState.soundEnabled; });

    // Ranking
    $('#btn-analyze-session')?.addEventListener('click', () => renderAnalytics(appState.analyticsSession));
    $('#btn-back-home')?.addEventListener('click', () => { BgMusic.pause(); navigateAdmin('dashboard'); });
    $('#btn-analytics-back')?.addEventListener('click', () => renderRanking(appState.analyticsSession));

    // Nhạc nền Dashboard (tổng thể)
    $('#dash-bg-music')?.addEventListener('change', e => {
        const file = e.target.files[0]; if (!file) return;
        BgMusic.load(file);
        BgMusic.play();
        const toggle = $('#dash-music-toggle'), vol = $('#dash-music-vol');
        toggle?.classList.remove('hidden'); vol?.classList.remove('hidden');
        toggle.textContent = '⏸';
        showToast('🎵 Nhạc nền: ' + file.name); e.target.value = '';
    });
    $('#dash-music-toggle')?.addEventListener('click', () => {
        const playing = BgMusic.toggle();
        const toggle = $('#dash-music-toggle');
        if (toggle) toggle.textContent = playing ? '⏸' : '▶';
    });
    $('#dash-music-vol')?.addEventListener('input', e => BgMusic.setVol(parseFloat(e.target.value)));

    // Nhạc nền ranking
    $('#file-bg-music')?.addEventListener('change', e => {
        const file = e.target.files[0]; if (!file) return;
        BgMusic.load(file);
        BgMusic.play();
        updateRankingMusicBtn();
        showToast('🎵 Đã tải nhạc: ' + file.name);
        e.target.value = '';
    });
    $('#btn-ranking-music')?.addEventListener('click', () => {
        BgMusic.toggle();
        updateRankingMusicBtn();
    });
    $('#music-volume')?.addEventListener('input', e => {
        BgMusic.setVol(parseFloat(e.target.value));
    });

    // History
    $('#history-list')?.addEventListener('click', e => {
        const btn = e.target.closest('[data-action]'); if (!btn) return;
        if (btn.dataset.action === 'view-history') {
            const h = DataStore.getHistory().find(x => x.id === btn.dataset.id);
            if (h) { appState.analyticsSession = h; renderRanking(h); }
        }
    });

    // Modal overlay close
    $('#modal-overlay')?.addEventListener('click', e => { if (e.target === $('#modal-overlay')) hideModal(); });

    // Print cards
    $('#btn-print-browser')?.addEventListener('click', () => window.print());
    $('#btn-print-pdf')?.addEventListener('click', async () => {
        const cls = DataStore.getClass(appState.printClassId);
        if (!cls?.students?.length) { showToast('Không có học sinh để xuất'); return; }
        showToast('Đang xuất PDF... vui lòng chờ');
        for (const st of cls.students) {
            await downloadCardPdf(cls.id, st.id);
            await new Promise(r => setTimeout(r, 300));
        }
    });

    // Standalone print cards
    $('#cards-preview-standalone')?.addEventListener('click', e => {
        const btn = e.target.closest('[data-action="print-card-pdf"]');
        if (btn) downloadCardPdf(btn.dataset.classId, btn.dataset.studentId);
    });
    $('#print-class-select')?.addEventListener('change', e => {
        appState.printClassId = e.target.value;
        renderPrintCardsStandalone(e.target.value);
    });
    // In TẤT CẢ thẻ một lần
    $('#btn-print-all-class')?.addEventListener('click', async () => {
        const cls = DataStore.getClass(appState.printClassId);
        if (!cls?.students?.length) { showToast('Không có học sinh để xuất'); return; }
        showToast(`Đang xuất ${cls.students.length} thẻ PDF... vui lòng chờ`);
        for (const st of cls.students) {
            await downloadCardPdf(cls.id, st.id);
            await new Promise(r => setTimeout(r, 250));
        }
        showToast(`✅ Đã xuất ${cls.students.length} thẻ PDF!`, 3000);
    });

    // Delegate print-card-pdf trên dashboard
    $('#cards-preview')?.addEventListener('click', e => {
        const btn = e.target.closest('[data-action="print-card-pdf"]');
        if (btn) downloadCardPdf(btn.dataset.classId, btn.dataset.studentId);
    });
}

function confirmEndSession() {
    const s = appState.session;
    const msg = s ? `${s.students.length} học sinh · ${s.questions.length} câu hỏi` : 'Kết thúc phiên?';
    showModal(`<h3>🛑 Kết thúc phiên?</h3><p>${msg}</p><div class="modal-actions"><button class="btn btn-ghost" id="me-cancel">Hủy</button><button class="btn btn-danger" id="me-ok">Kết thúc & xem kết quả</button></div>`);
    $('#me-cancel').onclick = hideModal;
    $('#me-ok').onclick = () => { hideModal(); stopOnlineTimer(); clearInterval(appState.touchTimerInterval); endSession(); };
}

function confirmExitSession() {
    showModal(`<h3>⚠ Rời phiên?</h3><p>Dữ liệu chưa lưu sẽ mất.</p><div class="modal-actions"><button class="btn btn-ghost" id="ex-cancel">Ở lại</button><button class="btn btn-danger" id="ex-ok">Rời đi</button></div>`);
    $('#ex-cancel').onclick = hideModal;
    $('#ex-ok').onclick = () => {
        hideModal(); stopOnlineTimer(); clearInterval(appState.touchTimerInterval);
        SyncEngine.destroy(); appState.session = null; appState.role = null;
        navigateAdmin('dashboard');
    };
}

/* ===== BOOTSTRAP ===== */
document.addEventListener('DOMContentLoaded', async () => {
    try { await IDBStore.init(); } catch (err) { console.error('IndexedDB init failed:', err); showToast('Không mở được bộ nhớ — thử tải lại trang'); }
    SyncEngine.init();
    bindEvents();
    seedDemoData();
    const settings = getSettings();
    appState.soundEnabled = settings.soundEnabled !== false;
    navigateFull('splash');
});
