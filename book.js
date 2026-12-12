/* 韩语课本 · 单词块、七单位播放器、扁平目录、跟随播放、文字模式 */
(function () {
  "use strict";

  var BOOK = window.BOOK_TEXT;
  if (!BOOK || !BOOK.lessons) return;

  var $ = function (id) { return document.getElementById(id); };
  var WORD_BOOK = (window.BOOKS && window.BOOKS[0]) || null;
  var LS_PROGRESS = "hangeul_book_progress_v1";
  var LS_WRONG = "hangeul_book_wrong_v1";
  var LS_PLAYER = "hangeul_player_v1";
  var LS_TAB = "hangeul_tab_v1";
  var LS_THEME = "hangeul_theme_v1";
  var LS_TEXT = "hangeul_book_text_v1";
  var TEXT_MODES = ["ko", "cn", "both"];
  var TEXT_MODE_LABELS = { ko: "韩文", cn: "中文", both: "韩中" };
  var THEME_LIST = [
    { name: "奶油", dots: ["#F7F2E7", "#F0DA5A", "#33342F"] },
    { name: "清爽", dots: ["#F2F4F2", "#50B56A", "#222222"] },
    { name: "青柠", dots: ["#F7F7F7", "#CDFE67", "#252726"] },
    { name: "夜紫", dots: ["#F3EDFF", "#6E3BFF", "#FFC635"] },
    { name: "莓果", dots: ["#F7F7FD", "#FF9BB3", "#6353AC"] },
    { name: "复古", dots: ["#F3EDD1", "#E24B2A", "#0F1616"] },
    { name: "电紫", dots: ["#F6F1FF", "#7850EE", "#1F1244"] },
    { name: "旅行", dots: ["#F9F2EF", "#F98C53", "#3A2E2A"] }
  ];
  var THEME_MODES = ["day", "night"];
  var THEME_MODE_LABELS = { day: "日间", night: "夜间" };
  var LS_THEME_MODE = "hangeul_daynight_v1";
  var UNIT_LABELS = [
    "单词", "语法和表达方式 1", "口语 1", "语法和表达方式 2",
    "口语 2", "听力 1", "听力 2"
  ];
  var CACHE_NAME = "book-audio-v1";
  var lastWordScrollKey = "";

  function currentTheme() {
    var t = parseInt(document.documentElement.dataset.theme || "0", 10);
    return (isNaN(t) || t < 0 || t >= THEME_LIST.length) ? 0 : t;
  }
  function currentMode() {
    var m = document.documentElement.dataset.mode;
    if (m === "day" || m === "night") return m;
    try { m = localStorage.getItem(LS_THEME_MODE); } catch (e) {}
    return m === "night" ? "night" : "day";
  }
  function modeLabel() { return THEME_MODE_LABELS[currentMode()] || "日间"; }
  function applyMode(mode) {
    if (THEME_MODES.indexOf(mode) < 0) mode = "day";
    document.documentElement.dataset.mode = mode;
    document.documentElement.style.colorScheme = mode === "night" ? "dark" : "light";
    try { localStorage.setItem(LS_THEME_MODE, mode); } catch (e) {}
    renderThemeCards();
  }
  function themeSwatchesHtml() {
    return THEME_LIST.map(function (t, i) {
      return '<button type="button" class="theme-swatch" data-theme="' + i + '" title="' + t.name + '">' +
        '<span class="theme-dots"><i style="background:' + t.dots[0] + '"></i>' +
        '<i style="background:' + t.dots[1] + '"></i><i style="background:' + t.dots[2] + '"></i></span>' +
        '<span class="theme-name">' + t.name + '</span></button>';
    }).join("");
  }
  function renderThemeCards() {
    var cur = currentTheme();
    var box = $("themeSwatches");
    if (box) {
      box.innerHTML = themeSwatchesHtml();
      box.querySelectorAll(".theme-swatch").forEach(function (b) {
        b.classList.toggle("active", parseInt(b.dataset.theme, 10) === cur);
        b.addEventListener("click", function () {
          applyTheme(parseInt(b.dataset.theme, 10));
          hideThemePop();
        });
      });
    }
    var modes = $("themeModes");
    if (modes) {
      modes.querySelectorAll("button").forEach(function (b) {
        b.classList.toggle("active", b.dataset.mode === currentMode());
      });
    }
    if ($("themeName")) $("themeName").textContent = THEME_LIST[cur].name + " · " + modeLabel();
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) {
      var bg = getComputedStyle(document.documentElement).getPropertyValue("--bg").trim();
      if (bg) meta.setAttribute("content", bg);
    }
  }
  function showThemePop() {
    var pop = $("themePop");
    if (!pop) return;
    renderThemeCards();
    pop.classList.remove("hidden");
    var btn = $("themeBtn");
    if (btn) btn.setAttribute("aria-expanded", "true");
  }
  function hideThemePop() {
    var pop = $("themePop");
    if (!pop) return;
    pop.classList.add("hidden");
    var btn = $("themeBtn");
    if (btn) btn.setAttribute("aria-expanded", "false");
  }
  function applyTheme(i) {
    if (isNaN(i) || i < 0 || i >= THEME_LIST.length) i = 0;
    document.documentElement.dataset.theme = String(i);
    try { localStorage.setItem(LS_THEME, String(i)); } catch (e) {}
    renderThemeCards();
  }

  var APP_VIEWS = ["home", "studyView", "quizView", "summaryView", "wrongbookView"];
  var BVIEWS = ["bookHome", "bookLesson", "reciteView", "dictateView"];
  var lessons = BOOK.lessons.slice().sort(function (a, b) { return a.n - b.n; });
  var lessonMap = {};
  lessons.forEach(function (l) { lessonMap[l.n] = l; });
  var tracks = BOOK.tracks.slice().sort(function (a, b) {
    return a.lesson - b.lesson || a.seq - b.seq;
  });
  var trackMap = {};
  tracks.forEach(function (t) { trackMap[t.lesson + ":" + t.seq] = t; });

  var state = {
    view: "",
    lesson: 1,
    sectionIndex: 0,
    grammarLesson: 0,
    grammarQuery: "",
    textMode: readTextMode(),
    wordTextMode: readWordTextMode(),
    wordOrder: "seq",
    wordRepeat: 1,
    wordQueue: null,
    recite: null,
    dictate: null
  };
  var dlState = {};
  var P = readJSON(LS_PLAYER, { lesson: 1, unit: 0, item: 0, time: 0, rate: 1, loop: "lesson", follow: true });
  if (P.loop === "list") P.loop = "lesson";
  if (P.loop === "one") P.loop = "unit";
  if (["lesson", "unit", "off"].indexOf(P.loop) < 0) P.loop = "lesson";
  if (P.follow == null) P.follow = true;
  if (P.rate == null) P.rate = 1;
  if (!P.hasOwnProperty("unit") || P.unit == null) P.unit = 0;
  if (P.extra === undefined) P.extra = null;
  if (!lessonMap[P.lesson]) { P.lesson = 1; P.unit = 0; P.item = 0; P.time = 0; P.extra = null; }

  // ------------------------------------------------------------ 小工具
  function readJSON(key, def) {
    try {
      var v = JSON.parse(localStorage.getItem(key) || "null");
      return (v && typeof v === "object") ? v : def;
    } catch (e) { return def; }
  }
  function writeJSON(key, val, silent) {
    try { localStorage.setItem(key, JSON.stringify(val)); } catch (e) {}
    if (!silent) {
      try { window.dispatchEvent(new CustomEvent("hangeul:data-changed")); } catch (e) {}
    }
  }
  function readTextMode() {
    var v = null;
    try { v = localStorage.getItem(LS_TEXT); } catch (e) {}
    return (v === "ko" || v === "cn" || v === "both") ? v : "both";
  }
  function saveTextMode() {
    try { localStorage.setItem(LS_TEXT, state.textMode); } catch (e) {}
  }
  function readWordTextMode() {
    var v = null;
    try { v = localStorage.getItem("hangeul_book_word_text_v1"); } catch (e) {}
    return (v === "ko" || v === "cn" || v === "both") ? v : "both";
  }
  function saveWordTextMode() {
    try { localStorage.setItem("hangeul_book_word_text_v1", state.wordTextMode); } catch (e) {}
  }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function hash(s) {
    var h = 5381;
    s = String(s || "");
    for (var i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
    return (h >>> 0).toString(36);
  }
  function fmt(sec) {
    sec = Math.max(0, Math.floor(sec || 0));
    var m = Math.floor(sec / 60);
    var s = sec % 60;
    return m + ":" + (s < 10 ? "0" : "") + s;
  }
  function normText(s) {
    return String(s || "").replace(/[^\uAC00-\uD7A3\u3131-\u318E\u4E00-\u9FFF0-9a-zA-Z]/g, "").toLowerCase();
  }
  function tracksFor(n) {
    return tracks.filter(function (t) { return t.lesson === Number(n); });
  }
  function curLesson() { return lessonMap[state.lesson]; }
  function curSection() {
    var L = curLesson();
    return L ? L.sections[state.sectionIndex] : null;
  }
  function rowKey(lesson, sectionId, index, ko) {
    return "l" + lesson + ":" + sectionId + ":" + index + ":" + hash(ko);
  }
  function toast(msg) {
    var t = document.createElement("div");
    t.className = "bk-toast";
    t.textContent = msg;
    document.body.appendChild(t);
    setTimeout(function () { if (t.parentNode) t.parentNode.removeChild(t); }, 2400);
  }

  // ------------------------------------------------------------ 语音合成
  var koVoice = null;
  function refreshVoices() {
    if (!("speechSynthesis" in window)) return;
    try {
      var vs = window.speechSynthesis.getVoices() || [];
      for (var i = 0; i < vs.length; i++) {
        if (/^ko/i.test(vs[i].lang || "")) { koVoice = vs[i]; return; }
      }
    } catch (e) {}
  }
  if ("speechSynthesis" in window) {
    refreshVoices();
    try { window.speechSynthesis.onvoiceschanged = refreshVoices; } catch (e) {}
  }
  function speakKo(text, cb) {
    if (!("speechSynthesis" in window)) { if (cb) cb(false); return false; }
    try {
      window.speechSynthesis.cancel();
      var u = new SpeechSynthesisUtterance(text);
      u.lang = "ko-KR";
      if (koVoice) u.voice = koVoice;
      u.rate = 0.9;
      u.onend = function () { if (cb) cb(true); };
      u.onerror = function () { if (cb) cb(false); };
      window.speechSynthesis.speak(u);
      return true;
    } catch (e) { if (cb) cb(false); return false; }
  }

  // ------------------------------------------------------------ 单位与队列
  function unitsFor(n) {
    var L = lessonMap[n];
    if (!L) return [];
    var gs = L.sections.filter(function (s) { return s.type === "grammar"; });
    var ss = L.sections.filter(function (s) { return s.type === "speaking"; });
    var ls = L.sections.filter(function (s) { return s.type === "listening"; });
    return [
      { label: UNIT_LABELS[0], section: null, kind: "word" },
      { label: UNIT_LABELS[1], section: gs[0] || null, kind: "grammar" },
      { label: UNIT_LABELS[2], section: ss[0] || null, kind: "speaking" },
      { label: UNIT_LABELS[3], section: gs[1] || null, kind: "grammar" },
      { label: UNIT_LABELS[4], section: ss[1] || null, kind: "speaking" },
      { label: UNIT_LABELS[5], section: ls[0] || null, kind: "listening" },
      { label: UNIT_LABELS[6], section: ls[1] || null, kind: "listening" }
    ];
  }
  function wordsFor(n) {
    if (!WORD_BOOK || !WORD_BOOK.words) return [];
    return WORD_BOOK.words.filter(function (w) { return Number(w.lesson) === Number(n); });
  }
  function wordSources(w) {
    return ["audio_krdict/" + w.id + ".mp3", "audio/" + w.id + ".m4a"];
  }
  function ensureWordQueue(n) {
    if (state.wordQueue && state.wordQueue.lesson === n && state.wordQueue.order === state.wordOrder) {
      return state.wordQueue.items;
    }
    var arr = wordsFor(n).map(function (w, i) { return { w: w, i: i }; });
    if (state.wordOrder === "rev") arr.reverse();
    if (state.wordOrder === "rand") {
      for (var i = arr.length - 1; i > 0; i--) {
        var j = Math.floor(Math.random() * (i + 1));
        var t = arr[i]; arr[i] = arr[j]; arr[j] = t;
      }
    }
    state.wordQueue = { lesson: n, order: state.wordOrder, items: arr };
    return arr;
  }
  function unitItems(n, ui) {
    var units = unitsFor(n);
    var u = units[ui];
    if (!u) return [];
    if (u.kind === "word") {
      return ensureWordQueue(n).map(function (x) {
        return { type: "word", word: x.w, label: x.w.word, srcs: wordSources(x.w) };
      });
    }
    if (!u.section) return [];
    return (u.section.trackSeq || []).map(function (seq) {
      var t = trackMap[n + ":" + seq];
      return t ? { type: "track", track: t, label: t.label, srcs: [t.file] } : null;
    }).filter(Boolean);
  }
  function unitLabel(n, ui) {
    var units = unitsFor(n);
    return units[ui] ? units[ui].label : "";
  }
  function unitIndexForSection(n, si) {
    var units = unitsFor(n);
    var sec = lessonMap[n] ? lessonMap[n].sections[si] : null;
    for (var i = 1; i < units.length; i++) {
      if (units[i].section === sec) return i;
    }
    return -1;
  }
  function currentItems() {
    if (P.unit == null || P.unit < 0) return [];
    return unitItems(P.lesson, P.unit);
  }
  function currentItem() {
    if (P.extra) {
      var sec = lessonMap[P.lesson] && lessonMap[P.lesson].sections[P.extra.si];
      var t = sec && trackMap[P.lesson + ":" + P.extra.seq];
      return t ? { type: "track", track: t, label: t.label, srcs: [t.file] } : null;
    }
    var items = currentItems();
    return items[P.item] || null;
  }
  function currentTrack() {
    var item = currentItem();
    return item && item.track ? item.track : null;
  }
  function currentLabel() {
    var item = currentItem();
    if (!item) return "—";
    if (item.track) return item.track.label;
    return item.word ? item.word.word : "—";
  }

  // ------------------------------------------------------------ 播放器

  var audio = new Audio();
  audio.preload = "metadata";
  audio.setAttribute("playsinline", "");
  var pendingSeek = P.time || 0;
  var saveTimer = null;
  var autoScroll = false;

  function absUrl(f) { return new URL(f, location.href).href; }

  function savePlayerNow() {
    writeJSON(LS_PLAYER, {
      lesson: P.lesson, unit: P.unit, item: P.item, time: audio.currentTime || 0,
      rate: P.rate, loop: P.loop, follow: P.follow, extra: P.extra || null
    }, true);
  }
  function savePlayerSoon() {
    if (saveTimer) return;
    saveTimer = setTimeout(function () { saveTimer = null; savePlayerNow(); }, 1500);
  }
  function updateMediaSession() {
    if (!("mediaSession" in navigator)) return;
    var label = currentLabel();
    var lesson = P.lesson;
    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: label,
        artist: (lesson ? "第 " + lesson + " 课" : "预备 / 附录") + " · 首尔大学韩国语 1",
        album: "课本"
      });
    } catch (e) {}
  }
  function loadItem(autoplay, seekTo) {
    var item = currentItem();
    if (!item) {
      if (P.unit === 0) return;
      toast("本板块没有音频");
      return;
    }
    P.srcIndex = 0;
    pendingSeek = seekTo || 0;
    try { audio.pause(); } catch (e) {}
    audio.src = item.srcs[0];
    audio.load();
    audio.playbackRate = P.rate;
    updatePlayerUI();
    updateMediaSession();
    updatePlayingClasses();
    savePlayerNow();
    if (autoplay) {
      var p = audio.play();
      if (p && p.catch) p.catch(function () { toast("无法播放，检查网络或重新下载本课"); });
    }
    renderDirectory();
    if (P.follow) setTimeout(scrollToCurrent, 80);
  }
  function playUnit(n, ui, itemIndex, autoplay, seekTo) {
    if (!lessonMap[n]) return;
    var units = unitsFor(n);
    if (!units[ui]) return;
    var items = unitItems(n, ui);
    if (!items.length) {
      toast("本板块没有音频，可看正文或手动朗读");
      return;
    }
    P.lesson = n;
    P.unit = ui;
    P.item = Math.max(0, Math.min(itemIndex || 0, items.length - 1));
    P.extra = null;
    P.wordPlay = 0;
    state.lesson = n;
    if (units[ui].section) {
      var si = lessonMap[n].sections.indexOf(units[ui].section);
      if (si >= 0) state.sectionIndex = si;
    }
    loadItem(autoplay !== false, seekTo);
  }
  function playExtra(n, si, autoplay) {
    var L = lessonMap[n];
    var sec = L && L.sections[si];
    if (!sec || !sec.trackSeq || !sec.trackSeq.length) return;
    P.lesson = n;
    P.unit = null;
    P.extra = { si: si, seq: sec.trackSeq[0] };
    P.item = 0;
    state.lesson = n;
    state.sectionIndex = si;
    loadItem(autoplay !== false, 0);
  }
  function nextPlayableUnit(n, from, dir) {
    var units = unitsFor(n);
    for (var k = 1; k <= units.length; k++) {
      var i = (from + dir * k + units.length * 2) % units.length;
      if (unitItems(n, i).length) return i;
    }
    return -1;
  }
  function nextItem(auto) {
    if (P.extra) { try { audio.pause(); } catch (e) {} updatePlayerUI(); return; }
    var items = currentItems();
    if (!items.length) return;
    if (P.unit === 0 && P.wordPlay + 1 < state.wordRepeat) {
      P.wordPlay++;
      loadItem(true);
      return;
    }
    if (P.item + 1 < items.length) {
      P.item++;
      P.wordPlay = 0;
      loadItem(true);
      return;
    }
    if (P.loop === "unit") {
      P.item = 0;
      P.wordPlay = 0;
      loadItem(true);
      return;
    }
    if (P.loop === "off") {
      try { audio.pause(); } catch (e) {}
      updatePlayerUI();
      return;
    }
    var next = nextPlayableUnit(P.lesson, P.unit == null ? 0 : P.unit, 1);
    if (next < 0) { try { audio.pause(); } catch (e) {} updatePlayerUI(); return; }
    P.unit = next;
    P.item = 0;
    P.wordPlay = 0;
    loadItem(true);
  }
  function nextUnit() {
    if (P.extra) { P.extra = null; }
    var units = unitsFor(P.lesson);
    var from = P.unit == null ? 0 : P.unit;
    var next = nextPlayableUnit(P.lesson, from, 1);
    if (next < 0) return;
    P.unit = next;
    P.item = 0;
    P.wordPlay = 0;
    loadItem(true);
  }
  function prevUnit() {
    if (audio.currentTime > 3) { audio.currentTime = 0; return; }
    if (P.extra) { P.extra = null; }
    var from = P.unit == null ? 0 : P.unit;
    var prev = nextPlayableUnit(P.lesson, from, -1);
    if (prev < 0) return;
    P.unit = prev;
    P.item = 0;
    P.wordPlay = 0;
    loadItem(true);
  }
  function setLoop() {
    P.loop = P.loop === "lesson" ? "unit" : (P.loop === "unit" ? "off" : "lesson");
    savePlayerNow();
    updatePlayerUI();
  }
  function setRate() {
    var opts = [0.5, 0.75, 1, 1.25];
    var i = opts.indexOf(P.rate);
    P.rate = opts[(i + 1) % opts.length];
    audio.playbackRate = P.rate;
    savePlayerNow();
    updatePlayerUI();
  }
  function updatePlayerUI() {
    var item = currentItem();
    var unitName = P.extra ? "发音" : (P.unit == null ? "单词" : unitLabel(P.lesson, P.unit));
    if ($("plTitle")) $("plTitle").textContent = currentLabel();
    if ($("plSub")) $("plSub").textContent = "第" + P.lesson + "课 · " + unitName;
    if ($("plPlay")) $("plPlay").textContent = audio.paused ? "▶" : "⏸";
    if ($("plSpeed")) $("plSpeed").textContent = P.rate + "×";
    if ($("plLoop")) {
      $("plLoop").textContent = P.loop === "lesson" ? "整课循环" : (P.loop === "unit" ? "本单元循环" : "关闭");
      $("plLoop").classList.toggle("on", P.loop !== "off");
    }
    var dur = isFinite(audio.duration) ? audio.duration : (item && item.track ? item.track.dur : 0);
    if ($("plDur")) $("plDur").textContent = fmt(dur);
    if ($("plCur")) $("plCur").textContent = fmt(audio.currentTime || 0);
    if ($("plSeek") && dur > 0) $("plSeek").value = Math.round((audio.currentTime || 0) / dur * 1000);
    updateMini();
    updateFollowButton();
    updateDlButton();
  }
  function updatePlayerBarVisibility() {
    var bar = $("playerBar");
    if (!bar) return;
    var on = state.view === "bookLesson";
    bar.classList.toggle("hidden", !on);
    document.body.classList.toggle("has-playerbar", on);
    if (!on) closeDirectory();
    updateFollowButton();
  }
  function updateMini() {
    var bar = $("miniBar");
    if (!bar) return;
    var hidden = (!currentItem() || audio.paused || state.view === "bookLesson");
    bar.classList.toggle("hidden", hidden);
    document.body.classList.toggle("has-mini", !hidden);
    if (hidden) return;
    $("miniTitle").textContent = "第" + P.lesson + "课 · " + currentLabel();
    $("miniPlay").textContent = audio.paused ? "▶" : "⏸";
  }
  function initMediaSession() {
    if (!("mediaSession" in navigator)) return;
    try {
      navigator.mediaSession.setActionHandler("play", function () { audio.play(); });
      navigator.mediaSession.setActionHandler("pause", function () { audio.pause(); });
      navigator.mediaSession.setActionHandler("previoustrack", prevUnit);
      navigator.mediaSession.setActionHandler("nexttrack", nextUnit);
      navigator.mediaSession.setActionHandler("seekto", function (d) {
        if (d && d.seekTime != null) { try { audio.currentTime = d.seekTime; } catch (e) {} }
      });
    } catch (e) {}
  }

  // ------------------------------------------------------------ 跟随播放
  function currentSectionBlock() {
    var item = currentItem();
    var si = P.extra ? P.extra.si : (item && item.track ? lessonMap[P.lesson].sections.indexOf(
      (lessonMap[P.lesson].sections.filter(function (s) { return (s.trackSeq || []).indexOf(item.track.seq) >= 0; })[0])
    ) : -1);
    if (si >= 0) return document.getElementById("bk-sec-" + P.lesson + "-" + si);
    if (P.unit === 0) return $("bk-word-unit");
    return null;
  }
  function scrollTarget() {
    if (state.view !== "bookLesson" || P.lesson !== state.lesson || !P.follow) return null;
    if (P.unit === 0) return $("bk-word-unit");
    if (P.extra) return $("bk-sec-" + P.lesson + "-" + P.extra.si);
    var item = currentItem();
    var block = currentSectionBlock();
    if (!block) return null;
    if (item && item.track && item.track.label) {
      var want = normText(item.track.label);
      var groups = block.querySelectorAll(".bk-group");
      for (var i = 0; i < groups.length; i++) {
        if (want && normText(groups[i].textContent).indexOf(want) >= 0) return groups[i];
      }
    }
    return block;
  }
  function scrollToCurrent() {
    if ($("dirSheet") && !$("dirSheet").classList.contains("hidden")) return;
    var target = scrollTarget();
    if (!target) return;
    autoScroll = true;
    try { target.scrollIntoView({ block: "start", behavior: "smooth" }); } catch (e) { window.scrollTo(0, target.offsetTop); }
    setTimeout(function () { autoScroll = false; }, 800);
  }
  function updateFollowButton() {
    var b = $("bkFollow");
    var ball = $("followBall");
    if (b) {
      b.textContent = P.follow ? "跟随播放" : "跟随已暂停 · 回到当前";
      b.classList.toggle("paused", !P.follow);
    }
    if (ball) {
      var show = state.view === "bookLesson" && !P.follow;
      ball.classList.toggle("hidden", !show);
    }
  }
  function userScrolled() {
    if (autoScroll || !P.follow) return;
    P.follow = false;
    savePlayerNow();
    updateFollowButton();
  }
  function toggleFollow() {
    P.follow = !P.follow;
    savePlayerNow();
    updateFollowButton();
    if (P.follow) scrollToCurrent();
  }

  // ------------------------------------------------------------ 课页渲染
  function selectedTextLabel() { return TEXT_MODE_LABELS[state.textMode] || "韩中"; }
  function renderTextModeButtons() {
    var box = $("bkTextModes");
    if (!box) return;
    box.querySelectorAll("button").forEach(function (b) {
      b.classList.toggle("active", b.dataset.mode === state.textMode);
    });
  }
  function setTextMode(mode) {
    if (TEXT_MODES.indexOf(mode) < 0) return;
    var si = state.sectionIndex;
    state.textMode = mode;
    saveTextMode();
    renderLesson();
    renderTextModeButtons();
    var target = (si >= 0 && $("bk-sec-" + state.lesson + "-" + si)) || $("bk-word-unit");
    if (target) { try { target.scrollIntoView({ block: "start" }); } catch (e) {} }
  }
  function rowsHtml(sec, si) {
    var html = "";
    var lastGroup = "";
    sec.rows.forEach(function (r, i) {
      if (r.kind === "marker") {
        html += '<div class="bk-marker">' + esc(r.cn || r.ko) + "</div>";
        return;
      }
      if (r.group && r.group !== lastGroup) {
        lastGroup = r.group;
        html += '<div class="bk-group" data-group="' + esc(r.group) + '">' + esc(r.group) + "</div>";
      }
      html += '<div class="bk-line"><div class="txt">';
      if (state.textMode !== "cn" && r.ko) html += '<div class="ko">' + esc(r.ko) + "</div>";
      if (state.textMode !== "ko" && r.cn) html += '<div class="cn">' + esc(r.cn) + "</div>";
      html += "</div>";
      if (r.ko) html += '<button class="spk" data-action="speak-row" data-si="' + si + '" data-i="' + i + '">🔊</button>';
      html += "</div>";
    });
    return html;
  }
  function sectionBlock(n, sec, si) {
    var tracksForSec = (sec.trackSeq || []).map(function (seq) { return trackMap[n + ":" + seq]; }).filter(Boolean);
    var first = tracksForSec[0];
    var isExtra = sec.type === "extra";
    var isReading = sec.type === "reading";
    var canPlay = tracksForSec.length > 0 && !isReading;
    var html = '<div class="bk-card bk-unit' + (isExtra ? " bk-pron" : "") + '" data-si="' + si + '" id="bk-sec-' + n + "-" + si + '">';
    html += '<div class="bk-sec-head"><div class="bk-sec-title-wrap"><div class="sec-title">' + esc(sec.title) + "</div>" +
      '<div class="sec-meta">' +
      (canPlay ? fmt(first.dur) + " · 音轨 " + first.seq : (sec.rows.length ? "无教材音频 · 可朗读" : "音频")) +
      "</div></div>";
    if (canPlay && !isExtra) {
      html += '<button class="bk-btn primary" data-action="play-unit" data-si="' + si + '" title="播放本板块">▶</button>';
    } else if (canPlay && isExtra) {
      html += '<button class="bk-btn primary" data-action="play-extra" data-si="' + si + '" title="播放发音">▶</button>';
    } else if (sec.rows.length) {
      html += '<button class="bk-btn" data-action="speak-section" data-si="' + si + '">🔊 朗读</button>';
    }
    html += "</div>";
    if (sec.rows.length) {
      html += '<div class="bk-sec-actions">' +
        '<button class="bk-btn" data-action="recite" data-si="' + si + '">背诵</button>' +
        '<button class="bk-btn" data-action="dictate" data-si="' + si + '">听写</button>' +
        "</div>";
    }
    if (isReading && sec.rows.length) {
      html += '<div class="bk-note">读写没有教材音频，可用「🔊 朗读」听系统韩语。</div>';
    }
    if (isExtra) {
      html += '<div class="bk-pron-list">';
      tracksForSec.forEach(function (t) {
        html += '<button class="bk-btn" data-action="play-extra-track" data-si="' + si + '" data-seq="' + t.seq + '">▶ ' + esc(t.label) + " · " + fmt(t.dur) + "</button>";
      });
      html += "</div>";
    } else {
      html += rowsHtml(sec, si);
    }
    html += "</div>";
    return html;
  }
  function wordBlock(n) {
    var words = wordsFor(n);
    var html = '<div class="bk-card bk-unit bk-word-unit" id="bk-word-unit">';
    html += '<div class="bk-sec-head"><div class="bk-sec-title-wrap"><div class="sec-title">单词</div>' +
      '<div class="sec-meta">' + words.length + " 词 · 每个词 " + state.wordRepeat + " 遍</div></div>" +
      '<button class="bk-btn primary" data-action="play-unit" data-si="word">▶</button></div>';
    html += '<div class="bk-word-settings">' +
      '<select id="bkWordOrder" aria-label="单词顺序">' +
        '<option value="seq"' + (state.wordOrder === "seq" ? " selected" : "") + ">顺序</option>" +
        '<option value="rev"' + (state.wordOrder === "rev" ? " selected" : "") + ">倒序</option>" +
        '<option value="rand"' + (state.wordOrder === "rand" ? " selected" : "") + ">随机</option>" +
      "</select>" +
      '<select id="bkWordRepeat" aria-label="每词遍数">' +
        [1,2,3,4,5].map(function (x) { return '<option value="' + x + '"' + (state.wordRepeat === x ? " selected" : "") + ">" + x + " 遍</option>"; }).join("") +
      "</select>" +
      '<select id="bkWordSpeed" aria-label="语速">' +
        [0.5,0.75,1,1.25].map(function (x) { return '<option value="' + x + '"' + (P.rate === x ? " selected" : "") + ">" + x + "×</option>"; }).join("") +
      "</select></div>";
    html += '<div class="bk-word-modes" id="bkWordModes">' +
      '<button type="button" data-word-mode="ko"' + (state.wordTextMode === "ko" ? ' class="active"' : "") + ">韩文</button>" +
      '<button type="button" data-word-mode="cn"' + (state.wordTextMode === "cn" ? ' class="active"' : "") + ">中文</button>" +
      '<button type="button" data-word-mode="both"' + (state.wordTextMode === "both" ? ' class="active"' : "") + ">韩中</button>" +
      "</div>";
    html += '<div class="bk-word-list word-mode-' + state.wordTextMode + '">';
    ensureWordQueue(n).forEach(function (x, i) {
      var w = x.w;
      html += '<div class="bk-word-row" data-wi="' + i + '">' +
        '<span class="bk-word-num">' + (i + 1) + "</span>" +
        '<span class="bk-word-ko">' + esc(w.word) + "</span>" +
        '<span class="bk-word-explain">' + esc(w.explain || "") + "</span></div>";
    });
    html += "</div></div>";
    return html;
  }
  function renderLesson() {
    var L = curLesson();
    if (!L) return;
    $("bkLessonTitle").textContent = "第" + L.n + "课 " + L.title;
    $("bkLessonSub").textContent = L.wordCount + " 词 · " + L.sections.filter(function (s) { return s.type !== "extra"; }).length + " 段";
    $("bookLesson").className = "bk-view mode-" + state.textMode;
    var html = wordBlock(L.n);
    L.sections.forEach(function (sec, si) {
      if (sec.type === "extra" && !(sec.trackSeq || []).length) return;
      html += sectionBlock(L.n, sec, si);
    });
    $("bkLessonContent").innerHTML = html;
    lastWordScrollKey = "";
    renderTextModeButtons();
    updateFollowButton();
    updateDlButton();
    updatePlayingClasses();
  }
  function updatePlayingClasses() {
    var content = $("bkLessonContent");
    if (!content) return;
    var unitSec = (P.unit != null && P.unit >= 1 && unitsFor(P.lesson)[P.unit]) ? unitsFor(P.lesson)[P.unit].section : null;
    var activeSi = unitSec ? lessonMap[P.lesson].sections.indexOf(unitSec) : -1;
    content.querySelectorAll(".bk-unit").forEach(function (el) {
      var si = parseInt(el.dataset.si, 10);
      var active = false;
      if (el.id === "bk-word-unit") active = P.unit === 0 && !P.extra;
      else if (P.extra && P.extra.si === si) active = true;
      else active = !P.extra && activeSi >= 0 && si === activeSi;
      el.classList.toggle("playing", !!active);
      el.querySelectorAll(".bk-group").forEach(function (g) { g.classList.remove("current"); });
      el.querySelectorAll(".bk-word-row").forEach(function (w) { w.classList.remove("current"); });
    });
    if (P.unit === 0 && !P.extra) {
      var row = content.querySelector('.bk-word-row[data-wi="' + P.item + '"]');
      if (row) {
        row.classList.add("current");
        var list = content.querySelector("#bk-word-unit .bk-word-list");
        var wk = P.lesson + ":" + P.item;
        if (list && lastWordScrollKey !== wk) {
          lastWordScrollKey = wk;
          var rr = row.getBoundingClientRect();
          var lr = list.getBoundingClientRect();
          var top = rr.top - lr.top + list.scrollTop;
          var target = top - (list.clientHeight - rr.height) / 2;
          var max = list.scrollHeight - list.clientHeight;
          if (list.scrollTo) list.scrollTo({ top: Math.max(0, Math.min(max, target)), behavior: "smooth" });
          else list.scrollTop = Math.max(0, Math.min(max, target));
        }
      }
    }
    var item = currentItem();
    if (item && item.track && item.track.label) {
      var block = content.querySelector("#bk-sec-" + P.lesson + "-" + (P.extra ? P.extra.si : state.sectionIndex));
      if (block) {
        var want = normText(item.track.label);
        block.querySelectorAll(".bk-group").forEach(function (g) {
          if (want && normText(g.textContent).indexOf(want) >= 0) g.classList.add("current");
        });
      }
    }
  }

  // ------------------------------------------------------------ 目录
  function directoryItems(n) {
    var list = [];
    unitsFor(n).forEach(function (u, i) {
      list.push({ kind: "unit", unit: i, label: "第" + n + "课-" + u.label });
    });
    var reading = lessonMap[n].sections.filter(function (s) { return s.type === "reading"; })[0];
    if (reading) {
      var rsi = lessonMap[n].sections.indexOf(reading);
      list.push({ kind: "reading", si: rsi, label: "第" + n + "课-读写" });
    }
    var extras = lessonMap[n].sections.map(function (s, i) { return { s: s, i: i }; })
      .filter(function (x) { return x.s.type === "extra" && (x.s.trackSeq || []).length; });
    extras.forEach(function (x) { list.push({ kind: "extra", si: x.i, label: "第" + n + "课-" + x.s.title }); });
    return list;
  }
  function renderDirectory() {
    var box = $("dirList");
    if (!box) return;
    var n = state.lesson;
    var html = "";
    if ($("dirTitle")) $("dirTitle").textContent = "第" + n + "课目录";
    directoryItems(n).forEach(function (it, idx) {
      var active = false;
      if (P.lesson === n) {
        if (it.kind === "unit") active = !P.extra && P.unit === it.unit;
        if (it.kind === "extra") active = !!(P.extra && P.extra.si === it.si);
      }
      html += '<button class="dir-item' + (active ? " active" : "") + '" data-dir="' + idx + '" data-kind="' + it.kind + '" data-si="' + (it.si == null ? "" : it.si) + '" data-unit="' + (it.unit == null ? "" : it.unit) + '">' +
        '<span class="dir-label">' + esc(it.label) + "</span>" +
        (it.kind === "reading" ? '<span class="dir-tag">仅正文</span>' : "") +
        "</button>";
    });
    box.innerHTML = html;
  }
  function openDirectory() {
    renderDirectory();
    var sheet = $("dirSheet");
    if (sheet) sheet.classList.remove("hidden");
  }
  function closeDirectory() {
    var sheet = $("dirSheet");
    if (sheet) sheet.classList.add("hidden");
  }

  // ------------------------------------------------------------ 首页
  function buildShell() {
    var nav = document.createElement("nav");
    nav.id = "tabbar";
    nav.innerHTML =
      '<button data-tab="words"><span class="ico">📚</span>单词</button>' +
      '<button data-tab="book"><span class="ico">📖</span>课本</button>';
    document.body.appendChild(nav);

    var themeBtn = document.createElement("button");
    themeBtn.id = "themeBtn";
    themeBtn.type = "button";
    themeBtn.title = "配色";
    themeBtn.setAttribute("aria-label", "配色");
    themeBtn.setAttribute("aria-expanded", "false");
    themeBtn.textContent = "🎨";
    document.body.appendChild(themeBtn);

    var themePop = document.createElement("div");
    themePop.id = "themePop";
    themePop.className = "hidden";
    themePop.innerHTML = '<div class="theme-head"><span>配色</span><span id="themeName"></span></div>' +
      '<div class="theme-modes" id="themeModes">' +
        '<button type="button" data-mode="day">日间</button>' +
        '<button type="button" data-mode="night">夜间</button>' +
      '</div>' +
      '<div class="theme-swatches" id="themeSwatches"></div>';
    document.body.appendChild(themePop);

    var mini = document.createElement("div");
    mini.id = "miniBar";
    mini.className = "hidden";
    mini.innerHTML = '<span id="miniTitle"></span>' +
      '<button id="miniPlay">⏸</button><button id="miniOpen">打开</button>';
    document.body.appendChild(mini);

    var bar = document.createElement("div");
    bar.id = "playerBar";
    bar.className = "hidden";
    bar.innerHTML =
      '<div class="pb-top"><span id="plTitle">—</span>' +
      '<span class="pb-time"><span id="plCur">0:00</span> / <span id="plDur">0:00</span></span></div>' +
      '<div class="pb-sub" id="plSub"></div>' +
      '<input type="range" id="plSeek" min="0" max="1000" value="0">' +
      '<div class="pb-controls">' +
        '<button id="plLoop" class="pb-opt">整课循环</button>' +
        '<button id="plSpeed" class="pb-opt">1×</button>' +
        '<button id="plPrev" class="pb-side">⏮</button>' +
        '<button id="plPlay" class="pb-play">▶</button>' +
        '<button id="plNext" class="pb-side">⏭</button>' +
        '<button id="plList" class="pb-opt">目录</button>' +
      '</div>';
    document.body.appendChild(bar);

    var followBall = document.createElement("button");
    followBall.id = "followBall";
    followBall.type = "button";
    followBall.className = "hidden";
    followBall.textContent = "回到当前";
    followBall.setAttribute("aria-label", "跟随播放已暂停，回到当前音频");
    document.body.appendChild(followBall);

    var sheet = document.createElement("div");
    sheet.id = "dirSheet";
    sheet.className = "hidden";
    sheet.innerHTML = '<div class="dir-head"><span id="dirTitle">本课目录</span><button id="dirClose" type="button">×</button></div>' +
      '<div id="dirList"></div>';
    document.body.appendChild(sheet);

    var app = document.createElement("div");
    app.id = "bookApp";
    app.innerHTML = [
      '<div id="bookHome" class="bk-view hidden">',
      '  <div class="bk-head"><div><h2>课本 <span class="ko">교재</span></h2>',
      '    <div class="bk-sub">首尔大学韩国语 1 · 16 课 · 857 词</div></div></div>',
      '  <div class="bk-seg" id="bkHomeTabs">',
      '    <button data-bt="lessons" class="active">课文</button>',
      '    <button data-bt="grammar">语法表</button>',
      '  </div>',
      '  <div id="bkLessonGrid" class="bk-grid"></div>',
      '  <div id="bkGrammarWrap" class="hidden">',
      '    <div class="bk-card" style="padding:10px;">',
      '      <label style="font-size:0.78rem;color:var(--muted);">按课筛选</label>',
      '      <select id="bkGrammarLesson" style="width:100%;margin-top:6px;"></select>',
      '      <input id="bkGrammarSearch" type="text" placeholder="搜索语法点 / 内容 / 用法…" style="width:100%;box-sizing:border-box;margin-top:8px;">',
      '    </div>',
      '    <div class="bk-card" id="bkGrammarList"></div>',
      '  </div>',
      '  <div class="bk-card" id="bkWrongCard"></div>',
      '  <div class="bk-card" id="bkStorageCard"></div>',
      '</div>',
      '<div id="bookLesson" class="bk-view hidden">',
      '  <div class="bk-head bk-head-back">',
      '    <button class="bk-back" id="bkBackHome">←</button>',
      '    <div><h2 id="bkLessonTitle"></h2><div class="bk-sub" id="bkLessonSub"></div></div>',
      '  </div>',
      '  <div class="bk-lesson-tools">',
      '    <div class="bk-text-modes" id="bkTextModes">',
      '      <button data-mode="ko">韩文</button><button data-mode="cn">中文</button><button data-mode="both">韩中</button>',
      '    </div>',
      '    <button class="bk-btn" id="bkFollow">跟随播放</button>',
      '    <button class="bk-btn" id="bkDlLesson">下载本课</button>',
      '  </div>',
      '  <div id="bkLessonContent"></div>',
      '</div>',
      '<div id="reciteView" class="bk-view hidden">',
      '  <div class="bk-head bk-head-back"><button class="bk-back" id="rcBack">←</button>',
      '    <div><h2>背诵</h2><div class="bk-sub" id="rcSub"></div></div></div>',
      '  <div class="bk-progress" id="rcProgress"></div>',
      '  <div class="rc-card"><div class="rc-cn" id="rcCn"></div><div class="rc-ko" id="rcKo"></div>',
      '    <div class="rc-hidden-note" id="rcNote">先看中文回忆韩文，点下面显示答案</div>',
      '    <div class="bk-row"><button class="bk-btn" id="rcReveal">显示韩文</button><button class="bk-btn" id="rcSpeak">🔊 朗读</button></div>',
      '  </div>',
      '  <div class="bk-row"><button class="bk-btn danger" id="rcWrong">没记住</button><button class="bk-btn primary" id="rcRight">记住了</button></div>',
      '</div>',
      '<div id="dictateView" class="bk-view hidden">',
      '  <div class="bk-head bk-head-back"><button class="bk-back" id="dcBack">←</button>',
      '    <div><h2>听写</h2><div class="bk-sub" id="dcSub"></div></div></div>',
      '  <div class="bk-seg" id="dcMode"><button data-m="sentence" class="active">逐句</button><button data-m="section">整段</button></div>',
      '  <div class="bk-progress" id="dcProgress"></div>',
      '  <div class="dc-card"><div class="dc-prompt" id="dcPrompt"></div>',
      '    <div class="dc-actions"><button class="bk-btn" id="dcPlay">🔊 播放</button><button class="bk-btn" id="dcHint">显示中文</button></div>',
      '    <input class="dc-input" id="dcInput" type="text" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="输入韩文">',
      '    <textarea class="dc-text hidden" id="dcText" placeholder="听整段音频，写下你听到的内容"></textarea>',
      '    <div class="dc-result hidden" id="dcResult"></div>',
      '    <div class="bk-row"><button class="bk-btn primary" id="dcSubmit">提交 / 看答案</button>',
      '      <button class="bk-btn hidden" id="dcNext">下一个 →</button>',
      '      <button class="bk-btn primary hidden" id="dcSelfOk">我写对了</button>',
      '      <button class="bk-btn danger hidden" id="dcSelfNo">我写错了</button>',
      '      <button class="bk-btn hidden" id="dcRevealText">显示原文</button></div>',
      '  </div>',
      '</div>'
    ].join("");
    document.body.appendChild(app);
    document.body.classList.add("has-tabbar");
    audio.id = "bkAudio";
    document.body.appendChild(audio);
  }

  function hideAll() {
    APP_VIEWS.concat(BVIEWS).forEach(function (id) {
      var el = $(id);
      if (el) el.classList.add("hidden");
    });
  }
  function setTab(tab) {
    var btns = $("tabbar").querySelectorAll("button");
    for (var i = 0; i < btns.length; i++) btns[i].classList.toggle("active", btns[i].dataset.tab === tab);
    try { localStorage.setItem(LS_TAB, tab); } catch (e) {}
  }
  function exitWordSubViews() {
    if ($("studyView") && !$("studyView").classList.contains("hidden")) $("studyExit").click();
    if ($("quizView") && !$("quizView").classList.contains("hidden")) $("quizExit").click();
    if ($("summaryView") && !$("summaryView").classList.contains("hidden")) $("summaryHome").click();
    if ($("wrongbookView") && !$("wrongbookView").classList.contains("hidden")) $("wrongbookBack").click();
  }
  function showWords() {
    exitWordSubViews();
    hideAll();
    document.body.classList.remove("book-mode");
    $("home").classList.remove("hidden");
    state.view = "home";
    setTab("words");
    updateMini();
    updatePlayerBarVisibility();
    window.scrollTo(0, 0);
  }
  function showView(id) {
    hideAll();
    document.body.classList.add("book-mode");
    $(id).classList.remove("hidden");
    state.view = id;
    updatePlayerBarVisibility();
    updateMini();
    window.scrollTo(0, 0);
  }
  function showBookHome() {
    renderBookHome();
    showView("bookHome");
    setTab("book");
    refreshDownloads();
  }
  function openLesson(n, si) {
    if (!lessonMap[n]) return;
    var switched = P.lesson !== n;
    state.lesson = n;
    state.sectionIndex = (si == null ? firstSectionIndex(lessonMap[n]) : si);
    if (switched) {
      P.lesson = n;
      P.unit = 0;
      P.item = 0;
      P.time = 0;
      P.extra = null;
      try { audio.pause(); } catch (e) {}
    }
    renderLesson();
    showView("bookLesson");
    setTab("book");
    refreshDownloads();
    if (switched) loadItem(false);
    if (P.lesson === n && P.follow) setTimeout(scrollToCurrent, 120);
  }

  function renderBookHome() {
    var grid = $("bkLessonGrid");
    var html = "";
    lessons.forEach(function (l) {
      if (!l.n) return;
      var d = dlState[l.n];
      var badge = d && d.full ? '<span class="dl">已下载</span>'
        : (d && d.hit > 0 ? '<span class="dl none">' + d.hit + "/" + d.total + "</span>" : "");
      html += '<button class="bk-lesson-card" data-lesson="' + l.n + '">' + badge +
        '<div class="n">第 ' + l.n + " 课</div>" +
        '<div class="t">' + esc(l.title) + "</div>" +
        '<div class="w">' + l.wordCount + " 词</div></button>";
    });
    grid.innerHTML = html;
    var sel = $("bkGrammarLesson");
    if (sel && !sel.options.length) {
      var opts = '<option value="0">全部课</option>';
      for (var n = 1; n <= 16; n++) opts += '<option value="' + n + '">第 ' + n + " 课</option>";
      sel.innerHTML = opts;
    }
    if (sel) sel.value = String(state.grammarLesson);
    if ($("bkGrammarSearch")) $("bkGrammarSearch").value = state.grammarQuery;
    renderGrammar();
    renderWrongCard();
    renderStorageCard();
  }
  function grammarText(g) {
    var parts = [g.no, g.point];
    (g.patterns || []).forEach(function (p) {
      parts.push(p.type, p.content, p.usedFor, p.form, p.note);
    });
    return parts.join(" ").toLowerCase();
  }
  function renderGrammar() {
    var list = $("bkGrammarList");
    if (!list) return;
    var n = parseInt(state.grammarLesson, 10) || 0;
    var q = String(state.grammarQuery || "").trim().toLowerCase();
    var items = BOOK.grammar.filter(function (g) {
      if (n && g.lesson !== n) return false;
      return !q || grammarText(g).indexOf(q) >= 0;
    });
    if (!items.length) { list.innerHTML = '<div class="bk-note">没有匹配的语法点</div>'; return; }
    var html = "";
    items.forEach(function (g) {
      var no = g.no ? '<span class="g-no">' + esc(g.no) + "</span>" : "";
      html += '<div class="bk-grammar-item"><div class="g-top"><div class="g-point">' + no + esc(g.point) + "</div></div>";
      (g.patterns || []).forEach(function (p) {
        if (p.type) html += '<div class="g-pat"><span class="g-lab">类型：</span>' + esc(p.type) + "</div>";
        if (p.content) html += '<div class="g-pat">' + esc(p.content) + "</div>";
        if (p.usedFor) html += '<div class="g-pat"><span class="g-lab">用于：</span>' + esc(p.usedFor) + "</div>";
        if (p.form) html += '<div class="g-pat"><span class="g-lab">用法：</span>' + esc(p.form) + "</div>";
        if (p.note) html += '<div class="g-pat"><span class="g-lab">备注：</span>' + esc(p.note) + "</div>";
      });
      html += "</div>";
    });
    list.innerHTML = html;
  }
  function renderWrongCard() {
    var card = $("bkWrongCard");
    if (!card) return;
    var items = wrongItems();
    if (!items.length) {
      card.innerHTML = '<div style="font-size:0.9rem;color:var(--ink-soft);">📕 句子错题</div>' +
        '<div style="font-size:0.8rem;color:var(--muted);margin-top:6px;">还没有错句。做一次「听写」，答错的句子会自动收进来。</div>';
      return;
    }
    var top = items.slice(0, 3).map(function (e) {
      return '<div style="font-size:0.84rem;color:var(--ink-soft);margin-top:4px;">· ' +
        esc(e.cn || e.ko) + ' <span style="color:var(--danger-soft);">错 ' + e.wrong + " 次</span></div>";
    }).join("");
    card.innerHTML = '<div style="font-size:0.9rem;color:var(--ink-soft);">📕 句子错题 <span style="color:var(--accent);">' + items.length + "</span> 句</div>" +
      top + '<div class="bk-row"><button class="bk-btn primary" id="bkWrongReview">复习错句</button></div>';
  }
  function renderStorageCard() {
    var card = $("bkStorageCard");
    if (!card) return;
    card.innerHTML = '<div style="font-size:0.9rem;color:var(--ink-soft);">💾 离线空间</div>' +
      '<div id="bkStorageText" style="font-size:0.8rem;color:var(--muted);margin-top:6px;">检查中…</div>';
    if (!navigator.storage || !navigator.storage.estimate) {
      $("bkStorageText").textContent = "此浏览器不支持容量查询；下载按钮仍可使用。";
      return;
    }
    navigator.storage.estimate().then(function (e) {
      var used = (e.usage || 0) / 1048576;
      var quota = (e.quota || 0) / 1048576;
      var txt = "已用 " + used.toFixed(1) + " MB";
      if (quota) txt += " / 可用约 " + quota.toFixed(0) + " MB";
      var p = navigator.storage.persisted ? navigator.storage.persisted() : Promise.resolve(false);
      p.then(function (yes) {
        var el = $("bkStorageText");
        if (el) el.textContent = txt + (yes ? " · 已申请持久保存" : " · 系统可能清理缓存");
      });
    }).catch(function () {});
  }

  function firstSectionIndex(L) {
    for (var i = 0; i < L.sections.length; i++) {
      if (L.sections[i].rows && L.sections[i].rows.length) return i;
    }
    return 0;
  }
  function updateDlButton() {
    var b = $("bkDlLesson");
    if (!b) return;
    var d = dlState[state.lesson];
    b.textContent = d && d.busy ? "下载中 " + d.pct + "%" : (d && d.full ? "删除本课下载" : "下载本课");
    b.disabled = !!(d && d.busy);
  }

  // ------------------------------------------------------------ 离线下载
  function audioUrlsForLesson(n) {
    var urls = tracksFor(n).map(function (t) { return t.file; });
    wordsFor(n).forEach(function (w) {
      var srcs = wordSources(w);
      urls.push(srcs[0], srcs[1]);
    });
    var seen = {};
    return urls.filter(function (u) { if (seen[u]) return false; seen[u] = true; return true; });
  }
  function refreshDownloads() {
    if (!("caches" in window)) return Promise.resolve();
    return caches.open(CACHE_NAME).then(function (cache) {
      var jobs = lessons.map(function (l) {
        var list = audioUrlsForLesson(l.n);
        var prev = dlState[l.n];
        var st = { hit: 0, total: list.length, pct: 0, busy: !!(prev && prev.busy), full: false };
        dlState[l.n] = st;
        var chain = Promise.resolve();
        list.forEach(function (u) {
          chain = chain.then(function () {
            return cache.match(absUrl(u)).then(function (r) { if (r) st.hit++; });
          });
        });
        return chain.then(function () { st.full = st.total > 0 && st.hit === st.total; });
      });
      return Promise.all(jobs).then(function () {
        if (state.view === "bookHome") { renderBookHome(); }
        if (state.view === "bookLesson") updateDlButton();
      });
    }).catch(function () {});
  }
  function downloadLesson(n) {
    if (!("caches" in window)) { toast("此浏览器不支持离线缓存"); return; }
    var list = audioUrlsForLesson(n);
    if (!list.length) { toast("本课没有音频"); return; }
    if (dlState[n] && dlState[n].busy) return;
    if (navigator.storage && navigator.storage.persist) {
      try { var pp = navigator.storage.persist(); if (pp && pp.catch) pp.catch(function () {}); } catch (e) {}
    }
    var st = dlState[n] = { hit: 0, total: list.length, pct: 0, busy: true, full: false };
    updateDlButton();
    var cache;
    caches.open(CACHE_NAME).then(function (c) {
      cache = c;
      var chain = Promise.resolve();
      list.forEach(function (u, i) {
        chain = chain.then(function () {
          var url = absUrl(u);
          return fetch(url, { cache: "no-store" }).then(function (res) {
            if (!res.ok) throw new Error("HTTP " + res.status);
            return cache.put(url, res.clone());
          }).then(function () {
            st.hit = i + 1;
            st.pct = Math.round((i + 1) / list.length * 100);
            if (state.view === "bookLesson") updateDlButton();
          });
        });
      });
      return chain;
    }).then(function () {
      st.busy = false;
      st.full = true;
      toast("第 " + n + " 课已下载，可离线播放");
      refreshDownloads();
    }).catch(function (e) {
      st.busy = false;
      toast("下载中断：" + e.message + "（已下载 " + st.hit + " 项）");
      refreshDownloads();
    });
  }
  function deleteLesson(n) {
    if (!("caches" in window)) return;
    if (!confirm("删除第 " + n + " 课的离线音频？")) return;
    var list = audioUrlsForLesson(n);
    caches.open(CACHE_NAME).then(function (cache) {
      var chain = Promise.resolve();
      list.forEach(function (u) { chain = chain.then(function () { return cache.delete(absUrl(u)); }); });
      return chain;
    }).then(function () { toast("已删除第 " + n + " 课的离线音频"); refreshDownloads(); });
  }
  function downloadNextLesson() {
    var order = lessons.map(function (l) { return l.n; }).filter(function (n) { return n > 0; });
    var start = order.indexOf(P.lesson);
    for (var i = 1; i <= order.length; i++) {
      var n = order[(start + i) % order.length];
      var d = dlState[n];
      if (!d || !d.full) { downloadLesson(n); return; }
    }
    toast("全部课程都已下载");
  }

  // ------------------------------------------------------------ 进度与错句
  function recordBook(item, ok) {
    var p = readJSON(LS_PROGRESS, {});
    var e = p[item.key] || { seen: 0, correct: 0, wrong: 0 };
    e.seen++;
    if (ok) e.correct++; else e.wrong++;
    e.lastReview = Date.now();
    p[item.key] = e;
    writeJSON(LS_PROGRESS, p);
  }
  function addWrong(item) {
    var wb = readJSON(LS_WRONG, {});
    var e = wb[item.key] || { wrong: 0 };
    e.wrong++;
    e.lastWrong = Date.now();
    e.cn = item.cn;
    e.ko = item.ko;
    e.lesson = item.lesson;
    e.sectionId = item.sectionId;
    e.rowIndex = item.rowIndex;
    wb[item.key] = e;
    writeJSON(LS_WRONG, wb);
  }
  function subWrong(key) {
    var wb = readJSON(LS_WRONG, {});
    if (!wb[key]) return;
    wb[key].wrong--;
    if (wb[key].wrong <= 0) delete wb[key];
    writeJSON(LS_WRONG, wb);
  }
  function wrongItems() {
    var wb = readJSON(LS_WRONG, {});
    var arr = [];
    Object.keys(wb).forEach(function (k) {
      var e = wb[k];
      if (!e || !e.wrong || e.rowIndex === -1) return;
      arr.push({ key: k, wrong: e.wrong, cn: e.cn || "", ko: e.ko || "", lesson: e.lesson || 0, sectionId: e.sectionId || "", rowIndex: e.rowIndex == null ? -1 : e.rowIndex });
    });
    arr.sort(function (a, b) { return b.wrong - a.wrong; });
    return arr;
  }

  // ------------------------------------------------------------ 背诵
  function startRecite(lessonN, secIndex) {
    var L = lessonMap[lessonN];
    var sec = L && L.sections[secIndex];
    if (!sec) return;
    var items = [];
    sec.rows.forEach(function (r, i) {
      if (!r.ko || r.kind !== "text") return;
      items.push({ key: rowKey(lessonN, sec.id, i, r.ko), cn: r.cn, ko: r.ko, lesson: lessonN, sectionId: sec.id, rowIndex: i });
    });
    if (!items.length) { toast("本段没有可背诵的句子"); return; }
    state.recite = { lesson: lessonN, sec: sec, si: secIndex, items: items, idx: 0, revealed: false, ok: 0, bad: 0, finished: false };
    state.sectionIndex = secIndex;
    showView("reciteView");
    $("rcSub").textContent = "第" + lessonN + "课 · " + sec.title;
    renderRecite();
  }
  function renderRecite() {
    var R = state.recite;
    if (!R) return;
    if (R.finished) return renderReciteEnd();
    var it = R.items[R.idx];
    $("rcProgress").textContent = (R.idx + 1) + " / " + R.items.length + " · 记住 " + R.ok + " · 没记住 " + R.bad;
    $("rcCn").textContent = it.cn || "（这一句没有中文）";
    $("rcKo").textContent = it.ko;
    $("rcKo").className = "rc-ko" + (R.revealed ? "" : " hidden-ko");
    $("rcNote").classList.toggle("hidden", R.revealed);
    $("rcReveal").textContent = R.revealed ? "再遮住" : "显示韩文";
    $("rcWrong").disabled = !R.revealed;
    $("rcRight").disabled = !R.revealed;
  }
  function renderReciteEnd() {
    var R = state.recite;
    $("rcProgress").textContent = "本轮结束";
    $("rcCn").textContent = "记住 " + R.ok + " · 没记住 " + R.bad;
    $("rcKo").textContent = "";
    $("rcKo").className = "rc-ko";
    $("rcNote").classList.add("hidden");
    $("rcReveal").textContent = "再来一遍";
    $("rcWrong").disabled = true;
    $("rcRight").disabled = true;
  }
  function revealRecite() {
    var R = state.recite;
    if (!R || R.finished) return;
    R.revealed = !R.revealed;
    renderRecite();
  }
  function markRecite(ok) {
    var R = state.recite;
    if (!R || R.finished || !R.revealed) return;
    var it = R.items[R.idx];
    recordBook(it, ok);
    if (!ok) { addWrong(it); R.bad++; } else { R.ok++; }
    R.idx++;
    R.revealed = false;
    if (R.idx >= R.items.length) { R.finished = true; renderReciteEnd(); }
    else renderRecite();
  }

  // ------------------------------------------------------------ 听写
  function startDictate(lessonN, secIndex) {
    var L = lessonMap[lessonN];
    var sec = L && L.sections[secIndex];
    if (!sec) return;
    var items = [];
    sec.rows.forEach(function (r, i) {
      if (!r.ko || r.kind !== "text") return;
      items.push({ key: rowKey(lessonN, sec.id, i, r.ko), cn: r.cn, ko: r.ko, lesson: lessonN, sectionId: sec.id, rowIndex: i });
    });
    if (!items.length) { toast("本段没有可听写的句子"); return; }
    var defaultMode = (sec.type === "reading" || (items.length === 1 && items[0].ko.length > 120)) ? "section" : "sentence";
    state.dictate = {
      lesson: lessonN, sec: sec, si: secIndex, items: items, idx: 0, mode: defaultMode,
      answered: false, showHint: false, correct: 0, wrong: 0, finished: false,
      fromWrong: false, sectionText: items.map(function (x) { return x.ko; }).join("\n")
    };
    state.sectionIndex = secIndex;
    showView("dictateView");
    $("dcSub").textContent = "第" + lessonN + "课 · " + sec.title;
    renderDictate();
  }
  function startDictateFromWrong() {
    var items = wrongItems();
    if (!items.length) { toast("没有待复习的错句"); return; }
    state.dictate = {
      lesson: items[0].lesson, sec: null, items: items, idx: 0, mode: "sentence",
      answered: false, showHint: false, correct: 0, wrong: 0, finished: false,
      fromWrong: true, sectionText: ""
    };
    showView("dictateView");
    $("dcSub").textContent = "错句复习 · " + items.length + " 句";
    renderDictate();
  }
  function renderDictate() {
    var D = state.dictate;
    if (!D) return;
    if (D.finished) return renderDictateEnd();
    var it = D.items[D.idx];
    $("dcProgress").textContent = (D.idx + 1) + " / " + D.items.length + " · 对 " + D.correct + " · 错 " + D.wrong;
    $("dcMode").style.display = D.fromWrong ? "none" : "";
    var mbtns = $("dcMode").querySelectorAll("button");
    for (var mi = 0; mi < mbtns.length; mi++) mbtns[mi].classList.toggle("active", mbtns[mi].dataset.m === D.mode);
    var sentence = D.mode === "sentence";
    $("dcInput").classList.toggle("hidden", !sentence);
    $("dcText").classList.toggle("hidden", sentence);
    $("dcSubmit").classList.toggle("hidden", !sentence || D.answered);
    $("dcNext").classList.add("hidden");
    $("dcHint").classList.toggle("hidden", !sentence || D.answered);
    $("dcPlay").classList.remove("hidden");
    $("dcResult").classList.add("hidden");
    $("dcSelfOk").classList.add("hidden");
    $("dcSelfNo").classList.add("hidden");
    $("dcRevealText").classList.add("hidden");
    $("dcInput").value = "";
    $("dcInput").disabled = false;
    $("dcText").value = "";
    $("dcText").disabled = false;
    if (sentence) {
      $("dcPrompt").textContent = "🔊 听发音，写出韩文" + (D.showHint && it.cn ? "（" + it.cn + "）" : "");
      $("dcHint").textContent = D.showHint ? "隐藏中文" : "显示中文";
      speakKo(it.ko);
    } else {
      $("dcPrompt").textContent = "🎧 听整段音频，写完后再对照原文";
      $("dcPlay").textContent = "🔊 播放整段";
      $("dcRevealText").classList.remove("hidden");
    }
    if (sentence) $("dcPlay").textContent = "🔊 再听一遍";
  }
  function submitDictate() {
    var D = state.dictate;
    if (!D || D.finished || D.answered) return;
    var it = D.items[D.idx];
    var val = $("dcInput").value;
    var ok = normText(val) === normText(it.ko);
    finishDictateItem(it, ok, val);
  }
  function finishDictateItem(it, ok, userText) {
    var D = state.dictate;
    D.answered = true;
    recordBook(it, ok);
    if (ok) { subWrong(it.key); D.correct++; } else { addWrong(it); D.wrong++; }
    var html = '<div class="' + (ok ? "ok" : "bad") + '">' + (ok ? "✓ 正确" : "✗ 不对") + "</div>";
    if (!ok && userText) html += '<div class="yours">你的答案：' + esc(userText) + "</div>";
    html += '<div class="ans">' + esc(it.ko) + "</div>";
    if (it.cn) html += '<div style="color:var(--muted);font-size:0.84rem;">' + esc(it.cn) + "</div>";
    $("dcResult").innerHTML = html;
    $("dcResult").classList.remove("hidden");
    $("dcSubmit").classList.add("hidden");
    $("dcHint").classList.add("hidden");
    $("dcNext").classList.remove("hidden");
    $("dcInput").disabled = true;
    if (!ok) speakKo(it.ko);
  }
  function nextDictate() {
    var D = state.dictate;
    if (!D) return;
    D.idx++;
    D.answered = false;
    D.showHint = false;
    if (D.idx >= D.items.length) { D.finished = true; renderDictateEnd(); }
    else renderDictate();
  }
  function renderDictateEnd() {
    var D = state.dictate;
    $("dcProgress").textContent = "本轮结束";
    $("dcPrompt").textContent = "对 " + D.correct + " · 错 " + D.wrong;
    $("dcInput").classList.add("hidden");
    $("dcText").classList.add("hidden");
    $("dcSubmit").classList.add("hidden");
    $("dcNext").classList.add("hidden");
    $("dcHint").classList.add("hidden");
    $("dcPlay").classList.add("hidden");
    $("dcSelfOk").classList.add("hidden");
    $("dcSelfNo").classList.add("hidden");
    $("dcRevealText").classList.add("hidden");
    $("dcResult").classList.remove("hidden");
    $("dcResult").innerHTML = '<div class="ok">记住 ' + D.correct + " 句，错了 " + D.wrong + " 句。</div>";
    var btn = document.createElement("button");
    btn.className = "bk-btn primary";
    btn.style.marginTop = "10px";
    btn.textContent = "返回";
    btn.onclick = function () { backFromDictate(); };
    $("dcResult").appendChild(btn);
    if (D.wrong > 0) {
      var b2 = document.createElement("button");
      b2.className = "bk-btn";
      b2.style.marginTop = "10px";
      b2.style.marginLeft = "8px";
      b2.textContent = "复习错句";
      b2.onclick = startDictateFromWrong;
      $("dcResult").appendChild(b2);
    }
  }
  function backFromDictate() {
    var D = state.dictate;
    if (D && D.sec) openLesson(D.lesson, D.si);
    else showBookHome();
  }
  function selfJudgeSection(ok) {
    var D = state.dictate;
    if (!D || !D.sec) return;
    var key = rowKey(D.lesson, D.sec.id, -1, D.sectionText);
    var item = { key: key, cn: "整段：" + D.sec.title, ko: D.sectionText, lesson: D.lesson, sectionId: D.sec.id, rowIndex: -1 };
    recordBook(item, ok);
    if (ok) D.correct = D.items.length; else D.wrong = D.items.length;
    D.finished = true;
    renderDictateEnd();
  }

  function playSectionAudio(n, si) {
    var ui = unitIndexForSection(n, si);
    if (ui >= 0) playUnit(n, ui, 0, true);
    else {
      var sec = lessonMap[n] && lessonMap[n].sections[si];
      if (sec && sec.trackSeq && sec.trackSeq.length) playExtra(n, si, true);
      else speakSectionAt(n, si);
    }
  }
  function speakSectionAt(n, si) {
    var L = lessonMap[n];
    var sec = L && L.sections[si];
    if (!sec) return;
    var text = sec.rows.filter(function (r) { return r.kind === "text" && r.ko; }).map(function (r) { return r.ko; }).join("\n");
    if (!text) { toast("本段没有可朗读的韩文"); return; }
    if (!speakKo(text)) toast("这个浏览器不支持语音合成；请直接看文本");
  }

  // ------------------------------------------------------------ 事件
  function bind() {
    $("tabbar").addEventListener("click", function (e) {
      var b = e.target.closest("button");
      if (!b) return;
      if (b.dataset.tab === "words") showWords();
      else showBookHome();
    });
    $("themeBtn").addEventListener("click", function (e) {
      e.stopPropagation();
      var pop = $("themePop");
      if (pop.classList.contains("hidden")) showThemePop(); else hideThemePop();
    });
    $("themeModes").addEventListener("click", function (e) {
      var b = e.target.closest("button");
      if (b) applyMode(b.dataset.mode);
    });
    document.addEventListener("click", function (e) {
      if (!e.target.closest("#themePop") && !e.target.closest("#themeBtn")) hideThemePop();
    });
    document.addEventListener("keydown", function (e) { if (e.key === "Escape") hideThemePop(); });
    $("miniPlay").addEventListener("click", function () { if (audio.paused) audio.play(); else audio.pause(); });
    $("miniOpen").addEventListener("click", function () { if (P.lesson) openLesson(P.lesson); else showBookHome(); });
    $("miniBar").addEventListener("click", function (e) { if (e.target.id === "miniTitle") openLesson(P.lesson); });

    $("bkHomeTabs").addEventListener("click", function (e) {
      var b = e.target.closest("button");
      if (!b) return;
      $("bkHomeTabs").querySelectorAll("button").forEach(function (x) { x.classList.remove("active"); });
      b.classList.add("active");
      var t = b.dataset.bt;
      $("bkLessonGrid").classList.toggle("hidden", t !== "lessons");
      $("bkGrammarWrap").classList.toggle("hidden", t !== "grammar");
    });
    $("bkLessonGrid").addEventListener("click", function (e) {
      var b = e.target.closest("[data-lesson]");
      if (b) openLesson(parseInt(b.dataset.lesson, 10));
    });
    $("bkGrammarLesson").addEventListener("change", function () {
      state.grammarLesson = this.value;
      renderGrammar();
    });
    $("bkGrammarSearch").addEventListener("input", function () {
      state.grammarQuery = this.value;
      renderGrammar();
    });
    $("bkWrongCard").addEventListener("click", function (e) {
      if (e.target.id === "bkWrongReview") startDictateFromWrong();
    });
    $("bkBackHome").addEventListener("click", showBookHome);
    $("bkTextModes").addEventListener("click", function (e) {
      var b = e.target.closest("button");
      if (b) setTextMode(b.dataset.mode);
    });
    $("bkFollow").addEventListener("click", toggleFollow);
    $("followBall").addEventListener("click", toggleFollow);
    $("bkDlLesson").addEventListener("click", function () {
      var d = dlState[state.lesson];
      if (d && d.full) deleteLesson(state.lesson); else downloadLesson(state.lesson);
    });
    $("bkLessonContent").addEventListener("click", function (e) {
      var b = e.target.closest("[data-action]");
      if (!b) return;
      var act = b.dataset.action;
      if (act === "play-unit") {
        var si = b.dataset.si;
        var n = state.lesson;
        if (si === "word") playUnit(n, 0, 0, true);
        else {
          var siNum = parseInt(si, 10);
          var ui = unitIndexForSection(n, siNum);
          if (ui >= 0) playUnit(n, ui, 0, true);
        }
      } else if (act === "play-extra") {
        playExtra(state.lesson, parseInt(b.dataset.si, 10), true);
      } else if (act === "play-extra-track") {
        var sec = lessonMap[state.lesson].sections[parseInt(b.dataset.si, 10)];
        var n2 = state.lesson;
        P.lesson = n2; P.unit = null; P.extra = { si: parseInt(b.dataset.si, 10), seq: parseInt(b.dataset.seq, 10) };
        P.item = 0; state.sectionIndex = P.extra.si; loadItem(true, 0);
      } else if (act === "speak-section") {
        speakSectionAt(state.lesson, parseInt(b.dataset.si, 10));
      } else if (act === "recite") {
        startRecite(state.lesson, parseInt(b.dataset.si, 10));
      } else if (act === "dictate") {
        startDictate(state.lesson, parseInt(b.dataset.si, 10));
      } else if (act === "speak-row") {
        var sec2 = lessonMap[state.lesson].sections[parseInt(b.dataset.si, 10)];
        var row = sec2 && sec2.rows[parseInt(b.dataset.i, 10)];
        if (row && row.ko) speakKo(row.ko);
      }
    });
    $("bkLessonContent").addEventListener("change", function (e) {
      var t = e.target;
      if (t.id === "bkWordOrder") {
        state.wordOrder = t.value;
        state.wordQueue = null;
        if (P.unit === 0) { P.item = 0; playUnit(state.lesson, 0, 0, true); }
        else renderLesson();
      } else if (t.id === "bkWordRepeat") {
        state.wordRepeat = parseInt(t.value, 10) || 1;
        renderLesson();
      } else if (t.id === "bkWordSpeed") {
        P.rate = parseFloat(t.value) || 1;
        audio.playbackRate = P.rate;
        updatePlayerUI();
        renderLesson();
      }
    });
    $("bkLessonContent").addEventListener("click", function (e) {
      var modeBtn = e.target.closest("[data-word-mode]");
      if (modeBtn) {
        var mode = modeBtn.dataset.wordMode;
        if (["ko", "cn", "both"].indexOf(mode) < 0) return;
        state.wordTextMode = mode;
        saveWordTextMode();
        var list = $("bkLessonContent").querySelector(".bk-word-list");
        if (list) list.className = "bk-word-list word-mode-" + mode;
        var modes = $("bkLessonContent").querySelector("#bkWordModes");
        if (modes) modes.querySelectorAll("button").forEach(function (x) {
          x.classList.toggle("active", x.dataset.wordMode === mode);
        });
        return;
      }
      var row = e.target.closest(".bk-word-row");
      if (row && !e.target.closest("[data-action]")) {
        playUnit(state.lesson, 0, parseInt(row.dataset.wi, 10), true);
      }
    });
    $("bookLesson").addEventListener("touchmove", userScrolled, { passive: true });
    $("bookLesson").addEventListener("wheel", userScrolled, { passive: true });

    $("plPlay").addEventListener("click", function () {
      if (audio.paused) {
        if (!audio.src) loadItem(true);
        else audio.play();
      } else audio.pause();
    });
    $("plPrev").addEventListener("click", prevUnit);
    $("plNext").addEventListener("click", nextUnit);
    $("plSeek").addEventListener("input", function () {
      var dur = isFinite(audio.duration) ? audio.duration : 0;
      if (dur > 0) audio.currentTime = this.value / 1000 * dur;
    });
    $("plSpeed").addEventListener("click", setRate);
    $("plLoop").addEventListener("click", setLoop);
    $("plList").addEventListener("click", openDirectory);
    $("dirClose").addEventListener("click", closeDirectory);
    $("dirList").addEventListener("click", function (e) {
      var b = e.target.closest("[data-dir]");
      if (!b) return;
      var kind = b.dataset.kind;
      closeDirectory();
      var n = state.lesson;
      if (kind === "unit") {
        if (state.view !== "bookLesson") openLesson(n);
        playUnit(n, parseInt(b.dataset.unit, 10), 0, true);
      } else if (kind === "extra") {
        playExtra(n, parseInt(b.dataset.si, 10), true);
      } else if (kind === "reading") {
        var si = parseInt(b.dataset.si, 10);
        state.sectionIndex = si;
        var el = $("bk-sec-" + n + "-" + si);
        if (el) el.scrollIntoView({ block: "start" });
      }
    });

    $("rcBack").addEventListener("click", function () {
      if (state.recite && state.recite.sec) openLesson(state.recite.lesson, state.recite.si);
      else showBookHome();
    });
    $("rcReveal").addEventListener("click", function () {
      var R = state.recite;
      if (!R) return;
      if (R.finished) { R.idx = 0; R.ok = 0; R.bad = 0; R.revealed = false; R.finished = false; renderRecite(); }
      else revealRecite();
    });
    $("rcSpeak").addEventListener("click", function () {
      var R = state.recite;
      if (R && !R.finished) speakKo(R.items[R.idx].ko);
    });
    $("rcWrong").addEventListener("click", function () { markRecite(false); });
    $("rcRight").addEventListener("click", function () { markRecite(true); });

    $("dcBack").addEventListener("click", backFromDictate);
    $("dcMode").addEventListener("click", function (e) {
      var b = e.target.closest("button");
      if (!b || !state.dictate) return;
      $("dcMode").querySelectorAll("button").forEach(function (x) { x.classList.remove("active"); });
      b.classList.add("active");
      state.dictate.mode = b.dataset.m;
      state.dictate.answered = false;
      state.dictate.showHint = false;
      renderDictate();
    });
    $("dcPlay").addEventListener("click", function () {
      var D = state.dictate;
      if (!D) return;
      if (D.mode === "section") {
        if (D.sec && D.sec.trackSeq.length) playSectionAudio(D.lesson, D.si);
        else toast("本段没有音频");
      } else {
        var it = D.items[D.idx];
        if (it) speakKo(it.ko);
      }
    });
    $("dcHint").addEventListener("click", function () {
      if (!state.dictate) return;
      state.dictate.showHint = !state.dictate.showHint;
      renderDictate();
    });
    $("dcSubmit").addEventListener("click", submitDictate);
    $("dcNext").addEventListener("click", nextDictate);
    $("dcInput").addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); submitDictate(); } });
    $("dcRevealText").addEventListener("click", function () {
      var D = state.dictate;
      if (!D) return;
      $("dcResult").classList.remove("hidden");
      $("dcResult").innerHTML = '<div style="color:var(--accent);font-size:1.05rem;white-space:pre-line;">' + esc(D.sectionText) + "</div>";
      $("dcRevealText").classList.add("hidden");
      $("dcSelfOk").classList.remove("hidden");
      $("dcSelfNo").classList.remove("hidden");
    });
    $("dcSelfOk").addEventListener("click", function () { selfJudgeSection(true); });
    $("dcSelfNo").addEventListener("click", function () { selfJudgeSection(false); });

    audio.addEventListener("play", function () { try { navigator.mediaSession.playbackState = "playing"; } catch (e) {} updatePlayerUI(); });
    audio.addEventListener("pause", function () { try { navigator.mediaSession.playbackState = "paused"; } catch (e) {} savePlayerNow(); updatePlayerUI(); });
    audio.addEventListener("ended", function () { nextItem(true); });
    audio.addEventListener("loadedmetadata", function () {
      if (pendingSeek > 0 && pendingSeek < audio.duration) { try { audio.currentTime = pendingSeek; } catch (e) {} }
      pendingSeek = 0;
      updatePlayerUI();
    });
    audio.addEventListener("timeupdate", function () {
      if ($("plCur")) $("plCur").textContent = fmt(audio.currentTime);
      var dur = isFinite(audio.duration) ? audio.duration : 0;
      if ($("plSeek") && dur > 0) $("plSeek").value = Math.round((audio.currentTime || 0) / dur * 1000);
      if (navigator.mediaSession && dur > 0) {
        try { navigator.mediaSession.setPositionState({ duration: dur, playbackRate: audio.playbackRate, position: Math.min(audio.currentTime, dur) }); } catch (e) {}
      }
      savePlayerSoon();
    });
    audio.addEventListener("error", function () {
      var item = currentItem();
      if (item && item.type === "word" && P.srcIndex + 1 < item.srcs.length) {
        P.srcIndex++;
        audio.src = item.srcs[P.srcIndex];
        audio.load();
        var p = audio.play();
        if (p && p.catch) p.catch(function () {});
        return;
      }
      toast("音频加载失败：检查网络或重新下载本课");
      if (P.unit === 0) nextItem(true);
    });

    document.addEventListener("visibilitychange", function () {
      if (!document.hidden) {
        if (state.view === "bookHome" || state.view === "bookLesson") refreshDownloads();
        if (state.view === "bookLesson" && P.follow) setTimeout(scrollToCurrent, 200);
      }
    });
    window.addEventListener("hangeul:book-synced", function () {
      if (state.view === "bookHome") { renderWrongCard(); renderBookHome(); }
    });
  }

  // ------------------------------------------------------------ 启动
  function init() {
    document.documentElement.dataset.mode = currentMode();
    document.documentElement.style.colorScheme = currentMode() === "night" ? "dark" : "light";
    buildShell();
    renderThemeCards();
    bind();
    initMediaSession();
    var item = currentItem();
    if (item) {
      audio.src = item.srcs[0];
      audio.load();
      audio.playbackRate = P.rate;
      updateMediaSession();
    }
    var tab = "book";
    try { tab = localStorage.getItem(LS_TAB) || "book"; } catch (e) {}
    if (tab === "words") showWords();
    else showBookHome();
    renderDirectory();
    refreshDownloads();
    if ("serviceWorker" in navigator && /^https?:$/.test(location.protocol)) {
      window.addEventListener("load", function () { navigator.serviceWorker.register("sw.js").catch(function () {}); });
    }
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
