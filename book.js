/* 韩语课本复习 —— 听音、浏览、背诵、听写
 * 依赖 book_data.js 的 window.BOOK_TEXT；与 index.html 里的单词 App 共存。
 */
(function () {
  "use strict";

  var BOOK = window.BOOK_TEXT;
  if (!BOOK || !BOOK.lessons) return;

  var $ = function (id) { return document.getElementById(id); };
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
    { name: "夜紫", dots: ["#070E18", "#6E3BFF", "#FFC635"] },
    { name: "莓果", dots: ["#F7F7FD", "#FF9BB3", "#6353AC"] },
    { name: "复古", dots: ["#F3EDD1", "#E24B2A", "#0F1616"] },
    { name: "电紫", dots: ["#F6F1FF", "#7850EE", "#1F1244"] },
    { name: "旅行", dots: ["#F9F2EF", "#F98C53", "#3A2E2A"] }
  ];

  function currentTheme() {
    var t = parseInt(document.documentElement.dataset.theme || "0", 10);
    return (isNaN(t) || t < 0 || t >= THEME_LIST.length) ? 0 : t;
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
    if ($("themeName")) $("themeName").textContent = THEME_LIST[cur].name;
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

  var CACHE_NAME = "book-audio-v1";

  var APP_VIEWS = ["home", "studyView", "quizView", "summaryView", "wrongbookView"];
  var BVIEWS = ["bookHome", "bookLesson", "playerView", "reciteView", "dictateView"];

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
    recite: null,
    dictate: null,
    playerTextOpen: false,
    textMode: readTextMode()
  };
  var dlState = {};
  var P = readJSON(LS_PLAYER, { lesson: 1, seq: 1, time: 0, rate: 1, loop: "list" });
  if (!trackMap[P.lesson + ":" + P.seq]) { P = { lesson: 1, seq: 1, time: 0, rate: 1, loop: "list" }; }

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
  function kindLabel(t) {
    return { grammar: "语法", speaking: "口语", listening: "听力", extra: "补充" }[t.kind] || "";
  }
  function normKo(s) {
    return String(s || "").replace(/[^\uAC00-\uD7A3\u3131-\u318E0-9a-zA-Z]/g, "").toLowerCase();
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
    setTimeout(function () {
      if (t.parentNode) t.parentNode.removeChild(t);
    }, 2400);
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
  function canTTS() { return ("speechSynthesis" in window) && !!koVoice; }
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

  // ------------------------------------------------------------ 播放器

  var audio = new Audio();
  audio.preload = "metadata";
  audio.setAttribute("playsinline", "");
  var pendingSeek = P.time || 0;
  var saveTimer = null;

  function absUrl(f) { return new URL(f, location.href).href; }
  function currentTrack() { return trackMap[P.lesson + ":" + P.seq]; }

  function savePlayerNow() {
    writeJSON(LS_PLAYER, {
      lesson: P.lesson, seq: P.seq, time: audio.currentTime || 0,
      rate: P.rate, loop: P.loop
    }, true);
  }
  function savePlayerSoon() {
    if (saveTimer) return;
    saveTimer = setTimeout(function () { saveTimer = null; savePlayerNow(); }, 1500);
  }

  function updateMediaSession(t) {
    if (!("mediaSession" in navigator) || !t) return;
    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: t.label,
        artist: (t.lesson ? "第 " + t.lesson + " 课" : "预备 / 附录") + " · 首尔大学韩国语 1",
        album: "课本听音"
      });
    } catch (e) {}
  }

  function setTrack(lesson, seq, autoplay, seekTo) {
    var t = trackMap[lesson + ":" + seq];
    if (!t) return;
    var same = (P.lesson === lesson && P.seq === seq && audio.src);
    P.lesson = lesson;
    P.seq = seq;
    pendingSeek = seekTo || 0;
    if (!same) {
      try { audio.pause(); } catch (e) {}
      audio.src = t.file;
      audio.load();
    }
    audio.playbackRate = P.rate;
    updatePlayerUI();
    updateMediaSession(t);
    savePlayerNow();
    if (autoplay) {
      var p = audio.play();
      if (p && p.catch) p.catch(function () { toast("无法播放，检查网络或重新下载本课"); });
    }
    renderPlaylist();
  }

  function nextTrack(auto) {
    var list = tracksFor(P.lesson);
    var i = -1;
    for (var k = 0; k < list.length; k++) if (list[k].seq === P.seq) i = k;
    if (i >= 0 && i + 1 < list.length) {
      setTrack(P.lesson, list[i + 1].seq, true);
      return;
    }
    var order = lessons.map(function (l) { return l.n; });
    var li = order.indexOf(P.lesson);
    if (li >= 0 && li + 1 < order.length) {
      var nl = order[li + 1];
      var nt = tracksFor(nl)[0];
      if (nt) { setTrack(nl, nt.seq, true); return; }
    }
    try { audio.pause(); } catch (e) {}
  }

  function prevTrack() {
    if (audio.currentTime > 3) { audio.currentTime = 0; return; }
    var list = tracksFor(P.lesson);
    var i = -1;
    for (var k = 0; k < list.length; k++) if (list[k].seq === P.seq) i = k;
    if (i > 0) { setTrack(P.lesson, list[i - 1].seq, true); return; }
    var order = lessons.map(function (l) { return l.n; });
    var li = order.indexOf(P.lesson);
    if (li > 0) {
      var pl = order[li - 1];
      var pt = tracksFor(pl);
      if (pt.length) setTrack(pl, pt[pt.length - 1].seq, true);
    }
  }

  function updatePlayerUI() {
    var t = currentTrack();
    var L = lessonMap[P.lesson];
    var list = tracksFor(P.lesson);
    var idx = 0;
    for (var i = 0; i < list.length; i++) if (list[i].seq === P.seq) idx = i;
    if ($("plTitle")) {
      if ($("plLessonBadge")) $("plLessonBadge").textContent = (P.lesson ? "第 " + P.lesson + " 课" : "预备 / 附录");
      $("plTitle").textContent = t ? t.label : "—";
      $("plSub").textContent = (L ? L.title : "") + (list.length ? " · " + (idx + 1) + " / " + list.length : "");
      $("plPlay").textContent = audio.paused ? "▶" : "⏸";
      $("plSpeed").textContent = P.rate.toFixed(2).replace(/0$/, "") + "×";
      $("plLoop").textContent = P.loop === "list" ? "列表循环" : (P.loop === "one" ? "单段循环" : "播完即停");
      $("plLoop").className = "pb-opt" + (P.loop === "list" ? " on" : "");
      var dur = isFinite(audio.duration) ? audio.duration : (t ? t.dur : 0);
      $("plDur").textContent = fmt(dur);
      $("plCur").textContent = fmt(audio.currentTime || 0);
      if (dur > 0) $("plSeek").value = Math.round((audio.currentTime || 0) / dur * 1000);
      updateDownloadInfo();
    }
    updateMini();
  }

  function updatePlayerBarVisibility() {
    var bar = $("playerBar");
    if (!bar) return;
    var on = state.view === "playerView";
    bar.classList.toggle("hidden", !on);
    document.body.classList.toggle("has-playerbar", on);
  }

  function renderLessonChips() {
    var box = $("plLessonChips");
    if (!box) return;
    var html = "";
    lessons.forEach(function (l) {
      html += '<button data-pl="' + l.n + '" class="' + (l.n === P.lesson ? "active" : "") + '">' +
        (l.n ? "第" + l.n + "课" : "预备") + "</button>";
    });
    box.innerHTML = html;
  }

  function renderPlaylist() {
    var box = $("plPlaylist");
    if (!box) return;
    var L = lessonMap[P.lesson];
    if (!L) { box.innerHTML = ""; return; }
    var tracks = tracksFor(P.lesson);
    var html = '<div class="bk-card" style="padding:6px 10px;">';
    for (var i = 0; i < L.sections.length; i++) {
      var sec = L.sections[i];
      if (sec.type === "reading" || sec.type === "extra") continue;
      var secTracks = tracks.filter(function (t) { return t.si === i; });
      if (sec.type === "grammar") {
        var speaking = (L.sections[i + 1] && L.sections[i + 1].type === "speaking") ? L.sections[i + 1] : null;
        var sectionAudio = null;
        secTracks.forEach(function (t) { if (t.label === t.section) sectionAudio = t; });
        html += '<div class="pl-group">';
        if (sectionAudio) {
          html += trackRowHtml(sectionAudio, "pl-group-head", sec.title, "整段 · " + fmt(sectionAudio.dur));
        } else {
          html += '<div class="pl-group-head static"><div class="info"><div class="lb">' + esc(sec.title) +
            '</div><div class="mt">语法 · 整段无音频</div></div></div>';
        }
        secTracks.forEach(function (t) {
          if (t !== sectionAudio) html += trackRowHtml(t, "pl-subrow", t.label);
        });
        if (speaking) {
          var speakingTracks = tracks.filter(function (t) { return t.si === i + 1; });
          html += sectionRowHtml(speaking, speakingTracks, "speaking", i + 1, true);
          i += 1;
        }
        html += "</div>";
      } else if (sec.type === "speaking" || sec.type === "listening") {
        html += sectionRowHtml(sec, secTracks, sec.type, i, false);
      }
    }
    var extras = tracks.filter(function (t) { return t.si < 0; });
    if (extras.length) {
      html += '<div class="pl-group"><div class="pl-group-head static"><div class="info"><div class="lb">补充音频</div>' +
        '<div class="mt">未标注课文</div></div></div>';
      extras.forEach(function (t) { html += trackRowHtml(t, "pl-subrow", t.label); });
      html += "</div>";
    }
    html += "</div>";
    box.innerHTML = html;
  }

  function sectionRowHtml(sec, secTracks, kind, si, child) {
    var cls = child ? "pl-subrow" : "pl-toprow";
    var metaKind = kind === "speaking" ? "口语" : "听力";
    if (secTracks.length) {
      return secTracks.map(function (t) {
        return trackRowHtml(t, cls, sec.title, metaKind + " · " + fmt(t.dur));
      }).join("");
    }
    return '<div class="pl-tts-row ' + cls + '"><div class="info"><div class="lb">' + esc(sec.title) +
      '</div><div class="mt">' + metaKind + ' · 无音频，可朗读</div></div>' +
      '<button class="pl-tts-btn" data-tts-lesson="' + P.lesson + '" data-tts-si="' + si + '">🔊 朗读</button></div>';
  }

  function trackRowHtml(t, cls, label, meta) {
    var isActive = t.seq === P.seq;
    var sec = isActive ? sectionForTrack(t) : null;
    var hasText = !!(sec && sec.rows && sec.rows.length);
    var open = isActive && hasText && state.playerTextOpen;
    var dl = (dlState[P.lesson] && dlState[P.lesson].full) ? '<span class="dl-mark">已下载</span>' : "";
    var html = '<div class="pl-track ' + (cls || "") + (isActive ? " active" : "") + (open ? " open" : "") +
      '" data-pl-seq="' + t.seq + '">' +
      '<div class="info"><div class="lb">' + esc(label || t.label) + '</div>' +
      '<div class="mt">' + (meta || (fmt(t.dur) + " · " + kindLabel(t))) + "</div></div>" +
      dl +
      (isActive && hasText
        ? '<button class="pl-row-toggle" data-text-toggle="1" aria-label="' + (open ? "收起原文" : "展开原文") +
          '" aria-expanded="' + (open ? "true" : "false") + '" title="' + (open ? "收起原文" : "展开原文") + '">' +
          (open ? "▴" : "▾") + "</button>"
        : "") +
      "</div>";
    if (isActive) {
      if (hasText) {
        if (state.playerTextOpen) {
          html += textHtmlForTrack(t);
          html += '<div class="pl-text-end"><span>原文结束</span></div>';
        }
      } else {
        html += '<div class="pl-text-note">本段是补充音频，没有对应课文。</div>';
      }
    }
    return html;
  }

  function sectionForTrack(t) {
    var L = lessonMap[t.lesson];
    var si = (t.si == null ? -1 : parseInt(t.si, 10));
    if (!L || si < 0 || !L.sections || !L.sections[si]) return null;
    return L.sections[si];
  }

  function rowsForTrack(sec, t) {
    if (!sec || !sec.rows || !sec.rows.length) return [];
    var label = String(t.label || "").replace(/\s+/g, "");
    var groups = {};
    sec.rows.forEach(function (r) {
      if (r.group) groups[String(r.group).replace(/\s+/g, "")] = true;
    });
    if (label && groups[label]) {
      var picked = sec.rows.filter(function (r) {
        return r.kind === "text" && String(r.group || "").replace(/\s+/g, "") === label;
      });
      if (picked.length) return picked;
    }
    return sec.rows;
  }

  function textModeButtons() {
    return '<span class="pl-text-modes">' + TEXT_MODES.map(function (m) {
      return '<button type="button" class="' + (state.textMode === m ? "active" : "") + '" data-text-mode="' + m + '">' + TEXT_MODE_LABELS[m] + "</button>";
    }).join("") + "</span>";
  }

  function textHtmlForTrack(t) {
    var sec = sectionForTrack(t);
    if (!sec) return '<div class="pl-text-note">本段是补充音频，没有对应课文。</div>';
    var mode = state.textMode || "both";
    var rows = rowsForTrack(sec, t).filter(function (r) {
      if (r.kind === "marker") return !!(r.ko || r.cn);
      if (mode === "ko") return !!r.ko;
      if (mode === "cn") return !!r.cn;
      return !!(r.ko || r.cn);
    });
    if (!rows.length) return '<div class="pl-text-note">本段没有可显示的课文。</div>';
    var html = '<div class="pl-text mode-' + mode + '"><div class="pl-text-title"><span class="pl-text-title-label">本段原文 · ' + esc(sec.title) + "</span>" + textModeButtons() + "</div>";
    var lastGroup = "";
    rows.forEach(function (r) {
      if (r.kind === "marker") {
        html += '<div class="pl-text-marker">' + esc(r.cn || r.ko) + "</div>";
        return;
      }
      var g = r.group || "";
      if (g && g !== lastGroup) {
        lastGroup = g;
        html += '<div class="pl-text-group">' + esc(g) + "</div>";
      }
      html += '<div class="pl-text-line">';
      if (mode !== "cn" && r.ko) html += '<div class="pl-text-ko">' + esc(r.ko) + "</div>";
      if (mode !== "ko" && r.cn) html += '<div class="pl-text-cn">' + esc(r.cn) + "</div>";
      html += "</div>";
    });
    html += "</div>";
    return html;
  }

  function updateDownloadInfo() {
    var box = $("plDownloadInfo");
    if (!box) return;
    var d = dlState[P.lesson];
    var txt;
    if (!d) txt = "正在检查下载状态…";
    else if (d.busy) txt = "下载中 " + d.pct + "%（" + d.hit + " / " + d.total + "）";
    else if (d.full) txt = "本课已下载，可离线播放";
    else if (d.hit > 0) txt = "已下载 " + d.hit + " / " + d.total + " 段";
    else txt = "本课未下载，在线播放";
    box.innerHTML = '<div style="font-size:0.82rem;color:var(--muted);">' + esc(txt) + "</div>" +
      '<div class="bk-row"><button class="bk-btn primary" id="plDlBtn">' +
      (d && d.full ? "删除本课下载" : (d && d.busy ? "下载中…" : "下载本课")) +
      '</button><button class="bk-btn" id="plDlAll">下载下一课</button></div>';
    var b = $("plDlBtn");
    if (b) {
      b.disabled = !!(d && d.busy);
      b.onclick = function () {
        if (d && d.full) deleteLesson(P.lesson); else downloadLesson(P.lesson);
      };
    }
    var a = $("plDlAll");
    if (a) a.onclick = function () { downloadNextLesson(); };
  }

  function updateMini() {
    var bar = $("miniBar");
    if (!bar) return;
    var t = currentTrack();
    var hidden = (!t || audio.paused || state.view === "playerView");
    bar.classList.toggle("hidden", hidden);
    document.body.classList.toggle("has-mini", !hidden);
    if (hidden) return;
    $("miniTitle").textContent = (t.lesson ? "第" + t.lesson + "课 · " : "") + t.label;
    $("miniPlay").textContent = audio.paused ? "▶" : "⏸";
  }

  function updatePlayerBarVisibility() {
    var bar = $("playerBar");
    if (!bar) return;
    var on = state.view === "playerView";
    bar.classList.toggle("hidden", !on);
    document.body.classList.toggle("has-playerbar", on);
  }

  audio.addEventListener("play", function () {
    if (navigator.mediaSession) { try { navigator.mediaSession.playbackState = "playing"; } catch (e) {} }
    updatePlayerUI();
  });
  audio.addEventListener("pause", function () {
    if (navigator.mediaSession) { try { navigator.mediaSession.playbackState = "paused"; } catch (e) {} }
    savePlayerNow();
    updatePlayerUI();
  });
  audio.addEventListener("ended", function () {
    if (P.loop === "one") { audio.currentTime = 0; audio.play(); return; }
    if (P.loop === "off") { updatePlayerUI(); return; }
    nextTrack(true);
  });
  audio.addEventListener("loadedmetadata", function () {
    if (pendingSeek > 0 && pendingSeek < audio.duration) {
      try { audio.currentTime = pendingSeek; } catch (e) {}
    }
    pendingSeek = 0;
    updatePlayerUI();
  });
  audio.addEventListener("timeupdate", function () {
    if ($("plCur")) {
      $("plCur").textContent = fmt(audio.currentTime);
      var dur = isFinite(audio.duration) ? audio.duration : 0;
      if (dur > 0) $("plSeek").value = Math.round((audio.currentTime || 0) / dur * 1000);
    }
    if (navigator.mediaSession && isFinite(audio.duration) && audio.duration > 0) {
      try {
        navigator.mediaSession.setPositionState({
          duration: audio.duration, playbackRate: audio.playbackRate,
          position: Math.min(audio.currentTime, audio.duration)
        });
      } catch (e) {}
    }
    savePlayerSoon();
  });
  audio.addEventListener("error", function () {
    toast("音频加载失败：检查网络，或在「听音」里重新下载本课");
  });

  function initMediaSession() {
    if (!("mediaSession" in navigator)) return;
    try {
      navigator.mediaSession.setActionHandler("play", function () { audio.play(); });
      navigator.mediaSession.setActionHandler("pause", function () { audio.pause(); });
      navigator.mediaSession.setActionHandler("previoustrack", prevTrack);
      navigator.mediaSession.setActionHandler("nexttrack", function () { nextTrack(true); });
      navigator.mediaSession.setActionHandler("seekto", function (d) {
        if (d && d.seekTime != null) { try { audio.currentTime = d.seekTime; } catch (e) {} }
      });
    } catch (e) {}
  }

  // ------------------------------------------------------------ 离线下载

  function refreshDownloads() {
    if (!("caches" in window)) return Promise.resolve();
    return caches.open(CACHE_NAME).then(function (cache) {
      var jobs = lessons.map(function (l) {
        var list = tracksFor(l.n);
        var prev = dlState[l.n];
        var st = { hit: 0, total: list.length, pct: prev && prev.busy ? prev.pct : 0, busy: !!(prev && prev.busy), full: false };
        dlState[l.n] = st;
        var chain = Promise.resolve();
        list.forEach(function (t) {
          chain = chain.then(function () {
            return cache.match(absUrl(t.file)).then(function (r) {
              if (r) st.hit++;
            });
          });
        });
        return chain.then(function () {
          st.full = st.total > 0 && st.hit === st.total;
        });
      });
      return Promise.all(jobs).then(function () {
        if (state.view === "bookHome") renderBookHome();
        if (state.view === "playerView") { renderPlaylist(); updateDownloadInfo(); }
      });
    }).catch(function () {});
  }

  function downloadLesson(n) {
    if (!("caches" in window)) { toast("此浏览器不支持离线缓存"); return; }
    var list = tracksFor(n);
    if (!list.length) { toast("本课没有音频"); return; }
    if (dlState[n] && dlState[n].busy) return;
    if (navigator.storage && navigator.storage.persist) {
      try {
        var pp = navigator.storage.persist();
        if (pp && pp.catch) pp.catch(function () {});
      } catch (e) {}
    }
    var st = dlState[n] = { hit: 0, total: list.length, pct: 0, busy: true, full: false };
    renderPlaylist(); updateDownloadInfo();
    var cache;
    caches.open(CACHE_NAME).then(function (c) {
      cache = c;
      var chain = Promise.resolve();
      list.forEach(function (t, i) {
        chain = chain.then(function () {
          var url = absUrl(t.file);
          return fetch(url, { cache: "no-store" }).then(function (res) {
            if (!res.ok) throw new Error("HTTP " + res.status);
            return cache.put(url, res.clone());
          }).then(function () {
            st.hit = i + 1;
            st.pct = Math.round((i + 1) / list.length * 100);
            if (state.view === "playerView") updateDownloadInfo();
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
      toast("下载中断：" + e.message + "（已下载 " + st.hit + " 段）");
      refreshDownloads();
    });
  }

  function deleteLesson(n) {
    if (!("caches" in window)) return;
    if (!confirm("删除第 " + n + " 课的离线音频？之后需要联网才能播放。")) return;
    var list = tracksFor(n);
    caches.open(CACHE_NAME).then(function (cache) {
      var chain = Promise.resolve();
      list.forEach(function (t) {
        chain = chain.then(function () { return cache.delete(absUrl(t.file)); });
      });
      return chain;
    }).then(function () {
      toast("已删除第 " + n + " 课的离线音频");
      refreshDownloads();
    });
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
      if (!e || !e.wrong) return;
      if (e.rowIndex === -1) return;
      arr.push({
        key: k, wrong: e.wrong, cn: e.cn || "", ko: e.ko || "",
        lesson: e.lesson || 0, sectionId: e.sectionId || "", rowIndex: (e.rowIndex == null ? -1 : e.rowIndex)
      });
    });
    arr.sort(function (a, b) { return b.wrong - a.wrong; });
    return arr;
  }

  // ------------------------------------------------------------ 页面骨架

  function buildShell() {
    var nav = document.createElement("nav");
    nav.id = "tabbar";
    nav.innerHTML =
      '<button data-tab="words"><span class="ico">📚</span>单词</button>' +
      '<button data-tab="book"><span class="ico">📖</span>课本</button>' +
      '<button data-tab="player"><span class="ico">🎧</span>听音</button>';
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
        '<button id="plLoop" class="pb-opt">列表循环</button>' +
        '<button id="plPrev" class="pb-side">⏮</button>' +
        '<button id="plPlay" class="pb-play">▶</button>' +
        '<button id="plNext" class="pb-side">⏭</button>' +
        '<button id="plSpeed" class="pb-opt">1×</button>' +
      '</div>';
    document.body.appendChild(bar);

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
      '  <div class="bk-chips" id="bkSectionChips"></div>',
      '  <div id="bkSectionBody"></div>',
      '</div>',

      '  <div id="playerView" class="bk-view hidden">',
      '  <div class="bk-head"><div><h2>听音 <span class="ko">듣기</span></h2>',
      '    <div class="bk-sub">锁屏可播 · 按课下载 · 边骑边听</div></div></div>',
      '  <div class="bk-card" id="plDownloadInfo"></div>',
      '  <div class="pl-lesson-chips" id="plLessonChips"></div>',
      '  <div id="plPlaylist"></div>',
      '  <div id="bkAudioHost"></div>',
      '</div>',

      '<div id="reciteView" class="bk-view hidden">',
      '  <div class="bk-head bk-head-back">',
      '    <button class="bk-back" id="rcBack">←</button>',
      '    <div><h2>背诵</h2><div class="bk-sub" id="rcSub"></div></div>',
      '  </div>',
      '  <div class="bk-progress" id="rcProgress"></div>',
      '  <div class="rc-card">',
      '    <div class="rc-cn" id="rcCn"></div>',
      '    <div class="rc-ko" id="rcKo"></div>',
      '    <div class="rc-hidden-note" id="rcNote">先看中文回忆韩文，点下面显示答案</div>',
      '    <div class="bk-row">',
      '      <button class="bk-btn" id="rcReveal">显示韩文</button>',
      '      <button class="bk-btn" id="rcSpeak">🔊 朗读</button>',
      '    </div>',
      '  </div>',
      '  <div class="bk-row">',
      '    <button class="bk-btn danger" id="rcWrong">没记住</button>',
      '    <button class="bk-btn primary" id="rcRight">记住了</button>',
      '  </div>',
      '</div>',

      '<div id="dictateView" class="bk-view hidden">',
      '  <div class="bk-head bk-head-back">',
      '    <button class="bk-back" id="dcBack">←</button>',
      '    <div><h2>听写</h2><div class="bk-sub" id="dcSub"></div></div>',
      '  </div>',
      '  <div class="bk-seg" id="dcMode">',
      '    <button data-m="sentence" class="active">逐句</button>',
      '    <button data-m="section">整段</button>',
      '  </div>',
      '  <div class="bk-progress" id="dcProgress"></div>',
      '  <div class="dc-card">',
      '    <div class="dc-prompt" id="dcPrompt"></div>',
      '    <div class="dc-actions">',
      '      <button class="bk-btn" id="dcPlay">🔊 播放</button>',
      '      <button class="bk-btn" id="dcHint">显示中文</button>',
      '    </div>',
      '    <input class="dc-input" id="dcInput" type="text" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="输入韩文">',
      '    <textarea class="dc-text hidden" id="dcText" placeholder="听整段音频，写下你听到的内容（可留空，先听再对照）"></textarea>',
      '    <div class="dc-result hidden" id="dcResult"></div>',
      '    <div class="bk-row">',
      '      <button class="bk-btn primary" id="dcSubmit">提交 / 看答案</button>',
      '      <button class="bk-btn hidden" id="dcNext">下一个 →</button>',
      '      <button class="bk-btn primary hidden" id="dcSelfOk">我写对了</button>',
      '      <button class="bk-btn danger hidden" id="dcSelfNo">我写错了</button>',
      '      <button class="bk-btn hidden" id="dcRevealText">显示原文</button>',
      '    </div>',
      '  </div>',
      '</div>'
    ].join("");
    document.body.appendChild(app);
    document.body.classList.add("has-tabbar");
    audio.id = "bkAudio";
    $("bkAudioHost").appendChild(audio);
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
    window.scrollTo(0, 0);
    updatePlayerBarVisibility();
  }
  function showView(id) {
    hideAll();
    document.body.classList.add("book-mode");
    $(id).classList.remove("hidden");
    state.view = id;
    updateMini();
    window.scrollTo(0, 0);
    updatePlayerBarVisibility();
  }
  function showBookHome() {
    renderBookHome();
    showView("bookHome");
    setTab("book");
    refreshDownloads();
  }
  function showPlayer() {
    renderPlayer();
    showView("playerView");
    setTab("player");
    refreshDownloads();
  }

  // ------------------------------------------------------------ 首页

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
    renderGrammar();
    renderWrongCard();
    renderStorageCard();
  }

  function renderGrammar() {
    var list = $("bkGrammarList");
    if (!list) return;
    var n = parseInt(state.grammarLesson, 10) || 0;
    var items = BOOK.grammar.filter(function (g) { return !n || g.lesson === n; });
    if (!items.length) { list.innerHTML = '<div class="bk-note">这一课没有语法条目</div>'; return; }
    var html = "";
    items.forEach(function (g) {
      var no = g.no ? '<span class="g-no">' + esc(g.no) + "</span>" : "";
      html += '<div class="bk-grammar-item"><div class="g-top"><div class="g-point">' +
        no + esc(g.point) + "</div></div>";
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
    var base = '<div style="font-size:0.9rem;color:var(--ink-soft);">💾 离线空间</div>' +
      '<div id="bkStorageText" style="font-size:0.8rem;color:var(--muted);margin-top:6px;">检查中…</div>';
    card.innerHTML = base;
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
        txt += yes ? " · 已申请持久保存" : " · 系统可能在空间紧张时清理缓存";
        var el = $("bkStorageText");
        if (el) el.textContent = txt;
      });
    }).catch(function () {});
  }

  // ------------------------------------------------------------ 课详情

  function firstSectionIndex(L) {
    for (var i = 0; i < L.sections.length; i++) {
      if (L.sections[i].rows && L.sections[i].rows.length) return i;
    }
    return 0;
  }

  function openLesson(n, si) {
    if (!lessonMap[n]) return;
    state.lesson = n;
    state.sectionIndex = (si == null ? firstSectionIndex(lessonMap[n]) : si);
    renderLesson();
    showView("bookLesson");
    setTab("book");
  }

  function renderLesson() {
    var L = curLesson();
    if (!L) return;
    $("bkLessonTitle").textContent = "第" + L.n + "课 " + L.title;
    $("bkLessonSub").textContent = L.wordCount + " 词 · " +
      L.sections.filter(function (s) { return s.type !== "extra"; }).length + " 段";
    var chips = $("bkSectionChips");
    var html = "";
    L.sections.forEach(function (s, i) {
      html += '<button data-si="' + i + '" class="' + (i === state.sectionIndex ? "active" : "") + '">' +
        esc(s.title) + "</button>";
    });
    chips.innerHTML = html;
    renderSection();
  }

  function renderSection() {
    var L = curLesson();
    var sec = curSection();
    if (!L || !sec) return;
    var t = sec.trackSeq.length ? trackMap[L.n + ":" + sec.trackSeq[0]] : null;
    var html = '<div class="bk-card">';
    html += '<div class="bk-sec-head"><div style="flex:1"><div class="sec-title">' + esc(sec.title) + "</div>" +
      '<div class="sec-meta">' + (t ? fmt(t.dur) + " · 音轨 " + t.seq : (sec.rows.length ? "无教材音频 · 可朗读" : "暂无音频")) + "</div></div>";
    if (t) html += '<button class="bk-btn primary" data-action="play-section">▶</button>';
    else if (sec.rows.length) html += '<button class="bk-btn" data-action="speak-section">🔊 朗读</button>';
    html += "</div>";
    if (sec.rows.length) {
      html += '<div class="bk-sec-actions">' +
        '<button class="bk-btn" data-action="recite">背诵</button>' +
        '<button class="bk-btn" data-action="dictate">听写</button>' +
        "</div>";
    }
    if (!t && sec.rows.length) {
      html += '<div class="bk-note">本段没有配套教材音频；点「🔊 朗读」用系统韩语朗读整段，或直接看文本。</div>';
    }
    var lastGroup = "";
    sec.rows.forEach(function (r, i) {
      if (r.kind === "marker") {
        html += '<div class="bk-marker">' + esc(r.cn || r.ko) + "</div>";
        return;
      }
      if (r.group && r.group !== lastGroup) {
        lastGroup = r.group;
        html += '<div class="bk-group">' + esc(r.group) + "</div>";
      }
      html += '<div class="bk-line"><div class="txt">';
      if (r.cn) html += '<div class="cn">' + esc(r.cn) + "</div>";
      if (r.ko) html += '<div class="ko">' + esc(r.ko) + "</div>";
      html += "</div>";
      if (r.ko) html += '<button class="spk" data-action="speak-row" data-i="' + i + '">🔊</button>';
      html += "</div>";
    });
    html += "</div>";
    $("bkSectionBody").innerHTML = html;
  }

  function playSection(lessonN, secIndex) {
    var L = lessonMap[lessonN];
    if (!L) return;
    var sec = L.sections[secIndex];
    if (!sec || !sec.trackSeq.length) { toast("本段没有音频"); return; }
    setTrack(lessonN, sec.trackSeq[0], true);
    toast("正在播放：" + sec.title);
  }

  function speakSection() {
    var sec = curSection();
    if (!sec) return;
    speakSectionAt(state.lesson, state.sectionIndex);
  }

  function speakSectionAt(lessonN, secIndex) {
    var L = lessonMap[lessonN];
    if (!L) return;
    var sec = L.sections[secIndex];
    if (!sec) return;
    var text = sec.rows.filter(function (r) { return r.kind === "text" && r.ko; })
      .map(function (r) { return r.ko; }).join("\n");
    if (!text) { toast("本段没有可朗读的韩文"); return; }
    if (!speakKo(text)) toast("这个浏览器不支持语音合成；请直接看文本");
  }

  // ------------------------------------------------------------ 背诵

  function startRecite(lessonN, secIndex) {
    var L = lessonMap[lessonN];
    var sec = L && L.sections[secIndex];
    if (!sec) return;
    var items = [];
    sec.rows.forEach(function (r, i) {
      if (!r.ko || r.kind !== "text") return;
      items.push({
        key: rowKey(lessonN, sec.id, i, r.ko),
        cn: r.cn, ko: r.ko, lesson: lessonN, sectionId: sec.id, rowIndex: i
      });
    });
    if (!items.length) { toast("本段没有可背诵的句子"); return; }
    state.recite = { lesson: lessonN, sec: sec, si: secIndex, items: items, idx: 0, revealed: false, ok: 0, bad: 0, finished: false };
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

  function startDictate(lessonN, secIndex, fromWrong) {
    var L = lessonMap[lessonN];
    var sec = L && L.sections[secIndex];
    if (!sec) return;
    var items = [];
    sec.rows.forEach(function (r, i) {
      if (!r.ko || r.kind !== "text") return;
      items.push({
        key: rowKey(lessonN, sec.id, i, r.ko),
        cn: r.cn, ko: r.ko, lesson: lessonN, sectionId: sec.id, rowIndex: i
      });
    });
    if (!items.length) { toast("本段没有可听写的句子"); return; }
    var defaultMode = (sec.type === "reading" || (items.length === 1 && items[0].ko.length > 120)) ? "section" : "sentence";
    state.dictate = {
      lesson: lessonN, sec: sec, si: secIndex, items: items, idx: 0, mode: defaultMode,
      answered: false, showHint: false, correct: 0, wrong: 0, finished: false,
      fromWrong: false, sectionText: items.map(function (x) { return x.ko; }).join("\n")
    };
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
    for (var mi = 0; mi < mbtns.length; mi++) {
      mbtns[mi].classList.toggle("active", mbtns[mi].dataset.m === D.mode);
    }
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
      $("dcPrompt").textContent = "🔊 听发音，写出韩文" + (D.showHint && it.cn ? "（" + it.cn + "）" : "") +
        (canTTS() ? "" : "\n没有检测到韩语语音，可切到「整段」用教材音频。");
      $("dcHint").textContent = D.showHint ? "隐藏中文" : "显示中文";
      speakKo(it.ko);
    } else {
      $("dcPrompt").textContent = "🎧 听整段音频，写完后再对照原文";
      $("dcPlay").textContent = "🔊 播放整段";
      $("dcRevealText").classList.remove("hidden");
    }
    if (D.mode === "sentence") $("dcPlay").textContent = "🔊 再听一遍";
  }

  function submitDictate() {
    var D = state.dictate;
    if (!D || D.finished || D.answered) return;
    var it = D.items[D.idx];
    var val = $("dcInput").value;
    var ok = normKo(val) === normKo(it.ko);
    finishDictateItem(it, ok, val);
  }

  function finishDictateItem(it, ok, userText) {
    var D = state.dictate;
    D.answered = true;
    recordBook(it, ok);
    if (ok) { subWrong(it.key); D.correct++; } else { addWrong(it); D.wrong++; }
    var html = '<div class="' + (ok ? "ok" : "bad") + '">' +
      (ok ? "✓ 正确" : "✗ 不对") + "</div>";
    if (!ok && userText) html += '<div class="yours">你的答案：' + esc(userText) + "</div>";
    html += '<div class="ans">' + esc(it.ko) + "</div>";
    if (it.cn) html += '<div style="color:var(--muted);font-size:0.84rem;">' + esc(it.cn) + "</div>";
    $("dcResult").innerHTML = html;
    $("dcResult").classList.remove("hidden");
    $("dcSubmit").classList.add("hidden");
    $("dcHint").classList.add("hidden");
    $("dcNext").classList.remove("hidden");
    $("dcInput").disabled = true;
    $("dcProgress").textContent = (D.idx + 1) + " / " + D.items.length + " · 对 " + D.correct + " · 错 " + D.wrong;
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

  // ------------------------------------------------------------ 事件绑定

  function bind() {
    $("tabbar").addEventListener("click", function (e) {
      var b = e.target.closest("button");
      if (!b) return;
      var t = b.dataset.tab;
      if (t === "words") showWords();
      else if (t === "book") showBookHome();
      else showPlayer();
    });

    $("themeBtn").addEventListener("click", function (e) {
      e.stopPropagation();
      var pop = $("themePop");
      if (!pop) return;
      if (pop.classList.contains("hidden")) showThemePop();
      else hideThemePop();
    });
    document.addEventListener("click", function (e) {
      if (!e.target.closest("#themePop") && !e.target.closest("#themeBtn")) hideThemePop();
    });
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape") hideThemePop();
    });

    $("miniPlay").addEventListener("click", function () {
      if (audio.paused) audio.play(); else audio.pause();
    });
    $("miniOpen").addEventListener("click", showPlayer);
    $("miniBar").addEventListener("click", function (e) {
      if (e.target.id === "miniTitle") showPlayer();
    });

    $("bkHomeTabs").addEventListener("click", function (e) {
      var b = e.target.closest("button");
      if (!b) return;
      var btns = $("bkHomeTabs").querySelectorAll("button");
      for (var i = 0; i < btns.length; i++) btns[i].classList.remove("active");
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
    $("bkWrongCard").addEventListener("click", function (e) {
      if (e.target.id === "bkWrongReview") startDictateFromWrong();
    });
    $("bkBackHome").addEventListener("click", showBookHome);
    $("bkSectionChips").addEventListener("click", function (e) {
      var b = e.target.closest("[data-si]");
      if (!b) return;
      state.sectionIndex = parseInt(b.dataset.si, 10);
      renderLesson();
    });
    $("bkSectionBody").addEventListener("click", function (e) {
      var b = e.target.closest("[data-action]");
      if (!b) return;
      var act = b.dataset.action;
      if (act === "play-section") playSection(state.lesson, state.sectionIndex);
      else if (act === "speak-section") speakSection();
      else if (act === "recite") startRecite(state.lesson, state.sectionIndex);
      else if (act === "dictate") startDictate(state.lesson, state.sectionIndex, false);
      else if (act === "speak-row") {
        var sec = curSection();
        var i = parseInt(b.dataset.i, 10);
        if (sec && sec.rows[i] && sec.rows[i].ko) speakKo(sec.rows[i].ko);
      }
    });

    // 播放器
    $("plPlay").addEventListener("click", function () {
      if (audio.paused) {
        if (!audio.src) {
          var t = tracksFor(P.lesson)[0];
          if (t) setTrack(P.lesson, t.seq, true);
        } else audio.play();
      } else audio.pause();
    });
    $("plPrev").addEventListener("click", prevTrack);
    $("plNext").addEventListener("click", function () { nextTrack(true); });
    $("plSeek").addEventListener("input", function () {
      var dur = isFinite(audio.duration) ? audio.duration : 0;
      if (dur > 0) audio.currentTime = this.value / 1000 * dur;
    });
    $("plSpeed").addEventListener("click", function () {
      var opts = [0.5, 0.75, 1, 1.25];
      var i = opts.indexOf(P.rate);
      P.rate = opts[(i + 1) % opts.length];
      audio.playbackRate = P.rate;
      savePlayerNow();
      updatePlayerUI();
    });
    $("plLoop").addEventListener("click", function () {
      P.loop = P.loop === "list" ? "one" : (P.loop === "one" ? "off" : "list");
      savePlayerNow();
      updatePlayerUI();
    });
    $("plLessonChips").addEventListener("click", function (e) {
      var b = e.target.closest("[data-pl]");
      if (!b) return;
      var n = parseInt(b.dataset.pl, 10);
      var wasPlaying = !audio.paused;
      var first = tracksFor(n)[0];
      if (first) setTrack(n, first.seq, wasPlaying);
      renderLessonChips();
      renderPlaylist();
      updatePlayerUI();
    });
    $("plPlaylist").addEventListener("click", function (e) {
      var tts = e.target.closest("[data-tts-si]");
      if (tts) {
        e.preventDefault();
        speakSectionAt(Number(tts.dataset.ttsLesson), Number(tts.dataset.ttsSi));
        return;
      }
      var mb = e.target.closest("[data-text-mode]");
      if (mb) {
        e.preventDefault();
        var m = mb.dataset.textMode;
        if (TEXT_MODES.indexOf(m) < 0) return;
        state.textMode = m;
        saveTextMode();
        renderPlaylist();
        return;
      }
      var tb = e.target.closest("[data-text-toggle]");
      if (tb) {
        e.preventDefault();
        state.playerTextOpen = !state.playerTextOpen;
        renderPlaylist();
        return;
      }
      var b = e.target.closest("[data-pl-seq]");
      if (!b) return;
      setTrack(P.lesson, parseInt(b.dataset.plSeq, 10), true);
    });

    // 背诵
    $("rcBack").addEventListener("click", function () {
      if (state.recite && state.recite.sec) openLesson(state.recite.lesson, state.recite.si);
      else showBookHome();
    });
    $("rcReveal").addEventListener("click", function () {
      var R = state.recite;
      if (!R) return;
      if (R.finished) {
        R.idx = 0; R.ok = 0; R.bad = 0; R.revealed = false; R.finished = false;
        renderRecite();
      } else revealRecite();
    });
    $("rcSpeak").addEventListener("click", function () {
      var R = state.recite;
      if (R && !R.finished) speakKo(R.items[R.idx].ko);
    });
    $("rcWrong").addEventListener("click", function () { markRecite(false); });
    $("rcRight").addEventListener("click", function () { markRecite(true); });

    // 听写
    $("dcBack").addEventListener("click", backFromDictate);
    $("dcMode").addEventListener("click", function (e) {
      var b = e.target.closest("button");
      if (!b || !state.dictate) return;
      var btns = $("dcMode").querySelectorAll("button");
      for (var i = 0; i < btns.length; i++) btns[i].classList.remove("active");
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
        if (D.sec && D.sec.trackSeq.length) setTrack(D.lesson, D.sec.trackSeq[0], true);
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
    $("dcInput").addEventListener("keydown", function (e) {
      if (e.key === "Enter") { e.preventDefault(); submitDictate(); }
    });
    $("dcRevealText").addEventListener("click", function () {
      var D = state.dictate;
      if (!D) return;
      $("dcResult").classList.remove("hidden");
      $("dcResult").innerHTML = '<div style="color:var(--accent);font-size:1.05rem;white-space:pre-line;">' +
        esc(D.sectionText) + "</div>";
      $("dcRevealText").classList.add("hidden");
      $("dcSelfOk").classList.remove("hidden");
      $("dcSelfNo").classList.remove("hidden");
    });
    $("dcSelfOk").addEventListener("click", function () { selfJudgeSection(true); });
    $("dcSelfNo").addEventListener("click", function () { selfJudgeSection(false); });

    // 网页切回时刷新下载状态（缓存可能被系统清理）
    document.addEventListener("visibilitychange", function () {
      if (!document.hidden && (state.view === "bookHome" || state.view === "playerView")) refreshDownloads();
    });
    // 云同步拉回后刷新
    window.addEventListener("hangeul:book-synced", function () {
      if (state.view === "bookHome") { renderWrongCard(); renderBookHome(); }
    });
  }

  function selfJudgeSection(ok) {
    var D = state.dictate;
    if (!D || !D.sec) return;
    var key = rowKey(D.lesson, D.sec.id, -1, D.sectionText);
    var item = {
      key: key, cn: "整段：" + D.sec.title, ko: D.sectionText,
      lesson: D.lesson, sectionId: D.sec.id, rowIndex: -1
    };
    recordBook(item, ok);
    if (ok) D.correct = D.items.length; else D.wrong = D.items.length;
    D.finished = true;
    renderDictateEnd();
  }

  function renderPlayer() {
    var L = lessonMap[P.lesson];
    if (!L) { P.lesson = 1; P.seq = 1; }
    renderLessonChips();
    renderPlaylist();
    updatePlayerUI();
  }

  // ------------------------------------------------------------ 启动

  function init() {
    buildShell();
    renderThemeCards();
    bind();
    initMediaSession();
    // 恢复上次播放位置（不自动播放）
    var t = currentTrack();
    if (t) {
      audio.src = t.file;
      audio.load();
      audio.playbackRate = P.rate;
      updateMediaSession(t);
    }
    var tab = "book";
    try { tab = localStorage.getItem(LS_TAB) || "book"; } catch (e) {}
    if (tab === "player") showPlayer();
    else if (tab === "words") showWords();
    else showBookHome();
    refreshDownloads();
    if ("serviceWorker" in navigator && /^https?:$/.test(location.protocol)) {
      window.addEventListener("load", function () {
        navigator.serviceWorker.register("sw.js").catch(function () {});
      });
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
