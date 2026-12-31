/* =========================================================
   KOTOBA MASTER — LIGHTWEIGHT PWA APPLICATION LOGIC
   Preserves all original features + Lazy Book Loading +
   Sub-part Chunking (15-20 words) + 100% Quiz Coverage +
   Minimalist Bottom Navigation Bar + Offline PWA
   ========================================================= */

const POS_LABELS = {
  KB: 'Kata Benda',
  'KB/S': 'Kata Benda / Suru',
  KK1: 'Kata Kerja',
  KK2: 'Kata Kerja',
  KK3: 'Kata Kerja',
  KSi: 'Kata Sifat-i',
  KSna: 'Kata Sifat-na',
  Ket: 'Kata Keterangan',
  Ung: 'Ungkapan',
  Konj: 'Konjungsi',
  Bil: 'Bilangan / Satuan'
};

const VERB_GROUP_LABELS = {
  KK1: 'Golongan 1 (Godan)',
  KK2: 'Golongan 2 (Ichidan)',
  KK3: 'Golongan 3 (Irregular)'
};

const PR_MAX_MISTAKES = 2;
const PR_TIER_LABELS = {
  1: 'Hampir Menguasai',
  2: 'Sedikit Lagi Menguasai',
  3: 'Menguasai'
};
const PR_TIER_SHORT = {
  1: 'Hampir',
  2: 'Sedikit Lagi',
  3: 'Menguasai'
};

const EX_PASS_SCORE = 80;
const STORAGE_KEY = 'kotoba_master_progress_v2';
const LEGACY_KEY = 'kotoba_master_progress_v1';

// App State
let manifestData = null;
const bookCache = {}; // { shokyuu1: { ... } }
let activeBookId = 'shokyuu1';
let activeChapterBab = 1;
let activePartNum = 1;
let openChapterKey = 'shokyuu1-1'; // Accordion open chapter on Beranda

let currentView = 'home';
let soundEnabled = true;
let showFurigana = true;

// Flashcard State
let fcWords = [];
let fcIndex = 0;
let isCardFlipped = false;

// Practice State (3-Part Super Repetitive + Duolingo Combo)
let prSession = 1;
let prPart = 1;
let prQueue = [];
let prTotalUnique = 0;
let prAnsweredCount = 0;
let prCorrectCount = 0;
let prMistakes = 0;
let prCombo = 0;
let prMissedWords = [];
let prCurrentItem = null;
let prAnswered = false;
let prStageWords = [];
let prPartId = '';

// SRS State (Spaced Repetition System)
const DAY_MS = 24 * 60 * 60 * 1000;
const SRS_GOOD_DAYS = [1, 3, 7, 14, 30];
const SRS_EASY_DAYS = [4, 7, 14, 28, 45];
let srsMode = 'due';
let srsQueue = [];
let srsTotalInSession = 0;
let srsReviewedCount = 0;
let srsCurrentItem = null;
let srsFlipped = false;

// Exam State
let exQuestions = [];
let exCurrentIndex = 0;
let exAnswers = [];
let exTimerInterval = null;
let exTimeLeft = 120;
let exTotalTime = 120;
let exStageWords = [];
let exPartId = '';

// PWA Install Prompt
let deferredInstallPrompt = null;

// Progress Data
let progressData = loadProgress();
let studyTimerInterval = null;

/* =========================================================
   1. STORAGE & MIGRATION
   ========================================================= */
function getTodayKey() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

function defaultProgress() {
  return {
    userName: '',
    practiceS1: {},
    practiceS2: {},
    practiceParts: {},
    examPassed: {},
    srs: {},
    srsSyncedParts: {},
    xp: 0,
    streak: 1,
    lastStudyDate: getTodayKey(),
    todayDate: getTodayKey(),
    todaySeconds: 0,
    lastSelection: { bookId: 'shokyuu1', bab: 1, partNum: 1 }
  };
}

function loadProgress() {
  const defaults = defaultProgress();
  try {
    const raw = localStorage.getItem(STORAGE_KEY) || localStorage.getItem(LEGACY_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        ...defaults,
        ...parsed,
        userName: typeof parsed.userName === 'string' ? parsed.userName.trim() : '',
        practiceS1: parsed.practiceS1 || {},
        practiceS2: parsed.practiceS2 || {},
        practiceParts: parsed.practiceParts || {},
        examPassed: parsed.examPassed || {},
        srs: parsed.srs || {},
        srsSyncedParts: parsed.srsSyncedParts || {},
        lastSelection: parsed.lastSelection || defaults.lastSelection
      };
    }
  } catch (e) {}
  return defaults;
}

function getSessionPartsState(partId, sessionNum) {
  const key = `${partId}-s${sessionNum}`;
  const stored = progressData.practiceParts && progressData.practiceParts[key];
  if (stored) {
    return {
      p1: stored.p1 || null,
      p2: stored.p2 || null,
      p3: stored.p3 || null
    };
  }
  // Backward-compatible: preserve completed sessions from before the 3-part update
  const legacyDone = sessionNum === 1
    ? !!progressData.practiceS1[partId]
    : !!progressData.practiceS2[partId];
  if (legacyDone) {
    return { p1: 'pass', p2: 'pass', p3: 'pass' };
  }
  return { p1: null, p2: null, p3: null };
}

function getAutoStartPracticePart(partId, sessionNum) {
  const st = getSessionPartsState(partId, sessionNum);
  if (st.p1 !== 'pass') return 1;
  if (st.p2 !== 'pass') return 2;
  if (st.p3 !== 'pass') return 3;
  return 1;
}

function saveProgress() {
  try {
    progressData.lastSelection = {
      bookId: activeBookId,
      bab: activeChapterBab,
      partNum: activePartNum
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(progressData));
  } catch (e) {}
}

/* =========================================================
   2. DATA LOADING (LAZY PER BOOK — ULTRA LIGHTWEIGHT)
   ========================================================= */
function expandWord(t) {
  const kanji = t[0];
  const reading = t[1];
  const romaji = t[2];
  const meaning = t[3];
  const posCode = t[4] || 'KB';
  const pos = POS_LABELS[posCode] || posCode || 'Kata Benda';
  const verbGroup = VERB_GROUP_LABELS[posCode] || '';
  const rubyRaw = t[5] || '';
  const exJpRaw = t[6] || '';
  const exId = t[7] || '';
  return {
    kanji,
    reading,
    romaji,
    meaning,
    posCode,
    pos,
    verbGroup,
    rubyHtml: rubyRaw ? renderRuby(rubyRaw) : escapeHtml(kanji),
    exJpHtml: renderRuby(exJpRaw),
    exId,
    isKanaOnly: kanji === reading
  };
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// Convert compact "毎[まい]日[にち]" -> "<ruby>毎<rt>まい</rt></ruby><ruby>日<rt>にち</rt></ruby>"
function renderRuby(text) {
  if (!text) return '';
  const safe = escapeHtml(text);
  return safe.replace(/([\u4E00-\u9FFF\u3400-\u4DBF々ヶ]+)\[([^\]]+)\]/g, '<ruby>$1<rt>$2</rt></ruby>');
}

async function loadManifest() {
  const res = await fetch('./data/index.json');
  if (!res.ok) throw new Error('Gagal memuat index kotoba.');
  manifestData = await res.json();

  // Restore last selection if valid
  const sel = progressData.lastSelection;
  if (sel && getBookMeta(sel.bookId)) {
    activeBookId = sel.bookId;
    const chMeta = getChapterMeta(sel.bookId, sel.bab);
    if (chMeta) {
      activeChapterBab = chMeta.bab;
      activePartNum = Math.min(sel.partNum || 1, chMeta.parts.length);
      openChapterKey = `${activeBookId}-${activeChapterBab}`;
    } else {
      const firstCh = getBookMeta(activeBookId).chapters[0];
      activeChapterBab = firstCh.bab;
      activePartNum = 1;
      openChapterKey = `${activeBookId}-${activeChapterBab}`;
    }
  }
}

async function ensureBookLoaded(bookId) {
  if (bookCache[bookId]) return bookCache[bookId];
  const res = await fetch(`./data/${bookId}.json`);
  if (!res.ok) throw new Error(`Gagal memuat buku ${bookId}`);
  const data = await res.json();
  bookCache[bookId] = data;
  return data;
}

function getBookMeta(bookId) {
  return manifestData && manifestData.books.find(b => b.id === bookId);
}

function getChapterMeta(bookId, bab) {
  const b = getBookMeta(bookId);
  return b && b.chapters.find(c => c.bab === Number(bab));
}

async function getActivePartData() {
  const book = await ensureBookLoaded(activeBookId);
  const chapter = book.chapters.find(c => c.bab === Number(activeChapterBab)) || book.chapters[0];
  const part = chapter.parts.find(p => p.num === Number(activePartNum)) || chapter.parts[0];
  activeChapterBab = chapter.bab;
  activePartNum = part.num;
  return {
    book,
    chapter,
    part,
    words: part.words.map(expandWord),
    chapterWords: chapter.parts.flatMap(p => p.words).map(expandWord)
  };
}

/* =========================================================
   3. DAILY TRACKING, GREETING & GAMIFICATION
   ========================================================= */
function initDailyTracking() {
  const today = getTodayKey();
  if (progressData.todayDate !== today) {
    const prev = new Date(progressData.lastStudyDate || today);
    const curr = new Date(today);
    const diffDays = Math.round((curr - prev) / (1000 * 60 * 60 * 24));
    if (diffDays === 1) {
      progressData.streak = (progressData.streak || 0) + 1;
    } else if (diffDays > 1) {
      progressData.streak = 1;
    }
    progressData.todayDate = today;
    progressData.lastStudyDate = today;
    progressData.todaySeconds = 0;
    saveProgress();
  }

  updateGreetingAndGamificationUI();

  clearInterval(studyTimerInterval);
  studyTimerInterval = setInterval(() => {
    if (!document.hidden) {
      progressData.todaySeconds = (progressData.todaySeconds || 0) + 1;
      updateStudyTimeUI();
      if (progressData.todaySeconds % 5 === 0) saveProgress();
    }
  }, 1000);

  window.addEventListener('beforeunload', saveProgress);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) saveProgress();
  });
}

function formatStudyDuration(totalSec) {
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  if (hrs > 0) return `${hrs}j ${mins}m`;
  return `${mins}m ${String(secs).padStart(2, '0')}d`;
}

function updateStudyTimeUI() {
  const formatted = formatStudyDuration(progressData.todaySeconds || 0);
  const navEl = document.getElementById('nav-study-time');
  if (navEl) navEl.textContent = formatted;
}

function getRankName(level) {
  if (level <= 2) return 'Minarai (Pemula)';
  if (level <= 4) return 'Gakusei (Pelajar)';
  if (level <= 6) return 'Chuukyuu (Menengah)';
  if (level <= 9) return 'Senpai (Mahir)';
  return 'Sensei (Master)';
}

function addXP(amount) {
  const prevLevel = Math.floor((progressData.xp || 0) / 100) + 1;
  progressData.xp = (progressData.xp || 0) + amount;
  const newLevel = Math.floor(progressData.xp / 100) + 1;
  saveProgress();
  updateGreetingAndGamificationUI();

  if (newLevel > prevLevel) {
    playTone('fanfare');
    showToast(`🎉 Level Up! Sekarang Lv. ${newLevel} (${getRankName(newLevel)})`);
  }
}

function formatSanName(rawName) {
  const clean = String(rawName || '').trim().replace(/[-\s]?san$/i, '').trim();
  return clean ? `${clean}-san` : '';
}

function openNameModal(allowCancel) {
  const modal = document.getElementById('name-modal');
  const input = document.getElementById('user-name-input');
  const cancelBtn = document.getElementById('name-cancel-btn');
  const titleEl = document.getElementById('name-modal-title');
  if (!modal || !input) return;

  titleEl.textContent = allowCancel ? 'Ubah Nama Panggilan' : 'Siapa namamu?';
  input.value = progressData.userName || '';
  cancelBtn.classList.toggle('hidden', !allowCancel);
  modal.classList.remove('hidden');
  setTimeout(() => input.focus(), 60);
}

function closeNameModal() {
  const modal = document.getElementById('name-modal');
  if (modal) modal.classList.add('hidden');
}

function submitUserName(event) {
  event.preventDefault();
  const input = document.getElementById('user-name-input');
  const val = (input.value || '').trim();
  if (!val) return;
  progressData.userName = val;
  saveProgress();
  closeNameModal();
  updateGreetingAndGamificationUI();
  showToast(`Yoroshiku ne, ${formatSanName(val)}!`);
}

function updateGreetingAndGamificationUI() {
  const isOnline = navigator.onLine;
  const hour = new Date().getHours();
  const sanName = formatSanName(progressData.userName);
  const nameSegment = sanName ? `, ${sanName}` : '';

  let jpGreet = 'おはようございます！ • Ohayou';
  let idGreet = `Selamat pagi${nameSegment}! Ganbatte!`;
  let motivation = 'Otak lagi segar-segarnya — Kyou mo issho ni ganbarimashou!';

  if (isOnline) {
    if (hour >= 4 && hour < 11) {
      jpGreet = 'おはようございます！ • Ohayou';
      idGreet = `Selamat pagi${nameSegment}! Ganbatte!`;
      motivation = 'Otak lagi segar-segarnya — Kyou mo issho ni ganbarimashou!';
    } else if (hour >= 11 && hour < 15) {
      jpGreet = 'こんにちは！ • Konnichiwa';
      idGreet = `Selamat siang${nameSegment}! Faito!`;
      motivation = 'Sedikit demi sedikit target N2 pasti tembus — Kotsukotsu ganbarou!';
    } else if (hour >= 15 && hour < 18) {
      jpGreet = 'こんにちは！ • Otsukaresama';
      idGreet = `Selamat sore${nameSegment}! Otsukaresama!`;
      motivation = 'Waktunya review biar makin nempel — Mou sukoshi, ganbatte!';
    } else {
      jpGreet = 'こんばんは！ • Konbanwa';
      idGreet = `Selamat malam${nameSegment}! Ganbatte ne!`;
      motivation = 'Review sebelum tidur bikin hafalan awet — Kyou mo yoku ganbarimashita!';
    }
  }

  const xp = progressData.xp || 0;
  const level = Math.floor(xp / 100) + 1;
  const xpInLevel = xp % 100;

  document.getElementById('hero-greeting-jp').textContent = jpGreet;
  document.getElementById('hero-greeting-id').textContent = idGreet;
  document.getElementById('hero-motivation').textContent = motivation;
  document.getElementById('stat-streak').textContent = progressData.streak || 1;
  document.getElementById('gamify-level-badge').textContent = `Lv. ${level}`;
  document.getElementById('gamify-rank').textContent = getRankName(level);
  document.getElementById('gamify-xp-text').textContent = `${xpInLevel} / 100 XP`;
  document.getElementById('gamify-xp-bar').style.width = `${xpInLevel}%`;
  updateStudyTimeUI();
}

/* =========================================================
   4. AUDIO (WEB AUDIO API & JAPANESE TTS) + THEME
   ========================================================= */
const AudioCtx = window.AudioContext || window.webkitAudioContext;
let audioCtx = null;

function playTone(type) {
  if (!soundEnabled) return;
  try {
    if (!audioCtx) audioCtx = new AudioCtx();
    if (audioCtx.state === 'suspended') audioCtx.resume();
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    const now = audioCtx.currentTime;

    if (type === 'correct') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(587.33, now);
      osc.frequency.exponentialRampToValueAtTime(880, now + 0.12);
      gain.gain.setValueAtTime(0.14, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
      osc.start(now);
      osc.stop(now + 0.24);
    } else if (type === 'wrong') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(220, now);
      osc.frequency.exponentialRampToValueAtTime(150, now + 0.18);
      gain.gain.setValueAtTime(0.16, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
      osc.start(now);
      osc.stop(now + 0.24);
    } else if (type === 'fanfare') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(523.25, now);
      osc.frequency.setValueAtTime(659.25, now + 0.1);
      osc.frequency.setValueAtTime(783.99, now + 0.2);
      osc.frequency.setValueAtTime(1046.5, now + 0.3);
      gain.gain.setValueAtTime(0.14, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.55);
      osc.start(now);
      osc.stop(now + 0.55);
    }
  } catch (e) {}
}

function speakJapanese(text) {
  if (!('speechSynthesis' in window)) {
    showToast('Browser tidak mendukung suara pelafalan.');
    return;
  }
  window.speechSynthesis.cancel();
  const utter = new SpeechSynthesisUtterance(text);
  utter.lang = 'ja-JP';
  utter.rate = 0.92;
  window.speechSynthesis.speak(utter);
}

function speakCurrentWord() {
  if (!fcWords.length) return;
  speakJapanese(fcWords[fcIndex].reading);
}

const SVG_ICONS = {
  sun: '<svg class="ui-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg>',
  moon: '<svg class="ui-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>',
  soundOn: '<svg class="ui-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M19 5a9 9 0 0 1 0 14"/></svg>',
  soundOff: '<svg class="ui-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><line x1="23" y1="9" x2="17" y2="15"/><line x1="17" y1="9" x2="23" y2="15"/></svg>'
};

function renderSoundIcon() {
  const el = document.getElementById('soundIcon');
  if (el) el.innerHTML = soundEnabled ? SVG_ICONS.soundOn : SVG_ICONS.soundOff;
}

function toggleSound() {
  soundEnabled = !soundEnabled;
  renderSoundIcon();
  showToast(soundEnabled ? 'Efek suara aktif' : 'Efek suara dimatikan');
}

function applyTheme(isDark) {
  document.documentElement.classList.toggle('dark', isDark);
  const icon = document.getElementById('themeIcon');
  if (icon) icon.innerHTML = isDark ? SVG_ICONS.sun : SVG_ICONS.moon;
  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) metaTheme.setAttribute('content', isDark ? '#000000' : '#ffffff');
}

function initTheme() {
  const isDark = document.documentElement.classList.contains('dark');
  applyTheme(isDark);
  renderSoundIcon();
}

function toggleTheme() {
  const isNowDark = !document.documentElement.classList.contains('dark');
  applyTheme(isNowDark);
  try {
    localStorage.setItem('kotoba_master_theme', isNowDark ? 'dark' : 'light');
  } catch (e) {}
  showToast(isNowDark ? 'Mode Gelap aktif' : 'Mode Terang aktif');
}

/* =========================================================
   5. NAVIGATION BAR & UI HELPERS
   ========================================================= */
function isExamRunning() {
  return currentView === 'exam' && !document.getElementById('exam-active').classList.contains('hidden');
}

function navigateNav(targetView) {
  if (targetView === currentView && targetView !== 'home') return;
  const proceed = () => {
    if (targetView === 'home') {
      renderDashboard();
      switchView('home');
    } else if (targetView === 'flashcard') {
      openFlashcards(activeBookId, activeChapterBab, activePartNum);
    } else if (targetView === 'practice') {
      startPractice(activeBookId, activeChapterBab, activePartNum, 1);
    } else if (targetView === 'srs') {
      openSrsView('due');
    } else if (targetView === 'exam') {
      startExam(activeBookId, activeChapterBab, activePartNum);
    }
  };

  if (isExamRunning()) {
    openModal(
      'Keluar dari Ujian?',
      'Waktu sedang berjalan. Jika kamu pindah halaman sekarang, progres ujian ini tidak disimpan.',
      proceed
    );
  } else {
    proceed();
  }
}

function switchView(viewName) {
  clearInterval(exTimerInterval);
  currentView = viewName;
  ['home', 'flashcard', 'practice', 'srs', 'exam'].forEach(v => {
    document.getElementById(`view-${v}`).classList.toggle('hidden', v !== viewName);
  });
  document.querySelectorAll('.nav-item').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.nav === viewName);
  });
  // Keep sticky support pill strictly on Beranda so study views stay 100% distraction-free
  const supportPill = document.getElementById('support-sticky-pill');
  if (supportPill) supportPill.classList.toggle('hidden', viewName !== 'home');
  window.scrollTo({ top: 0, behavior: 'auto' });
}

/* ===== Duolingo × Apple Tactile Micro-Interactions ===== */
function triggerHaptic(pattern) {
  try {
    if (navigator.vibrate) navigator.vibrate(pattern);
  } catch (e) {}
}

function spawnFloatingXP(anchorEl, text) {
  if (!anchorEl) return;
  const rect = anchorEl.getBoundingClientRect();
  const el = document.createElement('div');
  el.className = 'xp-float';
  el.textContent = text;
  el.style.left = `${rect.left + rect.width / 2}px`;
  el.style.top = `${Math.max(54, rect.top - 6)}px`;
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 680);
}

function spawnCelebrateBurst(anchorEl) {
  const rect = anchorEl
    ? anchorEl.getBoundingClientRect()
    : { left: window.innerWidth / 2, top: window.innerHeight / 3, width: 0, height: 0 };
  const cx = rect.left + rect.width / 2;
  const cy = rect.top + rect.height / 2;
  const colors = ['#0066cc', '#2997ff', '#30d158', '#ff9f0a'];
  for (let i = 0; i < 8; i++) {
    const dot = document.createElement('div');
    dot.className = 'burst-dot';
    const angle = (Math.PI * 2 * i) / 8 + (Math.random() * 0.25 - 0.12);
    const dist = 42 + Math.random() * 24;
    dot.style.left = `${cx}px`;
    dot.style.top = `${cy}px`;
    dot.style.background = colors[i % colors.length];
    dot.style.setProperty('--bx', `${Math.round(Math.cos(angle) * dist)}px`);
    dot.style.setProperty('--by', `${Math.round(Math.sin(angle) * dist)}px`);
    document.body.appendChild(dot);
    setTimeout(() => dot.remove(), 660);
  }
}

function showToast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.classList.remove('hidden');
  clearTimeout(t._timeout);
  t._timeout = setTimeout(() => t.classList.add('hidden'), 2300);
}

function openModal(title, message, onConfirm) {
  document.getElementById('modal-title').textContent = title;
  document.getElementById('modal-message').textContent = message;
  const btn = document.getElementById('modal-confirm-btn');
  btn.onclick = () => {
    closeModal();
    onConfirm();
  };
  document.getElementById('custom-modal').classList.remove('hidden');
}

function closeModal() {
  document.getElementById('custom-modal').classList.add('hidden');
}

function openResetModal() {
  openModal(
    'Reset Semua Progres?',
    'Status latihan, nilai ujian, XP, dan streak akan dihapus permanen.',
    () => {
      const savedName = progressData.userName || '';
      progressData = defaultProgress();
      progressData.userName = savedName;
      saveProgress();
      updateGreetingAndGamificationUI();
      renderDashboard();
      showToast('Progres berhasil direset.');
    }
  );
}

function shuffleArray(arr) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

/* =========================================================
   6. CONTEXT SELECTORS (BOOK / BAB / BAGIAN)
   ========================================================= */
function populateSelectors(prefix, onSelectionChange) {
  const bookSel = document.getElementById(`${prefix}-book-select`);
  const chSel = document.getElementById(`${prefix}-chapter-select`);
  const pillsWrap = document.getElementById(`${prefix}-part-pills`);

  bookSel.innerHTML = manifestData.books
    .map(b => `<option value="${b.id}" ${b.id === activeBookId ? 'selected' : ''}>${b.shortLabel} • ${b.shortName}</option>`)
    .join('');

  const bookMeta = getBookMeta(activeBookId);
  chSel.innerHTML = bookMeta.chapters
    .map(c => `<option value="${c.bab}" ${c.bab === Number(activeChapterBab) ? 'selected' : ''}>Bab ${c.bab} — ${escapeHtml(c.title)}</option>`)
    .join('');

  const chMeta = getChapterMeta(activeBookId, activeChapterBab) || bookMeta.chapters[0];
  pillsWrap.innerHTML = chMeta.parts
    .map(p => {
      const isAct = p.num === Number(activePartNum);
      const passed = (progressData.examPassed[p.id] || 0) >= EX_PASS_SCORE;
      return `<button class="part-pill ${isAct ? 'active' : ''}" data-part="${p.num}">Bagian ${p.num} (${p.count})${passed ? ' ✓' : ''}</button>`;
    })
    .join('');

  bookSel.onchange = () => {
    const newBook = getBookMeta(bookSel.value);
    activeBookId = newBook.id;
    activeChapterBab = newBook.chapters[0].bab;
    activePartNum = 1;
    openChapterKey = `${activeBookId}-${activeChapterBab}`;
    saveProgress();
    onSelectionChange();
  };

  chSel.onchange = () => {
    activeChapterBab = Number(chSel.value);
    activePartNum = 1;
    openChapterKey = `${activeBookId}-${activeChapterBab}`;
    saveProgress();
    onSelectionChange();
  };

  pillsWrap.querySelectorAll('.part-pill').forEach(btn => {
    btn.onclick = () => {
      activePartNum = Number(btn.dataset.part);
      saveProgress();
      onSelectionChange();
    };
  });
}

/* =========================================================
   7. BERANDA / DASHBOARD
   ========================================================= */
function selectBookTab(bookId) {
  activeBookId = bookId;
  const b = getBookMeta(bookId);
  if (b && !b.chapters.some(c => `${bookId}-${c.bab}` === openChapterKey)) {
    openChapterKey = `${bookId}-${b.chapters[0].bab}`;
  }
  renderDashboard();
  // Warm cache in background for instant open
  ensureBookLoaded(bookId).catch(() => {});
}

function toggleChapterAccordion(key) {
  openChapterKey = openChapterKey === key ? null : key;
  renderChaptersList();
}

function renderDashboard() {
  if (!manifestData) return;
  updateGreetingAndGamificationUI();

  // Overall stats across all 4 books
  let masteredParts = 0;
  let passedParts = 0;
  manifestData.books.forEach(b => {
    b.chapters.forEach(c => {
      c.parts.forEach(p => {
        if (progressData.practiceS1[p.id] && progressData.practiceS2[p.id]) masteredParts++;
        if ((progressData.examPassed[p.id] || 0) >= EX_PASS_SCORE) passedParts++;
      });
    });
  });

  document.getElementById('stat-total-words').textContent = manifestData.totalWords.toLocaleString('id-ID');
  document.getElementById('stat-mastered-parts').textContent = `${masteredParts}/${manifestData.totalParts}`;
  document.getElementById('stat-exams-passed').textContent = `${passedParts}/${manifestData.totalParts}`;

  // Level Tabs inside Hero (N5 · N4 · N3 · N2 only — clean & minimal)
  const tabsEl = document.getElementById('book-tabs');
  tabsEl.innerHTML = manifestData.books
    .map(b => `
      <button class="hero-level-btn ${b.id === activeBookId ? 'active' : ''}" role="tab" aria-selected="${b.id === activeBookId}" onclick="selectBookTab('${b.id}')">
        ${b.shortLabel}
      </button>
    `)
    .join('');

  const bookMeta = getBookMeta(activeBookId);
  document.getElementById('active-book-title').textContent = `Level ${bookMeta.level} · ${bookMeta.babRange}`;
  document.getElementById('active-book-meta').textContent = `${bookMeta.wordCount.toLocaleString('id-ID')} kotoba · ${bookMeta.partCount} bagian`;

  updateSrsBadgesUI();
  renderChaptersList();
}

function renderChaptersList() {
  const bookMeta = getBookMeta(activeBookId);
  const container = document.getElementById('chapters-container');
  const html = bookMeta.chapters.map(ch => {
    const chKey = `${bookMeta.id}-${ch.bab}`;
    const isOpen = openChapterKey === chKey;
    const passedCount = ch.parts.filter(p => (progressData.examPassed[p.id] || 0) >= EX_PASS_SCORE).length;
    const allPassed = passedCount === ch.parts.length;

    const partsHtml = isOpen
      ? `<div class="parts-wrap">
          ${ch.parts.map(p => {
            const st1 = getSessionPartsState(p.id, 1);
            const st2 = getSessionPartsState(p.id, 2);
            const p1Passed = [st1.p1, st1.p2, st1.p3].filter(v => v === 'pass').length;
            const p2Passed = [st2.p1, st2.p2, st2.p3].filter(v => v === 'pass').length;
            const p1Fail = [st1.p1, st1.p2, st1.p3].includes('fail');
            const p2Fail = [st2.p1, st2.p2, st2.p3].includes('fail');
            const s1Done = !!progressData.practiceS1[p.id] || p1Passed === 3;
            const s2Done = !!progressData.practiceS2[p.id] || p2Passed === 3;
            const best = progressData.examPassed[p.id] || 0;
            const passed = best >= EX_PASS_SCORE;
            const s1Class = s1Done ? 'done' : p1Fail ? 'fail' : p1Passed > 0 ? 'done' : '';
            const s2Class = s2Done ? 'done' : p2Fail ? 'fail' : p2Passed > 0 ? 'done' : '';
            const s1Text = s1Done ? '✓ Baca (3/3)' : p1Fail ? `✕ Baca Remedial` : p1Passed > 0 ? `Baca ${p1Passed}/3` : '○ Baca';
            const s2Text = s2Done ? '✓ Arti (3/3)' : p2Fail ? `✕ Arti Remedial` : p2Passed > 0 ? `Arti ${p2Passed}/3` : '○ Arti';
            return `
              <div class="part-row">
                <div class="part-top">
                  <div>
                    <span class="part-name">Bagian ${p.num}</span>
                    <span class="part-count">• ${p.count} kotoba</span>
                  </div>
                  <div class="part-statuses">
                    <span class="status-chip ${s1Class}">${s1Text}</span>
                    <span class="status-chip ${s2Class}">${s2Text}</span>
                    ${passed ? `<span class="status-chip pass">合格 ${best}%</span>` : ''}
                  </div>
                </div>
                <div class="part-actions">
                  <button class="btn-mode materi" onclick="openFlashcards('${bookMeta.id}', ${ch.bab}, ${p.num})">Materi</button>
                  <button class="btn-mode latihan" onclick="startPractice('${bookMeta.id}', ${ch.bab}, ${p.num}, 1)">Latihan</button>
                  <button class="btn-mode ujian" onclick="startExam('${bookMeta.id}', ${ch.bab}, ${p.num})">Ujian</button>
                </div>
              </div>
            `;
          }).join('')}
        </div>`
      : '';

    return `
      <div class="chapter-card ${isOpen ? 'open' : ''} ${allPassed ? 'done' : ''}">
        <button class="chapter-header" onclick="toggleChapterAccordion('${chKey}')" aria-expanded="${isOpen}">
          <div class="chapter-left">
            <div class="chapter-num">${allPassed ? '✓' : ch.bab}</div>
            <div class="chapter-info">
              <div class="chapter-title">Bab ${ch.bab} • ${escapeHtml(ch.title)}</div>
              <div class="chapter-sub">${ch.wordCount} kotoba • ${ch.parts.length} bagian</div>
            </div>
          </div>
          <div class="chapter-right">
            <span class="pill-mini ${allPassed ? 'success' : passedCount > 0 ? 'accent' : ''}">${passedCount}/${ch.parts.length} Lulus</span>
            <svg class="chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg>
          </div>
        </button>
        ${partsHtml}
      </div>
    `;
  }).join('');

  container.innerHTML = html;
}

/* =========================================================
   8. MODE 1: FLASHCARD MATERI
   ========================================================= */
async function openFlashcards(bookId, bab, partNum) {
  activeBookId = bookId;
  activeChapterBab = Number(bab);
  activePartNum = Number(partNum);
  openChapterKey = `${activeBookId}-${activeChapterBab}`;
  saveProgress();

  switchView('flashcard');

  const data = await getActivePartData();
  fcWords = data.words;
  fcIndex = 0;
  isCardFlipped = false;

  document.getElementById('fc-stage-title').textContent = `Bab ${data.chapter.bab} ${data.chapter.title} • Bag. ${data.part.num}`;
  renderFlashcard();
}

function applyWordSizeClass(el, text) {
  if (!el) return;
  el.classList.remove('word-md', 'word-lg', 'word-xl');
  const len = String(text || '').length;
  if (len >= 11) el.classList.add('word-xl');
  else if (len >= 8) el.classList.add('word-lg');
  else if (len >= 5) el.classList.add('word-md');
}

function renderFlashcard() {
  if (!fcWords.length) return;
  const word = fcWords[fcIndex];
  const total = fcWords.length;

  isCardFlipped = false;
  const innerEl = document.getElementById('flashcard-inner');
  innerEl.classList.remove('flipped', 'card-slide-in');
  void innerEl.offsetWidth;
  innerEl.classList.add('card-slide-in');

  // Update SRS bookmark button state
  const srsBtn = document.getElementById('fc-srs-btn');
  if (srsBtn) {
    const key = makeSrsKey(activeBookId, activeChapterBab, activePartNum, word);
    const saved = !!(progressData.srs && progressData.srs[key]);
    srsBtn.classList.toggle('saved', saved);
    srsBtn.title = saved ? 'Tersimpan di Ulasan SRS (ketuk untuk hapus)' : 'Simpan ke Ulasan SRS';
  }

  document.getElementById('fc-pos').textContent = word.pos;
  document.getElementById('fc-bab-tag').textContent = `Bab ${activeChapterBab} • Bagian ${activePartNum}`;
  const kanjiEl = document.getElementById('fc-kanji-display');
  kanjiEl.innerHTML = word.rubyHtml;
  applyWordSizeClass(kanjiEl, word.kanji);
  kanjiEl.classList.toggle('hide-furigana', !showFurigana);

  // Verb Group Badge (bottom of card, only for KK1/KK2/KK3)
  const vgWrap = document.getElementById('fc-verb-group-wrap');
  const vgPill = document.getElementById('fc-verb-group');
  const backVgPill = document.getElementById('fc-back-verb-group');
  const exTag = document.getElementById('fc-ex-tag');
  if (word.verbGroup) {
    vgPill.textContent = word.verbGroup;
    vgWrap.classList.remove('hidden');
    backVgPill.textContent = word.verbGroup;
    backVgPill.classList.remove('hidden');
    exTag.classList.remove('hidden');
  } else {
    vgWrap.classList.add('hidden');
    backVgPill.classList.add('hidden');
    exTag.classList.add('hidden');
  }

  document.getElementById('fc-reading-back').textContent = word.isKanaOnly
    ? word.reading
    : `${word.kanji} （${word.reading}）`;
  document.getElementById('fc-meaning').textContent = word.meaning;
  document.getElementById('fc-romaji').textContent = word.romaji;
  document.getElementById('fc-example-jp').innerHTML = word.exJpHtml;
  document.getElementById('fc-example-id').textContent = word.exId;

  document.getElementById('fc-counter').textContent = `${fcIndex + 1}/${total}`;
  document.getElementById('fc-progress-bar').style.width = `${((fcIndex + 1) / total) * 100}%`;
  document.getElementById('fc-next-btn').textContent = fcIndex === total - 1 ? 'Ulang ↺' : 'Next →';
}

function flipCard() {
  isCardFlipped = !isCardFlipped;
  triggerHaptic(8);
  document.getElementById('flashcard-inner').classList.toggle('flipped', isCardFlipped);
}

function nextCard() {
  if (!fcWords.length) return;
  fcIndex = (fcIndex + 1) % fcWords.length;
  triggerHaptic(10);
  addXP(5);
  renderFlashcard();
}

function prevCard() {
  if (!fcWords.length) return;
  fcIndex = (fcIndex - 1 + fcWords.length) % fcWords.length;
  triggerHaptic(10);
  renderFlashcard();
}

function toggleFurigana() {
  showFurigana = !showFurigana;
  const label = showFurigana ? 'Furigana: ON' : 'Furigana: OFF';
  const btn1 = document.getElementById('toggleFuriganaBtn');
  const btn2 = document.getElementById('srsFuriganaBtn');
  if (btn1) btn1.textContent = label;
  if (btn2) btn2.textContent = label;
  const fcDisplay = document.getElementById('fc-kanji-display');
  const srsDisplay = document.getElementById('srs-kanji-display');
  if (fcDisplay) fcDisplay.classList.toggle('hide-furigana', !showFurigana);
  if (srsDisplay) srsDisplay.classList.toggle('hide-furigana', !showFurigana);
}

function initSwipeGestures() {
  const fcInner = document.getElementById('flashcard-inner');
  if (fcInner) {
    let startX = 0;
    let startY = 0;
    fcInner.addEventListener('touchstart', (e) => {
      if (!e.touches || !e.touches[0]) return;
      startX = e.touches[0].clientX;
      startY = e.touches[0].clientY;
    }, { passive: true });
    fcInner.addEventListener('touchend', (e) => {
      if (!e.changedTouches || !e.changedTouches[0]) return;
      const dx = e.changedTouches[0].clientX - startX;
      const dy = e.changedTouches[0].clientY - startY;
      if (Math.abs(dx) > 52 && Math.abs(dx) > Math.abs(dy) * 1.4) {
        if (dx < 0) nextCard();
        else prevCard();
      }
    }, { passive: true });
  }
}

/* =========================================================
   9. MODE 2: LATIHAN SUPER REPETITIF (3 PART x 2 SESI, MAKS 2 SALAH)
   ========================================================= */
function startPracticeCurrent(sessionNum, practicePartNum) {
  startPractice(activeBookId, activeChapterBab, activePartNum, sessionNum, practicePartNum);
}

function retryPracticePart() {
  startPractice(activeBookId, activeChapterBab, activePartNum, prSession, prPart);
}

function goToNextPracticePart() {
  if (prPart < 3) {
    startPractice(activeBookId, activeChapterBab, activePartNum, prSession, prPart + 1);
  }
}

async function startPractice(bookId, bab, partNum, sessionNum, practicePartNum) {
  activeBookId = bookId;
  activeChapterBab = Number(bab);
  activePartNum = Number(partNum);
  openChapterKey = `${activeBookId}-${activeChapterBab}`;
  prSession = sessionNum;
  saveProgress();

  switchView('practice');

  const data = await getActivePartData();
  prStageWords = data.chapterWords;
  prPartId = data.part.id;
  prPart = practicePartNum || getAutoStartPracticePart(prPartId, prSession);

  // Guard: if requested part is locked, fall back to unlocked part
  const st = getSessionPartsState(prPartId, prSession);
  if (prPart > 1 && st[`p${prPart - 1}`] !== 'pass') {
    prPart = getAutoStartPracticePart(prPartId, prSession);
  }

  // Freshly shuffle ALL words in this Bagian for this Part (1/3, 2/3, or 3/3)
  prQueue = shuffleArray(data.words).map(w => ({ word: w }));
  prTotalUnique = data.words.length;
  prAnsweredCount = 0;
  prCorrectCount = 0;
  prMistakes = 0;
  prCombo = 0;
  prMissedWords = [];
  prAnswered = false;
  updateComboPillUI();

  document.getElementById('pr-stage-title').textContent = `Bab ${data.chapter.bab} ${data.chapter.title} • Bag. ${data.part.num}`;
  document.getElementById('pr-part-badge').textContent = `Part ${prPart}/3`;

  document.getElementById('tab-sesi-1').classList.toggle('active', prSession === 1);
  document.getElementById('tab-sesi-2').classList.toggle('active', prSession === 2);

  document.getElementById('pr-question-card').classList.remove('hidden');
  document.getElementById('pr-complete-card').classList.add('hidden');

  renderPracticeQuestion();
}

function getDistractors(correctWord, poolWords, field) {
  const correctVal = correctWord[field];
  const isHiragana = (s) => /^[\u3040-\u309Fー～・\s（）()]+$/.test(s);
  const preferHiragana = field === 'reading' && isHiragana(correctVal);

  let pool = poolWords
    .filter(w => w[field] && w[field] !== correctVal && (!preferHiragana || isHiragana(w[field])))
    .map(w => w[field]);
  pool = [...new Set(pool)];

  // Fallback within same chapter without script filter if needed
  if (pool.length < 3) {
    const anyChapter = poolWords
      .filter(w => w[field] && w[field] !== correctVal && !pool.includes(w[field]))
      .map(w => w[field]);
    pool = [...pool, ...new Set(anyChapter)];
  }

  // Fallback to other chapters in loaded book if needed
  if (pool.length < 3 && bookCache[activeBookId]) {
    const extra = [];
    for (const ch of bookCache[activeBookId].chapters) {
      for (const p of ch.parts) {
        for (const t of p.words) {
          const val = field === 'reading' ? t[1] : field === 'romaji' ? t[2] : t[3];
          if (val && val !== correctVal && !pool.includes(val) && (!preferHiragana || isHiragana(val))) {
            extra.push(val);
          }
        }
      }
      if (extra.length >= 12) break;
    }
    pool = [...pool, ...new Set(extra)];
  }
  return shuffleArray(pool).slice(0, 3);
}

function updateComboPillUI() {
  const pill = document.getElementById('pr-combo-pill');
  if (!pill) return;
  if (prCombo >= 3) {
    pill.textContent = `${prCombo}× Beruntun`;
    pill.classList.remove('hidden');
    pill.classList.toggle('hot', prCombo >= 5);
  } else {
    pill.classList.add('hidden');
  }
}

function updateMistakePillUI() {
  const pill = document.getElementById('pr-mistake-pill');
  if (!pill) return;
  if (prMistakes > PR_MAX_MISTAKES) {
    pill.textContent = `Salah ${prMistakes}/${PR_MAX_MISTAKES} · Remedial`;
    pill.className = 'mistake-pill danger';
  } else if (prMistakes > 0) {
    pill.textContent = `Salah ${prMistakes}/${PR_MAX_MISTAKES}`;
    pill.className = 'mistake-pill warn';
  } else {
    pill.textContent = `Salah 0/${PR_MAX_MISTAKES}`;
    pill.className = 'mistake-pill';
  }
}

function renderPracticeQuestion() {
  if (prQueue.length === 0) {
    finishPracticeSession();
    return;
  }

  prAnswered = false;
  prCurrentItem = prQueue.shift();
  const word = prCurrentItem.word;

  const pct = Math.round((prAnsweredCount / prTotalUnique) * 100);
  document.getElementById('pr-part-badge').textContent = `Part ${prPart}/3`;
  document.getElementById('pr-progress-bar').style.width = `${pct}%`;
  document.getElementById('pr-progress-text').textContent = `${prAnsweredCount}/${prTotalUnique} • ${pct}%`;
  updateMistakePillUI();
  document.getElementById('pr-feedback').classList.add('hidden');

  const wordDisplay = document.getElementById('pr-word-display');
  const promptLabel = document.getElementById('pr-prompt-label');
  const hintEl = document.getElementById('pr-word-hint');
  const posMeta = word.verbGroup ? `${word.pos} · ${word.verbGroup}` : word.pos;

  let correctValue = '';
  let distractors = [];
  let isJpOptions = false;

  if (prSession === 1) {
    if (word.isKanaOnly) {
      promptLabel.textContent = 'Cara Baca (Kana)';
      wordDisplay.textContent = word.kanji;
      hintEl.textContent = `${posMeta} · Romaji`;
      correctValue = word.romaji;
      distractors = getDistractors(word, prStageWords, 'romaji');
      isJpOptions = false;
    } else {
      promptLabel.textContent = 'Cara Baca Kanji';
      wordDisplay.textContent = word.kanji;
      hintEl.textContent = posMeta;
      correctValue = word.reading;
      distractors = getDistractors(word, prStageWords, 'reading');
      isJpOptions = true;
    }
  } else {
    promptLabel.textContent = 'Arti Kotoba';
    wordDisplay.innerHTML = word.rubyHtml;
    hintEl.textContent = posMeta;
    correctValue = word.meaning;
    distractors = getDistractors(word, prStageWords, 'meaning');
    isJpOptions = false;
  }
  applyWordSizeClass(wordDisplay, word.kanji);

  const options = shuffleArray([correctValue, ...distractors]);
  const optContainer = document.getElementById('pr-options');
  optContainer.innerHTML = '';

  options.forEach(opt => {
    const btn = document.createElement('button');
    btn.className = `opt-btn ${isJpOptions ? 'font-jp' : ''}`;
    btn.textContent = opt;
    btn.onclick = () => checkPracticeAnswer(btn, opt, correctValue);
    optContainer.appendChild(btn);
  });
}

function checkPracticeAnswer(clickedBtn, selected, correct) {
  if (prAnswered) return;
  prAnswered = true;
  prAnsweredCount++;

  const word = prCurrentItem.word;
  const allBtns = document.querySelectorAll('#pr-options button');
  const feedback = document.getElementById('pr-feedback');
  const fbTitle = document.getElementById('pr-feedback-title');
  const fbDetail = document.getElementById('pr-feedback-detail');

  allBtns.forEach(b => {
    b.disabled = true;
    if (b.textContent === correct) b.classList.add('correct');
  });

  if (selected === correct) {
    playTone('correct');
    triggerHaptic(14);
    addXP(10);
    prCorrectCount++;
    prCombo++;
    updateComboPillUI();
    spawnFloatingXP(clickedBtn, '+10 XP');
    enrollWordInSrs(activeBookId, activeChapterBab, activePartNum, word, false);
    feedback.className = 'feedback-box ok';
    fbTitle.textContent = `Benar · ${PR_TIER_LABELS[prPart]} (${prPart}/3)`;
    fbDetail.innerHTML = `<strong class="font-jp">${escapeHtml(word.kanji)}</strong> (${escapeHtml(word.reading)} / ${escapeHtml(word.romaji)}) = <strong>${escapeHtml(word.meaning)}</strong>`;
  } else {
    playTone('wrong');
    triggerHaptic([24, 35, 24]);
    prMistakes++;
    prCombo = 0;
    updateComboPillUI();
    prMissedWords.push({ word, selected, correct });
    clickedBtn.classList.add('wrong', 'animate-shake');
    updateMistakePillUI();

    const overLimit = prMistakes > PR_MAX_MISTAKES;
    feedback.className = 'feedback-box err';
    fbTitle.textContent = overLimit
      ? `Salah (${prMistakes}/${PR_MAX_MISTAKES}) · Wajib Remedial`
      : `Salah (${prMistakes}/${PR_MAX_MISTAKES} maks.)`;
    fbDetail.innerHTML = `Benar: <strong class="font-jp">${escapeHtml(word.kanji)}</strong> (${escapeHtml(word.reading)} / ${escapeHtml(word.romaji)}) — <strong>${escapeHtml(word.meaning)}</strong>`;
  }

  const pct = Math.round((prAnsweredCount / prTotalUnique) * 100);
  document.getElementById('pr-progress-bar').style.width = `${pct}%`;
  document.getElementById('pr-progress-text').textContent = `${prAnsweredCount}/${prTotalUnique} • ${pct}%`;
  feedback.classList.remove('hidden');
}

function nextPracticeQuestion() {
  renderPracticeQuestion();
}

function finishPracticeSession() {
  const passed = prMistakes <= PR_MAX_MISTAKES;
  const sessionKey = `${prPartId}-s${prSession}`;
  if (!progressData.practiceParts) progressData.practiceParts = {};
  const existing = getSessionPartsState(prPartId, prSession);

  if (passed) {
    existing[`p${prPart}`] = 'pass';
    progressData.practiceParts[sessionKey] = existing;
    if (prPart === 3) {
      if (prSession === 1) progressData.practiceS1[prPartId] = true;
      else progressData.practiceS2[prPartId] = true;
    }
    saveProgress();
    playTone('fanfare');
    triggerHaptic([15, 30, 25]);
    addXP(prPart === 3 ? 50 : prPart === 2 ? 25 : 20);
    spawnCelebrateBurst(document.getElementById('pr-complete-card'));
  } else {
    if (existing[`p${prPart}`] !== 'pass') {
      existing[`p${prPart}`] = 'fail';
      progressData.practiceParts[sessionKey] = existing;
      saveProgress();
    }
    playTone('wrong');
  }

  document.getElementById('pr-question-card').classList.add('hidden');
  document.getElementById('pr-feedback').classList.add('hidden');
  document.getElementById('pr-complete-card').classList.remove('hidden');

  const badgeEl = document.getElementById('pr-complete-badge');
  const titleEl = document.getElementById('pr-complete-title');
  const descEl = document.getElementById('pr-complete-desc');

  document.getElementById('pr-res-correct').textContent = `${prCorrectCount}/${prTotalUnique}`;
  const wrongEl = document.getElementById('pr-res-wrong');
  wrongEl.textContent = `${prMistakes}/${PR_MAX_MISTAKES}`;
  wrongEl.style.color = passed ? 'var(--ink)' : 'var(--danger)';
  const statusEl = document.getElementById('pr-res-status');
  statusEl.textContent = passed ? 'Lulus' : 'Tidak Lulus';
  statusEl.className = `stat-val ${passed ? 'success' : ''}`;
  statusEl.style.color = passed ? '' : 'var(--danger)';

  // Reset buttons
  const remedialBtn = document.getElementById('pr-remedial-btn');
  const nextPartBtn = document.getElementById('pr-next-part-btn');
  const nextSessionBtn = document.getElementById('pr-next-session-btn');
  const toExamBtn = document.getElementById('pr-to-exam-btn');
  const materiBtn = document.getElementById('pr-review-materi-btn');

  [remedialBtn, nextPartBtn, nextSessionBtn, toExamBtn, materiBtn].forEach(b => b.classList.add('hidden'));

  // Missed words review (shown whenever there are mistakes)
  const missedWrap = document.getElementById('pr-missed-wrap');
  const missedList = document.getElementById('pr-missed-list');
  if (prMissedWords.length > 0) {
    missedWrap.classList.remove('hidden');
    missedList.innerHTML = prMissedWords.map(item => `
      <div class="review-item err">
        <span class="review-mark">✕</span>
        <div style="min-width:0;">
          <div class="font-jp" style="font-weight:600;">
            ${escapeHtml(item.word.kanji)}
            <span style="font-size:13px;font-weight:400;color:var(--ink-muted);">(${escapeHtml(item.word.reading)} — ${escapeHtml(item.word.meaning)})</span>
          </div>
          <div style="font-size:13px;color:var(--ink-soft);margin-top:2px;">
            Jawabanmu: <strong>${escapeHtml(item.selected)}</strong> · Benar: <strong>${escapeHtml(item.correct)}</strong>
          </div>
        </div>
      </div>
    `).join('');
  } else {
    missedWrap.classList.add('hidden');
    missedList.innerHTML = '';
  }

  const prSupport = document.getElementById('pr-support-note');
  if (prSupport) prSupport.classList.toggle('hidden', !passed);

  if (!passed) {
    badgeEl.textContent = `Tidak Lulus · Remedial Part ${prPart}`;
    badgeEl.className = 'mastery-tier-pill tier-fail';
    titleEl.textContent = `Part ${prPart} Belum Lulus`;
    descEl.textContent = `Kamu salah ${prMistakes} kali (maksimal ${PR_MAX_MISTAKES} salah). Ulangi Part ${prPart} sampai lulus.`;
    remedialBtn.textContent = `Remedial Part ${prPart}`;
    remedialBtn.classList.remove('hidden');
    materiBtn.classList.remove('hidden');
    return;
  }

  // Passed!
  if (prPart === 1) {
    badgeEl.textContent = 'Hampir Menguasai (1/3)';
    badgeEl.className = 'mastery-tier-pill';
    titleEl.textContent = 'Part 1 Lulus (+20 XP)';
    descEl.textContent = 'Lanjut ke Part 2 (acak ulang) untuk naik ke tahap Sedikit Lagi Menguasai.';
    nextPartBtn.textContent = 'Lanjut Part 2 →';
    nextPartBtn.classList.remove('hidden');
  } else if (prPart === 2) {
    badgeEl.textContent = 'Sedikit Lagi Menguasai (2/3)';
    badgeEl.className = 'mastery-tier-pill';
    titleEl.textContent = 'Part 2 Lulus (+25 XP)';
    descEl.textContent = 'Satu tahap lagi. Lanjut ke Part 3 (acak ulang) untuk mencapai status Menguasai.';
    nextPartBtn.textContent = 'Lanjut Part 3 →';
    nextPartBtn.classList.remove('hidden');
  } else {
    badgeEl.textContent = 'Menguasai (3/3)';
    badgeEl.className = 'mastery-tier-pill tier-3';
    if (prSession === 1) {
      titleEl.textContent = 'Sesi 1 Menguasai (+50 XP)';
      descEl.textContent = 'Semua kotoba sudah 3× diulang & dikuasai di Sesi 1. Lanjut ke Sesi 2 (Arti) Part 1.';
      nextSessionBtn.classList.remove('hidden');
    } else {
      titleEl.textContent = 'Sesi 2 Menguasai (+50 XP)';
      descEl.textContent = 'Sesi 1 & Sesi 2 sudah tuntas 3× repetisi. Siap lanjut ke Ujian Hitung Mundur?';
      toExamBtn.classList.remove('hidden');
    }
  }
}

/* =========================================================
   10. MODE 3: UJIAN HITUNG MUNDUR (100% KOTOBA DIUJI!)
   ========================================================= */
function startExamCurrent() {
  startExam(activeBookId, activeChapterBab, activePartNum);
}

async function startExam(bookId, bab, partNum) {
  activeBookId = bookId;
  activeChapterBab = Number(bab);
  activePartNum = Number(partNum);
  openChapterKey = `${activeBookId}-${activeChapterBab}`;
  saveProgress();

  switchView('exam');

  const data = await getActivePartData();
  exStageWords = data.chapterWords;
  exPartId = data.part.id;
  const count = data.words.length;
  exTotalTime = Math.max(90, count * 8);

  document.getElementById('ex-intro-title').textContent = `Bab ${data.chapter.bab} ${data.chapter.title} • Bag. ${data.part.num}`;
  document.getElementById('ex-intro-desc').textContent = `Semua ${count} kotoba pada Bagian ${data.part.num} akan diuji (campuran Cara Baca & Arti).`;
  document.getElementById('ex-intro-count').textContent = String(count);
  document.getElementById('ex-intro-time').textContent = `${exTotalTime}d`;

  document.getElementById('exam-intro').classList.remove('hidden');
  document.getElementById('exam-active').classList.add('hidden');
  document.getElementById('exam-result').classList.add('hidden');
}

async function beginExamNow() {
  const data = await getActivePartData();
  exStageWords = data.chapterWords;
  exPartId = data.part.id;

  // GUARANTEE 100% of every word in the active part is tested!
  const shuffled = shuffleArray(data.words);
  const half = Math.ceil(shuffled.length / 2);
  exQuestions = shuffled.map((w, idx) => ({
    type: idx < half ? 'reading' : 'meaning',
    word: w
  }));
  exQuestions = shuffleArray(exQuestions);

  exCurrentIndex = 0;
  exAnswers = [];
  exTotalTime = Math.max(90, exQuestions.length * 8);
  exTimeLeft = exTotalTime;

  document.getElementById('ex-q-total').textContent = String(exQuestions.length);
  document.getElementById('exam-intro').classList.add('hidden');
  document.getElementById('exam-result').classList.add('hidden');
  document.getElementById('exam-active').classList.remove('hidden');

  updateExamTimerUI();
  clearInterval(exTimerInterval);
  exTimerInterval = setInterval(() => {
    exTimeLeft--;
    updateExamTimerUI();
    if (exTimeLeft <= 0) {
      clearInterval(exTimerInterval);
      finishExam(true);
    }
  }, 1000);

  renderExamQuestion();
}

function updateExamTimerUI() {
  const mins = Math.floor(exTimeLeft / 60);
  const secs = exTimeLeft % 60;
  document.getElementById('ex-timer-text').textContent = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  document.getElementById('ex-timer-bar').style.width = `${(exTimeLeft / exTotalTime) * 100}%`;
  document.getElementById('ex-timer-box').classList.toggle('urgent', exTimeLeft <= 15);
}

function renderExamQuestion() {
  if (exCurrentIndex >= exQuestions.length) {
    clearInterval(exTimerInterval);
    finishExam(false);
    return;
  }

  const q = exQuestions[exCurrentIndex];
  const w = q.word;
  document.getElementById('ex-q-num').textContent = String(exCurrentIndex + 1);

  const badge = document.getElementById('ex-type-badge');
  const display = document.getElementById('ex-word-display');

  let correctValue = '';
  let distractors = [];
  let isJpOptions = false;

  if (q.type === 'reading') {
    if (w.isKanaOnly) {
      badge.textContent = 'Cara Baca (Kana)';
      display.textContent = w.kanji;
      correctValue = w.romaji;
      distractors = getDistractors(w, exStageWords, 'romaji');
      isJpOptions = false;
    } else {
      badge.textContent = 'Cara Baca Kanji';
      display.textContent = w.kanji;
      correctValue = w.reading;
      distractors = getDistractors(w, exStageWords, 'reading');
      isJpOptions = true;
    }
  } else {
    badge.textContent = 'Arti Kotoba';
    display.innerHTML = w.rubyHtml;
    correctValue = w.meaning;
    distractors = getDistractors(w, exStageWords, 'meaning');
    isJpOptions = false;
  }
  applyWordSizeClass(display, w.kanji);

  const options = shuffleArray([correctValue, ...distractors]);
  const container = document.getElementById('ex-options');
  container.innerHTML = '';

  options.forEach(opt => {
    const btn = document.createElement('button');
    btn.className = `opt-btn ${isJpOptions ? 'font-jp' : ''}`;
    btn.textContent = opt;
    btn.onclick = () => submitExamAnswer(opt, correctValue);
    container.appendChild(btn);
  });
}

function submitExamAnswer(selected, correct) {
  const q = exQuestions[exCurrentIndex];
  const isCorrect = selected === correct;
  playTone(isCorrect ? 'correct' : 'wrong');
  triggerHaptic(isCorrect ? 12 : [22, 30, 22]);
  if (isCorrect) {
    enrollWordInSrs(activeBookId, activeChapterBab, activePartNum, q.word, false);
  }

  exAnswers.push({ question: q, selected, correct, isCorrect });
  exCurrentIndex++;
  renderExamQuestion();
}

function finishExam(timedOut) {
  while (exAnswers.length < exQuestions.length) {
    const q = exQuestions[exAnswers.length];
    const correctVal = q.type === 'reading'
      ? (q.word.isKanaOnly ? q.word.romaji : q.word.reading)
      : q.word.meaning;
    exAnswers.push({
      question: q,
      selected: '(Waktu Habis)',
      correct: correctVal,
      isCorrect: false
    });
  }

  const total = exQuestions.length;
  const correctCount = exAnswers.filter(a => a.isCorrect).length;
  const scorePct = Math.round((correctCount / total) * 100);
  const passed = scorePct >= EX_PASS_SCORE;

  if (passed) {
    playTone('fanfare');
    triggerHaptic([15, 30, 25]);
    addXP(150);
    spawnCelebrateBurst(document.getElementById('exam-result'));
    const prevBest = progressData.examPassed[exPartId] || 0;
    if (scorePct > prevBest) {
      progressData.examPassed[exPartId] = scorePct;
      saveProgress();
    }
  } else {
    playTone('wrong');
  }

  document.getElementById('exam-active').classList.add('hidden');
  document.getElementById('exam-result').classList.remove('hidden');

  const stamp = document.getElementById('ex-result-stamp');
  const headline = document.getElementById('ex-result-headline');
  const sub = document.getElementById('ex-result-sub');

  if (passed) {
    stamp.textContent = '合格';
    stamp.className = 'stamp-box pass';
    headline.textContent = 'SELAMAT, LULUS! (+150 XP)';
    sub.textContent = 'Goukaku! Semua kotoba bagian ini berhasil kamu kuasai.';
  } else {
    stamp.textContent = '不合格';
    stamp.className = 'stamp-box fail';
    headline.textContent = timedOut ? 'WAKTU HABIS' : 'BELUM LULUS (< 80%)';
    sub.textContent = 'Ulangi di Latihan Repetitif lalu coba lagi ya.';
  }

  document.getElementById('ex-final-score').textContent = `${scorePct}%`;
  document.getElementById('ex-final-correct').textContent = `${correctCount}/${total}`;
  document.getElementById('ex-final-time').textContent = `${Math.max(0, exTimeLeft)}d`;

  // Show "Bagian Berikutnya" button if passed and a next part exists
  const nextPart = findNextPart();
  document.getElementById('ex-next-part-btn').classList.toggle('hidden', !passed || !nextPart);
  const exSupport = document.getElementById('ex-support-note');
  if (exSupport) exSupport.classList.toggle('hidden', !passed);

  const reviewList = document.getElementById('ex-review-list');
  reviewList.innerHTML = exAnswers
    .map((item, idx) => {
      const w = item.question.word;
      return `
        <div class="review-item ${item.isCorrect ? 'ok' : 'err'}">
          <span class="review-mark">${item.isCorrect ? '✓' : '✕'}</span>
          <div style="min-width:0;">
            <div class="font-jp" style="font-weight:600;">
              ${idx + 1}. ${escapeHtml(w.kanji)}
              <span style="font-size:13px;font-weight:400;color:var(--ink-muted);">(${escapeHtml(w.reading)} — ${escapeHtml(w.meaning)})</span>
            </div>
            <div style="font-size:13px;color:var(--ink-soft);margin-top:2px;">
              Jawabanmu: <strong>${escapeHtml(item.selected)}</strong>
              ${!item.isCorrect ? ` · Benar: <strong>${escapeHtml(item.correct)}</strong>` : ''}
            </div>
          </div>
        </div>
      `;
    })
    .join('');
}

function findNextPart() {
  const b = getBookMeta(activeBookId);
  if (!b) return null;
  const chIdx = b.chapters.findIndex(c => c.bab === Number(activeChapterBab));
  if (chIdx === -1) return null;
  const ch = b.chapters[chIdx];
  if (activePartNum < ch.parts.length) {
    return { bookId: activeBookId, bab: ch.bab, partNum: activePartNum + 1 };
  }
  if (chIdx + 1 < b.chapters.length) {
    return { bookId: activeBookId, bab: b.chapters[chIdx + 1].bab, partNum: 1 };
  }
  return null;
}

function goToNextPart() {
  const next = findNextPart();
  if (next) openFlashcards(next.bookId, next.bab, next.partNum);
}

/* =========================================================
   10B. MODE 4: SRS FLASHCARD (SPACED REPETITION SYSTEM)
   ========================================================= */
function makeSrsKey(bookId, bab, partNum, word) {
  return `${bookId}|${bab}|${partNum}|${word.kanji}|${word.reading}`;
}

function enrollWordInSrs(bookId, bab, partNum, word, dueNow) {
  if (!progressData.srs) progressData.srs = {};
  const key = makeSrsKey(bookId, bab, partNum, word);
  if (!progressData.srs[key]) {
    progressData.srs[key] = {
      box: dueNow ? 0 : 1,
      nextDue: dueNow ? Date.now() : Date.now() + DAY_MS,
      reps: dueNow ? 0 : 1,
      lapses: 0
    };
    saveProgress();
    updateSrsBadgesUI();
  }
}

function toggleCurrentWordSrs() {
  if (!fcWords.length) return;
  if (!progressData.srs) progressData.srs = {};
  const word = fcWords[fcIndex];
  const key = makeSrsKey(activeBookId, activeChapterBab, activePartNum, word);
  const btn = document.getElementById('fc-srs-btn');
  triggerHaptic(12);

  if (progressData.srs[key]) {
    delete progressData.srs[key];
    if (btn) btn.classList.remove('saved');
    showToast('Dihapus dari daftar Ulasan SRS');
  } else {
    progressData.srs[key] = {
      box: 0,
      nextDue: Date.now(),
      reps: 0,
      lapses: 0
    };
    if (btn) btn.classList.add('saved');
    showToast('Disimpan ke Ulasan SRS');
  }
  saveProgress();
  updateSrsBadgesUI();
}

async function syncCompletedPartsToSrs() {
  if (!manifestData) return;
  if (!progressData.srs) progressData.srs = {};
  if (!progressData.srsSyncedParts) progressData.srsSyncedParts = {};

  const toSync = [];
  for (const b of manifestData.books) {
    for (const ch of b.chapters) {
      for (const p of ch.parts) {
        const done = !!progressData.practiceS1[p.id] ||
          !!progressData.practiceS2[p.id] ||
          (progressData.examPassed[p.id] || 0) >= EX_PASS_SCORE;
        if (done && !progressData.srsSyncedParts[p.id]) {
          toSync.push({ bookId: b.id, bab: ch.bab, partNum: p.num, partId: p.id });
        }
      }
    }
  }
  if (!toSync.length) return;

  const uniqueBooks = [...new Set(toSync.map(item => item.bookId))];
  for (const bId of uniqueBooks) {
    try { await ensureBookLoaded(bId); } catch (e) {}
  }

  let added = 0;
  for (const item of toSync) {
    const book = bookCache[item.bookId];
    if (!book) continue;
    const ch = book.chapters.find(c => c.bab === item.bab);
    const part = ch && ch.parts.find(p => p.num === item.partNum);
    if (!part) continue;
    for (const tuple of part.words) {
      const w = expandWord(tuple);
      const key = makeSrsKey(item.bookId, item.bab, item.partNum, w);
      if (!progressData.srs[key]) {
        progressData.srs[key] = {
          box: 1,
          nextDue: Date.now(),
          reps: 1,
          lapses: 0
        };
        added++;
      }
    }
    progressData.srsSyncedParts[item.partId] = true;
  }
  if (added > 0 || toSync.length > 0) {
    saveProgress();
    updateSrsBadgesUI();
  }
}

function getSrsCounts() {
  const srs = progressData.srs || {};
  const now = Date.now();
  let total = 0;
  let due = 0;
  let nextUpcoming = Infinity;
  for (const key of Object.keys(srs)) {
    const entry = srs[key];
    total++;
    if (!entry.nextDue || entry.nextDue <= now) {
      due++;
    } else if (entry.nextDue < nextUpcoming) {
      nextUpcoming = entry.nextDue;
    }
  }
  return { total, due, nextUpcoming };
}

function updateSrsBadgesUI() {
  const { due } = getSrsCounts();
  const navBadge = document.getElementById('nav-srs-badge');
  if (navBadge) {
    if (due > 0) {
      navBadge.textContent = due > 99 ? '99+' : String(due);
      navBadge.classList.remove('hidden');
    } else {
      navBadge.classList.add('hidden');
    }
  }

  const strip = document.getElementById('srs-home-strip');
  const stripText = document.getElementById('srs-home-text');
  if (strip && stripText) {
    if (due > 0) {
      stripText.textContent = `${due} kotoba siap diulas hari ini`;
      strip.classList.remove('hidden');
    } else {
      strip.classList.add('hidden');
    }
  }
}

async function resolveSrsItems(mode) {
  const srs = progressData.srs || {};
  const now = Date.now();
  const keys = Object.keys(srs);
  const booksNeeded = new Set();
  const parsedKeys = [];

  for (const key of keys) {
    const entry = srs[key];
    const isDue = !entry.nextDue || entry.nextDue <= now;
    if (mode === 'due' && !isDue) continue;
    const parts = key.split('|');
    if (parts.length < 5) continue;
    const bookId = parts[0];
    const bab = Number(parts[1]);
    const partNum = Number(parts[2]);
    const kanji = parts[3];
    const reading = parts.slice(4).join('|');
    booksNeeded.add(bookId);
    parsedKeys.push({ key, entry, bookId, bab, partNum, kanji, reading });
  }

  for (const bId of booksNeeded) {
    try { await ensureBookLoaded(bId); } catch (e) {}
  }

  const items = [];
  for (const p of parsedKeys) {
    const book = bookCache[p.bookId];
    if (!book) continue;
    const ch = book.chapters.find(c => c.bab === p.bab);
    const part = ch && ch.parts.find(pt => pt.num === p.partNum);
    if (!part) continue;
    const tuple = part.words.find(t => t[0] === p.kanji && t[1] === p.reading);
    if (!tuple) continue;
    items.push({
      key: p.key,
      entry: p.entry,
      bookId: p.bookId,
      bab: p.bab,
      partNum: p.partNum,
      word: expandWord(tuple)
    });
  }

  if (mode === 'due') {
    items.sort((a, b) => (a.entry.nextDue || 0) - (b.entry.nextDue || 0));
  }
  return shuffleArray(items);
}

async function openSrsView(mode) {
  srsMode = mode || 'due';
  switchView('srs');
  await syncCompletedPartsToSrs();

  const { total, due } = getSrsCounts();
  document.getElementById('tab-srs-due').textContent = `Siap Diulas (${due})`;
  document.getElementById('tab-srs-all').textContent = `Semua Hafalan (${total})`;
  document.getElementById('tab-srs-due').classList.toggle('active', srsMode === 'due');
  document.getElementById('tab-srs-all').classList.toggle('active', srsMode === 'all');
  document.getElementById('srs-head-title').textContent = srsMode === 'due' ? 'Ulasan SRS · Jatuh Tempo' : 'Ulasan SRS · Semua Hafalan';

  srsQueue = await resolveSrsItems(srsMode);
  srsTotalInSession = srsQueue.length;
  srsReviewedCount = 0;
  srsCurrentItem = null;
  srsFlipped = false;

  renderSrsCard();
}

function formatNextDueHint(nextTs) {
  if (!nextTs || !isFinite(nextTs)) return '';
  const diffMs = Math.max(0, nextTs - Date.now());
  const hrs = Math.ceil(diffMs / (60 * 60 * 1000));
  if (hrs < 24) return `Ulasan berikutnya dalam ~${Math.max(1, hrs)} jam.`;
  const days = Math.round(hrs / 24);
  return `Ulasan berikutnya dalam ${days} hari.`;
}

function renderSrsCard() {
  const cardWrap = document.getElementById('srs-card-wrap');
  const emptyCard = document.getElementById('srs-empty-card');
  const { total, due, nextUpcoming } = getSrsCounts();
  document.getElementById('tab-srs-due').textContent = `Siap Diulas (${due})`;
  document.getElementById('tab-srs-all').textContent = `Semua Hafalan (${total})`;

  if (!srsQueue.length) {
    cardWrap.classList.add('hidden');
    emptyCard.classList.remove('hidden');
    document.getElementById('srs-progress-bar').style.width = srsTotalInSession > 0 ? '100%' : '0%';
    document.getElementById('srs-counter').textContent = `${srsReviewedCount}/${srsTotalInSession}`;

    const badge = document.getElementById('srs-empty-badge');
    const title = document.getElementById('srs-empty-title');
    const desc = document.getElementById('srs-empty-desc');
    const reviewAllBtn = document.getElementById('srs-review-all-btn');
    const srsSupport = document.getElementById('srs-support-note');
    if (srsSupport) srsSupport.classList.toggle('hidden', total === 0);

    if (total === 0) {
      badge.textContent = 'Belum Ada Hafalan';
      badge.className = 'mastery-tier-pill';
      title.textContent = 'Daftar SRS masih kosong';
      desc.textContent = 'Selesaikan Latihan/Ujian atau ketuk ikon simpan di Flashcard Materi agar kotoba otomatis masuk ke jadwal ulasan SRS.';
      reviewAllBtn.classList.add('hidden');
    } else if (srsMode === 'due') {
      badge.textContent = 'Ulasan Hari Ini Tuntas';
      badge.className = 'mastery-tier-pill tier-3';
      title.textContent = 'Semua kotoba sudah segar di ingatan';
      desc.textContent = `${total} kotoba tersimpan di SRS. ${formatNextDueHint(nextUpcoming)}`;
      reviewAllBtn.classList.remove('hidden');
    } else {
      badge.textContent = 'Sesi Ulasan Selesai';
      badge.className = 'mastery-tier-pill tier-3';
      title.textContent = `${srsReviewedCount} kotoba berhasil diulas`;
      desc.textContent = 'Ingatan makin kuat. Kembali lagi besok untuk jadwal ulasan berikutnya.';
      reviewAllBtn.classList.remove('hidden');
    }
    return;
  }

  emptyCard.classList.add('hidden');
  cardWrap.classList.remove('hidden');

  srsCurrentItem = srsQueue[0];
  srsFlipped = false;
  const word = srsCurrentItem.word;
  const box = srsCurrentItem.entry.box || 0;

  const innerEl = document.getElementById('srs-flashcard-inner');
  innerEl.classList.remove('flipped', 'card-slide-in');
  void innerEl.offsetWidth;
  innerEl.classList.add('card-slide-in');

  document.getElementById('srs-reveal-wrap').classList.remove('hidden');
  document.getElementById('srs-rate-wrap').classList.add('hidden');

  document.getElementById('srs-pos').textContent = word.pos;
  const kanjiEl = document.getElementById('srs-kanji-display');
  kanjiEl.innerHTML = word.rubyHtml;
  applyWordSizeClass(kanjiEl, word.kanji);
  kanjiEl.classList.toggle('hide-furigana', !showFurigana);

  const vgWrap = document.getElementById('srs-verb-group-wrap');
  const vgPill = document.getElementById('srs-verb-group');
  const backVgPill = document.getElementById('srs-back-verb-group');
  const exTag = document.getElementById('srs-ex-tag');
  if (word.verbGroup) {
    vgPill.textContent = word.verbGroup;
    vgWrap.classList.remove('hidden');
    backVgPill.textContent = word.verbGroup;
    backVgPill.classList.remove('hidden');
    exTag.classList.remove('hidden');
  } else {
    vgWrap.classList.add('hidden');
    backVgPill.classList.add('hidden');
    exTag.classList.add('hidden');
  }

  document.getElementById('srs-meta-tag').textContent = `Bab ${srsCurrentItem.bab} · Kotak ${box + 1}`;
  document.getElementById('srs-reading-back').textContent = word.isKanaOnly
    ? word.reading
    : `${word.kanji} （${word.reading}）`;
  document.getElementById('srs-meaning').textContent = word.meaning;
  document.getElementById('srs-romaji').textContent = word.romaji;
  document.getElementById('srs-example-jp').innerHTML = word.exJpHtml;
  document.getElementById('srs-example-id').textContent = word.exId;

  // Dynamic next-interval hints on rating buttons
  const goodDays = SRS_GOOD_DAYS[Math.min(box, SRS_GOOD_DAYS.length - 1)];
  const easyDays = SRS_EASY_DAYS[Math.min(box, SRS_EASY_DAYS.length - 1)];
  document.getElementById('srs-int-again').textContent = 'Ulangi';
  document.getElementById('srs-int-hard').textContent = '1h';
  document.getElementById('srs-int-good').textContent = `${goodDays}h`;
  document.getElementById('srs-int-easy').textContent = `${easyDays}h`;

  const pct = srsTotalInSession > 0 ? Math.round((srsReviewedCount / srsTotalInSession) * 100) : 0;
  document.getElementById('srs-progress-bar').style.width = `${pct}%`;
  document.getElementById('srs-counter').textContent = `${Math.min(srsReviewedCount + 1, srsTotalInSession)}/${srsTotalInSession}`;
}

function flipSrsCard() {
  if (!srsCurrentItem) return;
  srsFlipped = !srsFlipped;
  triggerHaptic(8);
  document.getElementById('srs-flashcard-inner').classList.toggle('flipped', srsFlipped);
  document.getElementById('srs-reveal-wrap').classList.toggle('hidden', srsFlipped);
  document.getElementById('srs-rate-wrap').classList.toggle('hidden', !srsFlipped);
}

function speakSrsWord() {
  if (!srsCurrentItem) return;
  speakJapanese(srsCurrentItem.word.reading);
}

function rateSrsCard(rating) {
  if (!srsCurrentItem) return;
  const item = srsQueue.shift();
  const entry = progressData.srs[item.key] || { box: 0, nextDue: Date.now(), reps: 0, lapses: 0 };
  const box = entry.box || 0;
  const rateWrap = document.getElementById('srs-rate-wrap');

  if (rating === 'again') {
    entry.box = 0;
    entry.lapses = (entry.lapses || 0) + 1;
    entry.nextDue = Date.now() + 10 * 60 * 1000;
    playTone('wrong');
    triggerHaptic([20, 30, 20]);
    // Re-insert into current session 2 positions ahead so user recalls it immediately
    const pos = Math.min(2, srsQueue.length);
    srsQueue.splice(pos, 0, { ...item, entry });
  } else {
    srsReviewedCount++;
    entry.reps = (entry.reps || 0) + 1;
    let xpGain = 8;
    if (rating === 'hard') {
      entry.box = Math.max(1, box);
      entry.nextDue = Date.now() + 1 * DAY_MS;
      xpGain = 6;
    } else if (rating === 'good') {
      const days = SRS_GOOD_DAYS[Math.min(box, SRS_GOOD_DAYS.length - 1)];
      entry.box = Math.min(5, box + 1);
      entry.nextDue = Date.now() + days * DAY_MS;
      xpGain = 10;
    } else {
      const days = SRS_EASY_DAYS[Math.min(box, SRS_EASY_DAYS.length - 1)];
      entry.box = Math.min(5, box + 2);
      entry.nextDue = Date.now() + days * DAY_MS;
      xpGain = 12;
    }
    playTone('correct');
    triggerHaptic(14);
    addXP(xpGain);
    spawnFloatingXP(rateWrap, `+${xpGain} XP`);
  }

  progressData.srs[item.key] = entry;
  saveProgress();
  updateSrsBadgesUI();

  if (!srsQueue.length && srsReviewedCount > 0) {
    playTone('fanfare');
    spawnCelebrateBurst(document.getElementById('view-srs'));
  }
  renderSrsCard();
}

/* =========================================================
   11. PWA SERVICE WORKER, ONLINE ENHANCEMENTS & INSTALL
   ========================================================= */
let onlineFontsLoaded = false;
let autoCachingInProgress = false;

function loadOnlineFontsIfAvailable() {
  if (onlineFontsLoaded || !navigator.onLine) return;
  onlineFontsLoaded = true;
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = 'https://fonts.googleapis.com/css2?family=Inter:wght@400;600&family=Noto+Sans+JP:wght@400;600;700&display=swap';
  document.head.appendChild(link);
}

function updateNetworkUI() {
  const pill = document.getElementById('net-status-pill');
  const txt = document.getElementById('net-status-text');
  const isOnline = navigator.onLine;

  if (pill && txt) {
    pill.classList.toggle('online', isOnline);
    txt.textContent = isOnline ? 'Online' : 'Offline';
  }

  updateGreetingAndGamificationUI();

  if (isOnline) {
    loadOnlineFontsIfAvailable();
    scheduleAutoCacheBooks();
  }
}

function scheduleAutoCacheBooks() {
  if (autoCachingInProgress || !navigator.onLine || !manifestData) return;
  try {
    if (localStorage.getItem('kotoba_offline_ready_v3') === '1') return;
  } catch (e) {}

  const run = async () => {
    if (autoCachingInProgress || !navigator.onLine || !manifestData) return;
    autoCachingInProgress = true;
    try {
      for (const b of manifestData.books) {
        if (!navigator.onLine) return;
        await ensureBookLoaded(b.id);
      }
      try { localStorage.setItem('kotoba_offline_ready_v3', '1'); } catch (e) {}
    } catch (e) {
    } finally {
      autoCachingInProgress = false;
    }
  };

  if ('requestIdleCallback' in window) {
    requestIdleCallback(() => run(), { timeout: 2500 });
  } else {
    setTimeout(run, 1200);
  }
}

function initPWA() {
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
    let swRefreshing = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (swRefreshing) return;
      swRefreshing = true;
      window.location.reload();
    });
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }

  updateNetworkUI();
  window.addEventListener('online', () => {
    updateNetworkUI();
    showToast('Kembali Online');
  });
  window.addEventListener('offline', () => {
    updateNetworkUI();
    showToast('Mode Offline aktif');
  });

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredInstallPrompt = e;
    const btn = document.getElementById('installPwaBtn');
    if (btn) btn.classList.remove('hidden');
  });

  window.addEventListener('appinstalled', () => {
    deferredInstallPrompt = null;
    const btn = document.getElementById('installPwaBtn');
    if (btn) btn.classList.add('hidden');
    showToast('Kotoba Master berhasil di-install! 🎉');
  });
}

async function promptInstallPWA() {
  if (!deferredInstallPrompt) return;
  deferredInstallPrompt.prompt();
  const { outcome } = await deferredInstallPrompt.userChoice;
  if (outcome === 'accepted') {
    deferredInstallPrompt = null;
    document.getElementById('installPwaBtn').classList.add('hidden');
  }
}

/* =========================================================
   12. BOOTSTRAP
   ========================================================= */
async function initApp() {
  initTheme();
  initPWA();
  initDailyTracking();
  initSwipeGestures();
  try {
    await loadManifest();
    renderDashboard();
    syncCompletedPartsToSrs().catch(() => {});
    // Ask for user name on first visit (preserves all existing progress!)
    if (!progressData.userName) {
      openNameModal(false);
    }
    // Preload active book immediately & silently auto-cache remaining books in background
    ensureBookLoaded(activeBookId).catch(() => {});
    scheduleAutoCacheBooks();
  } catch (err) {
    document.getElementById('chapters-container').innerHTML =
      `<div class="loading-box">Gagal memuat data kotoba. Pastikan aplikasi dibuka lewat server / PWA.</div>`;
  }
}

window.addEventListener('DOMContentLoaded', initApp);
