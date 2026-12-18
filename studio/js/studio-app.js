/**
 * Mitchell Lab Split-Screen Studio Application
 * Faithful split-screen layout modeled after Ibrahim Amro's redesign prototype,
 * wired to live Mitchell Lab Julia & Python Docker containers via MitchellKernelClient.
 */
(function () {
  "use strict";

  const DATA = window.__STUDIO_DATA__;
  if (!DATA) {
    console.error("[StudioApp] window.__STUDIO_DATA__ missing.");
    return;
  }

  const STORAGE_KEY = `mitchell-studio:${DATA.courseId || "ode"}`;
  const $ = (sel, el) => (el || document).querySelector(sel);
  const $$ = (sel, el) => Array.from((el || document).querySelectorAll(sel));

  const escHtml = (s) =>
    String(s == null ? "" : s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");

  const elFromHtml = (html) => {
    const t = document.createElement("template");
    t.innerHTML = String(html).trim();
    return t.content.firstChild;
  };

  const pause = (ms) => new Promise((r) => setTimeout(r, ms));
  const nextFrame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  const isMobile = () => window.innerWidth <= 900;
  const reducedMotion = () =>
    window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const ICONS = {
    play: '<svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor"><path d="M4.2 2.6a.7.7 0 0 0-1 .6v9.6a.7.7 0 0 0 1 .6l8.6-4.8a.7.7 0 0 0 0-1.2z"/></svg>',
    runAll: '<svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor"><path d="M2 3.2v9.6l6-4.8zm6 0v9.6l6-4.8z"/></svg>',
    stop: '<svg width="13" height="13" viewBox="0 0 16 16" fill="currentColor"><rect x="3" y="3" width="10" height="10" rx="1.5"/></svg>',
    restart: '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><path d="M13.5 8a5.5 5.5 0 1 1-1.6-3.9M13.5 2.5v2.6h-2.6"/></svg>',
    undo: '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M4 6H10a3.5 3.5 0 1 1 0 7H7"/><path d="M6.5 3.5 4 6l2.5 2.5"/></svg>',
    down: '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M8 2.5v7.5m0 0-3-3m3 3 3-3M3 13h10"/></svg>',
    plus: '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M8 3v10M3 8h10"/></svg>',
    folder: '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3"><path d="M2 4c0-.6.4-1 1-1h3.4l1.2 1.5H13c.6 0 1 .4 1 1V12c0 .6-.4 1-1 1H3c-.6 0-1-.4-1-1z"/></svg>',
    refresh: '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"><path d="M13.5 8a5.5 5.5 0 1 1-1.6-3.9M13.5 2.5v2.6h-2.6"/></svg>',
    x: '<svg width="11" height="11" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><path d="M3 3l6 6M9 3 3 9"/></svg>',
    chev: '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="m6 4 4 4-4 4"/></svg>',
    chevDown: '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="m4 6 4 4 4-4"/></svg>',
    expand: '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M9.5 2.5h4v4M6.5 13.5h-4v-4M13.5 2.5 9 7M2.5 13.5 7 9"/></svg>',
    compare: '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"><path d="M2 12C4 8 6 4 14 4" stroke-dasharray="2.5 2.5"/><path d="M2 12C4 5 7 6 14 6"/></svg>',
    help: '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round"><circle cx="8" cy="8" r="6"/><path d="M6.4 6.2a1.7 1.7 0 1 1 2.4 1.5c-.6.3-.8.6-.8 1.2"/><circle cx="8" cy="11.4" r=".7" fill="currentColor" stroke="none"/></svg>',
    ext: '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M6.5 3.5H3.5v9h9v-3M9.5 2.5h4v4M7.5 8.5l6-6"/></svg>',
    book: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/></svg>',
    fNb: '<svg width="15" height="15" viewBox="0 0 16 16"><rect x="2" y="1.5" width="12" height="13" rx="1.5" fill="#fff3e0" stroke="#e65100" stroke-width="1.1"/><path d="M5 6h6M5 9h6M5 12h4" stroke="#e65100" stroke-width="1.1" stroke-linecap="round"/></svg>',
    fCsv: '<svg width="15" height="15" viewBox="0 0 16 16"><rect x="2" y="1.5" width="12" height="13" rx="1.5" fill="#e8f5e9" stroke="#2e7d32" stroke-width="1.1"/><path d="M2 5.5h12M6 5.5v9M10.5 5.5v9" stroke="#2e7d32" stroke-width="1"/></svg>',
    fPy: '<svg width="15" height="15" viewBox="0 0 16 16"><rect x="2" y="1.5" width="12" height="13" rx="1.5" fill="#fff8e1" stroke="#c77800" stroke-width="1.1"/><text x="8" y="11" text-anchor="middle" font-size="6.5" font-family="monospace" font-weight="700" fill="#9a5b00">py</text></svg>',
    fJl: '<svg width="15" height="15" viewBox="0 0 16 16"><rect x="2" y="1.5" width="12" height="13" rx="1.5" fill="#f3e5f5" stroke="#6a1b9a" stroke-width="1.1"/><circle cx="8" cy="6.2" r="1.4" fill="#389826"/><circle cx="6.2" cy="9.5" r="1.4" fill="#cb3c33"/><circle cx="9.8" cy="9.5" r="1.4" fill="#9558b2"/></svg>',
    fDir: '<svg width="15" height="15" viewBox="0 0 16 16"><path d="M2 4c0-.6.4-1 1-1h3.5l1.2 1.4H13c.6 0 1 .4 1 1v6.6c0 .6-.4 1-1 1H3c-.6 0-1-.4-1-1z" fill="#e2e8f0" stroke="#475569" stroke-width="1.1"/></svg>',
    fTxt: '<svg width="15" height="15" viewBox="0 0 16 16"><rect x="2" y="1.5" width="12" height="13" rx="1.5" fill="#f5f5f5" stroke="#757575" stroke-width="1.1"/><path d="M5 6h6M5 9h6M5 12h4" stroke="#757575" stroke-width="1"/></svg>',
  };

  function fileIcon(path, type) {
    if (type === "directory") return ICONS.fDir;
    const ext = String(path || "").split(".").pop().toLowerCase();
    if (ext === "ipynb") return ICONS.fNb;
    if (ext === "csv") return ICONS.fCsv;
    if (ext === "py") return ICONS.fPy;
    if (ext === "jl") return ICONS.fJl;
    return ICONS.fTxt;
  }

  const brandLogo =
    '<svg width="26" height="18" viewBox="0 0 32 22" aria-hidden="true">' +
    '<line x1="6" y1="11" x2="26" y2="11" stroke="#17213a" stroke-width="2" stroke-linecap="round"/>' +
    '<circle cx="6" cy="11" r="4.2" fill="#257de0"/>' +
    '<circle cx="16" cy="11" r="4.2" fill="#f47230"/>' +
    '<circle cx="26" cy="11" r="4.2" fill="#ffd43b" stroke="#efb400" stroke-width="1.2"/></svg>';

  const labLogoSvg =
    '<svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">' +
    '<circle cx="12" cy="12" r="9" fill="none" stroke="#9e9e9e" stroke-width="1.5"/>' +
    '<path d="M5 13a7 7 0 0 0 14 0M5 11a7 7 0 0 1 14 0" fill="none" stroke="#f57c00" stroke-width="2" stroke-linecap="round"/>' +
    '<circle cx="18" cy="6" r="1.5" fill="#757575"/><circle cx="7" cy="18" r="1.5" fill="#757575"/></svg>';

  // Local state persistence
  const store = loadStore();
  function loadStore() {
    const def = { cells: {}, step: {}, visited: {}, splitX: 43, splitY: 71, labFiles: true };
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) return Object.assign(def, JSON.parse(raw));
    } catch (_e) {
      // ignore
    }
    return def;
  }
  function saveStore() {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
    } catch (_e) {
      // ignore
    }
  }

  function toast(msg, ms = 3200) {
    $$(".toast").forEach((n) => n.remove());
    const n = elFromHtml(`<div class="toast" role="status">${escHtml(msg)}</div>`);
    document.body.appendChild(n);
    setTimeout(() => {
      n.style.transition = "opacity .3s ease";
      n.style.opacity = "0";
      setTimeout(() => n.remove(), 320);
    }, ms);
  }

  function openModal(title, bodyHtml, { narrow = false, bodyClass = "" } = {}) {
    $$(".modal-back").forEach((m) => m.remove());
    const back = elFromHtml(
      `<div class="modal-back" role="dialog" aria-modal="true" aria-label="${escHtml(title)}">` +
        `<div class="modal ${narrow ? "narrow" : ""}">` +
        `<div class="modal-head"><h2>${escHtml(title)}</h2>` +
        `<button class="icon-btn" data-close aria-label="Close">${ICONS.x}</button></div>` +
        `<div class="modal-body ${escHtml(bodyClass)}">${bodyHtml}</div>` +
        `</div></div>`
    );
    document.body.appendChild(back);
    const close = () => {
      document.removeEventListener("keydown", onEsc);
      back.remove();
    };
    const onEsc = (e) => {
      if (e.key === "Escape") close();
    };
    document.addEventListener("keydown", onEsc);
    back.addEventListener("click", (e) => {
      if (e.target === back || e.target.closest("[data-close]")) close();
    });
    const focusEl = back.querySelector("[data-focus]") || back.querySelector("[data-close]");
    if (focusEl) focusEl.focus();
    return { el: back, close };
  }

  function showHowItWorksModal() {
    openModal(
      "How this workspace works",
      `<div class="intro-grid">
        <div class="intro-map" aria-hidden="true">
          <div class="im-lesson"><span>Lesson</span><i class="im-line"></i><i class="im-line s"></i><i class="im-next">Next</i></div>
          <div class="im-graph"><span>Results</span><svg viewBox="0 0 120 42"><path d="M4 10 C32 34, 65 36, 116 36" fill="none" stroke="#257de0" stroke-width="2"/><path d="M4 38 C28 18, 55 24, 116 26" fill="none" stroke="#f47230" stroke-width="2"/></svg></div>
          <div class="im-nb"><span>Live notebook</span><i class="im-code"></i><i class="im-hl"></i><i class="im-code s"></i><i class="im-code"></i></div>
        </div>
        <ol class="intro-list">
          <li><b>Read on the left.</b> Step through the slides and the golden highlighter jumps straight to the matching cell or line on the right.</li>
          <li><b>Run live on Mitchell Lab servers.</b> Click <b>Run</b> (or press <kbd>Shift</kbd> + <kbd>Enter</kbd>) to execute Julia or Python code inside your isolated compute container (with automatic 3-server failover).</li>
          <li><b>Inspect results below.</b> Plots render directly into the bottom-left Results dock where you can compare previous runs or expand full-screen.</li>
        </ol>
      </div>
      <div class="intro-actions"><button class="cta" data-close data-focus>Got it</button></div>`,
      { narrow: true }
    );
  }

  function showAboutModal() {
    const part = cur && DATA.parts[cur.id];
    openModal(
      "About this interactive studio",
      `<p style="font-family:var(--serif);font-size:16px;margin-top:0">
        This split-screen studio brings together lessons, live compute notebooks, and instant visual results across all ${DATA.tutorials.length} ${escHtml(DATA.courseTitle)} modules.
      </p>
      <h3 style="font-family:var(--serif);margin:16px 0 6px">Credits</h3>
      <p style="margin-top:0;line-height:1.65">
        <strong>Tutorial content, biological models, and compute infrastructure:</strong>
        <a href="${escHtml(DATA.classicRoot || "../")}" target="_blank" rel="noopener">Mitchell Lab</a>, Brighton and Sussex Medical School
        (<a href="https://github.com/SiFTW/interactivetutorials" target="_blank" rel="noopener">GitHub</a>).<br/>
        <strong>Split-screen tutorial design &amp; interaction model:</strong> Ibrahim Amro.
      </p>
      ${
        part && part.original
          ? `<p style="font-size:13.5px;color:var(--ink-2)">Viewing: <b>${escHtml(part.title)}</b> · <a href="${escHtml(part.original)}">Open corresponding chapter in Classic Book →</a></p>`
          : ""
      }`,
      { narrow: true }
    );
  }

  // Persistent real kernel client across route transitions
  const client = window.MitchellKernelClient.createClient();
  const highlighter = window.StudioHighlighter.createHighlighter();

  let routeMode = null; // "home" | "tutorial"
  let cur = null; // active part state
  let dom = null; // workspace DOM handles
  let resultsDock = null;
  let openTabs = [{ kind: "nb" }];
  let activeTabIdx = 0;
  let filePanels = {}; // path -> { panel, scrollEl, mode, cm, content, type }
  let openingFiles = new Map(); // path -> in-flight open promise
  let openPartGen = 0;
  let currentFileDir = "";
  let demoTimer = null;

  function courseSwitchHtml() {
    const isSsc = DATA.courseId === "ssc";
    const otherUrl = isSsc ? "../../tutorials/studio/" : "../../ssc/studio/";
    const classicUrl = cur && DATA.parts[cur.id] ? DATA.parts[cur.id].original : "../index.html";
    return (
      `<div class="course-pills">` +
      `<a href="${isSsc ? otherUrl : "#/"}" aria-current="${!isSsc ? "true" : "false"}">ODE Tutorials</a>` +
      `<a href="${isSsc ? "#/" : otherUrl}" aria-current="${isSsc ? "true" : "false"}">BSMS SSC</a>` +
      `<a href="${escHtml(classicUrl)}" title="Open this chapter in the classic Jupyter Book">Classic Book ${ICONS.ext}</a>` +
      `</div>`
    );
  }

  // ------------------------------------------------------------------ HOME
  function startHomeDemo() {
    clearInterval(demoTimer);
    const hl = $("#dhl");
    const code = $("#dcode");
    const h = $("#dh");
    const k = $("#dk");
    const res = $("#dres");
    const nextBtn = $("#dnext");
    if (!hl || !code) return;

    const demoSteps = [
      {
        cell: 0,
        tag: "Step 3",
        k: "Step 3 of 11",
        h: "Define the model files and simulation time",
        line: 3,
        note: "configure reaction CSVs & time window",
        graph: 0,
      },
      {
        cell: 1,
        tag: "Step 6",
        k: "Step 6 of 11",
        h: "Build & solve the Julia ODE system",
        line: 1,
        note: "solve(ODEProblem(...)) integrates dA, dB, dC",
        graph: 1,
      },
      {
        cell: 2,
        tag: "Step 8",
        k: "Step 8 of 11",
        h: "Inspect live dynamics & edit parameters",
        line: 1,
        note: "change a parameter and re-run cleanly",
        graph: 2,
      },
    ];

    const graphs = [
      '<path d="M8 22 C40 44, 95 45, 224 45" fill="none" stroke="#257de0" stroke-width="2" opacity="0.45"/>',
      '<path d="M8 14 C38 42, 92 43, 224 43" fill="none" stroke="#257de0" stroke-width="2.2"/><path d="M8 54 C30 26, 70 30, 224 32" fill="none" stroke="#f47230" stroke-width="2.2"/><path d="M8 58 C45 36, 95 36, 224 38" fill="none" stroke="#00b894" stroke-width="2.2"/>',
      '<path d="M8 14 C38 42, 92 43, 224 43" fill="none" stroke="#257de0" stroke-width="2.2"/><path d="M8 54 C30 26, 70 30, 224 32" fill="none" stroke="#f47230" stroke-width="2.2"/><path d="M8 58 C45 36, 95 36, 224 38" fill="none" stroke="#00b894" stroke-width="2.2"/>',
    ];

    let idx = 0;
    const cells = $$(".demo-code .c");

    function applyStep(i) {
      const s = demoSteps[i % demoSteps.length];
      h.style.opacity = "0";
      setTimeout(() => {
        k.textContent = s.k;
        h.textContent = s.h;
        h.style.opacity = "1";
      }, 140);
      if (res) res.innerHTML = graphs[s.graph];

      cells.forEach((c, ci) => {
        c.classList.toggle("open", ci === s.cell);
        const ty = c.querySelector(".ty");
        if (ty) ty.textContent = ci === s.cell ? s.note : "";
      });

      const targetCell = cells[s.cell];
      if (targetCell) {
        const cr = code.getBoundingClientRect();
        const tr = targetCell.getBoundingClientRect();
        hl.dataset.tag = s.tag;
        hl.style.top = `${Math.max(12, tr.top - cr.top - 4)}px`;
        hl.style.height = `${Math.max(24, tr.height + 8)}px`;
      }
      if (nextBtn) {
        nextBtn.classList.remove("press");
        nextBtn.offsetWidth;
        nextBtn.classList.add("press");
      }
    }

    setTimeout(() => applyStep(0), 60);
    demoTimer = setInterval(() => {
      idx = (idx + 1) % demoSteps.length;
      applyStep(idx);
    }, 3400);
  }

  function renderHome() {
    routeMode = "home";
    document.body.classList.remove("in-tutorial");
    cur = null;
    highlighter.reset();

    const firstTut = DATA.tutorials[0];
    const firstPartId = firstTut && firstTut.parts[0];
    const lastPartId = store.lastPart && DATA.parts[store.lastPart] ? store.lastPart : firstPartId;
    const lastStep = store.step[lastPartId] || 0;
    const startTarget = lastPartId ? `#/${lastPartId}/${lastStep + 1}` : "#/";

    document.title = `${DATA.courseTitle} — Split-Screen Studio`;

    const app = $("#app");
    app.className = "";
    app.innerHTML = `
      <div class="home">
        <header class="home-top">
          <a class="brand" href="#/">${brandLogo}<b>${escHtml(DATA.courseTitle)}</b></a>
          <span class="proto-tag">Split-Screen Studio</span>
          <div class="grow"></div>
          ${courseSwitchHtml()}
        </header>
        <main class="home-main">
          <div class="home-intro">
            <h1>One screen for the whole tutorial</h1>
            <p class="lede">
              Read each lesson step on the left, watch the golden highlighter point to the exact lines of code on the right, and run Julia or Python live on our Mitchell Lab compute servers.
            </p>
          </div>
          <div class="demo" aria-hidden="true">
            <div class="demo-left">
              <div class="demo-slide">
                <div class="k" id="dk">Step 3 of 11</div>
                <div class="h" id="dh">Define the model files and simulation time</div>
                <div class="ln"></div><div class="ln" style="width:82%"></div><div class="ln" style="width:66%"></div>
                <div class="demo-next" id="dnext">Next</div>
              </div>
              <div class="demo-res">
                <div class="demo-res-k">Results</div>
                <svg viewBox="0 0 232 64"><g id="dres"></g></svg>
              </div>
            </div>
            <div class="demo-right">
              <div class="bar"><span>${escHtml((DATA.parts[firstPartId] && DATA.parts[firstPartId].notebook) || "notebook.ipynb")}</span></div>
              <div class="demo-code" id="dcode">
                <div class="c" data-n="[1]:"><div class="dnote"><span><b>#</b> <i class="ty"></i></span></div><div class="src"><span class="f">reactionsFile</span> = <span class="s">"reactions.csv"</span>\n<span class="f">maxTimeTC</span> = <span class="n">60.0</span></div></div>
                <div class="c" data-n="[2]:"><div class="dnote"><span><b>#</b> <i class="ty"></i></span></div><div class="src"><span class="f">prob</span> = <span class="f">ODEProblem</span>(f, y0, (<span class="n">0.0</span>, maxTimeTC))\n<span class="f">sol</span> = <span class="f">solve</span>(prob, saveat=<span class="n">1.0</span>)</div></div>
                <div class="c" data-n="[3]:"><div class="dnote"><span><b>#</b> <i class="ty"></i></span></div><div class="src"><span class="f">plot</span>(sol, label = permutedims(syms), lw = <span class="n">2.5</span>)</div></div>
                <div class="demo-hl" id="dhl" data-tag="Step 3" style="top:24px;height:42px"></div>
              </div>
            </div>
          </div>
          <div class="start-row">
            <a href="${escHtml(startTarget)}" class="cta big" id="start-btn">Start ${store.lastPart ? "where you left off" : ""} →</a>
          </div>
          <p class="home-credit">
            Tutorial content, models &amp; compute servers by the <strong>Mitchell Lab</strong> (Brighton and Sussex Medical School) · Tutorial design by <strong>Ibrahim Amro</strong>.
          </p>
        </main>
        <section class="home-section" style="padding-top:10px">
          <h2>All Modules (${DATA.tutorials.length})</h2>
          ${DATA.tutorials
            .map(
              (t) => `<div class="tut-row">
              <div>
                <div class="num">${escHtml(t.label || "Tutorial " + t.id)}</div>
                <h3>${escHtml(t.title)}</h3>
                <p class="blurb">${escHtml(t.blurb || "")}</p>
              </div>
              <ul class="part-list">
                ${t.parts
                  .map((pid) => {
                    const p = DATA.parts[pid];
                    return `<li><a class="part-link" href="#/${pid}/1">
                      <span class="pn">${escHtml(t.id)}.${escHtml(p.part)}</span>
                      <span class="pt">${escHtml(p.title)}<span class="pd">${escHtml(p.summary || "")}</span></span>
                      <span class="steps">${p.steps.length} steps</span>
                    </a></li>`;
                  })
                  .join("")}
              </ul>
            </div>`
            )
            .join("")}
        </section>
        <footer class="home-foot">
          Tutorial content, models &amp; compute servers by the <strong>Mitchell Lab</strong>, Brighton and Sussex Medical School · Tutorial design by <strong>Ibrahim Amro</strong>.
        </footer>
      </div>
    `;
    startHomeDemo();
  }

  // ------------------------------------------------------------------ WORKSPACE
  function buildTutorialMenu(activePart) {
    const curTutId = activePart.tutorial;
    return DATA.tutorials
      .map((t) => {
        const isCurrentTut = t.id === curTutId;
        const rows = t.parts
          .map((pid) => {
            const p = DATA.parts[pid];
            const isCur = pid === activePart.id;
            const visited = Boolean(store.visited[pid]);
            const langTag = p.kernel === "python3" ? "Py" : "Jl";
            return `<a class="tm-row ${isCur ? "cur" : ""}" href="#/${pid}/1" data-part-nav="${pid}">
              <span class="no">${escHtml(t.id)}.${escHtml(p.part)}</span>
              <span class="nm">${escHtml(p.title)}</span>
              <span class="meta">${p.steps.length} steps · ${langTag}${visited && !isCur ? " ✓" : ""}</span>
            </a>`;
          })
          .join("");
        return `<div class="tm-sep">${escHtml(t.label || "Tutorial " + t.id)} — ${escHtml(t.title)}</div>${rows}`;
      })
      .join("");
  }

  function renderOutputsInto(outEl, outputs, cellIdx) {
    outEl.innerHTML = "";
    (outputs || []).forEach((item) => {
      if (item.type === "stream") {
        const cls = item.name === "stderr" ? "out-stderr" : "out-stream";
        const pre = document.createElement("pre");
        pre.className = cls;
        pre.textContent = item.text || "";
        outEl.appendChild(pre);
      } else if (item.type === "html") {
        const div = document.createElement("div");
        div.className = "out-html";
        div.innerHTML = item.html || "";
        outEl.appendChild(div);
      } else if (item.type === "text") {
        const pre = document.createElement("pre");
        pre.className = "out-result";
        pre.textContent = item.text || "";
        outEl.appendChild(pre);
      } else if (item.type === "plot") {
        if (resultsDock) {
          const chip = resultsDock.createChip(cellIdx, item, (idx) => {
            if (cur && cur.plots[idx]) {
              resultsDock.setResult(Object.assign({ cellIdx: idx }, cur.plots[idx]));
            }
          });
          outEl.appendChild(chip);
        }
      } else if (item.type === "error") {
        const errDiv = document.createElement("div");
        errDiv.className = "out-error";
        errDiv.innerHTML = `<span class="ename">${escHtml(item.ename || "Error")}</span>: ${escHtml(
          item.evalue || ""
        )}${item.traceback ? `\n<span class="tb">${escHtml(item.traceback)}</span>` : ""}`;
        outEl.appendChild(errDiv);
        const acts = document.createElement("div");
        acts.className = "out-actions";
        const rst = document.createElement("button");
        rst.type = "button";
        rst.textContent = "Reset cell";
        rst.addEventListener("click", () => resetCell(cellIdx));
        acts.appendChild(rst);
        outEl.appendChild(acts);
      }
    });
  }

  function updateKernelBadge() {
    if (!dom || !dom.kernelPill) return;
    const st = client.getState();
    const part = cur && DATA.parts[cur.id];
    const langLabel = part && part.kernel === "python3" ? "Python 3" : "Julia 1.10";
    const srvLabel = st.serverInfo ? st.serverInfo.serverName : "Servers ready";

    dom.kernelPill.className = `kernel-pill ${st.status}${st.kernelBusy ? " busy" : ""}`;
    const dotClass =
      st.status === "ready"
        ? st.kernelBusy
          ? "busy"
          : "ready"
        : st.status === "connecting"
        ? "connecting"
        : st.status === "error"
        ? "error"
        : "idle";

    const kdot = dom.kernelPill.querySelector(".kdot");
    if (kdot) kdot.className = `kdot ${dotClass}`;
    const kname = dom.kernelPill.querySelector(".kname");
    if (kname) kname.textContent = `${langLabel} | ${st.kernelBusy ? "Busy" : st.statusText}`;
    const srvBadge = dom.kernelPill.querySelector(".srv-badge");
    if (srvBadge) srvBadge.textContent = srvLabel;

    if (dom.connectBtn) {
      dom.connectBtn.hidden = st.status === "ready" || st.status === "connecting";
      dom.connectBtn.textContent = st.status === "error" ? "Retry" : "Connect";
    }
    if (dom.switchServerBtn) {
      const fb = st.fallbackTarget;
      dom.switchServerBtn.hidden = !(st.status === "error" && fb);
      if (fb) dom.switchServerBtn.textContent = `Switch to ${fb.serverName}`;
    }
    if (dom.nbKernelName) {
      dom.nbKernelName.textContent = `${langLabel} · ${srvLabel}`;
    }
    if (dom.stKernel) {
      dom.stKernel.textContent = `${langLabel} (${st.kernelBusy ? "Busy" : st.statusText})`;
    }
    if (dom.openLabBtn) {
      dom.openLabBtn.disabled = st.status === "connecting";
    }
  }

  client.onStateChange(() => {
    updateKernelBadge();
    if (dom && client.getState().status === "ready" && dom.fileList && !dom.fileList.dataset.loaded) {
      refreshFileBrowser();
    }
  });

  function persistCurCells() {
    if (!cur) return;
    store.cells[cur.id] = cur.cells.map((c) => c.cm.getValue());
    saveStore();
  }

  async function runCell(idx, { advance = false } = {}) {
    if (!cur) return;
    const cellObj = cur.cells[idx];
    if (!cellObj) return;
    const part = DATA.parts[cur.id];
    cellObj.code = cellObj.cm.getValue();
    persistCurCells();

    cellObj.el.classList.add("running");
    cellObj.promptEl.textContent = "[*]:";

    const res = await client.execute(cellObj.code, {
      kernelName: part.kernel || "julia",
      workdir: part.workdir || "",
      chapterId: part.id,
      onOutputsChanged(liveOutputs, execCount) {
        if (!cur || !cur.cells[idx]) return;
        const enriched = liveOutputs.map((o) =>
          o.type === "plot" && resultsDock ? resultsDock.enrichPlotMeta(o, cellObj.code) : o
        );
        cellObj.outputs = enriched;
        renderOutputsInto(cellObj.outEl, enriched, idx);
        const plots = enriched.filter((o) => o.type === "plot");
        if (plots.length && resultsDock) {
          const latest = plots[plots.length - 1];
          const prevPlot = cur.plots[idx] ? cur.plots[idx].plot : null;
          resultsDock.setResult({ cellIdx: idx, count: execCount, plot: latest, prev: prevPlot });
        }
        highlighter.refresh(false);
      },
    });

    if (!cur || !cur.cells[idx]) return;
    cellObj.el.classList.remove("running");
    cellObj.count = res.execCount;
    cellObj.promptEl.textContent = res.execCount != null ? `[${res.execCount}]:` : "[ ]:";

    const finalOutputs = (res.outputs || []).map((o) =>
      o.type === "plot" && resultsDock ? resultsDock.enrichPlotMeta(o, cellObj.code) : o
    );
    cellObj.outputs = finalOutputs;
    renderOutputsInto(cellObj.outEl, finalOutputs, idx);

    const plots = finalOutputs.filter((o) => o.type === "plot");
    if (plots.length && resultsDock) {
      const latest = plots[plots.length - 1];
      const prevPlot = cur.plots[idx] ? cur.plots[idx].plot : null;
      cur.plots[idx] = { plot: latest, prev: prevPlot, count: res.execCount };
      resultsDock.setResult({ cellIdx: idx, count: res.execCount, plot: latest, prev: prevPlot });
    }

    highlighter.refresh(false);

    // Refresh server file list in case CSV2Julia / scripts created new .jl or output files
    if (client.getState().status === "ready") {
      refreshFileBrowser();
    }

    if (advance && idx < cur.cells.length - 1) {
      setActiveCell(idx + 1, true);
      cur.cells[idx + 1].cm.focus();
    }
  }

  async function runAllCells() {
    if (!cur) return;
    for (let i = 0; i < cur.cells.length; i++) {
      await runCell(i, { advance: false });
    }
  }

  async function animateSetCode(cm, newCode) {
    const oldVal = cm.getValue();
    if (oldVal === newCode) return;
    if (reducedMotion()) {
      cm.setValue(newCode);
      return;
    }
    const oldLines = oldVal.split("\n");
    const newLines = newCode.split("\n");
    cm.setValue(newCode);
    const count = Math.min(cm.lineCount(), newLines.length);
    for (let i = 0; i < count; i++) {
      if (oldLines[i] !== newLines[i]) {
        cm.addLineClass(i, "background", "line-changed");
      }
    }
    setTimeout(() => {
      for (let i = 0; i < count; i++) {
        if (i < cm.lineCount()) cm.removeLineClass(i, "background", "line-changed");
      }
    }, 2400);
  }

  function applySolution(stepObj, sol, applyBtn) {
    if (!cur) return;
    const cellIdx = stepObj.target && stepObj.target.cell != null ? stepObj.target.cell : cur.activeCell;
    const cellObj = cur.cells[cellIdx];
    if (!cellObj) return;

    const currentText = cellObj.cm.getValue();
    if (applyBtn.dataset.applied === "1" && applyBtn.dataset.prevCode != null) {
      const prev = applyBtn.dataset.prevCode;
      delete applyBtn.dataset.applied;
      delete applyBtn.dataset.prevCode;
      applyBtn.classList.remove("undo");
      applyBtn.innerHTML = escHtml(sol.label || "Put solution in notebook");
      animateSetCode(cellObj.cm, prev).then(() => {
        persistCurCells();
        highlighter.refresh(false);
      });
      toast("Restored your previous cell code.");
      return;
    }

    let nextText = currentText;
    if (sol.replaceCode != null) {
      nextText = sol.replaceCode;
    } else if (Array.isArray(sol.patch)) {
      sol.patch.forEach((p) => {
        if (p.find && nextText.includes(p.find)) {
          nextText = nextText.replace(p.find, p.replace);
        }
      });
    }

    if (nextText === currentText) {
      toast("This cell already matches the solution.");
      return;
    }

    applyBtn.dataset.prevCode = currentText;
    applyBtn.dataset.applied = "1";
    applyBtn.classList.add("undo");
    applyBtn.innerHTML = `${ICONS.undo} Undo solution`;

    animateSetCode(cellObj.cm, nextText).then(() => {
      persistCurCells();
      setActiveCell(cellIdx, false);
      highlighter.refresh(false);
    });
    toast(`Updated Cell ${cellIdx + 1} — run it to see the result.`);
  }

  function resetCell(idx) {
    if (!cur || !cur.cells[idx]) return;
    const cellObj = cur.cells[idx];
    if (cellObj.cm.getValue() === cellObj.orig) {
      toast(`Cell ${idx + 1} already contains its starter code.`);
      return;
    }
    animateSetCode(cellObj.cm, cellObj.orig).then(() => {
      persistCurCells();
      highlighter.refresh(false);
    });
    toast(`Cell ${idx + 1} reset to starter code.`);
  }

  function resetPart() {
    if (!cur) return;
    store.cells[cur.id] = undefined;
    saveStore();
    cur.cells.forEach((c) => {
      c.cm.setValue(c.orig);
      c.outputs = [];
      c.count = null;
      c.promptEl.textContent = "[ ]:";
      c.outEl.innerHTML = "";
    });
    cur.plots = {};
    if (resultsDock) resultsDock.clear();
    if (client.getState().status === "ready") {
      const part = DATA.parts[cur.id];
      client.restart({ kernelName: part.kernel || "julia", workdir: part.workdir || "", chapterId: part.id });
    }
    highlighter.refresh(true);
    toast("Reset all cells in this chapter to starter code.");
  }

  function downloadIpynb() {
    if (!cur) return;
    const part = DATA.parts[cur.id];
    const isPy = part.kernel === "python3";
    const nb = {
      cells: cur.cells.map((c) => ({
        cell_type: "code",
        execution_count: c.count || null,
        metadata: {},
        outputs: [],
        source: c.cm
          .getValue()
          .split("\n")
          .map((l, i, arr) => (i < arr.length - 1 ? l + "\n" : l)),
      })),
      metadata: {
        kernelspec: isPy
          ? { display_name: "Python 3", language: "python", name: "python3" }
          : { display_name: "Julia", language: "julia", name: "julia" },
        language_info: { name: isPy ? "python" : "julia" },
      },
      nbformat: 4,
      nbformat_minor: 5,
    };
    const blob = new Blob([JSON.stringify(nb, null, 1)], { type: "application/x-ipynb+json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = (part.notebook || "notebook.ipynb").split("/").pop();
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  function setActiveCell(idx, scroll = true) {
    if (!cur || !cur.cells.length) return;
    const clamped = Math.max(0, Math.min(idx, cur.cells.length - 1));
    cur.activeCell = clamped;
    cur.cells.forEach((c, i) => {
      c.el.classList.toggle("active", i === clamped);
    });
    if (scroll && dom && dom.nbScroll) {
      const targetEl = cur.cells[clamped].el;
      const top = targetEl.offsetTop - 20;
      if (top < dom.nbScroll.scrollTop || targetEl.offsetTop + targetEl.offsetHeight > dom.nbScroll.scrollTop + dom.nbScroll.clientHeight) {
        dom.nbScroll.scrollTo({ top: Math.max(0, top), behavior: reducedMotion() ? "auto" : "smooth" });
      }
    }
  }

  // ------------------------------------------------------------------ FILE BROWSER
  async function refreshFileBrowser(dirPath) {
    if (!dom || !dom.fileList || !cur) return;
    const targetDir = dirPath != null ? dirPath : currentFileDir;
    currentFileDir = targetDir;
    if (dom.filesCrumb) {
      dom.filesCrumb.textContent = targetDir ? `/home/jovyan/work/${targetDir}` : "/home/jovyan/work";
    }
    const listEl = dom.fileList;
    const hlLayer = listEl.querySelector(".hl-layer");
    $$(".file-row", listEl).forEach((n) => n.remove());

    const st = client.getState();
    const part = DATA.parts[cur.id];
    const myPartGen = openPartGen;

    if (st.status !== "ready") {
      // Offline / not yet connected preview from known workspace starters
      const preview = [part.notebook ? part.notebook.split("/").pop() : "notebook.ipynb"].concat(
        part.starterFiles || ["reactions.csv", "parameters.csv", "ratelaws.csv", "csv2model-multiscale.py"]
      );
      preview.forEach((nm, idx) => {
        const row = elFromHtml(
          `<button class="file-row" data-path="${escHtml(nm)}" data-starter="1">` +
            `${fileIcon(nm, "file")}<span class="nm">${escHtml(nm)}</span>` +
            `<span class="mt">${idx === 0 ? "open" : "server file"}</span></button>`
        );
        row.addEventListener("dblclick", () => {
          if (idx === 0) activateTab(0);
          else {
            client
              .ensureContext({ kernelName: part.kernel, workdir: part.workdir, chapterId: part.id })
              .then(() => {
                if (myPartGen === openPartGen && cur && cur.id === part.id) {
                  openServerFile(targetDir ? `${targetDir}/${nm}` : nm);
                }
              });
          }
        });
        listEl.insertBefore(row, hlLayer);
      });
      return;
    }

    listEl.dataset.loaded = "1";
    const items = await client.listDir(targetDir);
    if (!items || myPartGen !== openPartGen || !cur || targetDir !== currentFileDir) return;

    if (targetDir) {
      const parentDir = targetDir.split("/").slice(0, -1).join("/");
      const upRow = elFromHtml(
        `<button class="file-row" data-dir="${escHtml(parentDir)}">${ICONS.fDir}<span class="nm">.. (parent)</span><span class="mt">folder</span></button>`
      );
      upRow.addEventListener("dblclick", () => refreshFileBrowser(parentDir));
      upRow.addEventListener("click", () => {
        $$(".file-row", listEl).forEach((r) => r.classList.remove("selected"));
        upRow.classList.add("selected");
      });
      listEl.insertBefore(upRow, hlLayer);
    }

    items.forEach((it) => {
      const isStarter = Array.isArray(part.starterFiles) && part.starterFiles.includes(it.name);
      const isNb = part.notebook && (it.path === part.notebook || it.name === part.notebook.split("/").pop());
      const row = elFromHtml(
        `<button class="file-row" data-path="${escHtml(it.path)}" data-starter="${isStarter ? "1" : "0"}">` +
          `${fileIcon(it.path, it.type)}<span class="nm">${escHtml(it.name)}</span>` +
          `<span class="mt">${isNb ? "open" : it.type === "directory" ? "folder" : "file"}</span></button>`
      );
      row.addEventListener("click", () => {
        $$(".file-row", listEl).forEach((r) => r.classList.remove("selected"));
        row.classList.add("selected");
      });
      row.addEventListener("dblclick", () => {
        if (it.type === "directory") refreshFileBrowser(it.path);
        else if (isNb) activateTab(0);
        else openServerFile(it.path);
      });
      listEl.insertBefore(row, hlLayer);
    });
  }

  function renderTabs() {
    if (!dom || !dom.tabs || !cur) return;
    const part = DATA.parts[cur.id];
    const nbName = (part.notebook || "notebook.ipynb").split("/").pop();
    dom.tabs.innerHTML = "";
    openTabs.forEach((t, idx) => {
      const name = t.kind === "nb" ? nbName : t.path.split("/").pop();
      const tab = elFromHtml(
        `<div class="lab-tab ${idx === activeTabIdx ? "active" : ""}" role="tab" aria-selected="${
          idx === activeTabIdx
        }" tabindex="0">${fileIcon(name, "file")}<span class="nm">${escHtml(name)}</span>${
          t.kind === "nb" ? "" : `<button class="x" aria-label="Close">${ICONS.x}</button>`
        }</div>`
      );
      tab.addEventListener("click", (e) => {
        if (e.target.closest(".x")) closeTab(idx);
        else activateTab(idx);
      });
      dom.tabs.appendChild(tab);
    });
  }

  function activateTab(idx) {
    activeTabIdx = Math.max(0, Math.min(idx, openTabs.length - 1));
    renderTabs();
    const active = openTabs[activeTabIdx];
    if (dom && dom.panels) {
      $$(".panel", dom.panels).forEach((p) => p.classList.remove("active"));
    }
    if (dom && dom.nbPanel && active.kind === "nb") {
      dom.nbPanel.classList.add("active");
    } else if (active.kind === "file" && filePanels[active.path] && filePanels[active.path].panel) {
      filePanels[active.path].panel.classList.add("active");
    }
    if (dom && dom.stFile && cur) {
      const part = DATA.parts[cur.id];
      dom.stFile.textContent =
        active.kind === "nb" ? (part.notebook || "notebook.ipynb").split("/").pop() : active.path;
    }
    if (active.kind === "nb" && cur) {
      cur.cells.forEach((c) => c.cm && c.cm.refresh());
    } else if (active.kind === "file" && filePanels[active.path] && filePanels[active.path].cm) {
      filePanels[active.path].cm.refresh();
    }
    requestAnimationFrame(() => highlighter.refresh(true));
  }

  function closeTab(idx) {
    if (idx <= 0) return;
    const t = openTabs[idx];
    const info = filePanels[t.path];
    if (info) {
      info.panel.remove();
      delete filePanels[t.path];
    }
    openTabs.splice(idx, 1);
    if (activeTabIdx >= idx) activeTabIdx = Math.max(0, activeTabIdx - 1);
    activateTab(activeTabIdx);
  }

  function parseCsv(txt) {
    return String(txt || "")
      .split(/\r?\n/)
      .filter((line) => line.length > 0)
      .map((line) => line.split(","));
  }

  async function openServerFile(rawPath) {
    const path = String(rawPath || "").replace(/^\/+|\/+$/g, "");
    if (!path) return null;
    const existingIdx = openTabs.findIndex((t) => t.kind === "file" && t.path === path);
    if (existingIdx >= 0 && filePanels[path]) {
      activateTab(existingIdx);
      return filePanels[path];
    }
    if (openingFiles.has(path)) {
      return openingFiles.get(path);
    }

    const myPartGen = openPartGen;
    const runner = (async () => {
      try {
        const fileData = await client.readFile(path);
        if (myPartGen !== openPartGen || !dom || !dom.panels) return null;

        const dupeIdx = openTabs.findIndex((t) => t.kind === "file" && t.path === path);
        if (dupeIdx >= 0 && filePanels[path]) {
          activateTab(dupeIdx);
          return filePanels[path];
        }

        const ext = path.split(".").pop().toLowerCase();
        const mode = ext === "csv" ? "table" : ext === "png" || ext === "svg" ? "image" : "text";
        const panel = elFromHtml(
          `<div class="panel file-panel" data-panel="${escHtml(path)}">` +
            `<div class="file-bar">${fileIcon(path, "file")}<span>${escHtml(path)}</span>` +
            `${mode === "image" ? "" : `<button type="button" class="file-save-btn">Save to server</button>`}` +
            `${
              ext === "csv"
                ? `<div class="seg" role="group"><button data-m="table" aria-pressed="true">Table</button><button data-m="text" aria-pressed="false">Text</button></div>`
                : ""
            }</div>` +
            `<div class="file-scroll"><div class="file-pad"></div><div class="hl-layer"></div></div>` +
            `</div>`
        );
        dom.panels.insertBefore(panel, dom.panels.querySelector(".offscreen-pill"));
        const info = {
          panel,
          scrollEl: $(".file-scroll", panel),
          padEl: $(".file-pad", panel),
          mode,
          cm: null,
          content: fileData.content || "",
          format: fileData.format || "text",
        };
        filePanels[path] = info;
        openTabs.push({ kind: "file", path });
        const idx = openTabs.length - 1;

        const renderFileBody = () => {
          if (info.mode === "table") {
            info.cm = null;
            const rows = parseCsv(info.content);
            const cols = Math.max(1, ...rows.map((r) => r.length));
            let html = '<table class="csv-grid"><thead><tr><th class="rn"></th>';
            for (let c = 0; c < cols; c++) html += `<th>${escHtml((rows[0] && rows[0][c]) || "")}</th>`;
            html += "</tr></thead><tbody>";
            rows.slice(1).forEach((row, ri) => {
              html += `<tr><td class="rn">${ri + 1}</td>`;
              for (let c = 0; c < cols; c++) html += `<td>${escHtml(row[c] || "")}</td>`;
              html += "</tr>";
            });
            info.padEl.innerHTML = html + "</tbody></table>";
          } else if (info.mode === "image") {
            if (ext === "svg" && info.format === "text") {
              info.padEl.innerHTML = `<div class="img-view">${info.content}</div>`;
            } else {
              const mime = ext === "svg" ? "image/svg+xml" : "image/png";
              info.padEl.innerHTML = `<div class="img-view"><img style="max-width:100%;height:auto" src="data:${mime};base64,${info.content}" alt="${escHtml(path)}" /></div>`;
            }
          } else {
            info.padEl.innerHTML = "";
            const cmMode = ext === "jl" ? "julia" : ext === "py" ? "python" : null;
            info.cm = window.CodeMirror(info.padEl, {
              value: String(info.content || ""),
              mode: cmMode,
              viewportMargin: Infinity,
              lineNumbers: true,
            });
            info.cm.on("change", () => {
              info.content = info.cm.getValue();
            });
          }
        };

        renderFileBody();
        $$(".seg button", panel).forEach((b) =>
          b.addEventListener("click", () => {
            info.mode = b.dataset.m;
            $$(".seg button", panel).forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
            renderFileBody();
          })
        );

        const saveBtn = $(".file-save-btn", panel);
        if (saveBtn) {
          saveBtn.addEventListener("click", async () => {
            try {
              saveBtn.disabled = true;
              await client.writeFile(path, info.content, "file", "text");
              toast(`Saved ${path} to server.`);
            } catch (err) {
              toast(`Save failed: ${err.message}`);
            } finally {
              saveBtn.disabled = false;
            }
          });
        }

        info.scrollEl.addEventListener("scroll", () => highlighter.checkOffscreen(), { passive: true });
        activateTab(idx);
        return info;
      } catch (err) {
        const msg = String((err && err.message) || err || "");
        if (msg.includes("404")) {
          toast(`${path.split("/").pop()} is not on the server yet — run the earlier code cells first to generate it.`);
        } else {
          toast(`Could not open ${path}: ${msg}`);
        }
        return null;
      } finally {
        if (openingFiles.get(path) === runner) {
          openingFiles.delete(path);
        }
      }
    })();

    openingFiles.set(path, runner);
    return runner;
  }

  function createNewFileDialog() {
    const m = openModal(
      "New file on server",
      `<label style="display:block;font-size:13.5px;margin-bottom:6px" for="nf-inp">File name</label>` +
        `<input id="nf-inp" data-focus value="notes.csv" style="width:100%;font:inherit;padding:8px 10px;border:1px solid var(--line);border-radius:8px">` +
        `<div style="display:flex;gap:10px;margin-top:14px"><button class="cta" data-ok>Create</button><button class="cta secondary" data-close>Cancel</button></div>`,
      { narrow: true }
    );
    const inp = $("#nf-inp", m.el);
    inp.select();
    const go = async () => {
      const name = inp.value.trim();
      if (!/^[\w.\-/ ]+$/.test(name)) {
        toast("Please use letters, numbers, dots, dashes, or slashes.");
        return;
      }
      const targetPath = currentFileDir ? `${currentFileDir}/${name}` : name;
      try {
        await client.ensureContext({
          kernelName: DATA.parts[cur.id].kernel,
          workdir: DATA.parts[cur.id].workdir,
          chapterId: DATA.parts[cur.id].id,
        });
        await client.writeFile(targetPath, "", "file", "text");
        m.close();
        await refreshFileBrowser(currentFileDir);
        await openServerFile(targetPath);
      } catch (err) {
        toast(`Could not create file: ${err.message}`);
      }
    };
    $("[data-ok]", m.el).addEventListener("click", go);
    inp.addEventListener("keydown", (e) => {
      if (e.key === "Enter") go();
    });
  }

  // ------------------------------------------------------------------ SLIDES
  function showSlide(idx, direction = 0) {
    if (!cur) return;
    const part = DATA.parts[cur.id];
    const clamped = Math.max(0, Math.min(idx, part.steps.length - 1));
    cur.step = clamped;
    store.step[cur.id] = clamped;
    saveStore();

    const url = `#/${cur.id}/${clamped + 1}`;
    if (location.hash !== url) {
      history.replaceState(null, "", url);
    }

    const st = part.steps[clamped];
    const t = st.target;
    const pill = t
      ? `<button class="where" data-locate title="Scroll to highlighted area"><i></i>${
          t.files
            ? "Highlighted in file browser"
            : t.file
            ? `Highlighted in ${escHtml(t.file)}`
            : t.output
            ? `Output under cell ${(t.cell || 0) + 1}`
            : `Highlighted in cell ${(t.cell || 0) + 1} of ${cur.cells.length}`
        }</button>`
      : "";

    let solHtml = "";
    const dropHost = document.createElement("div");
    dropHost.innerHTML = st.html || "";

    // Attach "Put solution in notebook" buttons right inside solution dropdowns if curated solutions exist
    if (Array.isArray(st.solutions) && st.solutions.length) {
      const targetBody =
        dropHost.querySelector("details.solution .drop-body") ||
        dropHost.querySelector("details.answer .drop-body");
      st.solutions.forEach((sol, sIdx) => {
        const rowHtml = `<div class="apply-row"><button type="button" class="apply-btn" data-sol="${sIdx}">${escHtml(
          sol.label || "Put solution in the notebook"
        )}</button><span class="apply-note">Inserts code cleanly into Cell ${
          (t && t.cell != null ? t.cell : 0) + 1
        } (you can undo).</span></div>`;
        if (targetBody) {
          targetBody.insertAdjacentHTML("beforeend", rowHtml);
        } else {
          solHtml += rowHtml;
        }
      });
    }

    let runRowHtml = "";
    if (st.run && t && t.cell != null && cur.cells[t.cell]) {
      runRowHtml = `<div class="run-row"><button type="button" class="run-btn" data-run-step="${t.cell}">${ICONS.play} Run cell ${
        t.cell + 1
      }</button><span>or press <kbd>Shift</kbd> + <kbd>Enter</kbd> inside the cell</span></div>`;
    }

    dom.slide.className = `slide ${direction ? "enter" : ""} ${direction < 0 ? "back" : ""}`;
    dom.slide.innerHTML =
      `<div class="slide-head"><span class="count">Step ${clamped + 1} of ${part.steps.length}</span>${pill}</div>` +
      `<h1>${escHtml(st.title)}</h1>` +
      dropHost.innerHTML +
      solHtml +
      runRowHtml;

    dom.slideScroll.scrollTop = 0;

    // Bind interactive slide actions
    const locBtn = $("[data-locate]", dom.slide);
    if (locBtn) {
      locBtn.addEventListener("click", async () => {
        if (t && t.file && !getFilePanelForTarget(part, t.file)) {
          if (client.getState().status !== "ready") {
            toast(`Connect to the server or run the earlier code cells first to open ${t.file}.`);
            return;
          }
          await highlighter.show(st, buildHighlightCtx(part, t, clamped));
        }
        highlighter.scrollIntoView();
      });
    }

    $$("[data-sol]", dom.slide).forEach((btn) => {
      const sIdx = Number(btn.dataset.sol);
      const sol = st.solutions[sIdx];
      if (sol) btn.addEventListener("click", () => applySolution(st, sol, btn));
    });

    $$("[data-run-step]", dom.slide).forEach((btn) => {
      btn.addEventListener("click", () => {
        const cIdx = Number(btn.dataset.runStep);
        if (isMobile()) {
          dom.workspace.dataset.view = "lab";
          $$(".view-switch button").forEach((b) =>
            b.setAttribute("aria-pressed", String(b.dataset.view === "lab"))
          );
        }
        runCell(cIdx, { advance: false });
      });
    });

    $$("[data-open-lab-inline]", dom.slide).forEach((btn) => {
      btn.addEventListener("click", () => {
        if (dom && dom.openLabBtn) dom.openLabBtn.click();
      });
    });

    // Update footer nav buttons & progress dots
    dom.backBtn.disabled = clamped === 0;
    const isLast = clamped >= part.steps.length - 1;
    const partsOrder = DATA.tutorials.find((tt) => tt.id === part.tutorial).parts;
    const nextPartIdx = partsOrder.indexOf(part.id) + 1;
    let nextLabelSmall = "Next step";
    let nextLabelMain = "";
    if (!isLast) {
      nextLabelMain = part.steps[clamped + 1].title;
    } else if (nextPartIdx < partsOrder.length) {
      const np = DATA.parts[partsOrder[nextPartIdx]];
      nextLabelSmall = `Next chapter (${part.tutorial}.${np.part})`;
      nextLabelMain = np.title;
    } else {
      const tutIdx = DATA.tutorials.findIndex((tt) => tt.id === part.tutorial);
      if (tutIdx + 1 < DATA.tutorials.length) {
        const nt = DATA.tutorials[tutIdx + 1];
        nextLabelSmall = `Next module (${nt.label || "Tutorial " + nt.id})`;
        nextLabelMain = nt.title;
      } else {
        nextLabelSmall = "Course complete";
        nextLabelMain = "Return to course overview";
      }
    }
    dom.nextSmall.textContent = nextLabelSmall;
    dom.nextTitle.textContent = nextLabelMain;

    dom.progress.innerHTML = part.steps
      .map(
        (step, i) =>
          `<button type="button" class="${i < clamped ? "done" : ""}" aria-current="${
            i === clamped ? "step" : "false"
          }" title="${escHtml(step.title)}" data-dot="${i}"></button>`
      )
      .join("");
    $$("[data-dot]", dom.progress).forEach((d) =>
      d.addEventListener("click", () => showSlide(Number(d.dataset.dot), Number(d.dataset.dot) - cur.step))
    );

    if (window.MathJax && window.MathJax.typesetPromise) {
      window.MathJax.typesetPromise([dom.slide]).catch(() => {});
    }

    nextFrame().then(() => {
      if (!cur || cur.id !== part.id) return;
      highlighter.show(st, buildHighlightCtx(part, t, clamped));
    });
  }

  function getFilePanelForTarget(part, fname) {
    const full = part.workdir ? `${part.workdir}/${fname}` : fname;
    return filePanels[full] || filePanels[fname] || null;
  }

  function buildHighlightCtx(part, t, clamped) {
    return {
      stepIdx: clamped,
      commentPrefix: "#",
      cells: cur.cells,
      nbScrollEl: dom.nbScroll,
      fileListEl: dom.fileList,
      offscreenPills: { top: dom.offTop, bottom: dom.offBot },
      openFilesSidebar: () => {
        dom.labFiles.classList.remove("hidden");
        store.labFiles = true;
        saveStore();
      },
      activateNotebookTab: () => activateTab(0),
      openFileTab: async (fname) => {
        if (t && t.file && client.getState().status === "ready") {
          return await openServerFile(part.workdir ? `${part.workdir}/${fname}` : fname);
        }
        return null;
      },
      getFilePanel: (fname) => getFilePanelForTarget(part, fname),
      setActiveCell: (idxCell) => setActiveCell(idxCell, false),
    };
  }

  function fitTopbar() {
    if (!dom || !dom.topbar || !dom.partTabs) return;
    dom.topbar.classList.remove("compact", "compact2");
    if (dom.partTabs.scrollWidth > dom.partTabs.clientWidth + 2 || dom.topbar.scrollWidth > dom.topbar.clientWidth + 2) {
      dom.topbar.classList.add("compact");
    }
    if (dom.partTabs.scrollWidth > dom.partTabs.clientWidth + 2 || dom.topbar.scrollWidth > dom.topbar.clientWidth + 2) {
      dom.topbar.classList.add("compact2");
    }
  }
  window.addEventListener("resize", fitTopbar);

  // ------------------------------------------------------------------ MOUNT WORKSPACE
  function openPart(partId, stepOneIndexed) {
    const part = DATA.parts[partId];
    if (!part) {
      location.hash = "#/";
      return;
    }

    routeMode = "tutorial";
    document.body.classList.add("in-tutorial");
    store.visited[partId] = true;
    store.lastPart = partId;
    saveStore();

    const tut = DATA.tutorials.find((t) => t.id === part.tutorial);
    document.title = `${part.tutorial}.${part.part} ${part.title} — ${DATA.courseTitle}`;

    openPartGen += 1;
    openingFiles = new Map();
    openTabs = [{ kind: "nb" }];
    activeTabIdx = 0;
    filePanels = {};
    currentFileDir = part.fileRoot != null ? part.fileRoot : part.workdir || "";
    highlighter.reset();

    const app = $("#app");
    app.className = "ws-enter";
    app.innerHTML = `
      <header class="topbar">
        <a class="brand" href="#/" title="Back to Studio Home">${brandLogo}<b>${escHtml(DATA.courseTitle)}</b></a>
        <div class="crumb">
          <div class="tut-wrap">
            <button type="button" class="tut-btn" id="tut-btn" aria-expanded="false" aria-haspopup="true">
              <span class="tn">${escHtml((tut && tut.label) || "Tutorial " + part.tutorial)}</span>
              <span class="tt">${escHtml(tut ? tut.title : part.title)}</span>
              <span class="dd">${ICONS.chevDown}</span>
            </button>
            <div class="tut-menu" id="tut-menu" hidden>${buildTutorialMenu(part)}</div>
          </div>
          <div class="part-tabs">
            ${(tut ? tut.parts : [part.id])
              .map((pid, idx) => {
                const p = DATA.parts[pid];
                const arrow = idx > 0 ? `<span class="part-arrow" aria-hidden="true">${ICONS.chev}</span>` : "";
                return `${arrow}<button type="button" class="part-tab" data-part="${pid}" aria-current="${
                  pid === part.id ? "page" : "false"
                }" title="${escHtml(p.title)}"><span class="n">${escHtml(p.part)}</span><span class="t">${escHtml(
                  p.title
                )}</span></button>`;
              })
              .join("")}
          </div>
        </div>
        <div class="right">
          ${courseSwitchHtml()}
          <button type="button" class="ghost-btn" data-act="intro">How it works</button>
          <button type="button" class="ghost-btn" data-act="about">About</button>
        </div>
      </header>
      <div class="view-switch">
        <div class="seg" role="group" aria-label="View pane">
          <button type="button" data-view="lesson" aria-pressed="true">Lesson</button>
          <button type="button" data-view="lab" aria-pressed="false">Notebook</button>
        </div>
      </div>
      <main class="workspace" id="workspace" data-view="lesson">
        <section class="lesson" id="lesson-pane" style="width:${store.splitX}%">
          <div class="slide-area" id="slide-area">
            <div class="slide-scroll" id="slide-scroll"><div class="slide" id="slide"></div></div>
            <nav class="slide-nav" aria-label="Step navigation">
              <button type="button" class="nav-btn" id="back-btn">← Back</button>
              <div class="progress" id="progress"></div>
              <button type="button" class="nav-btn next" id="next-btn">
                <span class="lbl"><small id="next-small">Next</small><span class="t" id="next-title"></span></span> →
              </button>
            </nav>
          </div>
          <div class="hsplit" id="hsplit" role="separator" aria-orientation="horizontal" aria-label="Resize slide and results panes"></div>
          <section class="results" id="results-dock" style="flex:0 0 ${100 - store.splitY}%">
            <div class="res-head">
              <span class="lbl">Results</span>
              <span class="src" id="res-src"></span>
              <span class="res-title" id="res-title"></span>
              <div class="res-tools">
                <button type="button" class="icon-btn" id="res-prev" title="Compare with previous run" disabled>${ICONS.compare}</button>
                <button type="button" class="icon-btn" id="res-expand" title="Expand plot full screen" disabled>${ICONS.expand}</button>
              </div>
            </div>
            <div class="res-legend" id="res-legend"></div>
            <div class="res-body" id="res-body"></div>
          </section>
        </section>
        <div class="vsplit" id="vsplit" role="separator" aria-orientation="vertical" aria-label="Resize lesson and notebook panes"></div>
        <section class="lab" id="lab-pane">
          <div class="lab-menubar">
            <span class="lab-logo">${labLogoSvg}</span>
            <button type="button" class="menu-btn" data-menu="File">File</button>
            <button type="button" class="menu-btn" data-menu="Edit">Edit</button>
            <button type="button" class="menu-btn" data-menu="View">View</button>
            <button type="button" class="menu-btn" data-menu="Run">Run</button>
            <button type="button" class="menu-btn" data-menu="Kernel">Kernel</button>
            <button type="button" class="menu-btn" data-menu="Help">Help</button>
            <div class="kernel-pill idle" id="kernel-pill">
              <span class="kdot idle"></span>
              <span class="kname">Julia | Not connected</span>
              <span class="srv-badge">Servers ready</span>
              <button type="button" class="k-act-btn" id="connect-btn">Connect</button>
              <button type="button" class="k-act-btn warn" id="switch-server-btn" hidden>Switch Server</button>
            </div>
          </div>
          <div class="lab-body">
            <nav class="lab-activity" aria-label="Workspace sidebar">
              <button type="button" class="act-btn" id="toggle-files-btn" aria-pressed="${store.labFiles ? "true" : "false"}" title="Toggle File Browser">${ICONS.folder}</button>
              <button type="button" class="act-btn" data-act="intro" title="How this workspace works">${ICONS.help}</button>
            </nav>
            <aside class="lab-files ${store.labFiles ? "" : "hidden"}" id="lab-files" aria-label="File browser">
              <div class="files-toolbar">
                <button type="button" id="new-file-btn" title="New file on server">${ICONS.plus}</button>
                <button type="button" id="refresh-files-btn" title="Refresh server files">${ICONS.refresh}</button>
              </div>
              <div class="files-crumb" id="files-crumb">/home/jovyan/work</div>
              <div class="files-head"><span>Name</span><span>Kind</span></div>
              <div class="file-list" id="file-list"><div class="hl-layer"></div></div>
            </aside>
            <div class="lab-main">
              <div class="lab-tabs" id="lab-tabs" role="tablist"></div>
              <div class="lab-panels" id="lab-panels">
                <div class="panel active" id="nb-panel">
                  <div class="nb-toolbar">
                    <button type="button" class="tb" id="tb-run" title="Run selected cell (Shift+Enter)">${ICONS.play} Run</button>
                    <button type="button" class="tb" id="tb-run-all" title="Run all cells">${ICONS.runAll}</button>
                    <button type="button" class="tb" id="tb-interrupt" title="Interrupt kernel">${ICONS.stop}</button>
                    <button type="button" class="tb" id="tb-restart" title="Restart kernel">${ICONS.restart}</button>
                    <span class="tb-sep"></span>
                    <button type="button" class="tb" id="tb-reset-cell" title="Reset active cell to starter code">${ICONS.undo} Reset cell</button>
                    <button type="button" class="tb primary-lab" id="tb-open-lab" title="Sync your edits and open this notebook inside full JupyterLab">${ICONS.ext} Open JupyterLab</button>
                    <span class="nb-kernel" id="nb-kernel-name"></span>
                  </div>
                  <div class="nb-scroll" id="nb-scroll">
                    <div class="nb-cells" id="nb-cells"></div>
                    <div class="hl-layer"></div>
                  </div>
                </div>
                <button type="button" class="offscreen-pill top" id="off-top"><i></i> Scroll up to highlighted step</button>
                <button type="button" class="offscreen-pill bottom" id="off-bot"><i></i> Scroll down to highlighted step</button>
              </div>
            </div>
          </div>
          <div class="lab-status">
            <span id="st-kernel">Not connected</span>
            <span class="st-file" id="st-file">${escHtml((part.notebook || "notebook.ipynb").split("/").pop())}</span>
            <span class="lab-credit-strip">Mitchell Lab content · Ibrahim Amro design</span>
          </div>
        </section>
      </main>
    `;

    dom = {
      topbar: $(".topbar", app),
      partTabs: $(".part-tabs", app),
      workspace: $("#workspace"),
      lessonPane: $("#lesson-pane"),
      resultsDockEl: $("#results-dock"),
      slideScroll: $("#slide-scroll"),
      slide: $("#slide"),
      backBtn: $("#back-btn"),
      nextBtn: $("#next-btn"),
      nextSmall: $("#next-small"),
      nextTitle: $("#next-title"),
      progress: $("#progress"),
      tutBtn: $("#tut-btn"),
      tutMenu: $("#tut-menu"),
      kernelPill: $("#kernel-pill"),
      connectBtn: $("#connect-btn"),
      switchServerBtn: $("#switch-server-btn"),
      labFiles: $("#lab-files"),
      filesCrumb: $("#files-crumb"),
      fileList: $("#file-list"),
      tabs: $("#lab-tabs"),
      panels: $("#lab-panels"),
      nbPanel: $("#nb-panel"),
      nbScroll: $("#nb-scroll"),
      nbCells: $("#nb-cells"),
      nbKernelName: $("#nb-kernel-name"),
      stKernel: $("#st-kernel"),
      stFile: $("#st-file"),
      openLabBtn: $("#tb-open-lab"),
      offTop: $("#off-top"),
      offBot: $("#off-bot"),
    };

    fitTopbar();
    requestAnimationFrame(fitTopbar);

    resultsDock = window.StudioResultsDock.createResultsDock({
      dockEl: dom.resultsDockEl,
      titleEl: $("#res-title"),
      srcEl: $("#res-src"),
      legendEl: $("#res-legend"),
      bodyEl: $("#res-body"),
      prevBtn: $("#res-prev"),
      expandBtn: $("#res-expand"),
      openModalFn: openModal,
    });

    // Build CodeMirror cells
    const savedCodes = store.cells[part.id];
    const cmMode = part.kernel === "python3" ? "python" : "julia";
    const builtCells = part.cells.map((origCode, idx) => {
      const codeVal = savedCodes && savedCodes[idx] != null ? savedCodes[idx] : origCode;
      const cellEl = elFromHtml(
        `<div class="cell ${idx === 0 ? "active" : ""}" data-cell="${idx}">` +
          `<div class="cell-input"><div class="prompt in">[ ]:</div><div class="editor-wrap"></div></div>` +
          `<div class="cell-output"><div class="prompt"></div><div class="outputs"></div></div>` +
          `<button type="button" class="cell-run" title="Run cell ${idx + 1} (Shift+Enter)">${ICONS.play}</button>` +
          `</div>`
      );
      dom.nbCells.appendChild(cellEl);
      const wrap = $(".editor-wrap", cellEl);
      const cm = window.CodeMirror(wrap, {
        value: codeVal,
        mode: cmMode,
        viewportMargin: Infinity,
        lineNumbers: false,
        extraKeys: {
          "Shift-Enter": () => runCell(idx, { advance: true }),
          "Ctrl-Enter": () => runCell(idx, { advance: false }),
          "Cmd-Enter": () => runCell(idx, { advance: false }),
        },
      });
      cm.on("focus", () => {
        setActiveCell(idx, false);
        cellEl.classList.add("editing");
      });
      cm.on("blur", () => cellEl.classList.remove("editing"));
      cm.on("change", () => {
        persistCurCells();
        if (cur && cur.cells[idx]) cur.cells[idx].code = cm.getValue();
        highlighter.refresh(true);
      });
      $(".cell-run", cellEl).addEventListener("click", () => runCell(idx, { advance: false }));
      cellEl.addEventListener("mousedown", () => setActiveCell(idx, false));
      return {
        orig: origCode,
        code: codeVal,
        cm,
        el: cellEl,
        promptEl: $(".prompt.in", cellEl),
        outEl: $(".outputs", cellEl),
        outputs: [],
        count: null,
      };
    });

    cur = {
      id: part.id,
      step: 0,
      activeCell: 0,
      cells: builtCells,
      plots: {},
    };

    renderTabs();
    refreshFileBrowser(currentFileDir);
    updateKernelBadge();

    // Wire Navigation & Topbar Controls
    dom.tutBtn.addEventListener("click", () => {
      const open = dom.tutMenu.hidden;
      dom.tutMenu.hidden = !open;
      dom.tutBtn.setAttribute("aria-expanded", String(open));
    });
    $$(".part-tab", app).forEach((b) =>
      b.addEventListener("click", () => {
        location.hash = `#/${b.dataset.part}/1`;
      })
    );
    $$("[data-act='intro']", app).forEach((b) => b.addEventListener("click", showHowItWorksModal));
    $$("[data-act='about']", app).forEach((b) => b.addEventListener("click", showAboutModal));

    dom.backBtn.addEventListener("click", () => showSlide(cur.step - 1, -1));
    dom.nextBtn.addEventListener("click", () => {
      if (cur.step < part.steps.length - 1) {
        showSlide(cur.step + 1, 1);
      } else {
        const tutObj = DATA.tutorials.find((t) => t.id === part.tutorial);
        const pIdx = tutObj.parts.indexOf(part.id) + 1;
        if (pIdx < tutObj.parts.length) {
          location.hash = `#/${tutObj.parts[pIdx]}/1`;
        } else {
          const tIdx = DATA.tutorials.findIndex((t) => t.id === part.tutorial) + 1;
          if (tIdx < DATA.tutorials.length) {
            location.hash = `#/${DATA.tutorials[tIdx].parts[0]}/1`;
          } else {
            location.hash = "#/";
          }
        }
      }
    });

    // Notebook toolbar & kernel actions
    $("#tb-run").addEventListener("click", () => runCell(cur.activeCell, { advance: false }));
    $("#tb-run-all").addEventListener("click", runAllCells);
    $("#tb-interrupt").addEventListener("click", () => {
      client.interrupt();
      toast("Interrupt signal sent to kernel.");
    });
    $("#tb-restart").addEventListener("click", () =>
      client.restart({ kernelName: part.kernel || "julia", workdir: part.workdir || "", chapterId: part.id })
    );
    $("#tb-reset-cell").addEventListener("click", () => resetCell(cur.activeCell));
    dom.openLabBtn.addEventListener("click", async () => {
      const labWin = window.open("about:blank", "_blank");
      if (labWin) {
        try {
          labWin.document.title = "Opening JupyterLab…";
          labWin.document.body.innerHTML =
            '<p style="font-family:system-ui,sans-serif;padding:2rem;color:#334155">Syncing your edits and opening live JupyterLab workspace…</p>';
        } catch (_e) {
          // ignore
        }
      }
      try {
        const labUrl = await client.syncNotebookAndGetLabUrl(
          part.notebook,
          cur.cells,
          part.kernel || "julia",
          part.workdir || "",
          part.id
        );
        if (labWin) {
          labWin.opener = null;
          labWin.location.href = labUrl;
        } else {
          window.open(labUrl, "_blank", "noopener");
        }
      } catch (err) {
        if (labWin) labWin.close();
        toast(`Could not open JupyterLab: ${err.message}`);
      }
    });

    dom.connectBtn.addEventListener("click", () =>
      client.connect({ kernelName: part.kernel || "julia", workdir: part.workdir || "", chapterId: part.id })
    );
    dom.switchServerBtn.addEventListener("click", () => client.switchToFallback());

    $("#toggle-files-btn").addEventListener("click", () => {
      const hidden = dom.labFiles.classList.toggle("hidden");
      store.labFiles = !hidden;
      saveStore();
      $("#toggle-files-btn").setAttribute("aria-pressed", String(!hidden));
      highlighter.refresh(true);
    });
    $("#new-file-btn").addEventListener("click", createNewFileDialog);
    $("#refresh-files-btn").addEventListener("click", () => refreshFileBrowser(currentFileDir));
    dom.offTop.addEventListener("click", () => highlighter.scrollIntoView());
    dom.offBot.addEventListener("click", () => highlighter.scrollIntoView());
    dom.nbScroll.addEventListener("scroll", () => highlighter.checkOffscreen(), { passive: true });

    // Mobile view switch
    $$(".view-switch button", app).forEach((b) =>
      b.addEventListener("click", () => {
        dom.workspace.dataset.view = b.dataset.view;
        $$(".view-switch button", app).forEach((x) =>
          x.setAttribute("aria-pressed", String(x === b))
        );
        if (b.dataset.view === "lab") {
          cur.cells.forEach((c) => c.cm.refresh());
        }
        requestAnimationFrame(() => highlighter.refresh(true));
      })
    );

    // Resizable splitters
    const vsplit = $("#vsplit");
    const hsplit = $("#hsplit");
    vsplit.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      document.body.classList.add("resizing");
      vsplit.classList.add("dragging");
      const startX = e.clientX;
      const startW = dom.lessonPane.getBoundingClientRect().width;
      const totalW = dom.workspace.getBoundingClientRect().width;
      const onMove = (ev) => {
        const pct = Math.max(24, Math.min(72, ((startW + (ev.clientX - startX)) / totalW) * 100));
        dom.lessonPane.style.width = `${pct}%`;
        store.splitX = pct;
        highlighter.refresh(true);
      };
      const onUp = () => {
        document.body.classList.remove("resizing");
        vsplit.classList.remove("dragging");
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
        saveStore();
      };
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
    });

    hsplit.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      document.body.classList.add("resizing");
      hsplit.classList.add("dragging");
      const startY = e.clientY;
      const totalH = dom.lessonPane.getBoundingClientRect().height;
      const startResH = dom.resultsDockEl.getBoundingClientRect().height;
      const onMove = (ev) => {
        const resPct = Math.max(15, Math.min(62, ((startResH - (ev.clientY - startY)) / totalH) * 100));
        dom.resultsDockEl.style.flex = `0 0 ${resPct}%`;
        store.splitY = 100 - resPct;
      };
      const onUp = () => {
        document.body.classList.remove("resizing");
        hsplit.classList.remove("dragging");
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
        saveStore();
      };
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
    });

    // JupyterLab menubar menus
    $$(".menu-btn", app).forEach((mbtn) =>
      mbtn.addEventListener("click", (e) => {
        e.stopPropagation();
        $$(".menu-pop").forEach((m) => m.remove());
        const map = {
          File: [
            ["Connect / Reconnect Server", () => client.connect({ kernelName: part.kernel || "julia", workdir: part.workdir || "", chapterId: part.id })],
            ["Open full JupyterLab ↗", () => dom.openLabBtn.click()],
            null,
            ["Download .ipynb", downloadIpynb],
            ["Reset this chapter", resetPart],
          ],
          Edit: [["Reset active cell", () => resetCell(cur.activeCell)]],
          View: [
            [
              "Toggle File Browser",
              () => $("#toggle-files-btn").click(),
            ],
          ],
          Run: [
            ["Run active cell", () => runCell(cur.activeCell, { advance: false }), "Shift+Enter"],
            ["Run all cells", runAllCells],
          ],
          Kernel: [
            ["Interrupt kernel", () => client.interrupt()],
            ["Restart kernel", () => $("#tb-restart").click()],
            ["Restart & run all", async () => {
              await client.restart({ kernelName: part.kernel || "julia", workdir: part.workdir || "", chapterId: part.id });
              await runAllCells();
            }],
          ],
          Help: [
            ["How this page works", showHowItWorksModal],
            ["About credits & design", showAboutModal],
            null,
            ["Open in Classic Book", () => { window.location.href = part.original || "../index.html"; }],
          ],
        };
        const items = map[mbtn.dataset.menu] || [];
        const pop = elFromHtml('<div class="menu-pop" role="menu"></div>');
        const r = mbtn.getBoundingClientRect();
        pop.style.left = `${r.left}px`;
        items.forEach((it) => {
          if (!it) {
            pop.appendChild(document.createElement("hr"));
            return;
          }
          const btn = elFromHtml(
            `<button type="button">${escHtml(it[0])}${it[2] ? `<span class="k">${escHtml(it[2])}</span>` : ""}</button>`
          );
          btn.addEventListener("click", () => {
            pop.remove();
            it[1]();
          });
          pop.appendChild(btn);
        });
        document.body.appendChild(pop);
      })
    );

    const initStep =
      stepOneIndexed != null ? Math.max(0, stepOneIndexed - 1) : store.step[part.id] || 0;
    showSlide(initStep, 0);

    // Ensure kernel switches cleanly if already connected or silently probe existing session
    const st = client.getState();
    if (st.status === "ready") {
      client.ensureContext({ kernelName: part.kernel || "julia", workdir: part.workdir || "", chapterId: part.id });
    }
  }

  // ------------------------------------------------------------------ ROUTER
  function route() {
    const hash = location.hash || "#/";
    const m = hash.match(/^#\/([^/]+)(?:\/(\d+))?/);
    if (m && DATA.parts[m[1]]) {
      const partId = m[1];
      const stepNum = m[2] != null ? Number(m[2]) : null;
      if (routeMode === "tutorial" && cur && cur.id === partId) {
        if (stepNum != null) showSlide(stepNum - 1, 0);
        return;
      }
      openPart(partId, stepNum);
    } else {
      renderHome();
    }
  }

  document.addEventListener("keydown", (e) => {
    if (routeMode !== "tutorial" || !cur) return;
    if ($(".modal-back")) return;
    const t = e.target;
    if (t && t.closest && (t.closest(".CodeMirror") || /INPUT|TEXTAREA|SELECT/.test(t.tagName))) {
      return;
    }
    if (e.key === "ArrowRight" && !e.altKey && !e.metaKey && !e.ctrlKey) {
      e.preventDefault();
      if (cur.step < DATA.parts[cur.id].steps.length - 1) showSlide(cur.step + 1, 1);
    } else if (e.key === "ArrowLeft" && !e.altKey && !e.metaKey && !e.ctrlKey) {
      e.preventDefault();
      if (cur.step > 0) showSlide(cur.step - 1, -1);
    } else if (e.key === "Escape") {
      $$(".menu-pop").forEach((m) => m.remove());
      if (dom && dom.tutMenu && !dom.tutMenu.hidden) {
        dom.tutMenu.hidden = true;
        dom.tutBtn.setAttribute("aria-expanded", "false");
      }
    }
  });

  document.addEventListener("click", (e) => {
    if (!e.target.closest(".menu-pop, .menu-btn")) {
      $$(".menu-pop").forEach((m) => m.remove());
    }
    if (dom && dom.tutMenu && !dom.tutMenu.hidden && !e.target.closest(".tut-wrap")) {
      dom.tutMenu.hidden = true;
      dom.tutBtn.setAttribute("aria-expanded", "false");
    }
  });

  window.addEventListener("hashchange", route);
  route();
})();
