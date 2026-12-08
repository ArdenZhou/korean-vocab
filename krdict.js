/* 本地韩语基础词典检索：不调 API、不需要密钥 */
(function () {
  "use strict";

  var INDEX_URL = "krdict_index.json";
  var indexPromise = null;
  var index = null;
  var seq = 0;
  var ATTRIBUTION = '词典数据：韩国国立国语院《韩国语基础词典》 · CC BY-SA 2.0 KR';

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  function norm(s) {
    return String(s || "").toLowerCase().trim();
  }

  function load() {
    if (indexPromise) return indexPromise;
    indexPromise = fetch(INDEX_URL, { cache: "force-cache" })
      .then(function (r) {
        if (!r.ok) throw new Error("HTTP " + r.status);
        return r.json();
      })
      .then(function (data) {
        index = data && data.entries ? data.entries : [];
        return index;
      });
    return indexPromise;
  }

  function score(entry, q) {
    var word = norm(entry.word);
    var pron = norm(entry.pron);
    var zh = (entry.zh || []).map(norm);
    var defs = (entry.def || []).map(norm);
    var best = 0;
    function hit(value, exact, prefix, contains) {
      if (!value) return 0;
      if (value === q) return exact;
      if (value.indexOf(q) === 0) return prefix;
      if (value.indexOf(q) >= 0) return contains;
      return 0;
    }
    best = Math.max(best, hit(word, 1000, 800, 500));
    best = Math.max(best, hit(pron, 700, 550, 300));
    for (var i = 0; i < zh.length; i++) {
      best = Math.max(best, hit(zh[i], 900, 750, 450));
    }
    for (var j = 0; j < defs.length; j++) {
      best = Math.max(best, hit(defs[j], 300, 200, 100));
    }
    return best;
  }

  function render(entries, q) {
    var box = document.getElementById("searchResult");
    if (!box) return;
    if (!q) { box.innerHTML = ""; return; }
    if (!entries.length) {
      box.innerHTML = '<div class="search-hint">没有找到「' + esc(q) + '」</div>' +
        '<div class="search-hint">' + esc(ATTRIBUTION) + '</div>';
      return;
    }
    var html = '<div class="search-hint">找到 ' + entries.length + ' 个（显示前 ' + entries.length + ' 个）</div>';
    entries.forEach(function (e) {
      var link = e.code
        ? "https://krdict.korean.go.kr/dicSearch/SearchView?paraWordNo=" + encodeURIComponent(e.code)
        : "https://krdict.korean.go.kr/chn/dicSearch/search?mainSearchWord=" + encodeURIComponent(e.word || q);
      var zh = (e.zh || []).join("；");
      var def = (e.def || [])[0] || "";
      var pos = e.pos || "—";
      var pron = e.pron || "—";
      html += '<div class="search-item">' +
        '<div class="s-top"><span class="s-word">' + esc(e.word || "") + '</span>' +
        '<a class="s-loc" href="' + link + '" target="_blank" rel="noopener">词典 ↗</a></div>' +
        '<div class="s-meta"><span class="s-lab">词性</span>' + esc(pos) +
        ' · <span class="s-lab">实际读音</span>' + esc(pron) + '</div>' +
        (zh ? '<div class="s-explain"><span class="s-lab">中文</span>' + esc(zh) + '</div>' : '') +
        (def ? '<div class="s-note"><span class="s-lab">韩文释义</span>' + esc(def) + '</div>' : '') +
        '</div>';
    });
    html += '<div class="search-hint">' + esc(ATTRIBUTION) + '</div>';
    box.innerHTML = html;
  }

  function search(raw) {
    var q = norm(raw);
    var box = document.getElementById("searchResult");
    if (!q) { if (box) box.innerHTML = ""; return; }
    var my = ++seq;
    if (!index) {
      if (box) box.innerHTML = '<div class="search-hint">词典加载中…（首次约 10MB）</div>';
      load().then(function () {
        if (my === seq) search(raw);
      }).catch(function (err) {
        if (my === seq && box) {
          box.innerHTML = '<div class="search-hint">词典加载失败：' + esc(err.message) + '</div>';
        }
      });
      return;
    }
    var qNoSpace = q.replace(/\s+/g, "");
    var hits = [];
    for (var i = 0; i < index.length; i++) {
      var e = index[i];
      var s = score(e, q);
      if (!s && qNoSpace && qNoSpace !== q) s = score(e, qNoSpace);
      if (s) hits.push({ e: e, s: s });
    }
    hits.sort(function (a, b) {
      if (a.s !== b.s) return b.s - a.s;
      return (a.e.word || "").length - (b.e.word || "").length;
    });
    render(hits.slice(0, 50).map(function (x) { return x.e; }), raw.trim());
  }

  window.DICT = { search: search, load: load };
})();
