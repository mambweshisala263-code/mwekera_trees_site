/* Find a tree: search, filter by site, see the tree on the map with its photograph and GPS.
   Data comes from api.php (the database); if that is unavailable it falls back to data/trees.json.
   No database login is ever in this file. */
(() => {
  'use strict';

  const $ = (sel, el = document) => el.querySelector(sel);
  const app = $('#app');
  const input = $('#search');
  const clearBtn = $('#clear');
  const chipsEl = $('#chips');
  const listEl = $('#list');
  const countEl = $('#count');
  const noticeEl = $('#notice');
  const detailEl = $('#detail');
  const mapEl = $('#map');
  const announceEl = $('#announce');

  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const isNarrow = () => window.matchMedia('(max-width: 59.99rem)').matches;
  const token = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
  const cap1 = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);
  const norm = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  const photoUrl = (no) => `img/tree-${String(no).padStart(3, '0')}.jpg`;

  const state = {
    trees: [],          // every usable tree record
    species: new Map(), // scientific name -> { sp, family, local, trees: [] }
    sites: [],          // site names, busiest first
    site: null,         // chosen site chip, or null for all
    q: '',              // what the person typed
    selSp: null,        // chosen species
    selTree: null,      // chosen tree number
    mode: 'idle',       // idle | search | detail
  };

  /* ---------------------------------------------------------------- data */

  async function loadTrees() {
    for (const url of ['api.php', 'data/trees.json']) {
      try {
        const res = await fetch(url, { headers: { Accept: 'application/json' } });
        if (!res.ok) throw new Error(`${url} answered ${res.status}`);
        const json = await res.json();
        if (json && Array.isArray(json.trees)) return json.trees;
      } catch (err) {
        console.warn('Tree data source unavailable:', url, err.message || err);
      }
    }
    throw new Error('No tree data source answered');
  }

  function prepare(raw) {
    // A record with no species name, or the placeholder "UNCLEAR - check notebook", cannot be searched by name.
    const usable = raw.filter((t) => t.sp && !/^unclear/i.test(t.sp));
    state.trees = usable.map((t) => ({
      no: Number(t.no),
      sp: clean(t.sp),
      family: clean(t.family),
      local: clean(t.local).replace(/\s*\/\s*/g, ', '),
      site: cap1(clean(t.site)),
      lat: t.lat == null ? null : Number(t.lat),
      lng: t.lng == null ? null : Number(t.lng),
      acc: t.acc == null ? null : Number(t.acc),
      conf: clean(t.conf),
      photo: !!t.photo,
    }));
    state.trees.forEach((t) => { t.gps = Number.isFinite(t.lat) && Number.isFinite(t.lng); });

    const counts = new Map();
    state.trees.forEach((t) => { if (t.site) counts.set(t.site, (counts.get(t.site) || 0) + 1); });
    state.sites = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([s]) => s);
  }

  const visibleTrees = () => state.trees.filter((t) => !state.site || t.site === state.site);

  function groupSpecies(trees) {
    const map = new Map();
    for (const t of trees) {
      if (!map.has(t.sp)) map.set(t.sp, { sp: t.sp, family: t.family, local: t.local, trees: [] });
      const g = map.get(t.sp);
      if (!g.local && t.local) g.local = t.local;
      g.trees.push(t);
    }
    return map;
  }

  function searchResults() {
    const groups = groupSpecies(visibleTrees());
    state.species = groups;
    const q = norm(state.q).trim();
    const all = [...groups.values()];
    if (!q) return { kind: 'species', items: all.sort((a, b) => a.sp.localeCompare(b.sp)) };

    const num = q.match(/^(?:tree\s*)?#?(\d{1,3})$/);
    if (num) {
      const hit = visibleTrees().find((t) => t.no === Number(num[1]));
      return { kind: 'tree', items: hit ? [hit] : [] };
    }

    const terms = q.split(' ').filter(Boolean);
    const scored = [];
    for (const g of all) {
      const sp = norm(g.sp);
      const local = norm(g.local);
      const hay = `${sp} ${local} ${norm(g.family)} ${g.trees.map((t) => norm(t.site)).join(' ')}`;
      if (!terms.every((w) => hay.includes(w))) continue;
      const starts = terms.every((w) => sp.split(' ').some((p) => p.startsWith(w)) || local.split(/[ ,]+/).some((p) => p.startsWith(w)));
      scored.push({ g, score: starts ? 0 : 1 });
    }
    scored.sort((a, b) => a.score - b.score || a.g.sp.localeCompare(b.g.sp));
    return { kind: 'species', items: scored.map((s) => s.g) };
  }

  /* ---------------------------------------------------------------- mode, URL */

  function setMode(mode) {
    state.mode = mode;
    app.dataset.mode = mode;
    input.setAttribute('aria-expanded', String(mode === 'search'));
  }

  function syncUrl() {
    const p = new URLSearchParams();
    if (state.site) p.set('site', state.site);
    if (state.q) p.set('q', state.q);
    const url = location.pathname + (p.toString() ? `?${p}` : '') + (state.selTree ? `#t${state.selTree}` : '');
    history.replaceState(null, '', url);
  }

  /* ---------------------------------------------------------------- chips */

  function renderChips() {
    const mk = (label, value) => `<button type="button" class="chip" data-site="${esc(value ?? '')}" aria-pressed="${(state.site || '') === (value || '')}">${esc(label)}</button>`;
    chipsEl.innerHTML = mk('All sites', null) + state.sites.map((s) => mk(s, s)).join('');
  }

  /* ---------------------------------------------------------------- list */

  function rowHtml(g, treeNo) {
    const withPhoto = g.trees.find((t) => t.photo) || null;
    const thumb = withPhoto
      ? `<img class="row__img" src="${photoUrl(withPhoto.no)}" alt="" width="48" height="64" loading="lazy">`
      : '<span class="row__img row__img--none" aria-hidden="true"></span>';
    const sub = g.local || g.family;
    return `<li><button type="button" class="row" data-sp="${esc(g.sp)}"${treeNo ? ` data-tree="${treeNo}"` : ''}>
      ${thumb}
      <span class="row__text"><span class="row__name">${esc(g.sp)}</span><span class="row__sub">${esc(sub)}</span></span>
      <span class="row__meta">${esc(treeNo ? `Tree ${treeNo}` : plural(g.trees.length, 'tree', 'trees'))}</span>
    </button></li>`;
  }

  function renderList() {
    const res = searchResults();
    noticeEl.hidden = true;
    noticeEl.innerHTML = '';

    if (res.kind === 'tree') {
      countEl.textContent = res.items.length ? 'Tree number match' : '';
      listEl.innerHTML = res.items.map((t) => rowHtml({ sp: t.sp, family: t.family, local: t.local, trees: [t] }, t.no)).join('');
    } else {
      const n = res.items.length;
      countEl.textContent = state.q || state.site
        ? `${plural(n, 'species', 'species')}${state.site ? ` at ${state.site}` : ''}`
        : `${plural(n, 'species', 'species')}, ${plural(visibleTrees().length, 'tree', 'trees')}`;
      listEl.innerHTML = res.items.map((g) => rowHtml(g)).join('');
    }

    if (!listEl.children.length) {
      showNotice(
        `<p><strong>No tree matches ${state.q ? `“${esc(state.q)}”` : 'this filter'}.</strong></p>
         <p>Try a local name, a plant family or a site.</p>
         <button type="button" class="btn" data-act="reset">Clear search</button>`
      );
    }
    announceEl.textContent = countEl.textContent;
  }

  function showNotice(html) {
    noticeEl.innerHTML = html;
    noticeEl.hidden = false;
  }

  function renderSkeleton() {
    countEl.textContent = '';
    listEl.innerHTML = Array.from({ length: 6 }, () => '<li class="row row--sk" aria-hidden="true"><span class="row__img row__img--none"></span><span class="row__text"><span class="sk sk--a"></span><span class="sk sk--b"></span></span></li>').join('');
  }

  /* ---------------------------------------------------------------- map */

  let map = null;
  let pins = null;
  const markers = new Map();

  function pinStyle(kind) {
    if (kind === 'selected') return { radius: 11, weight: 3, color: token('--color-accent-2'), fillColor: token('--color-ink'), fillOpacity: 1 };
    if (kind === 'mate') return { radius: 9, weight: 2, color: token('--color-paper'), fillColor: token('--color-accent'), fillOpacity: 1 };
    return { radius: 7, weight: 2, color: token('--color-paper'), fillColor: token('--color-accent'), fillOpacity: 0.92 };
  }

  function initMap() {
    if (!window.L) {
      mapEl.classList.add('map--off');
      mapEl.innerHTML = '<div class="map__off"><h2>The map did not load</h2><p>Search still works. Every tree shows its GPS position and a link for directions.</p></div>';
      return;
    }
    map = L.map(mapEl, { zoomControl: false, zoomSnap: 0.5, worldCopyJump: false }).setView([0, 0], 2);
    L.control.zoom({ position: 'topright' }).addTo(map);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    }).addTo(map);
    pins = L.layerGroup().addTo(map);
    map.on('click', () => { if (state.mode === 'search') leaveSearch(); });
  }

  function drawPins() {
    if (!map) return;
    pins.clearLayers();
    markers.clear();
    for (const t of visibleTrees()) {
      if (!t.gps) continue;
      const m = L.circleMarker([t.lat, t.lng], pinStyle('plain'));
      m.bindTooltip(esc(t.sp), { direction: 'top', offset: [0, -8] });
      m.on('click', () => selectSpecies(t.sp, t.no));
      m.addTo(pins);
      markers.set(t.no, m);
    }
    stylePins();
  }

  function stylePins() {
    if (!map) return;
    for (const [no, m] of markers) {
      const t = state.trees.find((x) => x.no === no);
      let kind = 'plain';
      if (no === state.selTree) kind = 'selected';
      else if (state.selSp && t && t.sp === state.selSp) kind = 'mate';
      m.setStyle(pinStyle(kind));
      if (kind === 'selected' && m.bringToFront) m.bringToFront();
    }
  }

  const sheetPad = () => (isNarrow() && state.mode === 'detail' ? detailEl.offsetHeight : 0);

  function fitPoints(points, opts = {}) {
    if (!map || !points.length) return;
    const bounds = L.latLngBounds(points);
    const o = {
      paddingTopLeft: [40, isNarrow() ? 120 : 40],
      paddingBottomRight: [40, 40 + sheetPad()],
      maxZoom: 18,
      ...opts,
    };
    if (reduceMotion) map.fitBounds(bounds, { ...o, animate: false });
    else if (opts.fly) map.flyToBounds(bounds, { ...o, duration: 0.9 });
    else map.fitBounds(bounds, o);
  }

  function fitAll() {
    fitPoints(visibleTrees().filter((t) => t.gps).map((t) => [t.lat, t.lng]));
  }

  /* ---------------------------------------------------------------- selection */

  function selectSpecies(sp, treeNo) {
    const g = state.species.get(sp) || groupSpecies(visibleTrees()).get(sp);
    if (!g) return;
    state.selSp = sp;
    const tree = (treeNo && g.trees.find((t) => t.no === treeNo)) || g.trees.find((t) => t.gps) || g.trees[0];
    state.selTree = tree.no;
    state.q = '';
    input.value = sp;
    clearBtn.hidden = false;
    setMode('detail');
    renderDetail();
    stylePins();
    syncUrl();
    requestAnimationFrame(() => {
      const withGps = g.trees.filter((t) => t.gps);
      if (!withGps.length) return;
      if (treeNo || withGps.length === 1) fitPoints([[tree.lat, tree.lng]], { fly: true });
      else fitPoints(withGps.map((t) => [t.lat, t.lng]), { fly: true });
    });
  }

  function chooseTree(no) {
    const g = state.species.get(state.selSp);
    const tree = g && g.trees.find((t) => t.no === no);
    if (!tree) return;
    state.selTree = no;
    renderDetail();
    stylePins();
    syncUrl();
    if (tree.gps) requestAnimationFrame(() => fitPoints([[tree.lat, tree.lng]], { fly: true }));
  }

  function clearSelection() {
    state.selSp = null;
    state.selTree = null;
    state.q = '';
    input.value = '';
    clearBtn.hidden = true;
    setMode('idle');
    renderList();
    stylePins();
    syncUrl();
    fitAll();
  }

  function leaveSearch() {
    input.blur();
    setMode(state.selTree ? 'detail' : 'idle');
    if (state.selTree) input.value = state.selSp;
  }

  /* ---------------------------------------------------------------- detail */

  const fmtCoord = (n) => n.toFixed(6);
  function fmtAcc(m) {
    if (m == null || !Number.isFinite(m)) return 'Not recorded';
    return m < 10 ? `${m.toFixed(1)} m` : `${Math.round(m)} m`;
  }
  function fmtConf(c) {
    const v = c.toLowerCase();
    return ['high', 'medium', 'low'].includes(v) ? cap1(v) : 'Not recorded';
  }

  function renderDetail() {
    const g = state.species.get(state.selSp);
    if (!g) { detailEl.innerHTML = ''; return; }
    const t = g.trees.find((x) => x.no === state.selTree) || g.trees[0];
    const coords = t.gps ? `${fmtCoord(t.lat)}, ${fmtCoord(t.lng)}` : '';
    const dir = t.gps ? `https://www.google.com/maps/dir/?api=1&destination=${t.lat},${t.lng}&travelmode=walking` : '';

    const photo = t.photo
      ? `<a href="${photoUrl(t.no)}" target="_blank" rel="noopener"><img src="${photoUrl(t.no)}" width="450" height="600" alt="Photograph of tree ${t.no}, ${esc(t.sp)}${t.site ? `, at ${esc(t.site)}` : ''}"></a>`
      : '<div class="detail__nophoto">No photograph for this tree yet</div>';

    const gps = t.gps
      ? `<dl class="gps">
           <div><dt>Latitude</dt><dd>${fmtCoord(t.lat)}</dd></div>
           <div><dt>Longitude</dt><dd>${fmtCoord(t.lng)}</dd></div>
           <div><dt>Accuracy</dt><dd>${esc(fmtAcc(t.acc))}</dd></div>
           <div><dt>Match to GPS point</dt><dd>${esc(fmtConf(t.conf))}</dd></div>
         </dl>`
      : '<p class="detail__nogps">No GPS position was recorded for this tree, so it is not on the map.</p>';

    const actions = t.gps
      ? `<div class="detail__actions">
           <a class="btn btn--primary" href="${dir}" target="_blank" rel="noopener">Directions</a>
           <button type="button" class="btn" data-act="copy" data-coords="${esc(coords)}">Copy GPS</button>
         </div>`
      : '';

    const strip = g.trees.length > 1
      ? `<div class="strip">
           <h3 class="strip__title">${esc(plural(g.trees.length, 'tree', 'trees'))} of this species</h3>
           <ul class="strip__list">${g.trees.map((x) => `
             <li><button type="button" class="thumb" data-tree="${x.no}" aria-current="${x.no === t.no}" aria-label="Tree ${x.no}${x.site ? `, ${esc(x.site)}` : ''}${x.gps ? '' : ', no GPS'}">
               ${x.photo ? `<img src="${photoUrl(x.no)}" alt="" width="56" height="75" loading="lazy">` : '<span class="thumb__none" aria-hidden="true"></span>'}
               <span class="thumb__label">Tree ${x.no}</span>
             </button></li>`).join('')}
           </ul>
         </div>`
      : '';

    detailEl.innerHTML = `
      <header class="detail__head">
        <button type="button" class="iconbtn" data-act="back" aria-label="Back to the list">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m15 5-7 7 7 7"/></svg>
        </button>
        <div class="detail__title">
          <h2>${esc(g.sp)}</h2>
          ${g.local ? `<p class="detail__sub">${esc(g.local)}</p>` : ''}
          ${g.family ? `<p class="detail__sub">${esc(g.family)}</p>` : ''}
        </div>
      </header>
      <div class="detail__main">
        <figure class="detail__photo">
          ${photo}
          <figcaption class="cap">Tree ${t.no}${t.site ? `, ${esc(t.site)}` : ''}</figcaption>
        </figure>
        <div class="detail__facts">${gps}</div>
      </div>
      ${actions}
      ${strip}
      <p class="detail__credit cap">Map data from OpenStreetMap contributors.</p>`;
  }

  async function copyGps(btn) {
    const text = btn.dataset.coords;
    try {
      await navigator.clipboard.writeText(text);
    } catch (err) {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand('copy'); } catch (e) { /* nothing more to try */ }
      ta.remove();
    }
    btn.textContent = 'Copied';
    announceEl.textContent = 'GPS position copied';
    setTimeout(() => { btn.textContent = 'Copy GPS'; }, 1600);
  }

  /* ---------------------------------------------------------------- events */

  function refreshAfterFilter() {
    const stillThere = state.selSp && visibleTrees().some((t) => t.sp === state.selSp);
    if (state.selSp && !stillThere) {
      state.selSp = null; state.selTree = null; input.value = ''; clearBtn.hidden = true; setMode('idle');
    } else if (state.selSp) {
      const g = groupSpecies(visibleTrees()).get(state.selSp);
      state.species = groupSpecies(visibleTrees());
      if (!g.trees.some((t) => t.no === state.selTree)) state.selTree = (g.trees.find((t) => t.gps) || g.trees[0]).no;
      renderDetail();
    }
    renderChips();
    renderList();
    drawPins();
    syncUrl();
    if (!state.selSp) fitAll();
  }

  chipsEl.addEventListener('click', (e) => {
    const b = e.target.closest('.chip');
    if (!b) return;
    state.site = b.dataset.site || null;
    refreshAfterFilter();
  });

  input.addEventListener('focus', () => { if (state.mode !== 'search') { setMode('search'); input.select(); renderList(); } });
  input.addEventListener('click', () => { if (state.mode !== 'search') { setMode('search'); renderList(); } });
  input.addEventListener('input', () => {
    state.q = input.value;
    clearBtn.hidden = !input.value;
    if (state.mode !== 'search') setMode('search');
    renderList();
    syncUrl();
  });
  $('#searchform').addEventListener('submit', (e) => {
    e.preventDefault();
    const first = listEl.querySelector('.row');
    if (first) first.click();
  });
  clearBtn.addEventListener('click', () => { clearSelection(); input.focus(); });

  listEl.addEventListener('click', (e) => {
    const row = e.target.closest('.row[data-sp]');
    if (!row) return;
    selectSpecies(row.dataset.sp, row.dataset.tree ? Number(row.dataset.tree) : null);
    input.blur();
  });

  noticeEl.addEventListener('click', (e) => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    if (b.dataset.act === 'reset') { state.q = ''; state.site = null; input.value = ''; clearBtn.hidden = true; refreshAfterFilter(); }
    if (b.dataset.act === 'retry') start();
  });

  detailEl.addEventListener('click', (e) => {
    const b = e.target.closest('[data-act], .thumb');
    if (!b) return;
    if (b.classList.contains('thumb')) return chooseTree(Number(b.dataset.tree));
    if (b.dataset.act === 'back') clearSelection();
    if (b.dataset.act === 'copy') copyGps(b);
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (state.mode === 'search') leaveSearch();
      else if (state.mode === 'detail') clearSelection();
      return;
    }
    const inList = document.activeElement && document.activeElement.classList.contains('row');
    if (e.key === 'ArrowDown' && (document.activeElement === input || inList)) {
      e.preventDefault();
      const rows = [...listEl.querySelectorAll('.row[data-sp]')];
      const i = inList ? rows.indexOf(document.activeElement) + 1 : 0;
      if (rows[i]) rows[i].focus();
    } else if (e.key === 'ArrowUp' && inList) {
      e.preventDefault();
      const rows = [...listEl.querySelectorAll('.row[data-sp]')];
      const i = rows.indexOf(document.activeElement) - 1;
      (rows[i] || input).focus();
    }
  });

  window.addEventListener('hashchange', () => {
    const m = location.hash.match(/^#t(\d+)$/);
    if (!m) return;
    const t = state.trees.find((x) => x.no === Number(m[1]));
    if (!t) return;
    if (state.site && t.site !== state.site) { state.site = null; renderChips(); drawPins(); }
    state.species = groupSpecies(visibleTrees());
    selectSpecies(t.sp, t.no);
  });

  window.addEventListener('resize', () => { if (map) map.invalidateSize(); });

  /* ---------------------------------------------------------------- start */

  async function start() {
    app.dataset.state = 'loading';
    noticeEl.hidden = true;
    renderSkeleton();
    try {
      prepare(await loadTrees());
    } catch (err) {
      app.dataset.state = 'error';
      countEl.textContent = '';
      listEl.innerHTML = '';
      showNotice(`<p><strong>The trees could not be loaded.</strong></p>
        <p>Check your connection, then try again. If you opened this page straight from a folder on your computer, open it through a web server instead.</p>
        <button type="button" class="btn btn--primary" data-act="retry">Try again</button>`);
      if (!map) initMap();
      return;
    }
    app.dataset.state = 'ready';

    // State kept in the address: ?site=...&q=... and #t16
    const params = new URLSearchParams(location.search);
    const site = params.get('site');
    if (site && state.sites.includes(site)) state.site = site;
    state.q = params.get('q') || '';
    input.value = state.q;
    clearBtn.hidden = !state.q;

    if (!map) initMap();
    state.species = groupSpecies(visibleTrees());
    renderChips();
    renderList();
    drawPins();
    fitAll();

    const m = location.hash.match(/^#t(\d+)$/);
    const wanted = m && state.trees.find((x) => x.no === Number(m[1]));
    if (wanted) {
      if (state.site && wanted.site !== state.site) { state.site = null; renderChips(); renderList(); drawPins(); }
      state.species = groupSpecies(visibleTrees());
      selectSpecies(wanted.sp, wanted.no);
    }
  }

  start();
})();
