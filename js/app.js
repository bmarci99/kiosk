/* Kiosk: a calm daily news reader.
   Vanilla JS, hash routing, data from data/news.json (built by scripts/fetch_news.py). */
(() => {
  "use strict";

  // ---------- Constants ----------
  const TOPICS = [
    { id: "top",      label: "Top stories", short: "Top",      color: "var(--accent)" },
    { id: "ai",       label: "AI & Claude", short: "AI",       color: "#D97757" },
    { id: "watch",    label: "Watch",       short: "Watch",    color: "#E11D48", pseudo: true },
    { id: "world",    label: "World",       short: "World",    color: "#2F6FED" },
    { id: "politics", label: "Politics & home", short: "Politics", color: "#8A5CF6" },
    { id: "business", label: "Business",    short: "Business", color: "#0E9F6E" },
    { id: "tech",     label: "Technology",  short: "Tech",     color: "#E5402A" },
    { id: "science",  label: "Science & health", short: "Science", color: "#0EA5B7" },
    { id: "sport",    label: "Sport",       short: "Sport",    color: "#E08A00" },
    { id: "culture",  label: "Culture",     short: "Culture",  color: "#D9467E" },
  ];
  const TOPIC = Object.fromEntries(TOPICS.map((t) => [t.id, t]));
  const LANGS = [
    { id: "en", name: "English", code: "EN" },
    { id: "hu", name: "Magyar",  code: "HU" },
    { id: "de", name: "Deutsch", code: "DE" },
  ];
  const LANG = Object.fromEntries(LANGS.map((l) => [l.id, l]));
  const PAGE = 20;
  const STORE = { settings: "kiosk-settings", read: "kiosk-read", saved: "kiosk-saved" };

  // ---------- Small helpers ----------
  const $ = (s, el = document) => el.querySelector(s);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
  const store = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage full or blocked */ } };
  const icon = {
    arrow: '<svg viewBox="0 0 24 24"><path d="M5 12h14M13 6l6 6-6 6"/></svg>',
    out: '<svg viewBox="0 0 24 24"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg>',
    bookmark: '<svg viewBox="0 0 24 24"><path d="M6 4h12v16l-6-4-6 4V4Z"/></svg>',
    share: '<svg viewBox="0 0 24 24"><path d="M12 3v13M7 8l5-5 5 5M5 14v5a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-5"/></svg>',
    close: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg>',
    search: '<svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.2-4.2"/></svg>',
    wifi: '<svg viewBox="0 0 24 24"><path d="M2 8.5a15 15 0 0 1 20 0M5 12a10 10 0 0 1 14 0M8.5 15.5a5 5 0 0 1 7 0M3 3l18 18"/></svg>',
    up: '<svg viewBox="0 0 24 24"><path d="M12 19V5M6 11l6-6 6 6"/></svg>',
    check: '<svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
    soundOff: '<svg viewBox="0 0 24 24"><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="m16 9.5 5 5M21 9.5l-5 5"/></svg>',
    soundOn: '<svg viewBox="0 0 24 24"><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/></svg>',
    play: '<svg viewBox="0 0 24 24"><path d="M8 5.5v13a1 1 0 0 0 1.5.86l11-6.5a1 1 0 0 0 0-1.72l-11-6.5A1 1 0 0 0 8 5.5Z" fill="currentColor" stroke="none"/></svg>',
    paper: '<svg viewBox="0 0 24 24"><path d="M4 5h13v14H6a2 2 0 0 1-2-2V5Z"/><path d="M17 9h3v8a2 2 0 0 1-2 2"/><path d="M8 9h5M8 13h5"/></svg>',
  };

  // ---------- State ----------
  const settings = Object.assign(
    { theme: "system", size: "m", lang: "all", langs: { en: true, hu: true, de: true }, hidden: {}, hideRead: false },
    load(STORE.settings, {})
  );
  let readMap = load(STORE.read, {});
  let saved = load(STORE.saved, []);
  let data = null;         // { updated, sources, articles }
  let srcById = {};
  let loadError = null;
  let lastFetch = 0;
  let baseHash = "#/";     // the page under the reader
  let renderedBase = null; // which base hash is currently rendered
  let readerFromApp = false;
  let latestLimit = PAGE;
  let installEvent = null;

  // Forget read marks older than 10 days.
  const tenDays = Date.now() - 10 * 864e5;
  readMap = Object.fromEntries(Object.entries(readMap).filter(([, t]) => t > tenDays));
  store(STORE.read, readMap);

  const saveSettings = () => store(STORE.settings, settings);
  const isRead = (id) => !!readMap[id];
  const isSaved = (id) => saved.some((a) => a.id === id);
  const isVideo = (a) => a.kind === "video" || a.kind === "short";
  const fmtViews = (n) => !n ? "" : n >= 1e6 ? `${(n / 1e6).toFixed(n >= 1e7 ? 0 : 1)}M views` : n >= 1e3 ? `${Math.round(n / 1e3)}K views` : `${n} views`;
  const byViews = (a, b) => (b.views || 0) - (a.views || 0);
  const src = (a) => srcById[a.source] || { name: a.source, color: "#888", lang: a.lang };

  // ---------- Theme & size ----------
  const media = matchMedia("(prefers-color-scheme: dark)");
  function applyTheme() {
    const dark = settings.theme === "dark" || (settings.theme === "system" && media.matches);
    document.documentElement.dataset.theme = dark ? "dark" : "light";
    document.documentElement.dataset.size = settings.size;
    document.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.setAttribute("content", dark ? "#0E0F11" : "#FAF9F6"));
  }
  media.addEventListener?.("change", applyTheme);
  applyTheme();

  // ---------- Time ----------
  function ago(ts) {
    const s = Date.now() / 1000 - ts;
    if (s < 90) return "Just now";
    if (s < 3600) return `${Math.round(s / 60)} min ago`;
    if (s < 86400) return `${Math.round(s / 3600)} hr ago`;
    const d = new Date(ts * 1000);
    const y = new Date(); y.setDate(y.getDate() - 1);
    if (d.toDateString() === y.toDateString()) return "Yesterday";
    return d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
  }
  function greeting() {
    const h = new Date().getHours();
    if (h < 5) return "Good <em>night</em>.";
    if (h < 12) return "Good <em>morning</em>.";
    if (h < 18) return "Good <em>afternoon</em>.";
    return "Good <em>evening</em>.";
  }

  // ---------- Data ----------
  async function fetchNews({ quiet = false } = {}) {
    const btn = $("#refreshBtn");
    btn.classList.add("spinning");
    try {
      const res = await fetch(`data/news.json?t=${Date.now()}`, { cache: "no-store" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const next = await res.json();
      const isNew = !data || next.updated !== data.updated;
      data = next;
      srcById = Object.fromEntries(data.sources.map((s) => [s.id, s]));
      loadError = null;
      lastFetch = Date.now();
      if (!quiet) toast(isNew ? `${visible().length} stories · updated ${ago(data.updated).toLowerCase()}` : "You're up to date");
      return isNew;
    } catch (e) {
      loadError = e;
      if (!quiet || !data) toast(navigator.onLine ? "Couldn't load the news" : "You're offline");
      return false;
    } finally {
      btn.classList.remove("spinning");
    }
  }

  /** Articles the user wants to see: enabled languages, current language filter, enabled sources. */
  function visible({ ignoreRead = false } = {}) {
    if (!data) return [];
    return data.articles.filter((a) => {
      if (!settings.langs[a.lang]) return false;
      if (settings.lang !== "all" && a.lang !== settings.lang) return false;
      if (settings.hidden[src(a).name]) return false;
      if (settings.hideRead && !ignoreRead && isRead(a.id)) return false;
      return true;
    });
  }

  /** Pick a varied set of lead stories: recent, with a photo, one per publisher. */
  function pickLeads(list, n) {
    const seen = new Set();
    const out = [];
    const recent = list.filter((a) => a.image && Date.now() / 1000 - a.ts < 18 * 3600);
    for (const a of recent.length >= n ? recent : list) {
      const name = src(a).name;
      if (seen.has(name)) continue;
      seen.add(name);
      out.push(a);
      if (out.length === n) break;
    }
    return out;
  }

  // ---------- Templates ----------
  const metaHTML = (a, { kicker = false, lang = settings.lang === "all" } = {}) => {
    const s = src(a);
    const t = TOPIC[a.topic] || TOPIC.top;
    return `<div class="meta">
      ${kicker && a.topic !== "top" ? `<span class="kicker" style="--c:${t.color}">${esc(t.short)}</span><span class="sep">·</span>` : ""}
      <span class="src"><i style="--sc:${esc(s.color)}"></i>${esc(s.name)}</span>
      <span class="sep">·</span>${a.views ? `<span>${fmtViews(a.views)}</span>` : `<time datetime="${new Date(a.ts * 1000).toISOString()}">${ago(a.ts)}</time>`}
      ${lang ? `<span class="lang">${LANG[a.lang]?.code || ""}</span>` : ""}
    </div>`;
  };

  const mediaHTML = (a, cls = "") => {
    const s = src(a);
    const initial = esc((s.name || "?").replace(/^the\s+/i, "").charAt(0).toUpperCase());
    return `<div class="media ${cls}" style="--sc:${esc(s.color)}">
      <span class="fallback">${initial}</span>
      ${a.image ? `<img src="${esc(a.image)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" onload="this.classList.add('loaded')" onerror="this.remove()">` : ""}
      ${isVideo(a) ? `<span class="play">${icon.play}</span>` : ""}
    </div>`;
  };

  const link = (a, cls, inner) =>
    `<a class="story ${cls}${isRead(a.id) ? " read" : ""}" href="#/read/${a.id}" data-id="${a.id}">${inner}</a>`;

  const heroHTML = (a) => link(a, "hero", `
    ${mediaHTML(a)}
    <div class="body">
      ${metaHTML(a, { kicker: true })}
      <h3 class="title">${esc(a.title)}</h3>
      ${a.summary ? `<p class="summary">${esc(a.summary)}</p>` : ""}
    </div>`);

  const rowHTML = (a, { num = null, kicker = false, thumb = true, hl = null } = {}) => link(a, `row${thumb && a.image ? "" : " no-thumb"}`, `
    ${num != null ? `<span class="num">${num}</span>` : ""}
    <div class="body">
      ${metaHTML(a, { kicker })}
      <h3 class="title">${hl ? hl(a.title) : esc(a.title)}</h3>
      ${hl && a.summary ? `<p class="summary" style="display:-webkit-box">${hl(a.summary)}</p>` : ""}
    </div>
    ${thumb && a.image ? mediaHTML(a) : ""}`);

  const cardHTML = (a, { kicker = false } = {}) => link(a, "card", `
    ${mediaHTML(a)}
    ${metaHTML(a, { kicker })}
    <h3 class="title">${esc(a.title)}</h3>
    ${a.summary ? `<p class="summary">${esc(a.summary)}</p>` : ""}`);

  const featureHTML = (a) => link(a, "feature", `
    ${mediaHTML(a)}
    <div class="overlay">
      ${metaHTML(a, { kicker: true })}
      <h3 class="title">${esc(a.title)}</h3>
    </div>`);

  const shortHTML = (a) => link(a, "short", `
    ${mediaHTML(a)}
    <div class="overlay">
      <h3 class="title">${esc(a.title)}</h3>
      <div class="meta"><span class="src">${esc(src(a).name)}</span>${a.views ? `<span class="sep">·</span><span>${fmtViews(a.views).replace(" views", "")}</span>` : ""}</div>
    </div>`);

  const shortsSection = (items, title = "Shorts", sub = "Quick explainers") => items.length < 2 ? "" : `<section class="section">
    <div class="section-head" style="--c:#E11D48"><h2><span class="dot"></span>${esc(title)}</h2><span class="meta">${esc(sub)}</span></div>
    <div class="carousel shorts">${items.map(shortHTML).join("")}</div></section>`;

  const videosSection = (items, title = "Watch", more = true) => !items.length ? "" : `<section class="section">
    <div class="section-head" style="--c:#E11D48"><h2><span class="dot"></span>${esc(title)}</h2>${more ? `<a href="#/topic/watch">All videos ${icon.arrow}</a>` : ""}</div>
    <div class="carousel">${items.map((a) => cardHTML(a)).join("")}</div></section>`;

  const langSeg = () => `<div class="seg" role="group" aria-label="Language">
    <button data-lang="all" aria-pressed="${settings.lang === "all"}">All</button>
    ${LANGS.filter((l) => settings.langs[l.id]).map((l) =>
      `<button data-lang="${l.id}" aria-pressed="${settings.lang === l.id}"><span class="flag">${l.code}</span>${l.name}</button>`).join("")}
  </div>`;

  const emptyHTML = (glyph, title, text, action = "") =>
    `<div class="empty"><div class="glyph">${glyph}</div><h3>${title}</h3><p>${text}</p>${action}</div>`;

  function mastheadHTML() {
    const date = new Date().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });
    const stale = data && Date.now() / 1000 - data.updated > 3 * 3600;
    return `<section class="masthead">
      <div>
        <div class="masthead-date"><span>${date}</span>${data ? `<span class="sep">·</span><span class="live${stale ? " stale" : ""}">Updated ${ago(data.updated).toLowerCase()}</span>` : ""}</div>
        <h1>${greeting()}</h1>
      </div>
      <div class="masthead-tools">${langSeg()}<a class="reel-cta" href="#/reel">${icon.play}<span>Reel</span></a></div>
    </section>`;
  }

  function railHTML(active, list) {
    const counts = {};
    for (const a of list) {
      if (isVideo(a)) counts.watch = (counts.watch || 0) + 1;
      else counts[a.topic] = (counts[a.topic] || 0) + 1;
    }
    return `<div class="rail-wrap"><nav class="rail" aria-label="Topics">
      ${TOPICS.map((t) => {
        const n = t.id === "top" ? list.filter((a) => !isVideo(a)).length : counts[t.id] || 0;
        if (t.id !== "top" && !n) return "";
        return `<a class="chip" href="${t.id === "top" ? "#/" : `#/topic/${t.id}`}" aria-current="${t.id === active}" style="--c:${t.color}">
          ${t.id !== "top" ? '<span class="dot"></span>' : ""}${esc(t.short)}<span class="count">${n}</span></a>`;
      }).join("")}
    </nav></div>`;
  }

  // ---------- Views ----------
  function skeleton() {
    return `${mastheadHTML()}<div class="sk sk-hero"></div>
      <div class="sk sk-line" style="width:40%"></div><div class="sk sk-line" style="height:28px;width:92%"></div>
      <div class="sk sk-line" style="height:28px;width:70%"></div><div class="sk sk-line" style="width:85%"></div>`;
  }

  function errorView() {
    return mastheadHTML() + emptyHTML(icon.wifi, "No news right now",
      navigator.onLine ? "The news file couldn't be loaded. Try again in a moment." : "You're offline. Connect to the internet to load today's stories.",
      `<button class="btn" data-action="retry">Try again</button>`);
  }

  function todayView() {
    if (!data) return loadError ? errorView() : skeleton();
    const list = visible();
    if (!list.length) return mastheadHTML() + railHTML("top", list) + emptyHTML(icon.paper, "Nothing to show",
      "Every story is filtered out. Turn on more languages or sources in Settings.", `<a class="btn" href="#/settings">Open settings</a>`);

    const media = list.filter(isVideo);
    const shorts = media.filter((a) => a.kind === "short").sort(byViews).slice(0, 12);
    const videos = media.filter((a) => a.kind === "video").slice(0, 8);
    const news = list.filter((a) => !isVideo(a));
    if (!news.length) return mastheadHTML() + railHTML("top", list) + shortsSection(shorts) + videosSection(videos);
    const leads = pickLeads(news, 6);
    const used = new Set(leads.map((a) => a.id));
    const [hero, ...ranked] = leads;

    let html = mastheadHTML() + railHTML("top", list);
    html += `<div class="top-grid">
      ${heroHTML(hero)}
      <div class="list ranked" aria-label="Top stories">
        ${ranked.map((a, i) => rowHTML(a, { num: i + 2, kicker: true })).join("")}
      </div>
    </div>`;

    // One section per topic, newest first, each showing four stories not shown above.
    let sections = 0;
    for (const t of TOPICS.slice(1).filter((t) => !t.pseudo)) {
      const items = news.filter((a) => a.topic === t.id && !used.has(a.id)).slice(0, 4);
      if (items.length < 2) continue;
      items.forEach((a) => used.add(a.id));
      html += `<section class="section">
        <div class="section-head" style="--c:${t.color}"><h2><span class="dot"></span>${esc(t.label)}</h2>
          <a href="#/topic/${t.id}">See all ${icon.arrow}</a></div>
        <div class="carousel">${items.map((a) => cardHTML(a)).join("")}</div>
      </section>`;
      sections++;
      if (sections === 1) html += shortsSection(shorts);
      if (sections === 3) html += videosSection(videos);
      if (sections === 2 || sections === 5) {
        const f = news.find((a) => a.image && !used.has(a.id));
        if (f) { used.add(f.id); html += featureHTML(f); }
      }
    }

    if (sections < 3) html += (sections < 1 ? shortsSection(shorts) : "") + videosSection(videos);
    const rest = news.filter((a) => !used.has(a.id));
    if (rest.length) {
      html += `<section class="section narrow">
        <div class="section-head"><h2>Latest</h2><span class="meta">${rest.length} more</span></div>
        <div class="list">${rest.slice(0, latestLimit).map((a) => rowHTML(a, { kicker: true })).join("")}</div>
        ${rest.length > latestLimit ? `<button class="more-btn" data-action="more">Show more stories</button>` : ""}
      </section>`;
    }
    return html;
  }

  function topicView(id) {
    const t = TOPIC[id];
    if (!t) return todayView();
    if (!data) return loadError ? errorView() : skeleton();
    const all = visible();
    let html = mastheadHTML() + railHTML(id, all);
    if (id === "watch") {
      const media = all.filter(isVideo);
      if (!media.length) return html + emptyHTML(icon.play, "No videos", "Video explainers are in English. Switch the language to All or English.");
      const vids = media.filter((a) => a.kind === "video");
      return html + shortsSection(media.filter((a) => a.kind === "short").sort(byViews), "Shorts", "Most watched first")
        + `<section class="section"><div class="section-head" style="--c:${t.color}"><h2><span class="dot"></span>Latest videos</h2></div>
          <div class="grid cols">${vids.slice(0, latestLimit).map((a) => cardHTML(a, { kicker: true })).join("")}</div>
          ${vids.length > latestLimit ? `<button class="more-btn" data-action="more">Show more videos</button>` : ""}</section>`;
    }
    const topicMedia = all.filter((a) => isVideo(a) && a.topic === id);
    const list = all.filter((a) => a.topic === id && !isVideo(a));
    if (!list.length) return html + (topicMedia.length ? shortsSection(topicMedia.filter((a) => a.kind === "short")) + videosSection(topicMedia.filter((a) => a.kind === "video"))
      : emptyHTML(icon.paper, `No ${t.short.toLowerCase()} stories`, "Try another language or topic."));
    const [lead, ...rest] = list;
    const ranked = rest.slice(0, 4);
    const cards = rest.slice(4, 10);
    const rows = rest.slice(10);
    html += `<div class="top-grid">${heroHTML(lead)}
      <div class="list ranked">${ranked.map((a, i) => rowHTML(a, { num: i + 2 })).join("")}</div></div>`;
    html += shortsSection(topicMedia.filter((a) => a.kind === "short").sort(byViews), "Shorts", `${t.short} explainers`);
    if (cards.length) html += `<section class="section"><div class="section-head" style="--c:${t.color}"><h2><span class="dot"></span>${esc(t.label)}</h2></div>
      <div class="grid cols">${cards.map((a) => cardHTML(a)).join("")}</div></section>`;
    if (rows.length) html += `<section class="section narrow"><div class="section-head"><h2>More ${esc(t.short.toLowerCase())}</h2></div>
      <div class="list">${rows.slice(0, latestLimit).map((a) => rowHTML(a)).join("")}</div>
      ${rows.length > latestLimit ? `<button class="more-btn" data-action="more">Show more stories</button>` : ""}</section>`;
    html += videosSection(topicMedia.filter((a) => a.kind === "video").slice(0, 8), `${t.short} videos`);
    return html;
  }

  // Search: accent-insensitive, highlights matches in place.
  const fold = (s) => {
    let out = "";
    for (const ch of s) {
      const f = ch.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
      out += f.length === 1 ? f : ch.toLowerCase().slice(0, 1) || " ";
    }
    return out;
  };
  function highlighter(q) {
    const fq = fold(q);
    return (text) => {
      const chars = [...text];
      const ft = fold(text);
      if (!fq || ft.length !== chars.length) return esc(text);
      let out = "", i = 0, j;
      while ((j = ft.indexOf(fq, i)) !== -1) {
        out += esc(chars.slice(i, j).join("")) + `<mark>${esc(chars.slice(j, j + fq.length).join(""))}</mark>`;
        i = j + fq.length;
      }
      return out + esc(chars.slice(i).join(""));
    };
  }
  function searchResults(q) {
    q = q.trim();
    if (!data) return "";
    if (!q) {
      const names = [...new Set(visible({ ignoreRead: true }).map((a) => src(a).name))];
      return `<p class="search-hint">Search across ${visible({ ignoreRead: true }).length} stories in every language you follow. Or browse a publisher:</p>
        <div class="suggest">${names.map((n) => `<button class="chip" data-q="${esc(n)}">${esc(n)}</button>`).join("")}</div>`;
    }
    const fq = fold(q);
    const hits = visible({ ignoreRead: true }).filter((a) => fold(`${a.title} ${a.summary} ${src(a).name}`).includes(fq));
    if (!hits.length) return emptyHTML(icon.search, "No matches", `Nothing for “${esc(q)}” in the last three days.`);
    const hl = highlighter(q);
    return `<p class="search-hint">${hits.length} ${hits.length === 1 ? "story" : "stories"}</p>
      <div class="list">${hits.slice(0, 80).map((a) => rowHTML(a, { kicker: true, hl })).join("")}</div>`;
  }
  function searchView(q) {
    return `<div class="narrow"><header class="page-head"><h1>Search</h1></header>
      <label class="searchbox">${icon.search}
        <input id="q" type="search" placeholder="Headlines, topics, publishers…" value="${esc(q)}" autocomplete="off" enterkeyhint="search" aria-label="Search news">
        <button class="clear" data-action="clear-q" aria-label="Clear search" ${q ? "" : "hidden"}>${icon.close}</button>
      </label>
      <div id="results">${data ? searchResults(q) : loadError ? errorView() : ""}</div></div>`;
  }

  function savedView() {
    const head = `<header class="page-head"><h1>Saved</h1><p>${saved.length ? `${saved.length} ${saved.length === 1 ? "story" : "stories"} to read later, kept on this device.` : ""}</p></header>`;
    if (!saved.length) return `<div class="narrow">${head}${emptyHTML(icon.bookmark, "Nothing saved yet",
      "Tap the bookmark on any story to keep it here. Saved stories stay even after they leave the front page.",
      `<a class="btn" href="#/">Browse today's news</a>`)}</div>`;
    const list = [...saved].sort((a, b) => b.savedAt - a.savedAt);
    return `<div class="narrow">${head}
      <div class="section-head" style="margin-top:18px"><h2>Reading list</h2><button class="link" data-action="clear-saved">Clear all</button></div>
      <div class="list">${list.map((a) => rowHTML(a, { kicker: true })).join("")}</div></div>`;
  }

  function settingsView() {
    const seg = (key, opts) => `<div class="seg" role="group">${opts.map(([v, l]) =>
      `<button data-set="${key}" data-val="${v}" aria-pressed="${settings[key] === v}">${l}</button>`).join("")}</div>`;
    const sw = (attrs, on, label) => `<label class="switch"><input type="checkbox" ${attrs} ${on ? "checked" : ""} aria-label="${esc(label)}"><span></span></label>`;
    const bySourceName = {};
    for (const s of data?.sources || []) bySourceName[s.name] ||= s;
    const isStandalone = matchMedia("(display-mode: standalone)").matches || navigator.standalone;
    const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent);

    return `<div class="narrow"><header class="page-head"><h1>Settings</h1><p>Make Kiosk read the way you like.</p></header>
      <section class="group"><h2>Appearance</h2><div class="panel">
        <div class="setting"><div class="label"><b>Theme</b></div>${seg("theme", [["system", "Auto"], ["light", "Light"], ["dark", "Dark"]])}</div>
        <div class="setting"><div class="label"><b>Text size</b><small>Headlines and summaries</small></div>${seg("size", [["s", "S"], ["m", "M"], ["l", "L"], ["xl", "XL"]])}</div>
        <div class="setting"><div class="label"><b>Hide stories I've read</b><small>Read stories are greyed out otherwise</small></div>${sw('data-toggle="hideRead"', settings.hideRead, "Hide read stories")}</div>
      </div></section>

      <section class="group"><h2>Languages</h2><div class="panel">
        ${LANGS.map((l) => `<div class="setting"><span class="lang" style="font-weight:700;font-size:12px;color:var(--muted);width:24px">${l.code}</span>
          <div class="label"><b>${l.name}</b><small>${(data?.sources || []).filter((s) => s.lang === l.id && !s.kind).map((s) => s.name).filter((v, i, a) => a.indexOf(v) === i).join(", ")}</small></div>
          ${sw(`data-lang-toggle="${l.id}"`, settings.langs[l.id], l.name)}</div>`).join("")}
      </div></section>

      <section class="group"><h2>Sources</h2><div class="panel">
        ${LANGS.filter((l) => settings.langs[l.id]).map((l) => `<div class="lang-head"><span>${l.name}</span></div>
          ${Object.values(bySourceName).filter((s) => s.lang === l.id && !s.kind).map((s) => `<div class="setting">
            <span class="swatch" style="background:${esc(s.color)}"></span>
            <div class="label"><b>${esc(s.name)}</b><small>${esc(s.home.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, ""))}</small></div>
            ${sw(`data-source="${esc(s.name)}"`, !settings.hidden[s.name], s.name)}</div>`).join("")}`).join("")}
        ${settings.langs.en ? `<div class="lang-head"><span>Video explainers · YouTube</span></div>
          ${Object.values(bySourceName).filter((s) => s.kind === "video").map((s) => `<div class="setting">
            <span class="swatch" style="background:${esc(s.color)}"></span>
            <div class="label"><b>${esc(s.name)}</b><small>Videos and Shorts</small></div>
            ${sw(`data-source="${esc(s.name)}"`, !settings.hidden[s.name], s.name)}</div>`).join("")}` : ""}
      </div></section>

      ${!isStandalone ? `<section class="group"><h2>App</h2><div class="panel">
        ${installEvent ? `<button class="setting" data-action="install"><div class="label"><b>Install Kiosk</b><small>Add it to your home screen or dock</small></div>${icon.arrow}</button>`
          : `<div class="setting"><div class="label"><b>Install Kiosk</b><small>${isIOS ? "In Safari, tap Share, then “Add to Home Screen”." : "Use your browser's menu: “Install app” or “Add to Home screen”."}</small></div></div>`}
      </div></section>` : ""}

      <section class="group"><h2>Your data</h2><div class="panel">
        <button class="setting" data-action="clear-read"><div class="label"><b>Clear reading history</b><small>${Object.keys(readMap).length} stories marked as read</small></div></button>
        <button class="setting danger" data-action="clear-saved"><div class="label"><b>Remove all saved stories</b><small>${saved.length} saved</small></div></button>
      </div></section>

      <p class="about">Kiosk gathers headlines from ${Object.values(bySourceName).filter((s) => !s.kind).length} publishers and videos from ${Object.values(bySourceName).filter((s) => s.kind).length} YouTube channels every 30 minutes.<br>
        ${data ? `Last update: ${new Date(data.updated * 1000).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" })}.<br>` : ""}
        Kiosk is a personal, non-commercial reader with no ads and no tracking. Stories belong to their publishers:
        Kiosk shows the headline and summary from each public feed and links to the full article.<br>
        Publishers who would like their feed removed can <a href="https://github.com/bmarci99/kiosk/issues" target="_blank" rel="noopener" style="text-decoration:underline">open an issue</a> and it will be taken out.</p>
    </div>`;
  }

  // ---------- Reader ----------
  function readerHTML(a) {
    const s = src(a);
    const t = TOPIC[a.topic] || TOPIC.top;
    const related = visible({ ignoreRead: true })
      .filter((b) => b.id !== a.id && b.topic === a.topic && a.topic !== "top" && isVideo(b) === isVideo(a))
      .sort((x, y) => (src(x).name === s.name) - (src(y).name === s.name) || y.ts - x.ts)
      .slice(0, 3);
    const on = isSaved(a.id);
    return `<div class="grabber"><button class="reader-close" data-close aria-label="Close">${icon.close}</button></div>
      ${isVideo(a) ? `<div class="reader-video ${a.kind}"><iframe src="https://www.youtube-nocookie.com/embed/${esc(a.video)}?autoplay=1&playsinline=1&rel=0&modestbranding=1" title="${esc(a.title)}" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen></iframe></div>`
        : a.image ? `<div class="reader-media">${mediaHTML(a)}</div>` : '<div style="height:40px"></div>'}
      <div class="reader-body">
        ${metaHTML(a, { kicker: true, lang: true })}
        <h2 id="readerTitle">${esc(a.title)}</h2>
        ${a.summary ? `<p class="lead">${esc(a.summary)}</p>` : `<p class="lead none">${esc(s.name)} didn't include a summary. Open the full story to read it.</p>`}
        <div class="reader-actions">
          <a class="btn accent" href="${esc(a.link)}" target="_blank" rel="noopener noreferrer">${isVideo(a) ? "Open on YouTube" : `Read at ${esc(s.name)}`} ${icon.out}</a>
          <button class="btn ghost${on ? " on" : ""}" data-action="save" data-id="${a.id}" aria-pressed="${on}" aria-label="${on ? "Remove from saved" : "Save for later"}">${icon.bookmark}</button>
          <button class="btn ghost" data-action="share" data-id="${a.id}" aria-label="Share">${icon.share}</button>
        </div>
      </div>
      ${related.length ? `<div class="related"><h3 style="color:${t.color}">More in ${esc(t.short)}</h3>
        <div class="list">${related.map((b) => rowHTML(b)).join("")}</div></div>` : ""}`;
  }

  /** Save or unsave; returns the new state. */
  function toggleSave(a) {
    if (isSaved(a.id)) { saved = saved.filter((x) => x.id !== a.id); toast("Removed from saved"); }
    else { saved.push({ ...a, savedAt: Date.now() }); learn(a, 3); toast("Saved for later"); }
    store(STORE.saved, saved);
    return isSaved(a.id);
  }

  async function shareArticle(a) {
    try {
      if (navigator.share) await navigator.share({ title: a.title, url: a.link });
      else { await navigator.clipboard.writeText(a.link); toast("Link copied"); }
    } catch { /* share sheet dismissed */ }
  }

  function findArticle(id) {
    return data?.articles.find((a) => a.id === id) || saved.find((a) => a.id === id);
  }

  function openReader(id) {
    const a = findArticle(id);
    const reader = $("#reader");
    const sheet = $("#readerSheet");
    if (!a) { if (data) { toast("That story is no longer available"); closeReader(); } return; }
    if (!readMap[id]) learn(a, 2);
    readMap[id] = Date.now();
    store(STORE.read, readMap);
    pauseReel();
    document.querySelectorAll(`.story[data-id="${id}"]`).forEach((el) => el.classList.add("read"));
    sheet.innerHTML = readerHTML(a);
    sheet.scrollTop = 0;
    Music.setLevel(isVideo(a) ? 0 : 0.25);
    if (reader.hidden) {
      reader.hidden = false;
      reader.classList.remove("closing");
      document.body.classList.add("reader-open");
      sheet.style.transform = "";
    }
    setTimeout(() => $(".reader-close", sheet)?.focus({ preventScroll: true }), 50);
  }

  function hideReader() {
    const reader = $("#reader");
    if (reader.hidden || reader.classList.contains("closing")) return;
    reader.classList.add("closing");
    setTimeout(() => {
      reader.hidden = true;
      reader.classList.remove("closing");
      $("#readerSheet").innerHTML = ""; // stops any playing video
      $("#readerSheet").style.transform = "";
      document.body.classList.remove("reader-open");
      if (reel.active) {
        setRailSaved(reel.active, isSaved(reel.active.dataset.reel));
        playReel();
      }
      Music.setLevel(reelMusicLevel());
    }, 220);
  }

  /** Close via UI: go back if we got here by navigating in the app, else replace the hash. */
  function closeReader() {
    if (!location.hash.startsWith("#/read/")) return hideReader();
    if (readerFromApp) history.back();
    else location.replace(baseHash);
  }

  // Swipe the sheet down to close it (touch screens).
  (() => {
    const sheet = $("#readerSheet");
    let y0 = null, dy = 0;
    sheet.addEventListener("touchstart", (e) => { y0 = sheet.scrollTop <= 0 ? e.touches[0].clientY : null; dy = 0; }, { passive: true });
    sheet.addEventListener("touchmove", (e) => {
      if (y0 == null) return;
      dy = e.touches[0].clientY - y0;
      if (dy > 0) { sheet.style.transition = "none"; sheet.style.transform = `translateY(${dy}px)`; }
    }, { passive: true });
    sheet.addEventListener("touchend", () => {
      if (y0 == null) return;
      sheet.style.transition = "transform .25s ease";
      if (dy > 110) closeReader(); else sheet.style.transform = "";
      y0 = null;
    });
  })();

  // ---------- Reel: full-screen swipe feed ----------
  const REEL_STORE = { prefs: "kiosk-prefs", seen: "kiosk-reel-seen", hint: "kiosk-reel-hint" };
  let prefs = load(REEL_STORE.prefs, { topic: {}, source: {} });
  let reelSeen = load(REEL_STORE.seen, {});
  {
    const cut = Date.now() - 36 * 3600e3; // a story counts as "seen" in the reel for 36 hours
    reelSeen = Object.fromEntries(Object.entries(reelSeen).filter(([, t]) => t > cut));
  }
  const reel = { queue: [], shown: 0, active: null, enterAt: 0, observer: null, muted: true, blockTimer: null };

  /** Nudge topic and publisher weights from what the user does. Stays on this device. */
  function learn(a, w) {
    if (!a) return;
    const clamp = (v) => Math.max(-6, Math.min(12, v));
    const name = src(a).name;
    prefs.topic[a.topic] = clamp((prefs.topic[a.topic] || 0) + w);
    prefs.source[name] = clamp((prefs.source[name] || 0) + w);
    store(REEL_STORE.prefs, prefs);
  }

  function buildReel() {
    const now = Date.now() / 1000;
    const pool = visible({ ignoreRead: true }).filter((a) => !reelSeen[a.id] && a.image);
    const score = (a) => {
      const ageH = (now - a.ts) / 3600;
      const fresh = a.kind === "short" ? 1.5 : Math.max(0, 4 - ageH / 6);
      const popular = a.views ? Math.min(2, Math.log10(a.views) / 3) : 0;
      return fresh + popular + (prefs.topic[a.topic] || 0) * 0.35 + (prefs.source[src(a).name] || 0) * 0.25 + Math.random() * 1.2;
    };
    const ranked = (list) => list.map((a) => [score(a), a]).sort((x, y) => y[0] - x[0]).map((x) => x[1]);
    const news = ranked(pool.filter((a) => !isVideo(a) && now - a.ts < 36 * 3600));
    const shorts = ranked(pool.filter((a) => a.kind === "short"));
    const out = [];
    let prev = null;
    while (news.length || shorts.length) {
      if (shorts.length && (out.length % 4 === 3 || !news.length)) { out.push(prev = shorts.shift()); continue; }
      // Next best story that differs from the previous one in both publisher and topic.
      const i = news.slice(0, 20).findIndex((a) => !prev || (src(a).name !== src(prev).name && a.topic !== prev.topic));
      out.push(prev = news.splice(Math.max(0, i), 1)[0]);
    }
    return out;
  }

  function reelItemHTML(a, i) {
    const s = src(a);
    const t = TOPIC[a.topic] || TOPIC.top;
    const on = isSaved(a.id);
    const short = a.kind === "short";
    return `<section class="reel-item${short ? " is-short" : ""}" data-reel="${a.id}" data-i="${i}" aria-label="${esc(a.title)}">
      <img class="reel-img" src="${esc(a.image)}" alt="" ${i > 1 ? 'loading="lazy"' : ""} decoding="async" referrerpolicy="no-referrer" onerror="this.style.visibility='hidden'">
      ${short ? `<div class="reel-player" data-video="${esc(a.video)}"></div>
        <button class="reel-sound" data-reel-act="sound" aria-label="Sound">${reel.muted ? icon.soundOff : icon.soundOn}</button>
        <div class="reel-spinner" aria-hidden="true"></div>
        <button class="reel-play" data-reel-act="play">${icon.play}<span>Tap to play</span></button>` : ""}
      <div class="reel-shade"></div>
      ${i === 0 ? `<div class="reel-hint">${icon.up}<span>Swipe up</span></div>` : ""}
      <div class="reel-info">
        <div class="reel-meta">
          ${a.topic !== "top" ? `<span class="kicker" style="--c:${t.color}">${esc(t.short)}</span>` : ""}
          <span class="src"><i style="--sc:${esc(s.color)}"></i>${esc(s.name)}</span>
          <span>${a.views ? fmtViews(a.views) : ago(a.ts)}</span>
          ${settings.lang === "all" ? `<span class="lang">${LANG[a.lang]?.code || ""}</span>` : ""}
        </div>
        <h2 class="reel-title">${esc(a.title)}</h2>
        ${a.summary && !short ? `<p class="reel-summary">${esc(a.summary)}</p><span class="reel-more">Tap to read ${icon.arrow}</span>` : ""}
        ${short ? `<span class="reel-more">Tap for video sound · double-tap to save</span>` : ""}
      </div>
      <div class="reel-rail">
        <button data-reel-act="save" class="${on ? "on" : ""}" aria-pressed="${on}" aria-label="Save">${icon.bookmark}<span>${on ? "Saved" : "Save"}</span></button>
        <button data-reel-act="share" aria-label="Share">${icon.share}<span>Share</span></button>
        <a href="${esc(a.link)}" target="_blank" rel="noopener noreferrer" aria-label="Open original">${icon.out}<span>${short ? "YouTube" : "Open"}</span></a>
      </div>
      <div class="reel-burst" aria-hidden="true">${icon.bookmark}</div>
    </section>`;
  }

  const caughtUpHTML = () => `<section class="reel-item reel-end">
    <div class="reel-end-inner">
      <div class="check">${icon.check}</div>
      <h2>You're all caught up</h2>
      <p>You've seen every story from the last day and a half. New ones arrive every 30 minutes.</p>
      <div class="reel-end-actions">
        <button class="btn light" data-reel-act="restart">Start over</button>
        <a class="btn ghost-light" href="#/">Back to Today</a>
      </div>
    </div></section>`;

  function reelView() {
    if (!data) return loadError ? errorView() : `<div class="reel" id="reel"><section class="reel-item reel-end"><div class="reel-end-inner"><div class="sk" style="width:64px;height:64px;border-radius:50%"></div></div></section></div>`;
    reel.queue = buildReel();
    reel.shown = 0;
    const order = ["all", ...LANGS.filter((l) => settings.langs[l.id]).map((l) => l.id)];
    return `<div class="reel" id="reel" tabindex="-1">
      <header class="reel-head">
        <span class="reel-label">For you</span>
        <span class="reel-head-tools">
        <button class="reel-music${Music.enabled ? " on" : ""}${Music.playing ? " playing" : ""}" data-reel-act="music" aria-label="Background music" aria-pressed="${Music.enabled}">
          <span class="eq"><i></i><i></i><i></i></span><span class="lbl">Music</span></button>
        <button class="reel-lang" data-reel-act="lang" data-order="${order.join(",")}" aria-label="Language">${settings.lang === "all" ? "All languages" : LANG[settings.lang].name}</button>
        </span>
      </header>
    </div>`;
  }

  function mountReel() {
    const box = $("#reel");
    reel.observer?.disconnect();
    reel.active = null;
    if (!box || !data) return;
    reel.observer = new IntersectionObserver((entries) => {
      const h = box.clientHeight;
      // Ignore reports before layout (zero height) and items that are only peeking in.
      for (const e of entries) if (h > 0 && e.isIntersecting && e.intersectionRect.height >= h * 0.6) activateReel(e.target);
    }, { root: box, threshold: 0.6 });
    appendReel(8);
    if (!load(REEL_STORE.hint, false)) {
      box.classList.add("hint");
      box.addEventListener("scroll", function done() {
        if (box.scrollTop < box.clientHeight / 2) return;
        box.classList.remove("hint"); store(REEL_STORE.hint, true);
        box.removeEventListener("scroll", done);
      }, { passive: true });
    }
    box.focus({ preventScroll: true });
  }

  function appendReel(n) {
    const box = $("#reel");
    if (!box) return;
    const items = reel.queue.slice(reel.shown, reel.shown + n);
    box.insertAdjacentHTML("beforeend", items.map((a, k) => reelItemHTML(a, reel.shown + k)).join(""));
    reel.shown += items.length;
    if (reel.shown >= reel.queue.length && !$(".reel-end", box)) box.insertAdjacentHTML("beforeend", caughtUpHTML());
    box.querySelectorAll(".reel-item:not([data-obs])").forEach((el) => { el.dataset.obs = "1"; reel.observer.observe(el); });
  }

  function activateReel(el) {
    if (reel.active === el) return;
    leaveReelItem();
    reel.active = el;
    reel.enterAt = Date.now();
    el.classList.add("active");
    const id = el.dataset.reel;
    if (id) { reelSeen[id] = Date.now(); store(REEL_STORE.seen, reelSeen); }
    if ($("#reader").hidden) playReel(el);
    Music.setLevel(reelMusicLevel());
    if (+el.dataset.i >= reel.shown - 3) appendReel(8);
  }

  function leaveReelItem() {
    const el = reel.active;
    if (!el) return;
    el.classList.remove("active");
    const dwell = Date.now() - reel.enterAt;
    const a = findArticle(el.dataset.reel);
    if (a) { if (dwell > 6000) learn(a, 1); else if (dwell < 1200) learn(a, -0.4); }
    pauseReel();
    reel.active = null;
  }

  function playReel(el = reel.active) {
    const p = el && $(".reel-player", el);
    if (!p || p.firstChild || el.classList.contains("unavailable")) return;
    el.classList.remove("playing", "blocked", "interactive");
    const v = encodeURIComponent(p.dataset.video);
    p.innerHTML = `<iframe src="https://www.youtube-nocookie.com/embed/${v}?autoplay=1&mute=1&playsinline=1&loop=1&playlist=${v}&controls=0&rel=0&modestbranding=1&cc_load_policy=0&iv_load_policy=3&enablejsapi=1&origin=${encodeURIComponent(location.origin)}"
      allow="autoplay; encrypted-media; picture-in-picture" title="Short video"></iframe>`;
    const f = $("iframe", p);
    f.addEventListener("load", () => {
      // Subscribe to player events, then ask it to play (helps where autoplay alone is ignored).
      f.contentWindow?.postMessage(JSON.stringify({ event: "listening", id: v, channel: "widget" }), "*");
      setTimeout(() => { ytCommand(p, "mute"); ytCommand(p, "playVideo"); if (!reel.muted) ytCommand(p, "unMute"); }, 350);
    }, { once: true });
    clearTimeout(reel.blockTimer);
    reel.blockTimer = setTimeout(() => {
      if (reel.active === el && !el.classList.contains("playing") && p.firstChild) el.classList.add("blocked");
    }, 4500);
  }
  const pauseReel = () => {
    const el = reel.active;
    const p = el && $(".reel-player", el);
    if (p) { p.innerHTML = ""; el.classList.remove("playing", "blocked", "interactive"); }
  };
  const ytCommand = (p, func) => $("iframe", p)?.contentWindow?.postMessage(JSON.stringify({ event: "command", func, args: [] }), "*");

  function toggleSound(el) {
    reel.muted = !reel.muted;
    const p = $(".reel-player", el);
    if (p) { ytCommand(p, reel.muted ? "mute" : "unMute"); if (!reel.muted) ytCommand(p, "playVideo"); }
    Music.setLevel(reelMusicLevel());
    document.querySelectorAll(".reel-sound").forEach((b) => { b.innerHTML = reel.muted ? icon.soundOff : icon.soundOn; });
    toast(reel.muted ? "Sound off" : "Sound on");
  }

  function setRailSaved(el, on) {
    const b = $('[data-reel-act="save"]', el);
    if (!b) return;
    b.classList.toggle("on", on);
    b.setAttribute("aria-pressed", on);
    $("span", b).textContent = on ? "Saved" : "Save";
  }

  // ---------- Reel music: a lo-fi loop generated live with Web Audio (no audio files, no licences) ----------
  const Music = (() => {
    const KEY = "kiosk-music";
    let enabled = load(KEY, true);
    let ctx = null, out = null, verb = null, noiseBuf = null, timer = null;
    let step = 0, next = 0, playing = false, level = 1;
    const BPM = 76, S16 = 60 / BPM / 4;
    // Fmaj7 · Em7 · Dm7 · Cmaj7, one bar each
    const CHORDS = [[53, 57, 60, 64], [52, 55, 59, 62], [50, 53, 57, 60], [48, 52, 55, 59]];
    const MELODY = [64, 67, 69, 72, 74, 76, 79];
    const hz = (m) => 440 * 2 ** ((m - 69) / 12);

    function init() {
      ctx = new (window.AudioContext || window.webkitAudioContext)();
      out = ctx.createGain();
      out.gain.value = 0;
      const tone = ctx.createBiquadFilter();
      tone.type = "lowpass"; tone.frequency.value = 4800;
      const comp = ctx.createDynamicsCompressor();
      out.connect(tone).connect(comp).connect(ctx.destination);

      noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
      const nd = noiseBuf.getChannelData(0);
      for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;

      // Small room reverb from a decaying noise impulse.
      const len = Math.floor(ctx.sampleRate * 2.4);
      const ir = ctx.createBuffer(2, len, ctx.sampleRate);
      for (let c = 0; c < 2; c++) {
        const ch = ir.getChannelData(c);
        for (let i = 0; i < len; i++) ch[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 3;
      }
      verb = ctx.createConvolver();
      verb.buffer = ir;
      const wet = ctx.createGain();
      wet.gain.value = 0.32;
      verb.connect(wet).connect(out);

      // Vinyl crackle bed.
      const crackle = ctx.createBufferSource();
      crackle.buffer = noiseBuf; crackle.loop = true;
      const hp = ctx.createBiquadFilter();
      hp.type = "highpass"; hp.frequency.value = 3500;
      const cg = ctx.createGain();
      cg.gain.value = 0.01;
      crackle.connect(hp).connect(cg).connect(out);
      crackle.start();
    }

    function voice(freq, t, dur, { type = "triangle", gain = 0.1, attack = 0.02, cutoff = 2000, detune = 0, send = 0.3 } = {}) {
      const o = ctx.createOscillator();
      o.type = type; o.frequency.value = freq; o.detune.value = detune;
      const f = ctx.createBiquadFilter();
      f.type = "lowpass"; f.frequency.value = cutoff;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(gain, t + attack);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(f).connect(g).connect(out);
      if (send) { const s = ctx.createGain(); s.gain.value = send; g.connect(s).connect(verb); }
      o.start(t); o.stop(t + dur + 0.05);
    }

    function hiss(t, dur, { gain = 0.05, type = "highpass", freq = 7000 } = {}) {
      const n = ctx.createBufferSource();
      n.buffer = noiseBuf;
      const f = ctx.createBiquadFilter();
      f.type = type; f.frequency.value = freq;
      const g = ctx.createGain();
      g.gain.setValueAtTime(gain, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      n.connect(f).connect(g).connect(out);
      n.start(t, Math.random()); n.stop(t + dur + 0.02);
    }

    function kick(t) {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.frequency.setValueAtTime(115, t);
      o.frequency.exponentialRampToValueAtTime(42, t + 0.16);
      g.gain.setValueAtTime(0.5, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.34);
      o.connect(g).connect(out);
      o.start(t); o.stop(t + 0.4);
    }

    function play16th(n, t) {
      const s = n % 16;
      const chord = CHORDS[Math.floor(n / 16) % CHORDS.length];
      if (s === 0) for (const m of chord) {
        // Warm pad: two detuned saws through a low filter.
        voice(hz(m), t, S16 * 17, { type: "sawtooth", gain: 0.018, attack: 0.4, cutoff: 850, detune: -7, send: 0.5 });
        voice(hz(m), t, S16 * 17, { type: "sawtooth", gain: 0.018, attack: 0.4, cutoff: 850, detune: 7, send: 0.5 });
      }
      if (s === 0 || s === 10) voice(hz(chord[0] - 12), t, S16 * 5, { type: "sine", gain: 0.2, attack: 0.01, cutoff: 500, send: 0 });
      if (s === 0 || s === 7 || s === 10) kick(t);
      if (s === 4 || s === 12) {
        hiss(t, 0.2, { gain: 0.11, type: "bandpass", freq: 1700 });
        voice(190, t, 0.12, { type: "triangle", gain: 0.04, cutoff: 1200, send: 0.25 });
      }
      if (s % 2 === 0) hiss(t, 0.035, { gain: s % 4 === 2 ? 0.03 : 0.018, freq: 8000 });
      if ([2, 6, 7, 11, 14].includes(s) && Math.random() < 0.33) {
        const m = MELODY[Math.floor(Math.random() * MELODY.length)];
        voice(hz(m), t, 1.1, { type: "sine", gain: 0.05, attack: 0.004, cutoff: 3200, send: 0.6 });
        voice(hz(m + 12), t, 0.5, { type: "sine", gain: 0.012, attack: 0.004, cutoff: 4000, send: 0.6 });
      }
    }

    function tick() {
      while (next < ctx.currentTime + 0.15) {
        const swing = step % 2 ? S16 * 0.18 : 0;
        play16th(step, next + swing);
        next += S16;
        step++;
      }
    }

    function fade() {
      if (!ctx) return;
      out.gain.cancelScheduledValues(ctx.currentTime);
      out.gain.setTargetAtTime(playing ? 0.6 * level : 0, ctx.currentTime, 0.3);
    }

    function start() {
      if (!enabled) return;
      if (!ctx) init();
      ctx.resume();
      if (playing) return;
      playing = true;
      step = 0;
      next = ctx.currentTime + 0.1;
      clearInterval(timer);
      timer = setInterval(tick, 30);
      fade();
      paint();
    }

    function stop() {
      if (!playing) return;
      playing = false;
      fade();
      paint();
      setTimeout(() => { if (!playing) { clearInterval(timer); ctx.suspend(); } }, 900);
    }

    function paint() {
      document.querySelectorAll(".reel-music").forEach((b) => {
        b.classList.toggle("on", enabled);
        b.classList.toggle("playing", playing);
        b.setAttribute("aria-pressed", enabled);
      });
    }

    return {
      start, stop, paint,
      setLevel(l) { level = l; fade(); },
      toggle() { enabled = !enabled; store(KEY, enabled); enabled ? start() : stop(); paint(); return enabled; },
      get enabled() { return enabled; },
      get playing() { return playing; },
    };
  })();

  /** Music is quieter while a short plays with sound, and while the reader is open. */
  function reelMusicLevel() {
    if (!$("#reader").hidden) return 0.25;
    const el = reel.active;
    return el && el.classList.contains("is-short") && !reel.muted ? 0.1 : 1;
  }

  // Messages from the YouTube players in the reel: show the video once it really plays.
  addEventListener("message", (e) => {
    if (!/^https:\/\/www\.youtube(-nocookie)?\.com$/.test(e.origin)) return;
    let d;
    try { d = typeof e.data === "string" ? JSON.parse(e.data) : e.data; } catch { return; }
    const frame = [...document.querySelectorAll(".reel-player iframe")].find((f) => f.contentWindow === e.source);
    if (!frame || !d) return;
    const item = frame.closest(".reel-item");
    const p = frame.parentNode;
    if (d.event === "onReady") { ytCommand(p, "playVideo"); if (!reel.muted) ytCommand(p, "unMute"); }
    const state = d.event === "onStateChange" ? d.info : d.info?.playerState;
    if (state === 1) { item.classList.add("playing"); item.classList.remove("blocked"); }
    if (d.event === "onError") { item.classList.add("unavailable"); item.classList.remove("blocked"); p.innerHTML = ""; }
  });

  let tapTimer = null, lastTap = 0;
  async function onReelClick(e) {
    const item = e.target.closest(".reel-item");
    const actEl = e.target.closest("[data-reel-act]");
    if (!item && !actEl) return false;
    const a = item && findArticle(item.dataset.reel);
    const act = actEl?.dataset.reelAct;
    if (act === "music") { toast(Music.toggle() ? "Music on" : "Music off"); return true; }
    if (Music.enabled && !Music.playing) Music.start(); // first tap after opening the reel by link
    if (act === "play") {
      const p = $(".reel-player", item);
      ytCommand(p, "playVideo");
      setTimeout(() => { // still blocked: let taps reach YouTube's own play button
        if (!item.classList.contains("playing")) { item.classList.add("interactive"); item.classList.remove("blocked"); toast("Tap the video to start it"); }
      }, 1500);
      return true;
    }
    if (act === "lang") {
      const order = actEl.dataset.order.split(",");
      settings.lang = order[(order.indexOf(settings.lang) + 1) % order.length];
      saveSettings(); rerender();
      return true;
    }
    if (act === "restart") { reelSeen = {}; store(REEL_STORE.seen, reelSeen); rerender(); return true; }
    if (act === "sound") { toggleSound(item); return true; }
    if (act === "save" && a) { setRailSaved(item, toggleSave(a)); return true; }
    if (act === "share" && a) { await shareArticle(a); return true; }
    if (!a || e.target.closest("a")) return false;

    const now = Date.now();
    if (now - lastTap < 300) { // double tap: save with a little burst
      clearTimeout(tapTimer); lastTap = 0;
      if (!isSaved(a.id)) setRailSaved(item, toggleSave(a));
      const burst = $(".reel-burst", item);
      burst.classList.remove("pop"); void burst.offsetWidth; burst.classList.add("pop");
      return true;
    }
    lastTap = now;
    tapTimer = setTimeout(() => {
      if (a.kind === "short") toggleSound(item);
      else { readerFromApp = true; location.hash = `#/read/${a.id}`; }
    }, 280);
    return true;
  }

  // ---------- Router ----------
  function parse(hash) {
    const h = (hash || "#/").replace(/^#/, "") || "/";
    const [path, query = ""] = h.split("?");
    const parts = path.split("/").filter(Boolean);
    return { parts, params: new URLSearchParams(query) };
  }

  function renderBase(hash, { keepScroll = false } = {}) {
    const { parts, params } = parse(hash);
    const view = $("#view");
    const y = scrollY;
    let html, nav = "today";
    if (parts[0] === "topic") html = topicView(parts[1]);
    else if (parts[0] === "search") { html = searchView(params.get("q") || ""); nav = "search"; }
    else if (parts[0] === "saved") { html = savedView(); nav = "saved"; }
    else if (parts[0] === "settings") { html = settingsView(); nav = "settings"; }
    else if (parts[0] === "reel") { html = reelView(); nav = "reel"; }
    else html = todayView();

    leaveReelItem();
    view.innerHTML = html;
    document.body.classList.toggle("reel-mode", nav === "reel");
    if (nav === "reel") mountReel(); else { reel.observer?.disconnect(); Music.stop(); }
    if (!keepScroll) {
      view.classList.remove("enter"); void view.offsetWidth; view.classList.add("enter");
    }
    document.querySelectorAll("[data-nav]").forEach((a) => a.classList.toggle("active", a.dataset.nav === nav));
    renderedBase = hash;
    scrollTo(0, keepScroll ? y : 0);
    if (nav === "search" && !keepScroll && !matchMedia("(hover: none)").matches) $("#q")?.focus();
    const active = $(".chip[aria-current='true']");
    active?.scrollIntoView({ inline: "center", block: "nearest" });
  }

  function route() {
    const hash = location.hash || "#/";
    const { parts } = parse(hash);
    if (parts[0] === "read" && parts[1]) {
      if (renderedBase == null) renderBase(baseHash);
      openReader(parts[1]);
      return;
    }
    hideReader();
    readerFromApp = false;
    if (hash !== renderedBase) {
      const sameKind = renderedBase && parse(renderedBase).parts[0] === parts[0] && parts[0] !== "topic";
      if (!sameKind) latestLimit = PAGE;
      baseHash = hash;
      renderBase(hash, { keepScroll: false });
    }
  }
  const rerender = () => renderBase(renderedBase || baseHash, { keepScroll: true });

  addEventListener("hashchange", route);

  // ---------- Events ----------
  document.addEventListener("click", async (e) => {
    if (e.target.closest('a[href="#/reel"]')) Music.start(); // must run inside the tap for browsers to allow sound
    if ($("#reader").hidden && e.target.closest("#reel") && await onReelClick(e)) return;
    const story = e.target.closest("a.story");
    if (story && !e.metaKey && !e.ctrlKey && !e.shiftKey) {
      e.preventDefault();
      const target = `#/read/${story.dataset.id}`;
      if (location.hash.startsWith("#/read/")) location.replace(target); // reader → related story
      else { readerFromApp = true; location.hash = target; }
      return;
    }
    if (e.target.closest("[data-close]")) { closeReader(); return; }

    const langBtn = e.target.closest("[data-lang]");
    if (langBtn) {
      settings.lang = langBtn.dataset.lang; saveSettings(); latestLimit = PAGE;
      const y = scrollY; renderBase(renderedBase || "#/", { keepScroll: true }); scrollTo(0, Math.min(y, 400));
      return;
    }
    const setBtn = e.target.closest("[data-set]");
    if (setBtn) {
      settings[setBtn.dataset.set] = setBtn.dataset.val; saveSettings(); applyTheme(); rerender();
      return;
    }
    const q = e.target.closest("[data-q]");
    if (q) { location.hash = `#/search?q=${encodeURIComponent(q.dataset.q)}`; return; }

    const act = e.target.closest("[data-action]")?.dataset.action;
    if (!act) return;
    const id = e.target.closest("[data-id]")?.dataset.id;
    if (act === "more") {
      latestLimit += PAGE; rerender();
    } else if (act === "retry") {
      if (await fetchNews({ quiet: true }) || data) rerender();
    } else if (act === "save") {
      const a = findArticle(id);
      if (!a) return;
      const on = toggleSave(a);
      const btn = e.target.closest("[data-action='save']");
      btn.classList.toggle("on", on); btn.setAttribute("aria-pressed", on);
      btn.setAttribute("aria-label", on ? "Remove from saved" : "Save for later");
      if (parse(renderedBase).parts[0] === "saved") rerender();
    } else if (act === "share") {
      const a = findArticle(id);
      if (a) await shareArticle(a);
    } else if (act === "clear-q") {
      location.replace("#/search");
    } else if (act === "clear-saved") {
      if (saved.length && confirm(`Remove all ${saved.length} saved stories?`)) { saved = []; store(STORE.saved, saved); rerender(); toast("Saved stories removed"); }
    } else if (act === "clear-read") {
      readMap = {}; store(STORE.read, readMap); rerender(); toast("Reading history cleared");
    } else if (act === "install" && installEvent) {
      installEvent.prompt();
      await installEvent.userChoice;
      installEvent = null; rerender();
    }
  });

  document.addEventListener("change", (e) => {
    const el = e.target;
    if (el.dataset.toggle) settings[el.dataset.toggle] = el.checked;
    else if (el.dataset.langToggle) {
      settings.langs[el.dataset.langToggle] = el.checked;
      if (!Object.values(settings.langs).some(Boolean)) { settings.langs[el.dataset.langToggle] = true; el.checked = true; toast("Keep at least one language"); return; }
      if (!el.checked && settings.lang === el.dataset.langToggle) settings.lang = "all";
    } else if (el.dataset.source) {
      if (el.checked) delete settings.hidden[el.dataset.source]; else settings.hidden[el.dataset.source] = true;
    } else return;
    saveSettings();
    if (el.dataset.langToggle) rerender();
  });

  let searchTimer;
  document.addEventListener("input", (e) => {
    if (e.target.id !== "q") return;
    clearTimeout(searchTimer);
    const v = e.target.value;
    $(".searchbox .clear").hidden = !v;
    searchTimer = setTimeout(() => {
      $("#results").innerHTML = searchResults(v);
      const h = v ? `#/search?q=${encodeURIComponent(v)}` : "#/search";
      history.replaceState(null, "", h);
      baseHash = renderedBase = h;
    }, 120);
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !$("#reader").hidden) { closeReader(); return; }
    const box = $("#reel");
    if (box && $("#reader").hidden && ["ArrowDown", "ArrowUp", "j", "k"].includes(e.key)) {
      e.preventDefault();
      box.scrollBy({ top: (e.key === "ArrowDown" || e.key === "j" ? 1 : -1) * box.clientHeight, behavior: "smooth" });
      return;
    }
    if (e.key === "/" && !/input|textarea/i.test(document.activeElement.tagName)) {
      e.preventDefault();
      if (!location.hash.startsWith("#/search")) location.hash = "#/search"; else $("#q")?.focus();
    }
  });

  $("#themeBtn").addEventListener("click", () => {
    settings.theme = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    saveSettings(); applyTheme();
    if (parse(renderedBase).parts[0] === "settings") rerender();
  });

  $("#refreshBtn").addEventListener("click", async () => {
    if (await fetchNews()) rerender();
  });

  const topbar = $("#topbar");
  addEventListener("scroll", () => topbar.classList.toggle("scrolled", scrollY > 4), { passive: true });

  // Refresh when the app comes back to the foreground after a while.
  let musicWasOn = false;
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") { musicWasOn = Music.playing; Music.stop(); }
    else if (musicWasOn && $("#reel")) Music.start();
  });
  document.addEventListener("visibilitychange", async () => {
    if (document.visibilityState !== "visible" || Date.now() - lastFetch < 10 * 60e3) return;
    const isNew = await fetchNews({ quiet: true });
    if (isNew && scrollY < 200 && $("#reader").hidden && !$("#reel")) rerender();
    else if (isNew) toast("New stories are in · tap refresh");
  });

  let toastTimer;
  function toast(msg) {
    const t = $("#toast");
    t.textContent = msg;
    t.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove("show"), 2400);
  }

  addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    installEvent = e;
    if (parse(renderedBase).parts[0] === "settings") rerender();
  });

  // ---------- Boot ----------
  if (location.hash.startsWith("#/read/")) baseHash = "#/";
  route();
  fetchNews({ quiet: true }).then(() => {
    const onReader = location.hash.startsWith("#/read/");
    rerender();
    if (onReader) openReader(parse(location.hash).parts[1]);
  });

  if ("serviceWorker" in navigator && location.protocol !== "file:") {
    addEventListener("load", () => navigator.serviceWorker.register("sw.js").catch(() => {}));
  }
})();
