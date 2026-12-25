(function () {
  const STORAGE_KEY = "counter_session_v1";
  const VIEW_MODE_KEY = "counter_view_mode_v1";
  const DROP_REASONS = [
    "Stock still on hand",
    "Bought from competitor",
    "Credit / cash crunch",
    "Price / scheme issue",
    "Owner away",
  ];

  const ICONS = {
    home: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 9.5 12 3l9 6.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/></svg>',
    shops: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 9l1.5-5h15L21 9"/><path d="M4 9v11a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1V9"/><path d="M9 21v-6h6v6"/></svg>',
    promises: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/></svg>',
    visits: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
    quiet: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>',
    bdms: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>',
  };

  const BDM_PAGES = [
    { id: "home", label: "Home", icon: "home", question: "Which 7 shops need you today?", subtitle: "Ranked by usual Feb–Jun pace minus July." },
    { id: "shops", label: "Shop owners", icon: "shops", question: "Who owns each shop in your town?", subtitle: "Tap any shop to see its numbers and last visit." },
    { id: "promises", label: "Promises", icon: "promises", question: "What was promised and when is it due?", subtitle: "Open commitments from both you and shop owners." },
  ];

  const MANAGER_PAGES = [
    { id: "home", label: "Home", icon: "home", question: "What needs attention right now?", subtitle: "Unconfirmed visits, overdue promises, and big-drop shops not visited." },
    { id: "visits", label: "Visits", icon: "visits", question: "How are field visits going?", subtitle: "Duration, distance from shop, and handshake status." },
    { id: "quiet", label: "Quiet shops", icon: "quiet", question: "Which big shops have gone quiet?", subtitle: "High-drop outlets with no recent visit." },
    { id: "bdms", label: "BDMs", icon: "bdms", question: "How is each territory covered?", subtitle: "All 12 Tamil Nadu BDMs and their territory activity." },
  ];

  let state = {
    bdms: [],
    session: loadSession(),
    page: "home",
    selectedOutlet: null,
    shopBackPage: "home",
    mode: "view", // 'view' | 'visit' | 'handshake'
    homeShops: null,
    allShops: null,
    bdmPromises: null,
    shopSearch: "",
    shopDetail: null,
    visitCtx: null,
    visitForm: null,
    handshakeData: null,
    handshakeError: "",
    mgrHome: null,
    mgrVisits: null,
    mgrVisitsFilter: "all",
    mgrVisitsQuery: "",
    mgrQuiet: null,
    mgrBdms: null,
    viewMode: loadViewMode(),
  };

  function loadViewMode() {
    try {
      const v = localStorage.getItem(VIEW_MODE_KEY);
      return v === "list" ? "list" : "grid";
    } catch {
      return "grid";
    }
  }

  function setViewMode(mode) {
    state.viewMode = mode === "list" ? "list" : "grid";
    try {
      localStorage.setItem(VIEW_MODE_KEY, state.viewMode);
    } catch {}
    renderBodyOnly();
  }

  function loadSession() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }

  function saveSession(session) {
    state.session = session;
    state.selectedOutlet = null;
    state.mode = "view";
    state.homeShops = null;
    state.allShops = null;
    state.bdmPromises = null;
    state.shopDetail = null;
    state.visitCtx = null;
    state.visitForm = null;
    state.handshakeData = null;
    state.shopSearch = "";
    if (session) {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(session));
    } else {
      localStorage.removeItem(STORAGE_KEY);
    }
  }

  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function getPagesForRole() {
    return state.session?.role === "manager" ? MANAGER_PAGES : BDM_PAGES;
  }

  function syncHash() {
    if (!state.session) {
      history.replaceState(null, "", "#/");
      return;
    }
    if (state.session.role === "manager") {
      history.replaceState(null, "", `#/manager/${state.page}`);
      return;
    }
    if (state.selectedOutlet) {
      const suffix = state.mode === "view" ? "" : `/${state.mode}`;
      history.replaceState(null, "", `#/bdm/${state.session.bdm_code}/shop/${state.selectedOutlet}${suffix}`);
      return;
    }
    history.replaceState(null, "", `#/bdm/${state.session.bdm_code}/${state.page}`);
  }

  async function apiGet(url) {
    const res = await fetch(url);
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || `Request failed (${res.status}) for ${url}`);
    }
    return data;
  }

  async function apiPost(url, payload) {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    return { ok: res.ok, status: res.status, data };
  }

  function openShop(outletCode, fromPage) {
    state.shopBackPage = fromPage || state.page;
    state.selectedOutlet = outletCode;
    state.mode = "view";
    state.shopDetail = null;
    render();
    loadShopDetail(outletCode);
  }

  async function startVisit(outletCode) {
    state.selectedOutlet = outletCode;
    state.mode = "visit";
    state.visitCtx = null;
    state.handshakeData = null;
    state.handshakeError = "";
    render();

    const ctx = await apiGet(`/api/outlets/${encodeURIComponent(outletCode)}/visit-context`);
    const now = new Date();
    const hhmm = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
    state.visitCtx = ctx;
    state.visitForm = {
      owner_name: ctx.outlet.owner_name || "",
      check_in: hhmm,
      duration_mins: "",
      latitude: "",
      longitude: "",
      started_at: Date.now(),
      gps_status: "Location not captured yet (tap GPS)",
      checked_items: {},
      promise_updates: {},
      reason_for_drop: "",
      reason_note: "",
      bdm_promise: "",
      bdm_due_date: "2026-08-05",
      owner_promise: "",
      owner_due_date: "2026-08-07",
      money_collected: "",
      next_order_units: "",
    };
    renderBodyOnly();
  }

  function renderLoadError(err) {
    const content = document.getElementById("content-wrap");
    if (content) {
      content.innerHTML = `<div class="card"><h2 class="card-title">Could not load data</h2><p style="margin:0;color:var(--text-muted);">${escapeHtml(err.message)}. If you updated the code, stop (Ctrl+C) and restart <code>python3 server.py</code>.</p></div>`;
    }
  }

  async function loadHomeShops() {
    if (!state.session || state.session.role !== "bdm") return;
    try {
      const data = await apiGet(`/api/bdm/${encodeURIComponent(state.session.bdm_code)}/home`);
      state.homeShops = data.shops || [];
      renderBodyOnly();
    } catch (err) { renderLoadError(err); }
  }

  async function loadAllShops() {
    if (!state.session || state.session.role !== "bdm") return;
    try {
      const data = await apiGet(`/api/bdm/${encodeURIComponent(state.session.bdm_code)}/shops`);
      state.allShops = data.shops || [];
      renderBodyOnly();
    } catch (err) { renderLoadError(err); }
  }

  async function loadBdmPromises() {
    if (!state.session || state.session.role !== "bdm") return;
    try {
      const data = await apiGet(`/api/bdm/${encodeURIComponent(state.session.bdm_code)}/promises`);
      state.bdmPromises = data.promises || [];
      renderBodyOnly();
    } catch (err) { renderLoadError(err); }
  }

  async function loadShopDetail(outletCode) {
    try {
      const data = await apiGet(`/api/outlets/${encodeURIComponent(outletCode)}`);
      if (state.selectedOutlet === outletCode && state.mode === "view") {
        state.shopDetail = data;
        renderBodyOnly();
      }
    } catch (err) { renderLoadError(err); }
  }

  async function loadMgrHome() {
    try {
      state.mgrHome = await apiGet("/api/manager/home");
      renderBodyOnly();
    } catch (err) { renderLoadError(err); }
  }

  async function loadMgrVisits() {
    try {
      const data = await apiGet(`/api/manager/visits?status=${encodeURIComponent(state.mgrVisitsFilter)}&q=${encodeURIComponent(state.mgrVisitsQuery)}`);
      state.mgrVisits = data.visits || [];
      renderBodyOnly();
    } catch (err) { renderLoadError(err); }
  }

  async function loadMgrQuiet() {
    try {
      const data = await apiGet("/api/manager/quiet-shops");
      state.mgrQuiet = data.shops || [];
      renderBodyOnly();
    } catch (err) { renderLoadError(err); }
  }

  async function loadMgrBdms() {
    try {
      const data = await apiGet("/api/manager/bdms");
      state.mgrBdms = data.bdms || [];
      renderBodyOnly();
    } catch (err) { renderLoadError(err); }
  }

  function renderRolePicker() {
    const app = document.getElementById("app");
    const bdmCards = state.bdms
      .map(
        (b) => `
      <button class="bdm-pick-card" data-bdm="${escapeHtml(b.bdm_code)}">
        <div>
          <div class="pick-name">${escapeHtml(b.name)}</div>
          <div class="pick-meta">${escapeHtml(b.territory)}</div>
        </div>
        <span class="pick-pill">${b.outlet_count} shops</span>
      </button>
    `
      )
      .join("");

    app.innerHTML = `
      <main class="role-screen">
        <div class="role-container">
          <div class="brand-mark">Counter • 31 Jul 2026</div>
          <h1 class="role-title">Who are you?</h1>
          <p class="role-subtitle">Pick your name to open your route, or open the Manager view.</p>

          <button class="manager-pick-card" id="pick-manager">
            <div>
              <div class="pick-name">Manager</div>
              <div class="pick-meta">Review unconfirmed visits, overdue promises & quiet shops</div>
            </div>
            <span class="pick-pill">All 12 towns</span>
          </button>

          <h2 class="section-label">Field BDMs (12)</h2>
          <div class="bdm-grid">${bdmCards}</div>
        </div>
      </main>
    `;

    document.getElementById("pick-manager").addEventListener("click", () => {
      saveSession({ role: "manager", name: "Manager", territory: "Tamil Nadu" });
      state.page = "home";
      render();
    });

    app.querySelectorAll("[data-bdm]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const code = btn.getAttribute("data-bdm");
        const bdm = state.bdms.find((x) => x.bdm_code === code);
        if (!bdm) return;
        saveSession({
          role: "bdm",
          bdm_code: bdm.bdm_code,
          name: bdm.name,
          territory: bdm.territory,
          outlet_count: bdm.outlet_count,
        });
        state.page = "home";
        render();
        loadHomeShops();
      });
    });
  }

  function renderShopCard(shop, rankIndex) {
    const rankBadge = rankIndex !== null ? `<span class="rank-badge">#${rankIndex + 1}</span>` : "";
    const dropLabel = shop.drop > 0 ? `Drop ${shop.drop}` : shop.drop < 0 ? `Up ${Math.abs(shop.drop)}` : "Flat";
    return `
      <button class="shop-card" data-open-shop="${escapeHtml(shop.outlet_code)}">
        <div class="shop-card-top">
          <div class="shop-title-row">
            ${rankBadge}
            <div>
              <div class="shop-name">${escapeHtml(shop.outlet_name)}</div>
              <div class="shop-sub">${escapeHtml(shop.outlet_type)} • ${escapeHtml(shop.owner_name || "Owner not listed")}</div>
            </div>
          </div>
          <span class="pick-pill">${escapeHtml(shop.status)}</span>
        </div>
        <div class="metrics-row">
          <span class="metric-chip">Usual ${shop.usual}/mo</span>
          <span class="metric-chip">Jul: ${shop.july_units}</span>
          <span class="metric-chip ${shop.drop > 0 ? "drop" : ""}">${dropLabel}</span>
        </div>
        ${shop.reason ? `<p class="shop-reason">${escapeHtml(shop.reason)}</p>` : ""}
      </button>
    `;
  }

  function buildMonotonePath(pts) {
    if (pts.length === 0) return "";
    if (pts.length === 1) return `M ${pts[0].x} ${pts[0].y}`;
    const n = pts.length;
    const dx = [];
    const dy = [];
    const m = [];
    for (let i = 0; i < n - 1; i++) {
      dx.push(pts[i + 1].x - pts[i].x);
      dy.push(pts[i + 1].y - pts[i].y);
      m.push(dy[i] / (dx[i] || 1));
    }
    const tangents = [m[0]];
    for (let i = 1; i < n - 1; i++) {
      if (m[i - 1] * m[i] <= 0) {
        tangents.push(0);
      } else {
        tangents.push((m[i - 1] + m[i]) / 2);
      }
    }
    tangents.push(m[n - 2]);
    // Fritsch-Carlson clamping for zero overshoot
    for (let i = 0; i < n - 1; i++) {
      if (m[i] === 0) {
        tangents[i] = 0;
        tangents[i + 1] = 0;
      } else {
        const a = tangents[i] / m[i];
        const b = tangents[i + 1] / m[i];
        const s = Math.hypot(a, b);
        if (s > 3) {
          const t = 3 / s;
          tangents[i] = t * a * m[i];
          tangents[i + 1] = t * b * m[i];
        }
      }
    }
    let d = `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
    for (let i = 0; i < n - 1; i++) {
      const h = dx[i] / 3;
      const c1x = pts[i].x + h;
      const c1y = pts[i].y + tangents[i] * h;
      const c2x = pts[i + 1].x - h;
      const c2y = pts[i + 1].y - tangents[i + 1] * h;
      d += ` C ${c1x.toFixed(1)} ${c1y.toFixed(1)}, ${c2x.toFixed(1)} ${c2y.toFixed(1)}, ${pts[i + 1].x.toFixed(1)} ${pts[i + 1].y.toFixed(1)}`;
    }
    return d;
  }

  function renderSmoothLineChart(months, usual, opts = {}) {
    const list = months || [];
    if (list.length === 0) return "";
    const dark = !!opts.dark;
    const compact = !!opts.compact;
    const W = compact ? 260 : 520;
    const H = compact ? 92 : 196;
    const padL = compact ? 16 : 26;
    const padR = compact ? 34 : 44;
    const padT = compact ? 20 : 28;
    const padB = compact ? 20 : 28;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;

    const julyUnits = list[list.length - 1]?.units ?? 0;
    const maxVal = Math.max(1, usual || 0, ...list.map((m) => m.units));
    const xAt = (i) => padL + (i * plotW) / Math.max(1, list.length - 1);
    const yAt = (v) => padT + plotH - (v / maxVal) * plotH;

    const pts = list.map((m, i) => ({ x: xAt(i), y: yAt(m.units), units: m.units, label: m.label }));
    const pathD = buildMonotonePath(pts);
    const usualY = yAt(usual || 0);
    const julyPt = pts[pts.length - 1];

    const lineStroke = dark ? "#ffffff" : "#1c1c1e";
    const usualStroke = dark ? "rgba(255,255,255,0.45)" : "rgba(28,28,30,0.4)";
    const labelFill = dark ? "rgba(255,255,255,0.7)" : "#52525b";
    const valFill = dark ? "#ffffff" : "#1c1c1e";
    const gapFill = dark ? "rgba(252,165,165,0.22)" : "rgba(180,35,24,0.14)";
    const gapStroke = dark ? "#fca5a5" : "#b42318";

    let shadeHtml = "";
    if (usual > julyUnits && pts.length >= 2) {
      const prevPt = pts[pts.length - 2];
      shadeHtml = `
        <polygon points="${prevPt.x.toFixed(1)},${usualY.toFixed(1)} ${julyPt.x.toFixed(1)},${usualY.toFixed(1)} ${julyPt.x.toFixed(1)},${julyPt.y.toFixed(1)} ${prevPt.x.toFixed(1)},${prevPt.y.toFixed(1)}" fill="${gapFill}" />
        <line x1="${julyPt.x.toFixed(1)}" y1="${usualY.toFixed(1)}" x2="${julyPt.x.toFixed(1)}" y2="${julyPt.y.toFixed(1)}" stroke="${gapStroke}" stroke-width="2" stroke-dasharray="3 3" />
      `;
    }

    const dotsHtml = pts
      .map((p, idx) => {
        const isJul = idx === pts.length - 1;
        const r = isJul ? (compact ? 4.2 : 5.5) : compact ? 2.8 : 3.8;
        const dotFill = isJul && usual > julyUnits ? gapStroke : lineStroke;
        const valText = isJul
          ? `<text x="${(p.x + 10).toFixed(1)}" y="${(p.y + 5).toFixed(1)}" text-anchor="start" font-size="${compact ? 15 : 17}" font-weight="600" fill="${usual > julyUnits ? gapStroke : valFill}">${p.units}</text>`
          : `<text x="${p.x.toFixed(1)}" y="${(p.y - 8).toFixed(1)}" text-anchor="middle" font-size="${compact ? 10 : 12}" font-weight="500" fill="${valFill}">${p.units}</text>`;
        const monthText = `<text x="${p.x.toFixed(1)}" y="${(H - 4).toFixed(1)}" text-anchor="middle" font-size="${compact ? "10" : "12"}" font-weight="${isJul ? "600" : "500"}" fill="${labelFill}">${escapeHtml(compact ? p.label.slice(0, 1) : p.label)}</text>`;
        return `${valText}<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="${r}" fill="${dotFill}" />${monthText}`;
      })
      .join("");

    const diff = Math.round((usual - julyUnits) * 10) / 10;
    const summaryText =
      diff > 0
        ? `${diff} below usual`
        : diff < 0
        ? `${Math.abs(diff)} above usual`
        : "At usual pace";

    return `
      <div class="line-chart-box">
        <div class="line-chart-caption">${escapeHtml(summaryText)}</div>
        <svg class="line-chart-svg" viewBox="0 0 ${W} ${H}" aria-label="6-month sales line chart">
          ${shadeHtml}
          <line x1="${padL}" y1="${usualY.toFixed(1)}" x2="${W - padR}" y2="${usualY.toFixed(1)}" stroke="${usualStroke}" stroke-width="1.25" stroke-dasharray="4 4" />
          ${compact ? "" : `<text x="${W - padR}" y="${Math.max(11, usualY - 4).toFixed(1)}" text-anchor="end" font-size="${compact ? "10" : "11"}" font-weight="500" fill="${labelFill}">Usual</text>`}
          <path d="${pathD}" fill="none" stroke="${lineStroke}" stroke-width="${compact ? "2.2" : "2.6"}" stroke-linecap="round" stroke-linejoin="round" />
          ${dotsHtml}
        </svg>
      </div>
    `;
  }

  function renderViewToggle() {
    return `
      <div class="view-toggle" role="group" aria-label="Layout view">
        <button type="button" class="toggle-btn ${state.viewMode === "list" ? "active" : ""}" data-view-mode="list">List</button>
        <button type="button" class="toggle-btn ${state.viewMode === "grid" ? "active" : ""}" data-view-mode="grid">Grid</button>
      </div>
    `;
  }

  function renderBdmHome() {
    if (!state.homeShops) {
      return `<div class="card"><p style="margin:0;color:var(--text-muted);">Loading your 7 shops...</p></div>`;
    }
    if (state.homeShops.length === 0) {
      return `<div class="card"><p style="margin:0;color:var(--text-muted);">No shops assigned to this town.</p></div>`;
    }

    const top = state.homeShops[0];
    const rest = state.homeShops.slice(1);

    const heroHtml = `
      <article class="hero-priority-card">
        <div>
          <span class="hero-rank-tag">#1 Priority • ${escapeHtml(top.outlet_type)}</span>
          <h2 class="hero-shop-name">${escapeHtml(top.outlet_name)}</h2>
          <div class="hero-shop-meta">${escapeHtml(top.owner_name || "Owner not listed")} • ${escapeHtml(top.town)}</div>
          <p class="hero-reason">${escapeHtml(top.reason || "")}</p>
        </div>
        ${top.months.some((m) => m.units > 0) ? `<div class="hero-middle">
          <div class="hero-nums">
            <div>
              <div class="big-num">${top.usual}</div>
              <div class="small-label">Usual</div>
            </div>
            <div>
              <div class="big-num">${top.july_units}</div>
              <div class="small-label">July</div>
            </div>
            <div>
              <div class="big-num" style="color:#fca5a5;">${top.drop > 0 ? `-${top.drop}` : top.drop}</div>
              <div class="small-label">Drop</div>
            </div>
          </div>
          ${renderSmoothLineChart(top.months, top.usual, { dark: true, compact: true })}
        </div>` : `<div class="hero-middle"><div class="big-num">No sales</div><div class="small-label">Nothing billed Feb to Jul</div></div>`}
        <div class="hero-actions">
          <button class="btn-hero-white" data-start-visit="${escapeHtml(top.outlet_code)}">Start visit</button>
          <button class="btn-hero-ghost" data-open-shop="${escapeHtml(top.outlet_code)}">Open shop</button>
        </div>
      </article>
    `;

    const containerClass = state.viewMode === "list" ? "cards-list" : "cards-grid";
    const cardsHtml = rest.map((s, idx) => renderShopCollectionCard(s, idx + 2)).join("");

    return heroHtml + `<div class="${containerClass}">${cardsHtml}</div>`;
  }

  function renderShopCollectionCard(s, rankNum) {
    const badge = s.drop > 0 ? `<span class="drop-pill">-${s.drop}</span>` : `<span class="flat-pill">${s.drop === 0 ? "Flat" : `+${Math.abs(s.drop)}`}</span>`;
    const strip = `<div class="strip">${(s.months || []).map((m, i, all) => `<div class="${i === all.length - 1 ? (s.drop > 0 ? "now low" : "now") : ""}"><small>${escapeHtml(m.label)}</small><b>${m.units}</b></div>`).join("")}</div>`;
    return `
      <button class="shop-compact-card lean ${state.viewMode === "list" ? "row" : ""}" data-open-shop="${escapeHtml(s.outlet_code)}">
        <div class="lean-head">
          ${rankNum ? `<span class="rank-pill">#${rankNum}</span>` : ""}
          <div class="lean-name"><div class="shop-name">${escapeHtml(s.outlet_name)}</div><div class="shop-sub">${escapeHtml(s.owner_name || "Owner not listed")}</div></div>
          ${badge}
        </div>
        ${strip}
        <div class="lean-nums"><span>Usual <b>${s.usual}</b> a month</span></div>
      </button>`;
  }

  function renderShopOwners() {
    if (!state.allShops) {
      return `<div class="card"><p style="margin:0;color:var(--text-muted);">Loading shops in ${escapeHtml(state.session.territory)}...</p></div>`;
    }
    const q = state.shopSearch.trim().toLowerCase();
    const filtered = q
      ? state.allShops.filter(
          (s) =>
            (s.outlet_name || "").toLowerCase().includes(q) ||
            (s.owner_name || "").toLowerCase().includes(q) ||
            (s.phone || "").toLowerCase().includes(q) ||
            (s.outlet_code || "").toLowerCase().includes(q)
        )
      : state.allShops;

    const containerClass = state.viewMode === "list" ? "cards-list" : "cards-grid";
    return `
      <input
        id="shop-search-input"
        class="search-bar"
        type="search"
        value="${escapeHtml(state.shopSearch)}"
        placeholder="Search shop, owner, phone, or code (${state.allShops.length} shops)..."
      />
      <div class="${containerClass}">
        ${
          filtered.length
            ? filtered.map((s) => renderShopCollectionCard(s, null)).join("")
            : `<div class="card"><p style="margin:0;color:var(--text-muted);">No shops match "${escapeHtml(state.shopSearch)}".</p></div>`
        }
      </div>
    `;
  }

  function renderPromisesPage() {
    if (!state.bdmPromises) {
      return `<div class="card"><p style="margin:0;color:var(--text-muted);">Loading promises...</p></div>`;
    }
    const open = state.bdmPromises.filter((p) => p.status === "open");
    const resolved = state.bdmPromises.filter((p) => p.status !== "open");

    if (open.length === 0 && resolved.length === 0) {
      return `<div class="card"><p style="margin:0;color:var(--text-muted);">No promises recorded yet. Record a visit to add promises from both sides.</p></div>`;
    }

    const openHtml = open.length
      ? open
          .map((p) => {
            const overdue = p.due_date && p.due_date < "2026-07-31";
            return `
          <div class="card">
            <div class="shop-card-top">
              <div>
                <div class="shop-name">${escapeHtml(p.outlet_name)}</div>
                <div class="shop-sub">${escapeHtml(p.side === "bdm" ? "You promised" : "Owner promised")} • Due ${escapeHtml(p.due_date || "Not set")}</div>
              </div>
              ${overdue ? `<span class="overdue-pill">Overdue</span>` : `<span class="pick-pill">Open</span>`}
            </div>
            <p style="margin:10px 0 12px;font-size:16px;font-weight:550;">${escapeHtml(p.description)}</p>
            <div class="toggle-pair">
              <button class="btn-secondary btn-kept" data-promise-act="${p.id}:kept">Kept</button>
              <button class="btn-secondary btn-broken" data-promise-act="${p.id}:broken">Not kept</button>
            </div>
          </div>
        `;
          })
          .join("")
      : `<div class="card"><p style="margin:0;color:var(--text-muted);">All promises resolved.</p></div>`;

    const resolvedHtml = resolved.length
      ? `
      <h2 class="section-label" style="margin-top:22px;">Recently resolved (${resolved.length})</h2>
      ${resolved
        .slice(0, 10)
        .map(
          (p) => `
        <div class="card">
          <div style="display:flex;justify-content:space-between;gap:12px;">
            <strong>${escapeHtml(p.outlet_name)}</strong>
            <span class="metric-chip">${escapeHtml(p.status === "kept" ? "Kept" : "Not kept")}</span>
          </div>
          <div style="font-size:14px;color:var(--text-muted);margin-top:4px;">${escapeHtml(p.description)}</div>
        </div>
      `
        )
        .join("")}
    `
      : "";

    return openHtml + resolvedHtml;
  }

  function renderShopDetail() {
    const backLabel = state.shopBackPage === "shops" ? "Shop owners" : "Home";
    if (!state.shopDetail) {
      return `
        <button class="back-btn" id="back-to-list">← Back to ${backLabel}</button>
        <div class="card"><p style="margin:0;color:var(--text-muted);">Loading shop details...</p></div>
      `;
    }

    const { outlet, months, usual, july_units, drop, last_visit, open_promises } = state.shopDetail;
    const creditText =
      outlet.credit_days === null || outlet.credit_days === undefined
        ? "Not listed"
        : outlet.credit_days === 0
        ? "COD (0 days)"
        : `${outlet.credit_days} days`;

    const phoneHtml = outlet.phone
      ? `<a class="phone-link" href="tel:${escapeHtml(outlet.phone)}">${escapeHtml(outlet.phone)}</a>`
      : "Not listed";

    const lastVisitHtml = last_visit
      ? `
        <div class="info-grid">
          <div>
            <div class="info-item-label">Date & Time</div>
            <div class="info-item-val">${escapeHtml(last_visit.visit_date || "—")} ${escapeHtml(last_visit.check_in || "")}</div>
          </div>
          <div>
            <div class="info-item-label">Purpose & Duration</div>
            <div class="info-item-val">${escapeHtml(last_visit.purpose || "Visit")}${last_visit.duration_mins ? ` • ${last_visit.duration_mins} min` : ""}${last_visit.status === "unconfirmed" ? " (Unconfirmed)" : ""}</div>
          </div>
        </div>
        ${last_visit.remarks ? `<p style="margin:8px 0 0;color:var(--text-muted);font-size:14px;">Remarks: ${escapeHtml(last_visit.remarks)}</p>` : ""}
      `
      : `<p style="margin:0;color:var(--text-muted);">No visit recorded yet.</p>`;

    const promisesHtml = open_promises.length
      ? open_promises
          .map(
            (p) => `
          <div style="padding:8px 0;border-top:1px solid var(--border-subtle);">
            <div style="font-weight:600;">${escapeHtml(p.side === "bdm" ? "You promised" : "Owner promised")}: ${escapeHtml(p.description)}</div>
            <div style="font-size:13px;color:var(--text-muted);">Due: ${escapeHtml(p.due_date || "No due date")}</div>
          </div>
        `
          )
          .join("")
      : `<p style="margin:0;color:var(--text-muted);">No open promises.</p>`;

    return `
      <button class="back-btn" id="back-to-list">← Back to ${backLabel}</button>

      <div class="shop-detail-top">
        <header class="page-header" style="margin-bottom:0;">
          <div class="page-kicker">${escapeHtml(outlet.outlet_code)} • ${escapeHtml(outlet.town)} • ${escapeHtml(outlet.outlet_type)}</div>
          <h1 class="page-title">${escapeHtml(outlet.outlet_name)}</h1>
          <p class="page-subtitle">Status: ${escapeHtml(outlet.status)} • Credit terms: ${escapeHtml(creditText)}</p>
        </header>
        <button class="btn-primary" id="start-visit-btn">Start visit</button>
      </div>

      <div class="shop-detail-grid">
        <section class="card">
          <h2 class="card-title">6-Month Units (Feb–Jul 2026)</h2>
          <div class="card-nums-row" style="margin-bottom:16px;">
            <div>
              <div class="big-num">${usual}</div>
              <div class="small-label">Usual / mo</div>
            </div>
            <div>
              <div class="big-num">${july_units}</div>
              <div class="small-label">July</div>
            </div>
            <div>
              <div class="big-num" style="color:${drop > 0 ? "var(--drop-red)" : "var(--text)"};">${drop > 0 ? `-${drop}` : drop}</div>
              <div class="small-label">Gap</div>
            </div>
          </div>
          ${renderSmoothLineChart(months, usual, { compact: false })}
        </section>

        <section class="card">
          <div class="detail-section" style="margin-top:0;padding-top:0;border-top:none;">
            <h2 class="card-title">Owner & Contact</h2>
            <div class="info-grid">
              <div>
                <div class="info-item-label">Owner</div>
                <div class="info-item-val">${escapeHtml(outlet.owner_name || "Not listed")}</div>
              </div>
              <div>
                <div class="info-item-label">Phone</div>
                <div class="info-item-val">${phoneHtml}</div>
              </div>
            </div>
          </div>

          <div class="detail-section">
            <h2 class="card-title">Last Visit</h2>
            ${lastVisitHtml}
          </div>

          <div class="detail-section">
            <h2 class="card-title">Open Promises</h2>
            ${promisesHtml}
          </div>
        </section>
      </div>
    `;
  }

  function renderVisitScreen() {
    if (!state.visitCtx || !state.visitForm) {
      return `
        <button class="back-btn" id="back-to-shop">← Back to shop</button>
        <div class="card"><p style="margin:0;color:var(--text-muted);">Preparing visit check-in...</p></div>
      `;
    }

    const { outlet, checklist, open_promises, nearby_conflict } = state.visitCtx;
    const f = state.visitForm;

    const promisesReviewHtml = open_promises.length
      ? `
      <section class="card">
        <h2 class="card-title">Were these promises kept?</h2>
        ${open_promises
          .map((p) => {
            const val = f.promise_updates[p.id];
            return `
          <div class="promise-review-row">
            <div>
              <div style="font-weight:650;">${escapeHtml(p.side === "bdm" ? "You promised" : "Owner promised")}: ${escapeHtml(p.description)}</div>
              <div style="font-size:13px;color:var(--text-muted);">Due: ${escapeHtml(p.due_date || "Not set")}</div>
            </div>
            <div class="toggle-pair">
              <button type="button" class="btn-secondary btn-kept ${val === "kept" ? "active" : ""}" data-prom-rev="${p.id}:kept">Kept</button>
              <button type="button" class="btn-secondary btn-broken ${val === "broken" ? "active" : ""}" data-prom-rev="${p.id}:broken">Not kept</button>
            </div>
          </div>
        `;
          })
          .join("")}
      </section>
    `
      : "";

    const nearbyHtml = nearby_conflict.length
      ? `
      <section class="warn-card">
        <h2 class="warn-title">Another shop is within 30 m</h2>
        <p class="warn-text">Make sure you are checking in at the right counter. Tap to switch if needed:</p>
        <div class="nearby-choice" style="border-color:var(--accent);background:var(--accent-soft);">
          <div>
            <strong>${escapeHtml(outlet.outlet_name)}</strong> (${escapeHtml(outlet.outlet_code)})
            <div style="font-size:13px;color:var(--text-muted);">Selected • ${escapeHtml(outlet.owner_name || "No owner")}</div>
          </div>
          <span class="pick-pill">Current</span>
        </div>
        ${nearby_conflict
          .map(
            (n) => `
          <button type="button" class="nearby-choice" data-switch-outlet="${escapeHtml(n.outlet_code)}">
            <div>
              <strong>${escapeHtml(n.outlet_name)}</strong> (${escapeHtml(n.outlet_code)})
              <div style="font-size:13px;color:var(--text-muted);">${n.distance_m} m away • ${escapeHtml(n.owner_name || "No owner")}</div>
            </div>
            <span class="pick-pill">Switch</span>
          </button>
        `
          )
          .join("")}
      </section>
    `
      : "";

    const checklistHtml = checklist
      .map((item, idx) => {
        const checked = !!f.checked_items[idx];
        return `
        <button type="button" class="checklist-item ${checked ? "checked" : ""}" data-check-idx="${idx}">
          <span class="check-box">${checked ? "✓" : ""}</span>
          <span>${escapeHtml(item)}</span>
        </button>
      `;
      })
      .join("");

    const reasonChips = DROP_REASONS.map(
      (r) => `<button type="button" class="choice-chip ${f.reason_for_drop === r ? "selected" : ""}" data-reason-chip="${escapeHtml(r)}">${escapeHtml(r)}</button>`
    ).join("");

    return `
      <button class="back-btn" id="back-to-shop">← Back to shop</button>

      <header class="page-header">
        <div class="page-kicker">Visit Check-in • 31 Jul 2026</div>
        <h1 class="page-title">${escapeHtml(outlet.outlet_name)}</h1>
        <p class="page-subtitle">${escapeHtml(outlet.outlet_type)} • ${escapeHtml(outlet.town)}</p>
      </header>

      ${promisesReviewHtml}
      ${nearbyHtml}

      <section class="card">
        <h2 class="card-title">1. Confirm Owner & Time / Location</h2>
        <label class="field-label" for="v-owner">Owner name at counter</label>
        <input id="v-owner" class="text-input" value="${escapeHtml(f.owner_name)}" placeholder="Enter owner name" />
        <p class="small-label">Check-in ${escapeHtml(f.check_in)}. Time and duration are recorded automatically.</p>

        <div style="margin-top:12px;display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;">
          <span style="font-size:14px;color:var(--text-muted);" id="gps-status-text">${escapeHtml(f.gps_status)}</span>
          <button type="button" class="btn-secondary" id="capture-gps-btn" style="min-height:40px;padding:8px 14px;font-size:14px;">Capture GPS</button>
        </div>
      </section>

      <section class="card">
        <h2 class="card-title">2. ${escapeHtml(outlet.outlet_type)} Checklist (${checklist.length} items)</h2>
        ${checklistHtml}
      </section>

      <section class="card">
        <h2 class="card-title">3. Reason for Drop</h2>
        <div class="chip-group">${reasonChips}</div>
        <input id="v-reason-note" class="text-input" value="${escapeHtml(f.reason_note)}" placeholder="Optional note (e.g. waiting for August price drop)" />
      </section>

      <section class="card">
        <h2 class="card-title">4. Promises From Both Sides</h2>
        <label class="field-label" for="v-bdm-prom">What you (BDM) promise</label>
        <input id="v-bdm-prom" class="text-input" value="${escapeHtml(f.bdm_promise)}" placeholder="e.g. Send scheme details" />
        <label class="field-label" for="v-bdm-due" style="margin-top:8px;">BDM due date</label>
        <input id="v-bdm-due" class="text-input" type="date" value="${escapeHtml(f.bdm_due_date)}" />

        <label class="field-label" for="v-owner-prom" style="margin-top:16px;">What owner promises</label>
        <input id="v-owner-prom" class="text-input" value="${escapeHtml(f.owner_promise)}" placeholder="e.g. Place order" />
        <label class="field-label" for="v-owner-due" style="margin-top:8px;">Owner due date</label>
        <input id="v-owner-due" class="text-input" type="date" value="${escapeHtml(f.owner_due_date)}" />
      </section>

      <section class="card">
        <h2 class="card-title">5. Collection & Next Order</h2>
        <div class="form-row" style="margin-top:0;">
          <div>
            <label class="field-label" for="v-money">Money collected (₹)</label>
            <input id="v-money" class="text-input" type="number" min="0" value="${escapeHtml(f.money_collected)}" placeholder="0" />
          </div>
          <div>
            <label class="field-label" for="v-order">Next order (units)</label>
            <input id="v-order" class="text-input" type="number" min="0" value="${escapeHtml(f.next_order_units)}" placeholder="0" />
          </div>
        </div>
      </section>

      <div class="cta-bar">
        <button type="button" class="btn-primary" id="submit-visit-btn">Save & open Owner Handshake</button>
      </div>
    `;
  }

  function renderHandshakeScreen() {
    const h = state.handshakeData;
    if (!h) return "";

    const enList = h.english_promises.length
      ? h.english_promises.map((x) => `<li>${escapeHtml(x)}</li>`).join("")
      : "<li>No new promises added</li>";
    const taList = h.tamil_promises.length
      ? h.tamil_promises.map((x) => `<li>${escapeHtml(x)}</li>`).join("")
      : "<li>புதிய உறுதிமொழிகள் இல்லை</li>";

    return `
      <header class="page-header">
        <span class="sim-badge">Simulated Owner Handshake</span>
        <h1 class="page-title">Show this screen to ${escapeHtml(h.owner_name || "the shop owner")}</h1>
        <p class="page-subtitle">${escapeHtml(h.outlet_name)} • Ask the owner to read and share the 4-digit code below.</p>
      </header>

      <section class="card">
        <div class="handshake-code-box" id="owner-code">
          <div style="font-size:13px;font-weight:700;color:var(--accent);text-transform:uppercase;">Owner Handshake Code</div>
          <div class="handshake-code">${escapeHtml(h.handshake_code)}</div>
        </div>

        <div class="bilingual-box tamil-text">
          <strong style="font-size:14px;">தமிழ் (Tamil)</strong>
          <ul style="margin:8px 0 0;padding-left:20px;">${taList}</ul>
          ${h.next_order_units != null ? `<p style="margin:8px 0 0;">அடுத்த ஆர்டர்: <strong>${h.next_order_units}</strong> யூனிட்கள்</p>` : ""}
          ${h.money_collected != null ? `<p style="margin:4px 0 0;">வசூலிக்கப்பட்ட தொகை: <strong>₹${h.money_collected}</strong></p>` : ""}
        </div>

        <div class="bilingual-box">
          <strong style="font-size:14px;">English</strong>
          <ul style="margin:8px 0 0;padding-left:20px;">${enList}</ul>
          ${h.next_order_units != null ? `<p style="margin:8px 0 0;">Next order: <strong>${h.next_order_units}</strong> units</p>` : ""}
          ${h.money_collected != null ? `<p style="margin:4px 0 0;">Money collected: <strong>₹${h.money_collected}</strong></p>` : ""}
        </div>
      </section>

      <section class="card">
        <h2 class="card-title">BDM Confirmation</h2>
        <button type="button" class="btn-secondary" onclick="document.getElementById('owner-code').remove();this.remove()">Owner has read it: hide code</button>
        <label class="field-label" for="hs-code-input">Enter 4-digit code from owner</label>
        <input id="hs-code-input" class="text-input" type="text" inputmode="numeric" maxlength="4" placeholder="4 digits" autocomplete="off" />
        ${state.handshakeError ? `<p style="margin:8px 0 0;color:#b91c1c;font-size:14px;font-weight:600;">${escapeHtml(state.handshakeError)}</p>` : ""}
        <div class="cta-bar">
          <button type="button" class="btn-primary" id="hs-confirm-btn">Confirm visit</button>
          <button type="button" class="btn-secondary" id="hs-busy-btn">Owner busy (unconfirmed)</button>
          <button type="button" class="btn-secondary" id="hs-closed-btn">Shop closed (unconfirmed)</button>
        </div>
      </section>
    `;
  }

  function renderVisitRowCard(v) {
    const durText = v.duration_mins != null ? `${v.duration_mins} min` : "Duration not recorded";
    const distText = v.distance_m != null ? `${formatDistance(v.distance_m)} from shop` : (v.status === "logged" ? "No GPS in old log" : "GPS not captured");
    const statusPill =
      v.status === "unconfirmed"
        ? `<span class="status-pill-warn">Unconfirmed</span>`
        : v.status === "logged"
        ? `<span class="status-pill-ok">Old log, not verified</span>`
        : `<span class="status-pill-ok">Confirmed</span>`;
    const sampleTag = v.is_sample ? `<span class="sample-tag">Sample</span>` : "";

    return `
      <div class="card">
        <div class="shop-card-top">
          <div>
            <div class="shop-name">${escapeHtml(v.outlet_name || v.outlet_code)} ${sampleTag}</div>
            <div class="shop-sub">${escapeHtml(v.bdm_name || v.bdm_code)} • ${escapeHtml(v.town || "")} • ${escapeHtml(v.visit_date || "")} ${escapeHtml(v.check_in || "")}</div>
          </div>
          ${statusPill}
        </div>
        <div class="metrics-row" style="margin-top:10px;">
          <span class="metric-chip">${escapeHtml(durText)}</span>
          <span class="metric-chip">${escapeHtml(distText)}</span>
          ${v.purpose ? `<span class="metric-chip">${escapeHtml(v.purpose)}</span>` : ""}
        ${[v.reason_for_drop && `Reason: ${escapeHtml(v.reason_for_drop)}`, v.money_collected != null && `Collected ₹${v.money_collected}`, v.next_order_units != null && `Next order ${v.next_order_units}`].filter(Boolean).map((t) => `<span class="metric-chip">${t}</span>`).join(" ")}
        </div>
        ${v.remarks ? `<p class="shop-reason" style="margin-top:8px;">${escapeHtml(v.remarks)}</p>` : ""}
      </div>
    `;
  }

  function renderMgrHome() {
    if (!state.mgrHome) {
      return `<div class="card"><p style="margin:0;color:var(--text-muted);">Loading manager alerts...</p></div>`;
    }
    const { unconfirmed_visits, overdue_promises, quiet_shops, drop_reasons = [] } = state.mgrHome;
    const reasonsHtml = `<h2 class="section-title">Why shops are buying less, by town</h2><div class="card">${
      drop_reasons.length
        ? drop_reasons.map((r) => `<div class="reason-row"><span>${escapeHtml(r.town)}</span><span>${escapeHtml(r.reason)}</span><b>${r.count}</b><small>${r.samples ? `${r.samples} sample` : ""}</small></div>`).join("")
        : `<p style="margin:0;color:var(--text-muted);">No reasons recorded yet.</p>`
    }<p class="reason-note">Counts visits saved in this app. The old log has no reason field.</p></div>`;

    const unconfHtml = unconfirmed_visits.length
      ? unconfirmed_visits.map(renderVisitRowCard).join("")
      : `<div class="card"><p style="margin:0;color:var(--text-muted);">No unconfirmed visits.</p></div>`;

    const overdueHtml = overdue_promises.length
      ? overdue_promises
          .map(
            (p) => `
          <div class="card">
            <div class="shop-card-top">
              <div>
                <div class="shop-name">${escapeHtml(p.outlet_name)} ${p.is_sample ? `<span class="sample-tag">Sample</span>` : ""}</div>
                <div class="shop-sub">${escapeHtml(p.bdm_name)} (${escapeHtml(p.town)}) • ${escapeHtml(p.side === "bdm" ? "BDM promised" : "Owner promised")}</div>
              </div>
              <span class="overdue-pill">Due ${escapeHtml(p.due_date)}</span>
            </div>
            <p style="margin:8px 0 0;font-weight:550;">${escapeHtml(p.description)}</p>
          </div>
        `
          )
          .join("")
      : `<div class="card"><p style="margin:0;color:var(--text-muted);">No overdue promises.</p></div>`;

    const quietHtml = quiet_shops.length
      ? quiet_shops
          .slice(0, 7)
          .map(
            (s) => `
          <div class="card">
            <div class="shop-card-top">
              <div>
                <div class="shop-name">${escapeHtml(s.outlet_name)}</div>
                <div class="shop-sub">${escapeHtml(s.town)} • BDM: ${escapeHtml(s.bdm_name || "—")} • Last visit: ${escapeHtml(s.last_visit_date || "Never")}</div>
              </div>
              <span class="metric-chip drop">Drop ${s.drop}</span>
            </div>
            <p class="shop-reason" style="margin-top:8px;">${escapeHtml(s.reason)}</p>
          </div>
        `
          )
          .join("")
      : `<div class="card"><p style="margin:0;color:var(--text-muted);">No big-drop unvisited shops.</p></div>`;

    return `
      <div class="mgr-kpi-row">
        <div class="kpi-card">
          <div class="kpi-num" style="color:${unconfirmed_visits.length > 0 ? "var(--drop-red)" : "var(--text)"};">${unconfirmed_visits.length}</div>
          <div class="small-label">Unconfirmed visits</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-num" style="color:${overdue_promises.length > 0 ? "var(--drop-red)" : "var(--text)"};">${overdue_promises.length}</div>
          <div class="small-label">Overdue promises</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-num">${quiet_shops.length}</div>
          <div class="small-label">Big-drop quiet shops</div>
        </div>
      </div>

      <div class="section-heading-row" style="margin-top:0;">
        <h2>1. Unconfirmed visits (${unconfirmed_visits.length})</h2>
      </div>
      ${unconfHtml}

      <div class="section-heading-row">
        <h2>2. Overdue promises (${overdue_promises.length})</h2>
      </div>
      ${overdueHtml}

      <div class="section-heading-row">
        <h2>3. Big-drop shops not visited (${quiet_shops.length})</h2>
      </div>
      ${quietHtml}
    ${reasonsHtml}
    `;
  }

  function renderMgrVisits() {
    const f = state.mgrVisitsFilter;
    const filterBar = `
      <div class="visit-toolbar">
        <div class="chip-group">
        <button class="choice-chip ${f === "all" ? "selected" : ""}" data-mgr-vfilter="all">All recent</button>
        <button class="choice-chip ${f === "unconfirmed" ? "selected" : ""}" data-mgr-vfilter="unconfirmed">Unconfirmed</button>
        <button class="choice-chip ${f === "confirmed" ? "selected" : ""}" data-mgr-vfilter="confirmed">Confirmed</button>
        </div>
        <input type="search" id="visit-search" class="text-input" placeholder="Search shop, BDM or town" aria-label="Search visits" value="${escapeHtml(state.mgrVisitsQuery)}" />
      </div>
    `;
    if (!state.mgrVisits) {
      return filterBar + `<div class="card"><p style="margin:0;color:var(--text-muted);">Loading visits...</p></div>`;
    }
    if (state.mgrVisits.length === 0) {
      return filterBar + `<div id="visit-list"><div class="card"><p style="margin:0;color:var(--text-muted);">No visits match.</p></div></div>`;
    }
    return filterBar + `<div id="visit-list">${state.mgrVisits.map(renderVisitRowCard).join("")}</div>`;
  }

  function renderMgrQuiet() {
    if (!state.mgrQuiet) {
      return `<div class="card"><p style="margin:0;color:var(--text-muted);">Loading quiet shops...</p></div>`;
    }
    if (state.mgrQuiet.length === 0) {
      return `<div class="card"><p style="margin:0;color:var(--text-muted);">No quiet big-drop shops found.</p></div>`;
    }
    const containerClass = state.viewMode === "list" ? "cards-list" : "cards-grid";
    const cards = state.mgrQuiet
      .map((s) => {
        if (state.viewMode === "list") {
          return `
            <div class="shop-compact-card">
              <div>
                <div class="shop-name">${escapeHtml(s.outlet_name)}</div>
                <div class="shop-sub">${escapeHtml(s.town)} • BDM: ${escapeHtml(s.bdm_name || "—")} • Last visit: ${escapeHtml(s.last_visit_date || "Never")}</div>
                <p class="shop-reason">${escapeHtml(s.reason)}</p>
              </div>
              <div>
                ${renderSmoothLineChart(s.months, s.usual, { compact: true })}
              </div>
              <div class="card-nums-row">
                <div>
                  <div class="big-num">${s.usual}</div>
                  <div class="small-label">Usual</div>
                </div>
                <div>
                  <div class="big-num">${s.july_units}</div>
                  <div class="small-label">July</div>
                </div>
                <div>
                  <div class="big-num" style="color:var(--drop-red);">-${s.drop}</div>
                  <div class="small-label">Drop</div>
                </div>
              </div>
            </div>
          `;
        }
        return `
          <div class="shop-compact-card">
            <div>
              <div class="shop-card-top">
                <div style="min-width:0;">
                  <div class="shop-name">${escapeHtml(s.outlet_name)}</div>
                  <div class="shop-sub">${escapeHtml(s.town)} • ${escapeHtml(s.bdm_name || "—")}</div>
                </div>
                <span class="drop-pill">-${s.drop}</span>
              </div>
              <p class="shop-reason">Last visit: ${escapeHtml(s.last_visit_date || "Never")}</p>
            </div>
            <div>
              ${renderSmoothLineChart(s.months, s.usual, { compact: true })}
              <div class="card-nums-row" style="margin-top:8px;">
                <div>
                  <div class="big-num">${s.usual}</div>
                  <div class="small-label">Usual</div>
                </div>
                <div>
                  <div class="big-num">${s.july_units}</div>
                  <div class="small-label">July</div>
                </div>
              </div>
            </div>
          </div>
        `;
      })
      .join("");
    return `<div class="${containerClass}">${cards}</div>`;
  }

  function renderMgrBdms() {
    if (!state.mgrBdms) {
      return `<div class="card"><p style="margin:0;color:var(--text-muted);">Loading BDM summary...</p></div>`;
    }
    const containerClass = state.viewMode === "list" ? "cards-list" : "cards-grid";
    const cards = state.mgrBdms
      .map(
        (b) => `
      <div class="card" style="padding:16px;">
        <div class="shop-card-top">
          <div>
            <div class="shop-name">${escapeHtml(b.name)}</div>
            <div class="shop-sub">${escapeHtml(b.territory)} • ${b.outlet_count} shops</div>
          </div>
          ${b.unconfirmed_count > 0 ? `<span class="status-pill-warn">${b.unconfirmed_count} unconfirmed</span>` : `<span class="status-pill-ok">None pending</span>`}
        </div>
        <div class="metrics-row" style="margin-top:12px;">
          <span class="metric-chip">Jul visits: ${b.visits_july}</span>
          <span class="metric-chip">Open promises: ${b.open_promises}</span>
          ${b.overdue_promises > 0 ? `<span class="overdue-pill">${b.overdue_promises} overdue</span>` : ""}
        </div>
      </div>
    `
      )
      .join("");
    return `<div class="${containerClass}">${cards}</div>`;
  }

  function renderMainContent() {
    if (state.session.role === "bdm" && state.selectedOutlet) {
      if (state.mode === "visit") return renderVisitScreen();
      if (state.mode === "handshake") return renderHandshakeScreen();
      return renderShopDetail();
    }

    const pages = getPagesForRole();
    const current = pages.find((p) => p.id === state.page);
    let bodyHtml = "";

    if (state.session.role === "bdm") {
      if (state.page === "home") bodyHtml = renderBdmHome();
      else if (state.page === "shops") bodyHtml = renderShopOwners();
      else bodyHtml = renderPromisesPage();
    } else {
      if (state.page === "home") bodyHtml = renderMgrHome();
      else if (state.page === "visits") bodyHtml = renderMgrVisits();
      else if (state.page === "quiet") bodyHtml = renderMgrQuiet();
      else bodyHtml = renderMgrBdms();
    }

    const showToggle =
      (state.session.role === "bdm" && (state.page === "home" || state.page === "shops")) ||
      (state.session.role === "manager" && (state.page === "quiet" || state.page === "bdms"));
    return `
      <div class="${showToggle ? "page-header-row" : ""}">
        <header class="page-header">
          <div class="page-kicker">${escapeHtml(current.label)} • 31 Jul 2026</div>
          ${current.id === "home" && state.session.territory !== "Tamil Nadu" ? `<p class="greeting">Vanakkam, ${escapeHtml(state.session.name.split(" ")[0])}</p>` : ""}
          <h1 class="page-title">${escapeHtml(current.question)}</h1>
          <p class="page-subtitle">${escapeHtml(current.subtitle)}</p>
        </header>
        ${showToggle ? renderViewToggle() : ""}
      </div>
      ${bodyHtml}
    `;
  }

  function wireContentEvents() {
    const content = document.getElementById("content-wrap");
    if (!content) return;

    content.querySelectorAll("[data-open-shop]").forEach((btn) => {
      btn.addEventListener("click", () => {
        openShop(btn.getAttribute("data-open-shop"), state.page);
      });
    });

    content.querySelectorAll("[data-start-visit]").forEach((btn) => {
      btn.addEventListener("click", () => {
        startVisit(btn.getAttribute("data-start-visit"));
      });
    });

    content.querySelectorAll("[data-view-mode]").forEach((btn) => {
      btn.addEventListener("click", () => {
        setViewMode(btn.getAttribute("data-view-mode"));
      });
    });

    const searchInput = document.getElementById("shop-search-input");
    if (searchInput) {
      searchInput.addEventListener("input", (e) => {
        state.shopSearch = e.target.value;
        const pos = e.target.selectionStart;
        renderBodyOnly();
        const nextInput = document.getElementById("shop-search-input");
        if (nextInput) {
          nextInput.focus();
          nextInput.setSelectionRange(pos, pos);
        }
      });
    }

    const backBtn = document.getElementById("back-to-list");
    if (backBtn) {
      backBtn.addEventListener("click", () => {
        state.selectedOutlet = null;
        state.shopDetail = null;
        state.mode = "view";
        state.page = state.shopBackPage || "home";
        render();
      });
    }

    const startVisitBtn = document.getElementById("start-visit-btn");
    if (startVisitBtn) {
      startVisitBtn.addEventListener("click", () => {
        startVisit(state.selectedOutlet);
      });
    }

    const backToShopBtn = document.getElementById("back-to-shop");
    if (backToShopBtn) {
      backToShopBtn.addEventListener("click", () => {
        state.mode = "view";
        render();
        loadShopDetail(state.selectedOutlet);
      });
    }

    content.querySelectorAll("[data-switch-outlet]").forEach((btn) => {
      btn.addEventListener("click", () => {
        startVisit(btn.getAttribute("data-switch-outlet"));
      });
    });

    content.querySelectorAll("[data-prom-rev]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const [pid, st] = btn.getAttribute("data-prom-rev").split(":");
        state.visitForm.promise_updates[pid] = st;
        renderBodyOnly();
      });
    });

    content.querySelectorAll("[data-check-idx]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const idx = btn.getAttribute("data-check-idx");
        state.visitForm.checked_items[idx] = !state.visitForm.checked_items[idx];
        renderBodyOnly();
      });
    });

    content.querySelectorAll("[data-reason-chip]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const r = btn.getAttribute("data-reason-chip");
        state.visitForm.reason_for_drop = state.visitForm.reason_for_drop === r ? "" : r;
        renderBodyOnly();
      });
    });

    const gpsBtn = document.getElementById("capture-gps-btn");
    if (gpsBtn) {
      gpsBtn.addEventListener("click", () => {
        if (!navigator.geolocation) {
          state.visitForm.gps_status = "Geolocation not supported in this browser";
          renderBodyOnly();
          return;
        }
        state.visitForm.gps_status = "Getting GPS...";
        renderBodyOnly();
        navigator.geolocation.getCurrentPosition(
          async (pos) => {
            state.visitForm.latitude = pos.coords.latitude;
            state.visitForm.longitude = pos.coords.longitude;
            const ctx = await apiGet(
              `/api/outlets/${encodeURIComponent(state.selectedOutlet)}/visit-context?lat=${pos.coords.latitude}&lon=${pos.coords.longitude}`
            );
            state.visitCtx.nearby_conflict = ctx.nearby_conflict;
            state.visitForm.gps_status =
              ctx.selected_distance_m != null
                ? `GPS captured (${formatDistance(ctx.selected_distance_m)} from shop)`
                : "GPS captured";
            renderBodyOnly();
          },
          (err) => {
            state.visitForm.gps_status = err.code === 1 ? "Location permission denied. Not recorded." : "Could not get location. Not recorded.";
            renderBodyOnly();
          },
          { timeout: 6000 }
        );
      });
    }

    const bindInput = (id, key) => {
      const el = document.getElementById(id);
      if (el) el.addEventListener("input", (e) => { state.visitForm[key] = e.target.value; });
    };
    bindInput("v-owner", "owner_name");
    bindInput("v-checkin", "check_in");
    bindInput("v-duration", "duration_mins");
    bindInput("v-reason-note", "reason_note");
    bindInput("v-bdm-prom", "bdm_promise");
    bindInput("v-bdm-due", "bdm_due_date");
    bindInput("v-owner-prom", "owner_promise");
    bindInput("v-owner-due", "owner_due_date");
    bindInput("v-money", "money_collected");
    bindInput("v-order", "next_order_units");

    const submitVisitBtn = document.getElementById("submit-visit-btn");
    if (submitVisitBtn) {
      submitVisitBtn.addEventListener("click", async () => {
        const f = state.visitForm;
        const checklist = (state.visitCtx.checklist || []).map((label, idx) => ({
          label,
          done: !!f.checked_items[idx],
        }));
        const promise_updates = Object.entries(f.promise_updates).map(([id, status]) => ({
          id: Number(id),
          status,
        }));
        const reasonParts = [f.reason_for_drop, f.reason_note].filter((x) => (x || "").trim());
        const saveBtn = document.activeElement;
        if (saveBtn) saveBtn.disabled = true;
        const res = await apiPost("/api/visits", {
          outlet_code: state.selectedOutlet,
          bdm_code: state.session.bdm_code,
          owner_name: f.owner_name,
          check_in: f.check_in,
          duration_mins: Math.max(1, Math.round((Date.now() - f.started_at) / 60000)),
          latitude: f.latitude,
          longitude: f.longitude,
          checklist,
          promise_updates,
          reason_for_drop: reasonParts.join(" — "),
          bdm_promise: f.bdm_promise,
          bdm_due_date: f.bdm_due_date,
          owner_promise: f.owner_promise,
          owner_due_date: f.owner_due_date,
          money_collected: f.money_collected,
          next_order_units: f.next_order_units,
        });
        if (res.ok) {
          state.handshakeData = res.data;
          state.handshakeError = "";
          state.mode = "handshake";
          state.bdmPromises = null;
          render();
        } else {
          if (saveBtn) saveBtn.disabled = false;
          alert((res.data && res.data.error) || "Could not save the visit. Check the numbers and try again.");
        }
      });
    }

    const hsConfirmBtn = document.getElementById("hs-confirm-btn");
    if (hsConfirmBtn) {
      hsConfirmBtn.addEventListener("click", async () => {
        const code = (document.getElementById("hs-code-input")?.value || "").trim();
        const res = await apiPost(`/api/visits/${encodeURIComponent(state.handshakeData.visit_id)}/handshake`, {
          action: "confirm",
          code,
        });
        if (!res.ok) {
          state.handshakeError = res.data.error || "Invalid code";
          renderBodyOnly();
          return;
        }
        state.mode = "view";
        state.handshakeData = null;
        render();
        loadShopDetail(state.selectedOutlet);
      });
    }

    const markUnconfirmed = async (reason) => {
      await apiPost(`/api/visits/${encodeURIComponent(state.handshakeData.visit_id)}/handshake`, {
        action: "unconfirmed",
        reason,
      });
      state.mode = "view";
      state.handshakeData = null;
      render();
      loadShopDetail(state.selectedOutlet);
    };

    const hsBusyBtn = document.getElementById("hs-busy-btn");
    if (hsBusyBtn) hsBusyBtn.addEventListener("click", () => markUnconfirmed("Owner busy"));

    const hsClosedBtn = document.getElementById("hs-closed-btn");
    if (hsClosedBtn) hsClosedBtn.addEventListener("click", () => markUnconfirmed("Shop closed"));

    content.querySelectorAll("[data-promise-act]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const [pid, st] = btn.getAttribute("data-promise-act").split(":");
        await apiPost(`/api/promises/${pid}/status`, { status: st });
        loadBdmPromises();
      });
    });

    const visitSearch = content.querySelector("#visit-search");
    if (visitSearch) {
      let wait;
      visitSearch.addEventListener("input", () => {
        state.mgrVisitsQuery = visitSearch.value;
        clearTimeout(wait);
        wait = setTimeout(async () => {
          const q = state.mgrVisitsQuery;
          const data = await apiGet(`/api/manager/visits?status=${encodeURIComponent(state.mgrVisitsFilter)}&q=${encodeURIComponent(q)}`);
          if (q !== state.mgrVisitsQuery) return;
          state.mgrVisits = data.visits || [];
          const list = content.querySelector("#visit-list");
          if (list) list.innerHTML = state.mgrVisits.map(renderVisitRowCard).join("") || `<div class="card"><p style="margin:0;color:var(--text-muted);">No visits match.</p></div>`;
        }, 250);
      });
    }
    content.querySelectorAll("[data-mgr-vfilter]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.mgrVisitsFilter = btn.getAttribute("data-mgr-vfilter");
        state.mgrVisits = null;
        renderBodyOnly();
        loadMgrVisits();
      });
    });
  }

  function renderBodyOnly() {
    const content = document.getElementById("content-wrap");
    if (!content) return;
    content.innerHTML = renderMainContent();
    wireContentEvents();
  }

  function renderAppShell() {
    const app = document.getElementById("app");
    const pages = getPagesForRole();
    if (!pages.some((p) => p.id === state.page)) {
      state.page = pages[0].id;
    }
    const roleLabel =
      state.session.role === "manager"
        ? "Manager • Tamil Nadu"
        : `${state.session.name} • ${state.session.territory}`;

    const navHtml = pages
      .map(
        (p) => `
      <button class="nav-item ${p.id === state.page && !state.selectedOutlet ? "active" : ""}" data-page="${p.id}">
        <span class="nav-icon">${ICONS[p.icon]}</span>
        <span>${escapeHtml(p.label)}</span>
      </button>
    `
      )
      .join("");

    app.innerHTML = `
      <div class="app-shell">
        <header class="mobile-header">
          <div class="mobile-header-title">
            <strong>Counter</strong>
            <span>${escapeHtml(roleLabel)}</span>
          </div>
          <button class="mobile-switch-btn" id="mobile-switch">Switch user</button>
        </header>

        <aside class="sidebar" aria-label="Primary navigation">
          <div class="sidebar-top">
            <div class="sidebar-brand">
              <div class="sidebar-logo">Counter</div>
              <div class="sidebar-date">31 Jul 2026</div>
            </div>
            <nav class="nav-list">${navHtml}</nav>
          </div>
          <div class="sidebar-footer">
            <div class="user-card">
              <span class="avatar">${escapeHtml(state.session.name.slice(0, 1))}</span>
              <div class="user-card-name">${escapeHtml(state.session.name)}</div>
              <div class="user-card-meta">${escapeHtml(state.session.territory)}</div>
            </div>
            <button class="switch-btn" id="desktop-switch">Switch user</button>
          </div>
        </aside>

        <main class="main-area">
          <div class="content-wrap" id="content-wrap">
            ${renderMainContent()}
          </div>
        </main>
      </div>
    `;

    app.querySelectorAll("[data-page]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.selectedOutlet = null;
        state.shopDetail = null;
        state.mode = "view";
        state.page = btn.getAttribute("data-page");
        render();
        if (state.session.role === "bdm") {
          if (state.page === "home" && !state.homeShops) loadHomeShops();
          if (state.page === "shops" && !state.allShops) loadAllShops();
          if (state.page === "promises") loadBdmPromises();
        } else {
          if (state.page === "home") loadMgrHome();
          if (state.page === "visits") loadMgrVisits();
          if (state.page === "quiet") loadMgrQuiet();
          if (state.page === "bdms") loadMgrBdms();
        }
      });
    });

    const handleSwitch = () => {
      saveSession(null);
      render();
    };
    document.getElementById("desktop-switch").addEventListener("click", handleSwitch);
    document.getElementById("mobile-switch").addEventListener("click", handleSwitch);
    wireContentEvents();
  }

  function render() {
    syncHash();
    if (!state.session) {
      renderRolePicker();
    } else {
      renderAppShell();
      if (state.session.role === "bdm" && !state.selectedOutlet) {
        if (state.page === "home" && !state.homeShops) loadHomeShops();
        if (state.page === "shops" && !state.allShops) loadAllShops();
        if (state.page === "promises" && !state.bdmPromises) loadBdmPromises();
      } else if (state.session.role === "manager") {
        if (state.page === "home" && !state.mgrHome) loadMgrHome();
        if (state.page === "visits" && !state.mgrVisits) loadMgrVisits();
        if (state.page === "quiet" && !state.mgrQuiet) loadMgrQuiet();
        if (state.page === "bdms" && !state.mgrBdms) loadMgrBdms();
      }
    }
  }

  async function init() {
    try {
      const data = await apiGet("/api/bdms");
      state.bdms = data.bdms || [];
      render();
    } catch (err) {
      const app = document.getElementById("app");
      if (app) {
        app.innerHTML = `<main class="role-screen"><div class="role-container"><div class="card"><h2>Could not load Counter</h2><p style="color:var(--text-muted);">${escapeHtml(err.message)}. Make sure <code>python3 server.py</code> was restarted after the latest update and hard-refresh the browser.</p></div></div></main>`;
      }
    }
  }

  init();
})();

// Play entrance motion only when the page changes, not on every redraw.
(() => {
  let timer;
  const play = () => { document.body.classList.add("enter"); clearTimeout(timer); timer = setTimeout(() => document.body.classList.remove("enter"), 1800); };
  window.addEventListener("hashchange", play);
  play();
})();

function formatDistance(m) {
  return m > 500 ? `${(m / 1000).toFixed(1)} km` : `${Math.round(m)} m`;
}
