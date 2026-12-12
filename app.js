/* 중국어 한자 3000 — 오프라인 미니앱 (hanzi-data.js 의 window.HANZI_UNITS 사용) */
(function () {
  'use strict';

  var META = window.HANZI_META || {};
  var UNITS = Array.isArray(window.HANZI_UNITS) ? window.HANZI_UNITS : [];
  var app = document.getElementById('app');
  var toastEl = document.getElementById('toast');

  var GOALS = [10, 20, 30, 40, 50, 60, 70, 80, 90, 100];
  var DEFAULT_GOAL = 30;

  var ALL = [];
  var CHAR_BY_ID = {};
  var UNIT_BY_ID = {};

  UNITS.forEach(function (unit) {
    UNIT_BY_ID[unit.id] = unit;
    (unit.chars || []).forEach(function (entry) {
      entry.unitId = unit.id;
      CHAR_BY_ID[entry.id] = entry;
      ALL.push(entry);
    });
  });
  ALL.sort(function (a, b) { return a.id - b.id; });

  /* ---------------- 저장소 ---------------- */
  /* localStorage를 쓸 수 있는 브라우저에서는 그대로 저장하고(앱을 닫아도 유지),
     사생활 보호 모드·용량 초과·파일로 바로 열기처럼 저장이 막힌 환경에서는 메모리에 보관해
     화면이 멈추지 않게 한다. 키 이름은 피클 미니앱과 같다. */
  var memory = {};
  var hasOwn = function (obj, key) { return Object.prototype.hasOwnProperty.call(obj, key); };

  var backend = (function () {
    try {
      var ls = window.localStorage;
      var probe = '__hanzi_probe__';
      ls.setItem(probe, '1');
      ls.removeItem(probe);
      return ls;
    } catch (e) { return null; }
  })();

  var store = {
    get: function (key) {
      if (hasOwn(memory, key)) return memory[key];
      if (!backend) return null;
      try { return backend.getItem(key); } catch (e) { return null; }
    },
    set: function (key, value) {
      memory[key] = String(value);
      if (!backend) return;
      try { backend.setItem(key, String(value)); } catch (e) { /* 용량 초과 등 — 이 세션은 메모리 값으로 이어 간다 */ }
      cloudTouch(key);
    },
    remove: function (key) {
      delete memory[key];
      if (!backend) return;
      try { backend.removeItem(key); } catch (e) {}
      cloudTouch(key);
    },
    keys: function () {
      var out = [];
      var seen = {};
      if (backend) {
        try {
          for (var i = 0; i < backend.length; i++) {
            var k = backend.key(i);
            if (k && !seen[k]) { seen[k] = true; out.push(k); }
          }
        } catch (e) {}
      }
      for (var m in memory) {
        if (hasOwn(memory, m) && !seen[m]) { seen[m] = true; out.push(m); }
      }
      return out;
    }
  };

  var KEY_GOAL = 'daily_goal';
  var KEY_RATE = 'speech_rate';
  var KEY_START_MODE = 'start_mode';   // 'continue' | 'manual'
  var KEY_START_ID = 'start_id';       // 직접 선택으로 고른 시작 한자 id
  var KEY_VOCAB = 'vocab_ids';         // 나만의 단어장에 담은 한자 id 배열 (담은 순서)
  var START_CONTINUE = 'continue';
  var START_MANUAL = 'manual';
  var learned = {};          // { [id]: true } — localStorage 키 learned:{id}
  var learnedCount = 0;

  function loadLearned() {
    learned = {};
    learnedCount = 0;
    store.keys().forEach(function (key) {
      if (key.indexOf('learned:') !== 0) return;
      if (store.get(key) !== '1') return;
      var id = parseInt(key.slice(8), 10);
      if (id && CHAR_BY_ID[id]) { learned[id] = true; learnedCount++; }
    });
  }

  function isLearned(id) { return !!learned[id]; }

  function setLearned(id, on) {
    if (on) {
      if (!learned[id]) { learned[id] = true; learnedCount++; }
      store.set('learned:' + id, '1');
    } else {
      if (learned[id]) { delete learned[id]; learnedCount = Math.max(learnedCount - 1, 0); }
      store.remove('learned:' + id);
    }
  }

  /* ---------------- 나만의 단어장 ---------------- */
  /* 저장·불러오기를 이 함수들에 모아 둔다. 나중에 클라우드 로그인 동기화를 붙일 때
     이 부분만 서버 호출로 바꾸면 화면 코드는 그대로 쓸 수 있다.
     담은 순서를 그대로 유지하고, 없는 한자 id나 중복은 읽을 때 걸러 낸다. */
  var vocabIds = [];
  var vocabMap = {};

  function normalizeVocab(value) {
    var list = value;
    if (typeof list === 'string') {
      try { list = JSON.parse(list); } catch (e) { list = null; }
    }
    if (!Array.isArray(list)) return [];
    var out = [];
    var seen = {};
    for (var i = 0; i < list.length; i++) {
      var id = typeof list[i] === 'number' ? list[i] : parseInt(list[i], 10);
      if (!id || !CHAR_BY_ID[id] || seen[id]) continue;
      seen[id] = true;
      out.push(id);
    }
    return out;
  }

  function applyVocab(value) {
    vocabIds = normalizeVocab(value);
    vocabMap = {};
    for (var i = 0; i < vocabIds.length; i++) vocabMap[vocabIds[i]] = true;
  }

  function getVocabIds() {
    return vocabIds.slice();
  }

  function isInVocab(id) { return !!vocabMap[id]; }

  function vocabCount() { return vocabIds.length; }

  function saveVocabIds(list) {
    applyVocab(list);
    store.set(KEY_VOCAB, JSON.stringify(vocabIds));
  }

  /* 담겨 있으면 빼고, 없으면 맨 뒤에 담는다. 담았으면 true. */
  function toggleVocabId(id) {
    if (!CHAR_BY_ID[id]) return false;
    var next = getVocabIds();
    var at = next.indexOf(id);
    if (at >= 0) next.splice(at, 1);
    else next.push(id);
    saveVocabIds(next);
    return at < 0;
  }

  function removeVocabId(id) {
    saveVocabIds(getVocabIds().filter(function (item) { return item !== id; }));
  }

  function loadVocab() {
    applyVocab(store.get(KEY_VOCAB));
  }

  /* ---------------- 날짜 ---------------- */
  function pad(n) { return (n < 10 ? '0' : '') + n; }

  function todayKey() {
    var d = new Date();
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }

  var WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];

  function formatKoreanDate() {
    var d = new Date();
    return (d.getMonth() + 1) + '월 ' + d.getDate() + '일 (' + WEEKDAYS[d.getDay()] + ')';
  }

  /* ---------------- 오늘의 기록 ---------------- */
  var S = {
    view: 'home',
    unitId: null,
    charId: null,
    filter: 'all',
    goal: DEFAULT_GOAL,
    rate: 'normal',
    startMode: START_CONTINUE,
    startId: ALL.length ? ALL[0].id : 0,
    daily: null,
    history: []
  };

  function emptyDay(key) {
    return { date: key, sessionIds: [], completedIds: [], index: 0 };
  }

  function numberList(value, max) {
    if (!Array.isArray(value)) return [];
    var out = [];
    var seen = {};
    for (var i = 0; i < value.length; i++) {
      var n = value[i];
      if (typeof n !== 'number' || !isFinite(n) || !CHAR_BY_ID[n] || seen[n]) continue;
      seen[n] = true;
      out.push(n);
      if (max && out.length >= max) break;
    }
    return out;
  }

  function loadDay() {
    var key = todayKey();
    var raw = store.get('daily:' + key);
    var parsed = null;
    if (raw) { try { parsed = JSON.parse(raw); } catch (e) { parsed = null; } }
    var day = emptyDay(key);
    if (parsed && typeof parsed === 'object') {
      day.sessionIds = numberList(parsed.sessionIds);
      day.completedIds = numberList(parsed.completedIds);
      var idx = typeof parsed.index === 'number' && parsed.index >= 0 ? Math.floor(parsed.index) : 0;
      day.index = Math.min(idx, day.sessionIds.length);
    }
    S.daily = day;
    return day;
  }

  function writeDay() {
    if (!S.daily) return;
    store.set('daily:' + S.daily.date, JSON.stringify({
      sessionIds: S.daily.sessionIds,
      completedIds: S.daily.completedIds,
      index: S.daily.index
    }));
  }

  function ensureToday() {
    if (!S.daily || S.daily.date !== todayKey()) loadDay();
  }

  function clampGoal(goal) {
    if (typeof goal !== 'number' || !isFinite(goal)) return DEFAULT_GOAL;
    var rounded = Math.round(goal / 10) * 10;
    return Math.min(Math.max(rounded, 10), 100);
  }

  function loadSettings() {
    var goal = parseInt(store.get(KEY_GOAL), 10);
    S.goal = isFinite(goal) ? clampGoal(goal) : DEFAULT_GOAL;
    var rate = store.get(KEY_RATE);
    S.rate = rate === 'slow' ? 'slow' : 'normal';

    var startId = parseInt(store.get(KEY_START_ID), 10);
    if (startId && CHAR_BY_ID[startId]) S.startId = startId;
    // 시작 위치를 직접 고른 적이 있고 그 한자가 아직 있을 때만 '직접 선택'으로 연다.
    S.startMode = store.get(KEY_START_MODE) === START_MANUAL && CHAR_BY_ID[S.startId] ? START_MANUAL : START_CONTINUE;
  }

  /* ---------------- 시작 위치 ---------------- */
  function startEntry() { return CHAR_BY_ID[S.startId] || null; }

  function startUnit() {
    var entry = startEntry();
    return (entry && UNIT_BY_ID[entry.unitId]) || UNITS[0] || null;
  }

  function unitOrderLabel(entry) {
    var unit = entry ? UNIT_BY_ID[entry.unitId] : null;
    var at = unit ? findIndexById(unit.chars, entry.id) : -1;
    return (at >= 0 ? at + 1 : entry.id) + '번째';
  }

  function startPreview() {
    var entry = startEntry();
    if (!entry) return '처음부터';
    var unit = UNIT_BY_ID[entry.unitId];
    return (unit ? unit.title + ' ' : '') + unitOrderLabel(entry) + ' · ' + entry.char + ' (#' + entry.id + ')';
  }

  function saveStart() {
    store.set(KEY_START_MODE, S.startMode);
    store.set(KEY_START_ID, String(S.startId));
  }

  function sessionStartId() {
    return S.startMode === START_MANUAL ? S.startId : 0;
  }

  /* 오늘 학습 큐 — 시작 위치부터 전체 순서대로 미암기 한자를 목표만큼 뽑는다.
     지정한 위치 뒤의 한자를 이미 다 외웠다면 그 위치부터 순서대로 채워 빈 화면이 되지 않게 한다. */
  function buildSession(startId) {
    var remaining = Math.max(S.goal - S.daily.completedIds.length, 0);
    var ids = [];
    if (remaining <= 0) return ids;

    var completedMap = {};
    S.daily.completedIds.forEach(function (id) { completedMap[id] = true; });

    var from = startId ? findIndexById(ALL, startId) : 0;
    if (from < 0) from = 0;
    var i;
    for (i = from; i < ALL.length && ids.length < remaining; i++) {
      var entry = ALL[i];
      if (!learned[entry.id] && !completedMap[entry.id]) ids.push(entry.id);
    }
    if (!ids.length && startId) {
      for (i = from; i < ALL.length && ids.length < remaining; i++) {
        if (!completedMap[ALL[i].id]) ids.push(ALL[i].id);
      }
    }
    return ids;
  }

  function rebuildToday() {
    // 시작 위치가 바뀌면 오늘 세션이 이미 만들어져 있어도 새 위치로 다시 짠다. 오늘 암기 기록은 그대로 둔다.
    if (!S.daily || !S.daily.sessionIds.length) return;
    S.daily.sessionIds = buildSession(sessionStartId());
    S.daily.index = 0;
    writeDay();
  }

  /* ---------------- 발음 ---------------- */
  var toastTimer = null;

  function toast(message) {
    if (!toastEl) return;
    toastEl.textContent = message;
    toastEl.classList.add('show');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastEl.classList.remove('show'); }, 4200);
  }

  var Speech = (function () {
    var synth = window.speechSynthesis || null;
    var supported = !!(synth && window.SpeechSynthesisUtterance);
    var voices = [];
    var warnedNoVoice = false;
    var pending = null;   // iOS 사파리는 cancel() 직후의 speak()를 건너뛰기도 해서 한 박자 뒤에 읽는다

    function refresh() {
      if (!supported) return;
      try { voices = synth.getVoices() || []; } catch (e) { voices = []; }
    }

    if (supported) {
      refresh();
      if (typeof synth.addEventListener === 'function') {
        synth.addEventListener('voiceschanged', refresh);
      } else {
        synth.onvoiceschanged = refresh;
      }
      // iOS는 첫 사용자 동작 뒤에야 음성 목록을 채우므로, 첫 터치에서 미리 읽어 둔다.
      var warmUp = function () { refresh(); };
      document.addEventListener('touchstart', warmUp, { once: true, passive: true });
      document.addEventListener('pointerdown', warmUp, { once: true });
    }

    function pickZhVoice() {
      var zh = voices.filter(function (v) { return /^zh/i.test(v.lang || ''); });
      var cn = zh.filter(function (v) { return /zh[-_]?CN/i.test(v.lang || ''); });
      return cn[0] || zh[0] || null;
    }

    function utter(value, rateKey) {
      try {
        if (synth.paused) { try { synth.resume(); } catch (e) {} }
        var utterance = new window.SpeechSynthesisUtterance(value);
        utterance.lang = 'zh-CN';
        utterance.rate = rateKey === 'slow' ? 0.5 : 0.9;
        utterance.pitch = 1;
        var voice = pickZhVoice();
        if (voice) utterance.voice = voice;
        utterance.onerror = function (event) {
          var kind = event && event.error;
          if (kind === 'not-allowed' || kind === 'synthesis-failed' || kind === 'audio-busy') {
            toast('발음을 재생하지 못했어요. 잠시 후 다시 시도해 주세요.');
          }
        };
        synth.speak(utterance);
      } catch (e) {
        toast('발음을 재생하지 못했어요. 잠시 후 다시 시도해 주세요.');
      }
    }

    function speak(text, rateKey) {
      var value = String(text || '').trim();
      if (!value) return;
      if (!supported) {
        toast('이 화면에서는 발음 재생을 지원하지 않아요. 아이폰 설정에서 음성을 확인해 주세요.');
        return;
      }
      refresh();
      if (!pickZhVoice() && voices.length > 0 && !warnedNoVoice) {
        warnedNoVoice = true;
        toast('중국어 음성을 찾지 못했어요. 설정 › 접근성 › 콘텐츠 말하기에서 중국어 음성을 추가하면 더 정확하게 들려요.');
      }

      var busy = false;
      try { busy = !!(synth.speaking || synth.pending); } catch (e) { busy = false; }

      if (!busy) {
        // 처음 누를 때는 사용자 동작 안에서 바로 읽어야 모바일 브라우저가 막지 않는다.
        if (pending) { clearTimeout(pending); pending = null; }
        utter(value, rateKey);
        return;
      }

      stop();
      pending = setTimeout(function () { pending = null; utter(value, rateKey); }, 120);
    }

    function stop() {
      if (!supported) return;
      if (pending) { clearTimeout(pending); pending = null; }
      try {
        if (synth.speaking || synth.pending || synth.paused) synth.cancel();
      } catch (e) {}
    }

    return { speak: speak, stop: stop };
  })();

  /* ---------------- 아이콘 ---------------- */
  var ICON = {
    back: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14.5 5.5 8 12l6.5 6.5"/></svg>',
    next: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9.5 5.5 16 12l-6.5 6.5"/></svg>',
    arrow: '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 12h15"/><path d="m13 6 6 6-6 6"/></svg>',
    speaker: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9.5v5h3l4.5 3.8V5.7L7 9.5H4z"/><path d="M15.5 9.2a4 4 0 0 1 0 5.6"/><path d="M18 6.6a7.6 7.6 0 0 1 0 10.8"/></svg>',
    speakerSmall: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9.5v5h3l4.5 3.8V5.7L7 9.5H4z"/><path d="M15.5 9.2a4 4 0 0 1 0 5.6"/></svg>',
    check: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m4.5 12.5 4.8 4.8L19.5 7"/></svg>',
    star: '<svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" stroke="none" aria-hidden="true"><path d="M12 3.4l2.55 5.35 5.85.7-4.35 4.05 1.15 5.75L12 16.4l-5.2 2.85 1.15-5.75L3.6 9.45l5.85-.7z"/></svg>',
    starOutline: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M12 3.4l2.55 5.35 5.85.7-4.35 4.05 1.15 5.75L12 16.4l-5.2 2.85 1.15-5.75L3.6 9.45l5.85-.7z"/></svg>',
    starSmall: '<svg width="8" height="8" viewBox="0 0 24 24" fill="currentColor" stroke="none" aria-hidden="true"><path d="M12 3.4l2.55 5.35 5.85.7-4.35 4.05 1.15 5.75L12 16.4l-5.2 2.85 1.15-5.75L3.6 9.45l5.85-.7z"/></svg>',
    trash: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 7.2h14"/><path d="M9.6 7.2V5.4h4.8v1.8"/><path d="M7.2 7.2l.8 11.9h8l.8-11.9"/><path d="M10.6 10.4v5.6M13.4 10.4v5.6"/></svg>',
    checkBig: '<svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m4.5 12.5 4.8 4.8L19.5 7"/></svg>',
    circle: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="12" cy="12" r="7.5"/></svg>',
    skip: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5.5 6.5 13 12l-7.5 5.5z"/><path d="M18.5 6v12"/></svg>',
    spark: '<svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3.5l1.9 5.4 5.6.4-4.3 3.6 1.5 5.5L12 15.2l-4.7 3.2 1.5-5.5L4.5 9.3l5.6-.4L12 3.5z"/></svg>'
  };

  /* ---------------- 작은 도우미 ---------------- */
  var ESC_MAP = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (ch) { return ESC_MAP[ch]; });
  }

  function fmt(n) {
    return Number(n || 0).toLocaleString('ko-KR');
  }

  function pct(ratio) {
    if (!isFinite(ratio) || ratio <= 0) return '0';
    if (ratio >= 1) return '100';
    return String(Math.round(ratio * 1000) / 10);
  }

  function countLearnedIn(unit) {
    var n = 0;
    for (var i = 0; i < unit.chars.length; i++) {
      if (learned[unit.chars[i].id]) n++;
    }
    return n;
  }

  function findIndexById(list, id) {
    for (var i = 0; i < list.length; i++) {
      if (list[i].id === id) return i;
    }
    return -1;
  }

  /* ---------------- 화면 조각 ---------------- */
  function topBar(o) {
    var o2 = o || {};
    return '<header class="topbar">'
      + (o2.back
        ? '<button class="icon-btn" data-act="back" aria-label="뒤로 가기">' + ICON.back + '</button>'
        : '<span class="icon-spacer" aria-hidden="true"></span>')
      + '<div class="topbar-text">'
      + (o2.label ? '<p class="topbar-label">' + esc(o2.label) + '</p>' : '')
      + '<h1 class="topbar-title">' + esc(o2.title || '') + '</h1>'
      + (o2.subtitle ? '<p class="topbar-sub">' + esc(o2.subtitle) + '</p>' : '')
      + '</div>'
      + '<div class="topbar-right">' + (o2.right || '') + '</div>'
      + '</header>';
  }

  function masthead() {
    return '<header class="masthead">'
      + '<div class="seal-mark" aria-hidden="true">汉</div>'
      + '<div class="masthead-text">'
      + '<h1 class="brand">초등 중국어 한자</h1>'
      + '<p class="hero-sub">' + fmt(ALL.length) + '자</p>'
      + '</div>'
      + '</header>';
  }

  function speedControl() {
    function button(value, label, sub) {
      var on = S.rate === value;
      return '<button data-act="rate" data-rate="' + value + '" class="' + (on ? 'on' : '') + '" aria-pressed="' + (on ? 'true' : 'false') + '">'
        + label + '<small>' + sub + '</small></button>';
    }
    return '<div class="segmented seg-speed" role="group" aria-label="발음 속도">'
      + button('normal', '보통', '0.9x')
      + button('slow', '느리게', '0.5x')
      + '</div>';
  }

  function metaChip(label, value) {
    return '<div class="meta-chip"><span class="meta-label">' + esc(label) + '</span>'
      + '<span class="meta-value">' + esc(value) + '</span></div>';
  }

  function wordCard(label, word, pinyin, meaning) {
    var w = word || '';
    return '<div class="paper word-card">'
      + '<p class="word-label">' + esc(label) + '</p>'
      + '<div class="word-body">'
      + '<div class="word-text">'
      + '<p class="word-word">' + esc(w) + '</p>'
      + '<p class="word-pinyin">' + esc(pinyin || '') + '</p>'
      + '<p class="word-meaning">' + esc(meaning || '') + '</p>'
      + '</div>'
      + '<button class="speak-btn" data-act="speak" data-text="' + esc(w) + '" aria-label="' + esc(w) + ' 발음 듣기"' + (w ? '' : ' disabled') + '>' + ICON.speaker + '</button>'
      + '</div>'
      + '</div>';
  }

  function studyBody(entry, isLearnedNow) {
    var hasWord2 = !!entry.word2;
    return vocabToggle(entry)
      + '<button class="char-card" data-act="speak" data-text="' + esc(entry.char) + '" aria-label="' + esc(entry.char) + ' 발음 듣기">'
      + (isLearnedNow ? '<span class="char-stamp">암기 완료</span>' : '')
      + '<span class="char-glyph">' + esc(entry.char) + '</span>'
      + '<span class="char-pinyin">' + esc(entry.pinyin) + '</span>'
      + '<span class="char-meaning">' + esc(entry.meaning) + '</span>'
      + '<span class="char-hint">' + ICON.speakerSmall + ' 탭하면 발음을 들려줘요</span>'
      + '</button>'
      + '<div class="speak-row">'
      + '<button class="btn-soft" data-act="speak" data-text="' + esc(entry.char) + '">' + ICON.speaker + ' 발음 듣기</button>'
      + speedControl()
      + '</div>'
      + '<div class="words">'
      + '<p class="section-label">단어</p>'
      + wordCard('단어 1', entry.word1, entry.word1Pinyin, entry.word1Meaning)
      + (hasWord2
        ? wordCard('단어 2', entry.word2, entry.word2Pinyin, entry.word2Meaning)
        : '<div class="word-empty">원본 자료에 이 한자의 단어 2가 없어요</div>')
      + '</div>'
      + '<div class="meta-row">'
      + metaChip('학년', entry.grade)
      + metaChip('번호', '#' + entry.id)
      + '</div>';
  }

  /* ---------------- 나만의 단어장 조각 ---------------- */
  function vocabToggle(entry) {
    var on = isInVocab(entry.id);
    return '<div class="vocab-row">'
      + '<button class="vocab-toggle' + (on ? ' is-on' : '') + '" data-act="toggle-vocab" data-id="' + entry.id + '" aria-pressed="' + (on ? 'true' : 'false') + '">'
      + (on ? ICON.star : ICON.starOutline)
      + '<span>' + (on ? '단어장 저장됨' : '단어장에 추가') + '</span>'
      + '</button>'
      + '</div>';
  }

  function vocabCard() {
    var n = vocabCount();
    return '<button class="paper vocab-card" data-act="open-vocab" aria-label="나만의 단어장, ' + (n ? fmt(n) + '자 저장됨' : '아직 담은 한자 없음') + '">'
      + '<span class="vocab-seal" aria-hidden="true">' + ICON.star + '</span>'
      + '<span class="vocab-main">'
      + '<span class="vocab-title">나만의 단어장</span>'
      + '<span class="vocab-note">' + (n ? fmt(n) + '자 저장됨 · 탭해서 복습' : '아직 담은 한자가 없어요') + '</span>'
      + '</span>'
      + '<span class="vocab-go" aria-hidden="true">' + ICON.next + '</span>'
      + '</button>';
  }

  /* ---------------- 시작 위치 고르기 ---------------- */
  function startModeButton(mode, label) {
    var on = S.startMode === mode;
    return '<button data-act="start-mode" data-mode="' + mode + '" class="' + (on ? 'on' : '') + '" aria-pressed="' + (on ? 'true' : 'false') + '">' + label + '</button>';
  }

  function startPicker() {
    var unit = startUnit();
    var unitOptions = UNITS.map(function (u) {
      return '<option value="' + u.id + '"' + (unit && u.id === unit.id ? ' selected' : '') + '>'
        + esc(u.title + ' · ' + u.count + '자') + '</option>';
    }).join('');

    var chars = unit ? unit.chars : [];
    var posOptions = chars.map(function (entry, i) {
      return '<option value="' + entry.id + '"' + (entry.id === S.startId ? ' selected' : '') + '>'
        + esc((i + 1) + '번째 · ' + entry.char + ' (#' + entry.id + ')') + '</option>';
    }).join('');

    var entry = startEntry();
    var preview = entry
      ? '<div class="start-preview">'
        + '<span class="start-preview-char" aria-hidden="true">' + esc(entry.char) + '</span>'
        + '<span class="start-preview-text"><b>' + esc((unit ? unit.title + ' ' : '') + unitOrderLabel(entry)) + '</b>부터 시작 · #' + entry.id + '</span>'
        + '</div>'
      : '';

    return '<div class="picker">'
      + '<label class="picker-field"><span class="picker-label">목록</span>'
      + '<span class="select-wrap"><select data-act="start-unit" aria-label="시작 목록">' + unitOptions + '</select></span>'
      + '</label>'
      + '<label class="picker-field"><span class="picker-label">시작 순서</span>'
      + '<span class="select-wrap"><select data-act="start-pos" aria-label="시작 순서">' + posOptions + '</select></span>'
      + '</label>'
      + '</div>'
      + preview;
  }

  function startBlock() {
    var manual = S.startMode === START_MANUAL;
    return '<div class="start-block">'
      + '<div class="goal-head"><span class="label">시작 위치</span>'
      + '<span class="goal-hint">오늘 학습할 첫 한자</span></div>'
      + '<div class="segmented seg-start" role="group" aria-label="오늘의 학습 시작 위치">'
      + startModeButton(START_CONTINUE, '이어서')
      + startModeButton(START_MANUAL, '직접 선택')
      + '</div>'
      + (manual
        ? startPicker()
        : '<p class="start-note">아직 외우지 않은 첫 한자부터 오늘 목표만큼 이어서 학습해요.</p>')
      + '</div>';
  }

  /* ---------------- 홈 ---------------- */
  function unitCard(unit, doneInUnit) {
    var full = doneInUnit >= unit.count && unit.count > 0;
    var cls = 'unit-card' + (full ? ' is-done' : doneInUnit > 0 ? ' is-started' : '');
    return '<button class="' + cls + '" data-act="open-unit" data-id="' + unit.id + '">'
      + '<span class="unit-seal">' + unit.id + '</span>'
      + '<span class="unit-main">'
      + '<span class="unit-title">' + esc(unit.title) + '</span>'
      + '<span class="bar unit-bar' + (full ? ' is-done' : '') + '"><i style="width:' + pct(unit.count ? doneInUnit / unit.count : 0) + '%"></i></span>'
      + '<span class="unit-count">' + fmt(doneInUnit) + ' / ' + unit.count + '자</span>'
      + '</span>'
      + '</button>';
  }

  function homeView() {
    var total = ALL.length;
    var done = S.daily.completedIds.length;
    var goal = S.goal;
    var achieved = done >= goal;
    var todayRatio = goal > 0 ? Math.min(done / goal, 1) : 0;
    var startLabel = achieved ? '오늘 목표 달성' : (done > 0 ? '이어서 학습하기' : '오늘의 학습 시작');

    var chips = GOALS.map(function (g) {
      var on = g === goal;
      return '<button class="chip' + (on ? ' on' : '') + '" data-act="goal" data-goal="' + g + '" aria-pressed="' + (on ? 'true' : 'false') + '">' + g + '</button>';
    }).join('');

    var unitCards = UNITS.map(function (unit) {
      return unitCard(unit, countLearnedIn(unit));
    }).join('');

    var footnote = '학년별 ' + UNITS.length + '개 목록 · '
      + (UNITS.length ? UNITS[0].title + ' ~ ' + UNITS[UNITS.length - 1].title : '') + '<br>'
      + '총 ' + fmt(total) + '자 · ' + esc(META.sheet || '') + ' 시트';

    return '<div class="page">'
      + masthead()
      + cloudBar()
      + '<div class="home-grid">'
      + '<div class="home-left">'

      + '<section class="paper total-card" aria-label="전체 암기 진행률">'
      + '<div class="total-head">'
      + '<span class="label">전체 암기</span>'
      + '<span class="total-figure"><b>' + fmt(learnedCount) + '</b>/ ' + fmt(total) + '자</span>'
      + '</div>'
      + '<div class="bar"><i style="width:' + pct(total ? learnedCount / total : 0) + '%"></i></div>'
      + '<p class="total-note">' + (total - learnedCount > 0 ? '남은 한자 ' + fmt(total - learnedCount) + '자' : '모든 한자를 암기했어요') + '</p>'
      + '</section>'

      + vocabCard()

      + '<section class="paper today-card" aria-label="오늘의 학습">'
      + '<div class="today-head">'
      + '<div>'
      + '<h2 class="card-title">오늘의 학습</h2>'
      + '<p class="card-date">' + formatKoreanDate() + '</p>'
      + '</div>'
      + '<span class="pill' + (achieved ? ' is-done' : '') + '">' + Math.min(done, goal) + ' / ' + goal + '자</span>'
      + '</div>'
      + '<div class="row-between" style="margin-top:13px">'
      + '<span class="label" style="font-size:11px">오늘 진행률</span>'
      + '<span class="value" style="font-size:11px">' + pct(todayRatio) + '%</span>'
      + '</div>'
      + '<div class="bar bar-lg' + (achieved ? ' is-done' : '') + '" style="margin-top:7px"><i style="width:' + pct(todayRatio) + '%"></i></div>'
      + '<div class="goal-block">'
      + '<div class="goal-head"><span class="label">하루 목표</span><span class="goal-hint">10 ~ 100자</span></div>'
      + '<div class="chips" role="group" aria-label="하루 학습 목표">' + chips + '</div>'
      + '</div>'
      + startBlock()
      + '<button class="btn-primary' + (achieved ? ' is-done' : '') + '" data-act="start-today">'
      + startLabel + (achieved ? ICON.check : ICON.arrow)
      + '</button>'
      + '</section>'

      + '</div>'
      + '<div class="home-right">'
      + '<div class="section-head"><h2>목록</h2><span>' + UNITS.length + '개 · 학년별 구성</span></div>'
      + '<div class="unit-grid">' + unitCards + '</div>'
      + '<p class="footnote">' + footnote + '</p>'
      + '</div>'
      + '</div>'
      + '</div>';
  }

  /* ---------------- 목록 ---------------- */
  function cellHtml(entry) {
    var isL = isLearned(entry.id);
    var inV = isInVocab(entry.id);
    var py = String(entry.pinyin || '').split(' / ')[0];
    return '<button class="hz-cell' + (isL ? ' is-learned' : '') + '" data-act="open-char" data-id="' + entry.id + '" '
      + 'aria-label="' + esc(entry.char + ', ' + entry.pinyin + ', ' + entry.meaning + (isL ? ', 암기 완료' : '') + (inV ? ', 단어장' : '')) + '">'
      + '<span class="hz-char">' + esc(entry.char) + '</span>'
      + '<span class="hz-pinyin">' + esc(py) + '</span>'
      + (isL ? '<span class="hz-check" aria-hidden="true"><svg width="8" height="8" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12.5l5 5L20 6.5"/></svg></span>' : '')
      + (inV ? '<span class="hz-vocab" aria-hidden="true">' + ICON.starSmall + '</span>' : '')
      + '</button>';
  }

  function unitBody(unit) {
    var doneInUnit = countLearnedIn(unit);
    var segments = [
      { value: 'all', label: '전체', count: unit.count },
      { value: 'todo', label: '미학습', count: unit.count - doneInUnit },
      { value: 'done', label: '암기 완료', count: doneInUnit }
    ];
    var visible = unit.chars.filter(function (entry) {
      if (S.filter === 'done') return isLearned(entry.id);
      if (S.filter === 'todo') return !isLearned(entry.id);
      return true;
    });

    var tabs = segments.map(function (seg) {
      var on = S.filter === seg.value;
      return '<button data-act="filter" data-filter="' + seg.value + '" class="' + (on ? 'on' : '') + '" aria-pressed="' + (on ? 'true' : 'false') + '">'
        + seg.label + '<span class="seg-badge">' + fmt(seg.count) + '</span></button>';
    }).join('');

    var body = visible.length
      ? '<div class="hanzi-grid">' + visible.map(cellHtml).join('') + '</div>'
      : '<p class="empty-note">' + (S.filter === 'done' ? '아직 암기 완료한 한자가 없어요.' : '이 목록의 한자를 모두 암기했어요.') + '</p>';

    return '<div class="filter-wrap"><div class="segmented" role="group" aria-label="한자 필터">' + tabs + '</div></div>' + body;
  }

  function unitView() {
    var unit = UNIT_BY_ID[S.unitId];
    if (!unit) {
      return '<div class="page">' + topBar({ back: true, label: '목록', title: '목록', subtitle: '' })
        + '<p class="empty-note">목록을 찾을 수 없습니다.</p></div>';
    }
    var doneInUnit = countLearnedIn(unit);
    var full = doneInUnit >= unit.count;

    return '<div class="page">'
      + topBar({ back: true, title: unit.title })
      + '<section class="paper unit-summary">'
      + '<div class="row-between"><span class="label">암기 진행률</span>'
      + '<span class="value">' + fmt(doneInUnit) + ' / ' + unit.count + '자</span></div>'
      + '<div class="bar' + (full ? ' is-done' : '') + '"><i style="width:' + pct(unit.count ? doneInUnit / unit.count : 0) + '%"></i></div>'
      + '</section>'
      + '<div id="unitBody">' + unitBody(unit) + '</div>'
      + '</div>';
  }

  /* ---------------- 나만의 단어장 화면 ---------------- */
  function vocabItem(entry) {
    var unit = UNIT_BY_ID[entry.unitId];
    var py = String(entry.pinyin || '').split(' / ')[0];
    return '<div class="vocab-item">'
      + '<button class="vocab-open" data-act="open-char" data-id="' + entry.id + '" aria-label="' + esc(entry.char + ', ' + entry.pinyin + ', ' + entry.meaning + ' 상세 보기') + '">'
      + '<span class="vocab-char" aria-hidden="true">' + esc(entry.char) + '</span>'
      + '<span class="vocab-text">'
      + '<span class="vocab-line"><b class="vocab-py">' + esc(py) + '</b><span class="vocab-mean">' + esc(entry.meaning) + '</span></span>'
      + '<span class="vocab-unit">' + esc(unit ? unit.title : '') + ' · #' + entry.id + '</span>'
      + '</span>'
      + '</button>'
      + '<button class="vocab-del" data-act="vocab-remove" data-id="' + entry.id + '" aria-label="' + esc(entry.char) + ' 단어장에서 빼기">' + ICON.trash + '</button>'
      + '</div>';
  }

  function vocabView() {
    var ids = getVocabIds();
    var entries = [];
    for (var i = 0; i < ids.length; i++) {
      var entry = CHAR_BY_ID[ids[i]];
      if (entry) entries.push(entry);
    }

    var body = entries.length
      ? '<div class="vocab-list">' + entries.map(vocabItem).join('') + '</div>'
        + '<p class="vocab-foot">담은 순서대로 보여요. 오른쪽 휴지통을 누르면 바로 빠져요.</p>'
      : '<div class="paper vocab-empty">'
        + '<span class="vocab-empty-mark" aria-hidden="true">' + ICON.starOutline + '</span>'
        + '<p class="vocab-empty-title">아직 담은 한자가 없어요</p>'
        + '<p class="vocab-empty-text">한자 상세 화면이나 오늘의 학습 화면에서 <b>단어장에 추가</b>를 누르면 여기에 모여요.</p>'
        + '</div>';

    return '<div class="page">'
      + topBar({ back: true, title: '나만의 단어장', subtitle: entries.length ? fmt(entries.length) + '자 저장됨' : '아직 비어 있어요' })
      + '<button class="btn-primary vocab-start" data-act="start-review"' + (entries.length ? '' : ' disabled') + '>'
      + ICON.star + ' 모아둔 단어 복습 시작'
      + '</button>'
      + body
      + '</div>';
  }

  /* ---------------- 단어장 복습 ---------------- */
  var REVIEW = null;

  function startReview() {
    var ids = getVocabIds();
    if (!ids.length) {
      toast('단어장에 담은 한자가 없어요. 한자 화면에서 단어장에 추가를 눌러 보세요.');
      return;
    }
    REVIEW = { ids: ids, index: 0 };
    pushState();
    S.view = 'review';
    S.unitId = null;
    S.charId = null;
    Speech.stop();
    paint(false);
  }

  function reviewDone(ids) {
    var known = 0;
    for (var i = 0; i < ids.length; i++) { if (learned[ids[i]]) known++; }
    return '<div class="page">'
      + topBar({ back: true, title: '단어장 복습' })
      + '<div class="paper celebrate">'
      + '<div class="celebrate-seal">' + ICON.checkBig + '</div>'
      + '<p class="celebrate-kicker">나만의 단어장</p>'
      + '<h2>모아둔 단어 복습 완료</h2>'
      + '<p class="celebrate-text">단어장에 담은 ' + fmt(ids.length) + '자를 끝까지 넘겼어요.</p>'
      + '<div class="stats">'
      + '<div class="stat"><b>' + fmt(ids.length) + '자</b><span>담은 한자</span></div>'
      + '<div class="stat"><b>' + fmt(known) + '자</b><span>암기 완료</span></div>'
      + '</div>'
      + '<button class="btn-primary" data-act="open-vocab">단어장으로</button>'
      + '<button class="btn-ghost" data-act="home">홈으로</button>'
      + '</div>'
      + '</div>';
  }

  function reviewView() {
    if (!REVIEW) return vocabView();
    var ids = REVIEW.ids;
    var pos = REVIEW.index;
    if (pos >= ids.length) return reviewDone(ids);

    var entry = CHAR_BY_ID[ids[pos]];
    if (!entry) { REVIEW.index = pos + 1; return reviewView(); }

    var isL = isLearned(entry.id);
    var ratio = ids.length ? Math.min(pos / ids.length, 1) : 0;

    return '<div class="page has-bar">'
      + topBar({
        back: true,
        title: '단어장 복습',
        right: '<span class="goal-pill">' + (pos + 1) + ' / ' + ids.length + '자</span>'
      })
      + '<div class="today-progress"><div class="bar"><i style="width:' + pct(ratio) + '%"></i></div></div>'
      + '<div class="study" style="margin-top:14px">' + studyBody(entry, isL) + '</div>'
      + '</div>'
      + '<div class="bottombar"><div class="bottombar-inner">'
      + '<button class="bar-btn" data-act="review-prev" aria-label="이전 한자"' + (pos > 0 ? '' : ' disabled') + '>' + ICON.back + '</button>'
      + '<button class="btn-primary learn-toggle' + (isL ? ' is-done' : '') + '" data-act="review-complete">'
      + (isL ? ICON.check + ' 다음 한자' : ICON.check + ' 암기 완료 · 다음')
      + '</button>'
      + '<button class="bar-btn" data-act="review-skip" aria-label="건너뛰기">' + ICON.skip + '</button>'
      + '</div></div>';
  }

  /* ---------------- 한자 상세 ---------------- */
  function charView() {
    var unit = UNIT_BY_ID[S.unitId];
    var list = unit ? unit.chars : [];
    var index = findIndexById(list, S.charId);
    var entry = index >= 0 ? list[index] : CHAR_BY_ID[S.charId];

    if (!entry) {
      return '<div class="page">' + topBar({ back: true, title: '한자' })
        + '<p class="empty-note">한자를 찾을 수 없습니다.</p></div>';
    }

    var isL = isLearned(entry.id);
    var canPrev = index > 0;
    var canNext = index >= 0 && index < list.length - 1;

    return '<div class="page has-bar">'
      + topBar({ back: true, title: unit ? unit.title : entry.char })
      + '<div class="study">' + studyBody(entry, isL) + '</div>'
      + '</div>'
      + '<div class="bottombar"><div class="bottombar-inner">'
      + '<button class="bar-btn" data-act="prev-char" aria-label="이전 한자"' + (canPrev ? '' : ' disabled') + '>' + ICON.back + '</button>'
      + '<button class="btn-primary learn-toggle' + (isL ? ' is-done' : '') + '" data-act="toggle-learn" data-id="' + entry.id + '" aria-pressed="' + (isL ? 'true' : 'false') + '">'
      + (isL ? ICON.check + ' 암기 완료' : ICON.circle + ' 암기 완료로 표시')
      + '</button>'
      + '<button class="bar-btn" data-act="next-char" aria-label="다음 한자"' + (canNext ? '' : ' disabled') + '>' + ICON.next + '</button>'
      + '</div></div>';
  }

  /* ---------------- 오늘의 학습 ---------------- */
  function statsRow(done, goal) {
    return '<div class="stats">'
      + '<div class="stat"><b>' + fmt(done) + '자</b><span>오늘 학습</span></div>'
      + '<div class="stat"><b>' + fmt(goal) + '자</b><span>오늘 목표</span></div>'
      + '<div class="stat"><b>' + fmt(learnedCount) + '자</b><span>전체 암기</span></div>'
      + '</div>';
  }

  var SPARKS = [
    [-62, -34, 0], [-28, -54, 60], [12, -58, 120], [46, -44, 40],
    [64, -10, 90], [-68, -4, 30], [52, 20, 150], [-42, 22, 10]
  ];

  function sparks() {
    return SPARKS.map(function (s) {
      return '<i style="--dx:' + s[0] + 'px;--dy:' + s[1] + 'px;animation-delay:' + s[2] + 'ms"></i>';
    }).join('');
  }

  function celebration(done, goal) {
    return '<div class="page">'
      + topBar({ back: true, title: '오늘의 학습' })
      + '<div class="paper celebrate">'
      + '<div class="sparks" aria-hidden="true">' + sparks() + '</div>'
      + '<div class="celebrate-seal">' + ICON.checkBig + '</div>'
      + '<p class="celebrate-kicker">오늘의 기록</p>'
      + '<h2>오늘의 학습 완료</h2>'
      + '<p class="celebrate-text">' + (done > 0
        ? '오늘 ' + fmt(done) + '자를 암기했어요. 수고했어요!'
        : '오늘은 아직 암기한 한자가 없어요. 이어서 학습해 볼까요?') + '</p>'
      + statsRow(done, goal)
      + '<button class="btn-primary" data-act="home">홈으로</button>'
      + (done < goal ? '<button class="btn-ghost" data-act="more">남은 한자 더 학습하기</button>' : '')
      + '</div>'
      + '</div>';
  }

  function todayEmpty(done, goal, achieved) {
    var message;
    if (achieved) {
      message = '오늘 ' + fmt(done) + '자를 암기했어요. 목표(' + fmt(goal) + '자)를 더 높이면 이어서 학습할 수 있어요.';
    } else if (learnedCount >= ALL.length) {
      message = '모든 한자를 암기 완료했어요.';
    } else {
      message = '홈에서 하루 목표를 정하고 다시 시작해 주세요.';
    }
    return '<div class="page">'
      + topBar({ back: true, title: '오늘의 학습' })
      + '<div class="today-empty">'
      + '<div class="paper celebrate" style="padding-top:28px">'
      + '<div class="celebrate-seal" style="animation:none">' + ICON.spark + '</div>'
      + '<h2>' + (achieved ? '오늘 목표를 채웠어요' : '학습할 한자가 없어요') + '</h2>'
      + '<p class="celebrate-text">' + esc(message) + '</p>'
      + statsRow(done, goal)
      + (achieved ? '' : '<button class="btn-primary" data-act="more">학습 계속하기</button>')
      + '<button class="btn-ghost" data-act="home">홈으로</button>'
      + '</div>'
      + '</div>'
      + '</div>';
  }

  function todayView() {
    var goal = S.goal;
    var done = S.daily.completedIds.length;
    var achieved = done >= goal;
    var ids = S.daily.sessionIds;
    var pos = S.daily.index;

    if (!ids.length) return todayEmpty(done, goal, achieved);
    if (pos >= ids.length) return celebration(done, goal);

    var entry = CHAR_BY_ID[ids[pos]];
    if (!entry) { S.daily.index = pos + 1; return todayView(); }

    var isL = isLearned(entry.id);
    var ratio = goal > 0 ? Math.min(done / goal, 1) : 0;

    return '<div class="page has-bar">'
      + topBar({
        back: true,
        title: '오늘의 학습',
        right: '<span class="goal-pill' + (achieved ? ' is-done' : '') + '">' + Math.min(done, goal) + ' / ' + goal + '자</span>'
      })
      + '<div class="today-progress"><div class="bar' + (achieved ? ' is-done' : '') + '"><i style="width:' + pct(ratio) + '%"></i></div></div>'
      + '<div class="study" style="margin-top:14px">' + studyBody(entry, isL) + '</div>'
      + '</div>'
      + '<div class="bottombar"><div class="bottombar-inner">'
      + '<button class="bar-btn" data-act="session-prev" aria-label="이전 한자"' + (pos > 0 ? '' : ' disabled') + '>' + ICON.back + '</button>'
      + '<button class="btn-primary learn-toggle" data-act="session-complete">'
      + (isL ? ICON.check + ' 다음 한자' : ICON.check + ' 암기 완료 · 다음')
      + '</button>'
      + '<button class="bar-btn" data-act="session-skip" aria-label="건너뛰기">' + ICON.skip + '</button>'
      + '</div></div>';
  }

  /* ---------------- 렌더 ---------------- */
  function render() {
    ensureToday();
    var html;
    if (S.view === 'unit') html = unitView();
    else if (S.view === 'char') html = charView();
    else if (S.view === 'today') html = todayView();
    else if (S.view === 'vocab') html = vocabView();
    else if (S.view === 'review') html = reviewView();
    else html = homeView();
    app.innerHTML = html;
  }

  function paint(keepScroll) {
    var y = window.scrollY;
    render();
    window.scrollTo(0, keepScroll ? y : 0);
  }

  function pushState() {
    S.history.push({
      view: S.view,
      unitId: S.unitId,
      charId: S.charId,
      filter: S.filter,
      scroll: window.scrollY
    });
  }

  function back() {
    Speech.stop();
    if (S.view === 'review') REVIEW = null;
    var prev = S.history.pop();
    if (!prev) {
      S.view = 'home'; S.unitId = null; S.charId = null; S.filter = 'all';
      paint(false);
      return;
    }
    S.view = prev.view;
    S.unitId = prev.unitId;
    S.charId = prev.charId;
    S.filter = prev.filter;
    var y = prev.scroll || 0;
    render();
    window.scrollTo(0, y);
  }

  /* ---------------- 동작 ---------------- */
  function setGoal(goal) {
    var next = clampGoal(goal);
    if (next === S.goal) return;
    S.goal = next;
    store.set(KEY_GOAL, String(next));
    // 목표를 바꾸면 오늘 세션은 새 목표로 다시 짠다. 오늘 암기한 기록은 그대로 둔다.
    S.daily.sessionIds = [];
    S.daily.index = 0;
    writeDay();
    paint(true);
    toast('하루 목표를 ' + next + '자로 바꿨어요.');
  }

  function setStartMode(mode) {
    var next = mode === START_MANUAL ? START_MANUAL : START_CONTINUE;
    if (next === S.startMode) return;
    S.startMode = next;
    saveStart();
    rebuildToday();
    paint(true);
    toast(next === START_MANUAL
      ? '직접 선택으로 바꿨어요. 시작할 목록과 순서를 골라 주세요.'
      : '안 외운 첫 한자부터 이어서 학습해요.');
  }

  function setStartUnit(unitId) {
    var unit = UNIT_BY_ID[unitId];
    if (!unit || !unit.chars.length) return;
    S.startMode = START_MANUAL;
    S.startId = unit.chars[0].id;
    saveStart();
    rebuildToday();
    paint(true);
    toast('시작 위치를 ' + startPreview() + '로 잡았어요.');
  }

  function setStartPosition(charId) {
    if (!CHAR_BY_ID[charId]) return;
    S.startMode = START_MANUAL;
    S.startId = charId;
    saveStart();
    rebuildToday();
    paint(true);
    toast('시작 위치를 ' + startPreview() + '로 잡았어요.');
  }

  function startToday() {
    ensureToday();
    var done = S.daily.completedIds.length;
    if (done >= S.goal) {
      toast('오늘 목표를 채웠어요. 하루 목표를 더 높이면 이어서 학습할 수 있어요.');
      return;
    }
    var ids = buildSession(sessionStartId());
    if (!ids.length) {
      toast(learnedCount >= ALL.length ? '모든 한자를 암기 완료했어요.' : '미학습 한자가 남아 있지 않아요.');
      return;
    }

    S.daily.sessionIds = ids;
    S.daily.index = 0;
    writeDay();

    pushState();
    S.view = 'today';
    S.unitId = null;
    S.charId = null;
    Speech.stop();
    paint(false);
  }

  function completeOne() {
    var ids = S.daily.sessionIds;
    var pos = S.daily.index;
    var id = ids[pos];
    if (id === undefined) return;
    if (!learned[id]) setLearned(id, true);
    if (S.daily.completedIds.indexOf(id) === -1) S.daily.completedIds.push(id);
    S.daily.index = pos + 1;
    writeDay();
    Speech.stop();
    paint(false);
  }

  function skipOne() {
    var pos = S.daily.index;
    if (pos >= S.daily.sessionIds.length) return;
    S.daily.index = pos + 1;
    writeDay();
    Speech.stop();
    paint(false);
  }

  function sessionMove(delta) {
    var pos = S.daily.index + delta;
    if (pos < 0) return;
    S.daily.index = Math.min(pos, S.daily.sessionIds.length);
    writeDay();
    Speech.stop();
    paint(false);
  }

  function toggleLearn(id) {
    var on = !learned[id];
    setLearned(id, on);
    if (S.daily.sessionIds.indexOf(id) !== -1) {
      var at = S.daily.completedIds.indexOf(id);
      if (on) {
        if (at === -1) S.daily.completedIds.push(id);
      } else if (at !== -1) {
        S.daily.completedIds.splice(at, 1);
      }
      writeDay();
    }
    paint(true);
  }

  function toggleVocab(id) {
    var entry = CHAR_BY_ID[id];
    if (!entry) return;
    var nowIn = toggleVocabId(id);
    paint(true);
    toast(nowIn
      ? entry.char + '를 단어장에 담았어요. 나만의 단어장에서 모아 볼 수 있어요.'
      : entry.char + '를 단어장에서 뺐어요.');
  }

  function vocabRemove(id) {
    var entry = CHAR_BY_ID[id];
    if (!entry) return;
    removeVocabId(id);
    paint(true);
    toast(entry.char + '를 단어장에서 뺐어요.');
  }

  function openVocab() {
    REVIEW = null;
    S.history = [];
    S.view = 'vocab';
    S.unitId = null;
    S.charId = null;
    S.filter = 'all';
    Speech.stop();
    paint(false);
  }

  function reviewMove(delta) {
    if (!REVIEW) return;
    REVIEW.index = Math.max(REVIEW.index + delta, 0);
    Speech.stop();
    paint(false);
  }

  function reviewComplete() {
    if (!REVIEW) return;
    var entry = CHAR_BY_ID[REVIEW.ids[REVIEW.index]];
    if (entry) {
      if (!learned[entry.id]) setLearned(entry.id, true);
      if (S.daily.sessionIds.indexOf(entry.id) !== -1 && S.daily.completedIds.indexOf(entry.id) === -1) {
        S.daily.completedIds.push(entry.id);
        writeDay();
      }
    }
    REVIEW.index += 1;
    Speech.stop();
    paint(false);
  }

  function moveChar(delta) {
    var unit = UNIT_BY_ID[S.unitId];
    if (!unit) return;
    var index = findIndexById(unit.chars, S.charId);
    var next = unit.chars[index + delta];
    if (!next) return;
    S.charId = next.id;
    Speech.stop();
    paint(false);
  }

  function openUnit(id) {
    var unit = UNIT_BY_ID[id];
    if (!unit) return;
    pushState();
    S.view = 'unit';
    S.unitId = id;
    S.charId = null;
    S.filter = 'all';
    Speech.stop();
    paint(false);
  }

  function openChar(id) {
    if (!CHAR_BY_ID[id]) return;
    pushState();
    S.view = 'char';
    S.unitId = CHAR_BY_ID[id].unitId;
    S.charId = id;
    Speech.stop();
    paint(false);
  }

  function goHome() {
    S.history = [];
    S.view = 'home';
    S.unitId = null;
    S.charId = null;
    S.filter = 'all';
    Speech.stop();
    paint(false);
  }

  app.addEventListener('click', function (event) {
    var node = event.target;
    var btn = node && node.closest ? node.closest('[data-act]') : null;
    if (!btn || btn.disabled) return;
    var act = btn.getAttribute('data-act');

    switch (act) {
      case 'back':
        back();
        break;
      case 'goal':
        setGoal(parseInt(btn.getAttribute('data-goal'), 10));
        break;
      case 'start-mode':
        setStartMode(btn.getAttribute('data-mode'));
        break;
      case 'start-today':
        startToday();
        break;
      case 'open-unit':
        openUnit(parseInt(btn.getAttribute('data-id'), 10));
        break;
      case 'open-char':
        openChar(parseInt(btn.getAttribute('data-id'), 10));
        break;
      case 'open-vocab':
        openVocab();
        break;
      case 'start-review':
        startReview();
        break;
      case 'toggle-vocab':
        toggleVocab(parseInt(btn.getAttribute('data-id'), 10));
        break;
      case 'vocab-remove':
        vocabRemove(parseInt(btn.getAttribute('data-id'), 10));
        break;
      case 'review-prev':
        reviewMove(-1);
        break;
      case 'review-complete':
        reviewComplete();
        break;
      case 'review-skip':
        reviewMove(1);
        break;
      case 'filter': {
        var nextFilter = btn.getAttribute('data-filter');
        if (nextFilter === S.filter) break;
        S.filter = nextFilter;
        var unit = UNIT_BY_ID[S.unitId];
        var holder = document.getElementById('unitBody');
        if (unit && holder) holder.innerHTML = unitBody(unit);
        break;
      }
      case 'speak':
        Speech.speak(btn.getAttribute('data-text'), S.rate);
        break;
      case 'rate':
        S.rate = btn.getAttribute('data-rate') === 'slow' ? 'slow' : 'normal';
        store.set(KEY_RATE, S.rate);
        paint(true);
        break;
      case 'toggle-learn':
        toggleLearn(parseInt(btn.getAttribute('data-id'), 10));
        break;
      case 'prev-char':
        moveChar(-1);
        break;
      case 'next-char':
        moveChar(1);
        break;
      case 'session-complete':
        completeOne();
        break;
      case 'session-skip':
        skipOne();
        break;
      case 'session-prev':
        sessionMove(-1);
        break;
      case 'more':
        startToday();
        break;
      case 'home':
        goHome();
        break;
      default:
        break;
    }
  });

  app.addEventListener('change', function (event) {
    var el = event.target;
    if (!el || !el.getAttribute) return;
    var act = el.getAttribute('data-act');
    if (act === 'start-unit') setStartUnit(parseInt(el.value, 10));
    else if (act === 'start-pos') setStartPosition(parseInt(el.value, 10));
  });

  document.addEventListener('keydown', function (event) {
    if (event.key === 'Escape' && S.view !== 'home' && !cloudModalOpen()) {
      back();
      return;
    }
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    var delta = event.key === 'ArrowLeft' ? -1 : 1;
    if (S.view === 'char') moveChar(delta);
    else if (S.view === 'today') sessionMove(delta);
  });

  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState !== 'visible') {
      Speech.stop();
      return;
    }
    if (!S.daily || S.daily.date !== todayKey()) {
      loadDay();
      if (S.view === 'today') { S.history = []; S.view = 'home'; }
      paint(false);
    }
  });

  /* ---------------- 클라우드 동기화 ---------------- */
  /* 아이디·비밀번호로 로그인하면 학습 기록(암기·나만의 단어장·하루 목표·시작 위치·오늘 진행)을
     클라우드에 올리고, 다른 기기에서 로그인하면 내려받아 합친다.
     로그인하지 않아도 예전처럼 이 기기에만 저장되어 공부하는 데는 지장이 없다. */
  var Cloud = window.HANZI_CLOUD || null;
  var cloudState = {
    status: '',        // '' | 'syncing' | 'ok' | 'fail'
    pushing: false,
    pending: false,
    applying: false,
    timer: null,
    modalMode: 'login',
    lastError: ''
  };

  function cloudHas(obj, key) { return Object.prototype.hasOwnProperty.call(obj, key); }

  function cloudSession() {
    try { return Cloud && Cloud.session ? Cloud.session() : null; } catch (e) { return null; }
  }

  function cloudStatusText() {
    if (cloudState.status === 'syncing') return '동기화 중…';
    if (cloudState.status === 'fail') return '동기화 안 됨 · 기록은 이 기기에';
    return '동기화됨';
  }

  /* 이 기기에서 무언가 바뀔 때마다(암기 체크·단어장·설정·오늘 진행) 조금 모아서 한 번 올린다. */
  function cloudTouch(key) {
    if (!cloudState || cloudState.applying) return;
    if (key && key.indexOf('cloud_') === 0) return;
    if (!cloudSession()) return;
    if (cloudState.timer) clearTimeout(cloudState.timer);
    cloudState.timer = setTimeout(function () {
      cloudState.timer = null;
      cloudPush(true).then(function () {
        if (S.view === 'home') paint(true);
      });
    }, 900);
  }

  /* 서버에서 온 목록은 숫자·문자열이 섞일 수 있어 한자 id 로 걸러 낸다. */
  function cloudNumbers(list, max) {
    var src = Array.isArray(list) ? list : [];
    var out = [];
    var seen = {};
    for (var i = 0; i < src.length; i++) {
      var n = typeof src[i] === 'number' ? src[i] : parseInt(src[i], 10);
      if (!isFinite(n) || !CHAR_BY_ID[n] || seen[n]) continue;
      seen[n] = true;
      out.push(n);
      if (max && out.length >= max) break;
    }
    return out;
  }

  function cloudRow() {
    var session = cloudSession();
    if (!session) return null;
    var ids = [];
    for (var key in learned) {
      if (!cloudHas(learned, key)) continue;
      var n = parseInt(key, 10);
      if (learned[key] && CHAR_BY_ID[n]) ids.push(n);
    }
    ids.sort(function (a, b) { return a - b; });
    var day = S.daily || { date: todayKey(), sessionIds: [], completedIds: [] };
    return {
      user_id: session.user_id,
      learned_ids: ids,
      vocab_ids: getVocabIds(),
      daily_goal: S.goal,
      start_mode: S.startMode,
      start_id: S.startId,
      daily_date: day.date || todayKey(),
      daily_ids: day.sessionIds.slice(0, 300),
      daily_done: day.completedIds.slice(0, 300),
      updated_at: new Date().toISOString()
    };
  }

  /* 클라우드 기록을 이 기기에 합친다.
     암기·단어장은 합집합, 하루 목표·시작 위치는 클라우드에 마지막으로 저장된 값,
     오늘 진행은 날짜가 오늘일 때만 합친다. */
  function applyCloudRow(row) {
    if (!row || typeof row !== 'object') return;
    cloudState.applying = true;
    try {
      cloudNumbers(row.learned_ids).forEach(function (id) {
        if (!learned[id]) setLearned(id, true);
      });

      var merged = getVocabIds();
      cloudNumbers(row.vocab_ids).forEach(function (id) {
        if (merged.indexOf(id) === -1) merged.push(id);
      });
      saveVocabIds(merged);

      var goal = parseInt(row.daily_goal, 10);
      if (isFinite(goal)) {
        S.goal = clampGoal(goal);
        store.set(KEY_GOAL, String(S.goal));
      }
      var startId = parseInt(row.start_id, 10);
      if (row.start_mode === START_MANUAL && CHAR_BY_ID[startId]) {
        S.startMode = START_MANUAL;
        S.startId = startId;
      } else if (row.start_mode === START_CONTINUE) {
        S.startMode = START_CONTINUE;
        if (CHAR_BY_ID[startId]) S.startId = startId;
      }
      saveStart();

      if (row.daily_date === todayKey() && S.daily) {
        var sessionIds = cloudNumbers(row.daily_ids, 300);
        if (!S.daily.sessionIds.length && sessionIds.length) {
          S.daily.sessionIds = sessionIds;
          S.daily.index = 0;
        }
        cloudNumbers(row.daily_done, 300).forEach(function (id) {
          if (S.daily.completedIds.indexOf(id) === -1) S.daily.completedIds.push(id);
        });
        writeDay();
      }
    } finally {
      cloudState.applying = false;
    }
  }

  function cloudPush(quiet) {
    if (cloudState.pushing) {
      cloudState.pending = true;
      return Promise.resolve(false);
    }
    var row = cloudRow();
    if (!row) return Promise.resolve(false);
    cloudState.pushing = true;
    cloudState.status = 'syncing';
    return Cloud.pushRow(row).then(function (res) {
      cloudState.pushing = false;
      cloudState.status = res && res.ok ? 'ok' : 'fail';
      if (!res || !res.ok) cloudState.lastError = Cloud.messageOf(res && res.code ? res.code : 'unknown');
      if (cloudState.pending) {
        cloudState.pending = false;
        return cloudPush(true);
      }
      return !!(res && res.ok);
    }, function () {
      cloudState.pushing = false;
      cloudState.status = 'fail';
      cloudState.lastError = Cloud.messageOf('offline');
      if (cloudState.pending) { cloudState.pending = false; return cloudPush(true); }
      return false;
    });
  }

  function cloudPull(quiet) {
    if (!cloudSession()) return Promise.resolve(false);
    cloudState.status = 'syncing';
    if (!quiet && S.view === 'home') paint(true);
    return Cloud.fetchRow().then(function (res) {
      if (!res || !res.ok) {
        cloudState.status = 'fail';
        cloudState.lastError = Cloud.messageOf(res && res.code ? res.code : 'unknown');
        return false;
      }
      applyCloudRow(res.row);
      cloudState.status = 'ok';
      return true;
    }, function () {
      cloudState.status = 'fail';
      cloudState.lastError = Cloud.messageOf('offline');
      return false;
    }).then(function (ok) {
      // 합친 결과를 클라우드에도 반영해 두 기기가 같은 상태가 되게 한다.
      if (!ok) return false;
      return cloudPush(true).then(function () { return true; });
    });
  }

  /* ---- 화면 ---- */
  function cloudBar() {
    if (!Cloud || !Cloud.configured) return '';
    var session = cloudSession();
    if (!session) {
      return '<button type="button" class="cloud-bar" data-cloud-act="open">'
        + '<span class="cloud-mark" aria-hidden="true">&#9729;</span>'
        + '<span class="cloud-text"><b>클라우드 동기화</b><small>로그인하면 다른 기기에서도 이어서 공부해요</small></span>'
        + '<span class="cloud-go" aria-hidden="true">' + ICON.arrow + '</span>'
        + '</button>';
    }
    var state = cloudState.status === 'syncing' ? ' is-syncing'
      : cloudState.status === 'fail' ? ' is-fail' : ' is-on';
    return '<div class="cloud-bar' + state + '">'
      + '<span class="cloud-dot" aria-hidden="true"></span>'
      + '<span class="cloud-text"><b>@' + esc(session.id) + '</b><small>' + esc(cloudStatusText()) + '</small></span>'
      + '<span class="cloud-actions">'
      + '<button type="button" class="cloud-link" data-cloud-act="sync">지금 동기화</button>'
      + '<button type="button" class="cloud-link" data-cloud-act="logout">로그아웃</button>'
      + '</span>'
      + '</div>';
  }

  function cloudModalEl() { return document.getElementById('cloudModal'); }

  function cloudModalOpen() {
    var modal = cloudModalEl();
    return !!(modal && !modal.hidden);
  }

  function cloudSetError(text) {
    var el = document.getElementById('cloudError');
    if (!el) return;
    el.textContent = text || '';
  }

  function cloudSetMode(mode) {
    cloudState.modalMode = mode === 'signup' ? 'signup' : 'login';
    var login = document.getElementById('cloudTabLogin');
    var signup = document.getElementById('cloudTabSignup');
    var submit = document.getElementById('cloudSubmit');
    if (login) {
      login.classList.toggle('on', cloudState.modalMode === 'login');
      login.setAttribute('aria-selected', String(cloudState.modalMode === 'login'));
    }
    if (signup) {
      signup.classList.toggle('on', cloudState.modalMode === 'signup');
      signup.setAttribute('aria-selected', String(cloudState.modalMode === 'signup'));
    }
    if (submit) submit.textContent = cloudState.modalMode === 'signup' ? '회원가입' : '로그인';
    cloudSetError('');
  }

  function cloudOpenModal(mode) {
    var modal = cloudModalEl();
    if (!modal) return;
    cloudSetMode(mode || 'login');
    modal.hidden = false;
    document.body.classList.add('cloud-open');
    var input = document.getElementById('cloudId');
    setTimeout(function () { if (input) { try { input.focus(); } catch (e) {} } }, 80);
  }

  function cloudCloseModal() {
    var modal = cloudModalEl();
    if (!modal) return;
    modal.hidden = true;
    document.body.classList.remove('cloud-open');
    var pw = document.getElementById('cloudPw');
    if (pw) pw.value = '';
    cloudSetError('');
  }

  function cloudBusy(on) {
    var submit = document.getElementById('cloudSubmit');
    if (!submit) return;
    submit.disabled = !!on;
    submit.textContent = on ? '잠시만요…' : (cloudState.modalMode === 'signup' ? '회원가입' : '로그인');
  }

  function cloudSubmit() {
    if (!Cloud) return;
    var idEl = document.getElementById('cloudId');
    var pwEl = document.getElementById('cloudPw');
    var id = idEl ? idEl.value : '';
    var pw = pwEl ? pwEl.value : '';

    if (!Cloud.validId(id)) {
      cloudSetError(Cloud.messageOf('invalid_id'));
      if (idEl) { try { idEl.focus(); } catch (e) {} }
      return;
    }
    if (String(pw).length < 6) {
      cloudSetError(Cloud.messageOf('weak_password'));
      if (pwEl) { try { pwEl.focus(); } catch (e) {} }
      return;
    }

    cloudSetError('');
    cloudBusy(true);
    var signingUp = cloudState.modalMode === 'signup';
    var run = signingUp ? Cloud.signUp(id, pw) : Cloud.signIn(id, pw);

    run.then(function (res) {
      if (!res || !res.ok) {
        cloudBusy(false);
        cloudSetError(Cloud.messageOf(res && res.code ? res.code : 'unknown'));
        return;
      }
      cloudBusy(false);
      cloudCloseModal();
      cloudState.status = 'syncing';
      if (S.view === 'home') paint(true);
      toast('@' + res.session.id + ' 계정에 연결했어요. 기록을 맞추는 중…');
      cloudPull(false).then(function (ok) {
        if (S.view !== 'home') paint(false);
        else paint(true);
        toast(ok
          ? '클라우드와 기록을 맞췄어요. 이제 어느 기기에서든 이어서 공부할 수 있어요.'
          : (cloudState.lastError || '지금은 클라우드에 연결하지 못했어요. 기록은 이 기기에 그대로 있어요.'));
      });
    }, function () {
      cloudBusy(false);
      cloudSetError(Cloud.messageOf('offline'));
    });
  }

  function cloudLogout() {
    if (!Cloud) return;
    if (cloudState.timer) { clearTimeout(cloudState.timer); cloudState.timer = null; }
    Cloud.signOut();
    cloudState.status = '';
    cloudState.lastError = '';
    if (S.view === 'home') paint(true);
    toast('로그아웃했어요. 학습 기록은 이 기기에 그대로 남아 있어요.');
  }

  function cloudSyncNow() {
    if (!cloudSession()) { cloudOpenModal('login'); return; }
    cloudState.status = 'syncing';
    if (S.view === 'home') paint(true);
    cloudPull(false).then(function (ok) {
      if (S.view === 'home') paint(true);
      toast(ok ? '클라우드와 동기화했어요.' : (cloudState.lastError || '지금은 동기화하지 못했어요.'));
    });
  }

  (function cloudBind() {
    var modal = cloudModalEl();
    if (!modal) return;
    modal.addEventListener('click', function (event) {
      if (event.target === modal) cloudCloseModal();
    });
    modal.addEventListener('keydown', function (event) {
      if (event.key === 'Enter') {
        event.preventDefault();
        cloudSubmit();
      }
    });
  })();

  document.addEventListener('click', function (event) {
    var node = event.target;
    var btn = node && node.closest ? node.closest('[data-cloud-act]') : null;
    if (!btn || btn.disabled) return;
    var act = btn.getAttribute('data-cloud-act');
    if (act === 'open') { event.preventDefault(); cloudOpenModal('login'); }
    else if (act === 'close') { cloudCloseModal(); }
    else if (act === 'mode') { cloudSetMode(btn.getAttribute('data-mode')); }
    else if (act === 'submit') { cloudSubmit(); }
    else if (act === 'sync') { cloudSyncNow(); }
    else if (act === 'logout') { cloudLogout(); }
  });

  /* ---------------- 시작 ---------------- */
  loadVocab();
  loadLearned();
  loadSettings();
  loadDay();
  render();

  /* 클라우드에 로그인해 둔 상태라면 조용히 최신 기록을 받아 와서 합친다. */
  if (Cloud && cloudSession()) {
    cloudState.status = 'syncing';
    if (S.view === 'home') paint(true);
    Cloud.restore().then(function (session) {
      if (!session) {
        cloudState.status = '';
        if (S.view === 'home') paint(true);
        return;
      }
      return cloudPull(true).then(function (ok) {
        if (S.view === 'home') paint(true);
        if (!ok) toast('지금은 클라우드에 연결하지 못했어요. 기록은 이 기기에 그대로 있어요.');
      });
    });
  }
})();
