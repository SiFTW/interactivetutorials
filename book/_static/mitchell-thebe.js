/**
 * Mitchell Lab Interactive Tutorials — Live Editable Julia Cells, Classroom Slide Mode,
 * and One-Click JupyterLab Launcher
 *
 * Connects every code cell in Jupyter Book 1 directly to our isolated per-user
 * Docker Binder-API spawner at https://kernels.mitchell.science (with automatic
 * failover across JLP -> Server 2 -> Server 3), provides full-screen Slide
 * Presentation Mode on every chapter, and launches private JupyterLab workspaces
 * directly to nested notebook paths (e.g. multiscale_btncad/runMM_tutorial.ipynb).
 */
(function () {
  const THEBE_VERSION = "0.9.2";
  const THEBE_JS_URL = `https://unpkg.com/thebe@${THEBE_VERSION}/lib/index.js`;
  const THEBE_CSS_URL = `https://unpkg.com/thebe@${THEBE_VERSION}/lib/thebe.css`;
  const STORAGE_PREFIX = "mitchell-thebe-binder";

  const FAILOVER = window.MitchellFailover || null;
  const KERNEL_SERVERS =
    FAILOVER && Array.isArray(FAILOVER.DEFAULT_SERVERS)
      ? FAILOVER.DEFAULT_SERVERS
      : [
          { id: "jlp", name: "JLP", url: "https://kernels.mitchell.science" },
          { id: "server2", name: "Server 2", url: "https://kernels2.mitchell.science" },
          { id: "server3", name: "Server 3", url: "https://kernels3.mitchell.science" },
        ];

  const BINDER_CONFIG = {
    repo: "SiFTW/interactivetutorials",
    ref: "main",
    binderUrl: KERNEL_SERVERS[0].url,
    repoProvider: "github",
  };

  const IMAGE_ID_KEY = "mitchell-thebe-kernel-image-id";

  // Crisp monochrome currentColor icons (automatically match button text & dark/light themes)
  const SVG_ATTR =
    'class="mitchell-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="display:inline-block;vertical-align:-2px;flex-shrink:0;"';
  const SPIN_ATTR =
    'class="mitchell-icon mitchell-icon-spin" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="display:inline-block;vertical-align:-2px;flex-shrink:0;"';
  const ICONS = {
    play: `<svg ${SVG_ATTR}><polygon points="6 4 20 12 6 20 6 4" fill="currentColor" stroke="none"/></svg>`,
    slides: `<svg ${SVG_ATTR}><rect x="2" y="3" width="20" height="14" rx="2"/><line x1="8" y1="21" x2="16" y2="21"/><line x1="12" y1="17" x2="12" y2="21"/></svg>`,
    book: `<svg ${SVG_ATTR}><path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/></svg>`,
    reset: `<svg ${SVG_ATTR}><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><polyline points="3 3 3 8 8 8"/></svg>`,
    check: `<svg ${SVG_ATTR}><polyline points="20 6 9 17 4 12"/></svg>`,
    warn: `<svg ${SVG_ATTR}><path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>`,
    swap: `<svg ${SVG_ATTR}><polyline points="17 1 21 5 17 9"/><path d="M3 11V9a4 4 0 0 1 4-4h14"/><polyline points="7 23 3 19 7 15"/><path d="M21 13v2a4 4 0 0 1-4 4H3"/></svg>`,
    fullscreen: `<svg ${SVG_ATTR}><polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/><line x1="21" y1="3" x2="14" y2="10"/><line x1="3" y1="21" x2="10" y2="14"/></svg>`,
    split: `<svg ${SVG_ATTR}><rect x="3" y="4" width="18" height="16" rx="2"/><line x1="11" y1="4" x2="11" y2="20"/></svg>`,
    spinner: `<svg ${SPIN_ATTR}><path d="M21 12a9 9 0 1 1-6.219-8.56"/></svg>`,
  };

  function getStudioUrl() {
    const root = document.documentElement.getAttribute("data-content_root") || "./";
    const map = window.__STUDIO_CHAPTER_MAP__ || {};
    const parts = (window.location.pathname || "").split("/").filter(Boolean);
    const tail2 = parts.length >= 2 ? parts.slice(-2).join("/") : parts[parts.length - 1] || "";
    const partId = map[tail2];
    const base = root.endsWith("/") ? `${root}studio/` : `${root}/studio/`;
    return partId ? `${base}#/${partId}/1` : `${base}#/`;
  }

  let activating = false;
  let activated = false;
  let labLaunching = false;
  let labReady = false;
  let activeSessionCreds = null;
  let activeServer = null;
  let healthMonitor = null;
  let pendingFallbackTarget = null;
  let thebeEventsBound = false;
  let activeLabLinkBound = false;
  let lastServerError = "";

  function runWhenReady(cb) {
    if (document.readyState !== "loading") {
      cb();
    } else {
      document.addEventListener("DOMContentLoaded", cb);
    }
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function normalizeBaseUrl(rawUrl) {
    if (!rawUrl) return "";
    return String(rawUrl).replace(/\/+$/, "") + "/";
  }

  function parseSessionTarget(rawUrl, token) {
    if (!rawUrl || !token) return null;
    try {
      const parsed = new URL(rawUrl, BINDER_CONFIG.binderUrl);
      const match = parsed.pathname.match(/\/user\/([a-zA-Z0-9_-]+)/);
      if (!match) return null;
      return {
        origin: parsed.origin,
        sid: match[1],
        token: String(token),
      };
    } catch (_err) {
      return null;
    }
  }

  function collectSavedSessions(extraCreds) {
    const seen = new Set();
    const targets = [];
    const addTarget = (rawUrl, token) => {
      const t = parseSessionTarget(rawUrl, token);
      if (!t || seen.has(`${t.origin}:${t.sid}`)) return;
      seen.add(`${t.origin}:${t.sid}`);
      targets.push(t);
    };
    if (extraCreds && extraCreds.baseUrl && extraCreds.token) {
      addTarget(extraCreds.baseUrl, extraCreds.token);
    }
    try {
      for (let i = 0; i < window.localStorage.length; i++) {
        const key = window.localStorage.key(i);
        if (key && (key.startsWith(STORAGE_PREFIX) || key.startsWith("thebe-binder"))) {
          const raw = window.localStorage.getItem(key);
          if (!raw) continue;
          const data = JSON.parse(raw);
          if (data && (data.url || data.wsUrl) && data.token) {
            addTarget(data.url || data.wsUrl, data.token);
          }
        }
      }
    } catch (_err) {
      // Ignore storage restrictions
    }
    return targets;
  }

  function getSavedSessionOrigin() {
    const targets = collectSavedSessions(activeSessionCreds);
    return targets.length > 0 ? targets[0].origin : "";
  }

  async function stopSavedSessions(extraCreds) {
    const targets = collectSavedSessions(extraCreds || activeSessionCreds);
    if (targets.length === 0) return;
    await Promise.all(
      targets.map(async (t) => {
        const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
        const timer = ctrl ? setTimeout(() => ctrl.abort(), 2000) : null;
        try {
          const stopUrl = `${t.origin}/api/sessions/${encodeURIComponent(t.sid)}/stop?token=${encodeURIComponent(t.token)}`;
          await fetch(stopUrl, {
            method: "POST",
            keepalive: true,
            signal: ctrl ? ctrl.signal : undefined,
          });
        } catch (_err) {
          // Best-effort cleanup; ignore network errors during reset
        } finally {
          if (timer) clearTimeout(timer);
        }
      })
    );
  }

  function hasSavedSession() {
    try {
      for (let i = 0; i < window.localStorage.length; i++) {
        const key = window.localStorage.key(i);
        if (key && key.startsWith(STORAGE_PREFIX)) {
          const raw = window.localStorage.getItem(key);
          if (!raw) continue;
          try {
            const data = JSON.parse(raw);
            if (data && data.lastUsed) {
              const ageSec = (Date.now() - new Date(data.lastUsed).getTime()) / 1000;
              if (ageSec < 7200) return true;
              continue;
            }
            if (data && (data.url || data.wsUrl) && data.token) {
              return true;
            }
          } catch (_parseErr) {
            return true;
          }
        }
      }
    } catch (_) {
      // Ignore storage restrictions
    }
    return false;
  }

  function clearSavedSessions() {
    try {
      const toRemove = [];
      for (let i = 0; i < window.localStorage.length; i++) {
        const key = window.localStorage.key(i);
        if (
          key &&
          (key.startsWith(STORAGE_PREFIX) ||
            key.startsWith("thebe-binder") ||
            key === IMAGE_ID_KEY)
        ) {
          toRemove.push(key);
        }
      }
      toRemove.forEach((k) => window.localStorage.removeItem(k));
    } catch (_) {
      // Ignore storage restrictions
    }
  }

  function persistDirectSession(baseUrl, token, imageId) {
    try {
      window.localStorage.setItem(
        `${STORAGE_PREFIX}-direct`,
        JSON.stringify({
          url: baseUrl,
          wsUrl: baseUrl.replace(/^http/, "ws"),
          token,
          lastUsed: new Date().toISOString(),
        })
      );
      if (imageId) {
        window.localStorage.setItem(IMAGE_ID_KEY, imageId);
      }
    } catch (_err) {
      // Ignore storage restrictions
    }
  }

  function resolveServerInfoByOrigin(origin) {
    const normOrigin = FAILOVER
      ? FAILOVER.normalizeOrigin(origin)
      : String(origin || "").replace(/\/+$/, "");
    const primaryServer = KERNEL_SERVERS[0];
    const primaryOrigin = FAILOVER
      ? FAILOVER.normalizeOrigin(primaryServer.url)
      : primaryServer.url.replace(/\/+$/, "");
    const matched = KERNEL_SERVERS.find((s) => {
      const sOrigin = FAILOVER
        ? FAILOVER.normalizeOrigin(s.url)
        : s.url.replace(/\/+$/, "");
      return sOrigin === normOrigin;
    });
    const server = matched || { id: "server", name: primaryServer.name, url: normOrigin };
    return {
      server,
      url: server.url,
      serverName: server.name,
      imageId: "",
      isFallback: Boolean(normOrigin && primaryOrigin && normOrigin !== primaryOrigin),
      primaryName: primaryServer.name,
    };
  }

  async function probeSessionStatus(target, timeoutMs = 3000) {
    if (!target || !target.origin || !target.sid || !target.token) return false;
    const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
    try {
      const statusUrl = `${target.origin}/user/${encodeURIComponent(target.sid)}/api/status?token=${encodeURIComponent(target.token)}`;
      const resp = await fetch(statusUrl, {
        method: "GET",
        cache: "no-store",
        signal: ctrl ? ctrl.signal : undefined,
      });
      return Boolean(resp && resp.ok);
    } catch (_err) {
      return false;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  function loadStylesheet(href) {
    if (document.querySelector(`link[href="${href}"]`)) return;
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = href;
    document.head.appendChild(link);
  }

  function loadScript(src) {
    return new Promise((resolve, reject) => {
      if (window.thebe) {
        resolve();
        return;
      }
      const existing = document.querySelector(`script[src="${src}"]`);
      if (existing) {
        existing.addEventListener("load", () => resolve());
        existing.addEventListener("error", (err) => reject(err));
        return;
      }
      const script = document.createElement("script");
      script.src = src;
      script.async = true;
      script.onload = () => resolve();
      script.onerror = (err) => reject(err);
      document.head.appendChild(script);
    });
  }

  /**
   * Reliable sidebar toggle for both primary (left) and secondary (right)
   * sidebars across all viewport widths (desktop collapse + narrow slide-over drawer).
   */
  function wireSidebarToggles() {
    const htmlEl = document.documentElement;
    const primarySel =
      ".primary-toggle, [aria-label='Toggle primary sidebar'], [title='Toggle primary sidebar'], [data-bs-original-title='Toggle primary sidebar'], label[for='__primary'], label[for='pst-primary-sidebar-checkbox']";
    const secondarySel =
      ".secondary-toggle, [aria-label='Toggle secondary sidebar'], [title='Toggle secondary sidebar'], [data-bs-original-title='Toggle secondary sidebar'], label[for='__secondary'], label[for='pst-secondary-sidebar-checkbox']";

    let backdrop = document.querySelector(".mitchell-drawer-backdrop");
    if (!backdrop && document.body) {
      backdrop = document.createElement("div");
      backdrop.className = "mitchell-drawer-backdrop";
      backdrop.setAttribute("aria-hidden", "true");
      document.body.appendChild(backdrop);
    }

    function ensureSidebarHasContent(sidebarSel, modalId) {
      const sidebar = document.querySelector(sidebarSel);
      const modal = document.getElementById(modalId);
      if (sidebar && modal && sidebar.children.length === 0 && modal.children.length > 0) {
        while (modal.firstChild) sidebar.appendChild(modal.firstChild);
      }
      if (modal && typeof modal.close === "function" && modal.open) {
        modal.close();
      }
    }

    function closeMobileDrawers() {
      htmlEl.classList.remove("mitchell-show-primary-mobile", "mitchell-show-secondary-mobile");
    }

    document.addEventListener(
      "click",
      (evt) => {
        const targetEl = evt.target instanceof Element ? evt.target : evt.target.parentElement;
        if (!targetEl) return;

        if (targetEl.closest(primarySel)) {
          evt.preventDefault();
          evt.stopImmediatePropagation();
          if (window.matchMedia("(min-width: 992px)").matches) {
            htmlEl.classList.toggle("mitchell-hide-primary-sidebar");
          } else {
            ensureSidebarHasContent(".bd-sidebar-primary, #pst-primary-sidebar", "pst-primary-sidebar-modal");
            htmlEl.classList.remove("mitchell-show-secondary-mobile");
            htmlEl.classList.toggle("mitchell-show-primary-mobile");
          }
          return;
        }

        if (targetEl.closest(secondarySel)) {
          evt.preventDefault();
          evt.stopImmediatePropagation();
          if (window.matchMedia("(min-width: 1200px)").matches) {
            htmlEl.classList.toggle("mitchell-hide-secondary-sidebar");
          } else {
            ensureSidebarHasContent(".bd-sidebar-secondary, #pst-secondary-sidebar", "pst-secondary-sidebar-modal");
            htmlEl.classList.remove("mitchell-show-primary-mobile");
            htmlEl.classList.toggle("mitchell-show-secondary-mobile");
          }
          return;
        }

        // Auto-close right-hand ToC drawer after picking an in-page section link
        if (
          htmlEl.classList.contains("mitchell-show-secondary-mobile") &&
          targetEl.closest(".bd-sidebar-secondary a[href^='#'], #pst-secondary-sidebar a[href^='#']")
        ) {
          htmlEl.classList.remove("mitchell-show-secondary-mobile");
          return;
        }

        // Click outside an open mobile drawer (or on backdrop) closes it
        if (
          htmlEl.classList.contains("mitchell-show-primary-mobile") &&
          !targetEl.closest(".bd-sidebar-primary, #pst-primary-sidebar")
        ) {
          htmlEl.classList.remove("mitchell-show-primary-mobile");
        }
        if (
          htmlEl.classList.contains("mitchell-show-secondary-mobile") &&
          !targetEl.closest(".bd-sidebar-secondary, #pst-secondary-sidebar")
        ) {
          htmlEl.classList.remove("mitchell-show-secondary-mobile");
        }
      },
      true
    );

    document.addEventListener("keydown", (evt) => {
      if (evt.key === "Escape") closeMobileDrawers();
    });
  }

  /**
   * Classroom Presentation Mode (Slides <-> Reading Mode)
   * Groups content by <h2> <section> blocks without cloning live DOM so
   * CodeMirror editors stay live and interactive.
   */
  function wirePresentMode() {
    const article =
      document.querySelector("article.bd-article") ||
      document.querySelector("main#main-content") ||
      document.querySelector("main");
    if (!article) return null;

    function buildSlideGroups() {
      const rootSection = article.querySelector(":scope > section") || article;
      const directChildren = Array.from(rootSection.children);
      const slides = [];

      const introNodes = [];
      const childSections = [];
      for (const el of directChildren) {
        if (el.id === "mitchell-live-toolbar") continue;
        if (
          el.classList &&
          el.classList.contains("mitchell-lab-target") &&
          !el.hasAttribute("data-inline")
        ) {
          continue;
        }
        if (el.tagName === "SECTION") {
          childSections.push(el);
        } else {
          introNodes.push(el);
        }
      }

      if (introNodes.length > 0) {
        const h1 = rootSection.querySelector(":scope > h1");
        const title = h1 ? h1.textContent.replace(/#$/, "").trim() : document.title;
        slides.push({ title, nodes: introNodes });
      }

      for (const sec of childSections) {
        const h = sec.querySelector(":scope > h2, :scope > h3, :scope > h1");
        const title = h ? h.textContent.replace(/#$/, "").trim() : "Section";
        slides.push({ title, nodes: [sec] });
      }

      if (slides.length === 0) {
        slides.push({ title: document.title, nodes: [rootSection] });
      }
      return slides;
    }

    function getAdjacentChapterUrl(selector) {
      const link = document.querySelector(selector);
      if (!link || !link.getAttribute("href")) return null;
      try {
        const url = new URL(link.getAttribute("href"), window.location.href);
        url.searchParams.set("present", "1");
        return url.href;
      } catch (_err) {
        return null;
      }
    }

    const presentBar = document.createElement("div");
    presentBar.id = "mitchell-present-bar";
    presentBar.innerHTML = `
      <button type="button" id="mitchell-present-prev">← Prev</button>
      <select id="mitchell-present-select" aria-label="Jump to slide"></select>
      <button type="button" id="mitchell-present-next">Next →</button>
      <button type="button" id="mitchell-present-fs" title="Toggle browser fullscreen">${ICONS.fullscreen}Fullscreen</button>
      <button type="button" id="mitchell-present-exit" class="mitchell-present-exit" title="Return to continuous student reading mode (Esc)">${ICONS.book}Reading Mode</button>
    `;
    document.body.appendChild(presentBar);

    const prevBtn = presentBar.querySelector("#mitchell-present-prev");
    const nextBtn = presentBar.querySelector("#mitchell-present-next");
    const selectEl = presentBar.querySelector("#mitchell-present-select");
    const fsBtn = presentBar.querySelector("#mitchell-present-fs");
    const exitBtn = presentBar.querySelector("#mitchell-present-exit");

    let slides = [];
    let currentIdx = 0;
    let isPresenting = false;

    function refreshCodeMirrorsIn(nodes) {
      window.requestAnimationFrame(() => {
        nodes.forEach((node) => {
          node.querySelectorAll(".CodeMirror").forEach((cmEl) => {
            if (cmEl.CodeMirror && typeof cmEl.CodeMirror.refresh === "function") {
              cmEl.CodeMirror.refresh();
            }
          });
        });
      });
    }

    function showSlide(index) {
      if (!slides.length) return;
      currentIdx = Math.max(0, Math.min(index, slides.length - 1));

      slides.forEach((slide, i) => {
        const active = i === currentIdx;
        slide.nodes.forEach((node) => {
          node.classList.toggle("mitchell-slide-hidden", !active);
        });
      });

      selectEl.value = String(currentIdx);

      const prevChapter = getAdjacentChapterUrl("a.left-prev");
      const nextChapter = getAdjacentChapterUrl("a.right-next");

      if (currentIdx === 0) {
        prevBtn.disabled = !prevChapter;
        prevBtn.textContent = prevChapter ? "← Prev Chapter" : "← Prev";
      } else {
        prevBtn.disabled = false;
        prevBtn.textContent = "← Prev";
      }

      if (currentIdx === slides.length - 1) {
        nextBtn.disabled = !nextChapter;
        nextBtn.textContent = nextChapter ? "Next Chapter →" : "End";
      } else {
        nextBtn.disabled = false;
        nextBtn.textContent = "Next →";
      }

      window.scrollTo({ top: 0, behavior: "instant" });
      refreshCodeMirrorsIn(slides[currentIdx].nodes);
    }

    function enterPresentMode(startIdx = 0) {
      slides = buildSlideGroups();
      selectEl.innerHTML = "";
      slides.forEach((slide, i) => {
        const opt = document.createElement("option");
        opt.value = String(i);
        opt.textContent = `${i + 1} / ${slides.length} · ${slide.title}`;
        selectEl.appendChild(opt);
      });

      isPresenting = true;
      document.documentElement.classList.add("mitchell-present-mode");

      try {
        const url = new URL(window.location.href);
        url.searchParams.set("present", "1");
        window.history.replaceState({}, "", url.toString());
      } catch (_err) {
        // Ignore history errors
      }

      showSlide(startIdx);
    }

    function exitPresentMode() {
      if (!isPresenting) return;
      isPresenting = false;
      document.documentElement.classList.remove("mitchell-present-mode");
      slides.forEach((slide) => {
        slide.nodes.forEach((node) => node.classList.remove("mitchell-slide-hidden"));
      });

      if (document.fullscreenElement && document.exitFullscreen) {
        document.exitFullscreen().catch(() => {});
      }

      try {
        const url = new URL(window.location.href);
        url.searchParams.delete("present");
        window.history.replaceState({}, "", url.toString());
      } catch (_err) {
        // Ignore history errors
      }

      window.requestAnimationFrame(() => {
        document.querySelectorAll(".CodeMirror").forEach((cmEl) => {
          if (cmEl.CodeMirror && typeof cmEl.CodeMirror.refresh === "function") {
            cmEl.CodeMirror.refresh();
          }
        });
      });
    }

    prevBtn.addEventListener("click", () => {
      if (currentIdx > 0) {
        showSlide(currentIdx - 1);
      } else {
        const prevChapter = getAdjacentChapterUrl("a.left-prev");
        if (prevChapter) window.location.href = prevChapter;
      }
    });

    nextBtn.addEventListener("click", () => {
      if (currentIdx < slides.length - 1) {
        showSlide(currentIdx + 1);
      } else {
        const nextChapter = getAdjacentChapterUrl("a.right-next");
        if (nextChapter) window.location.href = nextChapter;
      }
    });

    selectEl.addEventListener("change", () => {
      showSlide(parseInt(selectEl.value, 10) || 0);
    });

    fsBtn.addEventListener("click", () => {
      if (!document.fullscreenElement) {
        document.documentElement.requestFullscreen?.().catch(() => {});
      } else {
        document.exitFullscreen?.().catch(() => {});
      }
    });

    exitBtn.addEventListener("click", exitPresentMode);

    document.addEventListener("keydown", (evt) => {
      if (!isPresenting) return;
      const active = document.activeElement;
      const isEditing =
        active &&
        (active.tagName === "INPUT" ||
          active.tagName === "TEXTAREA" ||
          active.tagName === "SELECT" ||
          active.isContentEditable ||
          (active.closest && active.closest(".CodeMirror")));

      if (isEditing) return;

      if (evt.key === "Escape") {
        evt.preventDefault();
        exitPresentMode();
        return;
      }

      if (evt.key === "ArrowRight" || evt.key === "PageDown") {
        evt.preventDefault();
        nextBtn.click();
      } else if (evt.key === "ArrowLeft" || evt.key === "PageUp") {
        evt.preventDefault();
        prevBtn.click();
      }
    });

    // Add quick "Present" and "Split-Screen Studio" buttons in the top-right article header bar on EVERY page
    const headerRight = document.querySelector(".article-header-buttons");
    if (headerRight) {
      const headerStudioBtn = document.createElement("a");
      headerStudioBtn.id = "mitchell-header-studio-btn";
      headerStudioBtn.className = "btn btn-sm mitchell-header-studio-btn";
      headerStudioBtn.href = getStudioUrl();
      headerStudioBtn.title = "Open this chapter in Split-Screen Studio (lessons on the left, live notebook on the right)";
      headerStudioBtn.innerHTML = `${ICONS.split}Split-Screen Studio`;
      headerRight.prepend(headerStudioBtn);

      const headerPresentBtn = document.createElement("button");
      headerPresentBtn.type = "button";
      headerPresentBtn.id = "mitchell-header-present-btn";
      headerPresentBtn.className = "btn btn-sm mitchell-header-present-btn";
      headerPresentBtn.title = "Switch to full-screen slide Presentation Mode for class";
      headerPresentBtn.innerHTML = `${ICONS.slides}Present`;
      headerPresentBtn.addEventListener("click", () => enterPresentMode(0));
      headerRight.prepend(headerPresentBtn);
    }

    // Auto-enter Present Mode if navigated with ?present=1
    try {
      const params = new URLSearchParams(window.location.search);
      if (params.get("present") === "1") {
        enterPresentMode(0);
      }
    } catch (_err) {
      // Ignore URL parse errors
    }

    return { enterPresentMode, exitPresentMode };
  }

  function initPredefinedOutputLock() {
    document.querySelectorAll("div.cell").forEach((cell) => {
      const outputDiv = cell.querySelector("div.cell_output");
      const hasRealContent =
        outputDiv &&
        (outputDiv.children.length > 0 || (outputDiv.textContent || "").trim().length > 0);
      if (hasRealContent) {
        cell.dataset.hasPredefinedOutput = "true";
      } else {
        cell.classList.add("mitchell-output-unlocked");
      }
    });
  }

  function stripOutputVeils() {
    document.querySelectorAll(".mitchell-output-veil").forEach((el) => el.remove());
  }

  function unlockCellOutput(cell) {
    if (!cell) return;
    cell.classList.add("mitchell-output-unlocked");
    cell.querySelectorAll(".mitchell-output-veil").forEach((el) => el.remove());
  }

  function unlockCellOutputById(cellId, cellObj) {
    let cell = null;
    if (cellObj && cellObj.area && cellObj.area.node) {
      cell = cellObj.area.node.closest("div.cell");
    }
    if (!cell && cellId) {
      const thebeEl = document.querySelector(`.thebe-cell[data-thebe-id="${cellId}"]`);
      if (thebeEl) {
        cell = thebeEl.closest("div.cell");
      }
    }
    if (cell) {
      unlockCellOutput(cell);
    }
  }

  function mountOutputVeils(onActivate) {
    document.querySelectorAll("div.cell").forEach((cell) => {
      if (
        cell.dataset.hasPredefinedOutput !== "true" ||
        cell.classList.contains("mitchell-output-unlocked")
      ) {
        return;
      }
      const outputDiv = cell.querySelector("div.cell_output");
      if (!outputDiv) return;

      outputDiv.querySelectorAll(".mitchell-output-veil").forEach((el) => el.remove());

      const veil = document.createElement("div");
      veil.className = "mitchell-output-veil";

      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "mitchell-veil-btn";
      if (activated) {
        btn.innerHTML = `${ICONS.play}Run cell to reveal output`;
      } else if (activating) {
        btn.disabled = true;
        btn.innerHTML = `${ICONS.spinner}Connecting to Julia…`;
      } else {
        btn.innerHTML = `${ICONS.play}Activate Julia &amp; run to reveal output`;
      }

      btn.addEventListener("click", () => {
        if (activated) {
          const runBtn = cell.querySelector(".thebe-run-button, .thebelab-run-button");
          if (runBtn) {
            runBtn.click();
          }
        } else if (onActivate) {
          onActivate();
        }
      });

      const hint = document.createElement("span");
      hint.className = "mitchell-veil-hint";
      hint.textContent = activated
        ? "Click here or press Shift + Enter in the code cell above."
        : "Default output is hidden until you run this cell live.";

      veil.appendChild(btn);
      veil.appendChild(hint);
      outputDiv.appendChild(veil);
    });
  }

  /**
   * Prepare every notebook cell DOM node for Thebe, guaranteeing an exact 1-to-1
   * match between [data-executable] inputs and [data-output] containers even for
   * cells that have no pre-rendered outputs.
   */
  function prepareCellsForThebe() {
    // Remove any pre-activation helper pills & veils first so Thebe never captures them
    document.querySelectorAll(".mitchell-cell-activate-pill").forEach((el) => el.remove());
    stripOutputVeils();

    const cells = document.querySelectorAll("div.cell");
    cells.forEach((cell) => {
      const pre = cell.querySelector("div.cell_input pre") || cell.querySelector("pre");
      if (!pre) return;

      pre.setAttribute("data-executable", "true");
      // Thebe's bundled CodeMirror includes Python mode, which cleanly highlights
      // Julia # comments, single/triple-quoted strings, and numbers.
      pre.setAttribute("data-language", "python");
      pre.setAttribute("data-readonly", "false");

      let output = cell.querySelector("div.cell_output");
      if (!output) {
        output = document.createElement("div");
        output.className = "cell_output docutils container";
        cell.appendChild(output);
        cell.classList.add("mitchell-output-unlocked");
      }
      output.setAttribute("data-output", "true");

      // Remove sphinx-copybutton overlays so they don't clutter editable cells
      cell.querySelectorAll("button.copybtn").forEach((btn) => btn.remove());
    });
  }

  function createToolbar(opts) {
    const options = opts || {};
    const hasCodeCells = Boolean(options.hasCodeCells);
    const hasLabTarget = Boolean(options.hasLabTarget);
    const labTargetPath = options.labTargetPath || "";
    const labTargetLabel = options.labTargetLabel || "";
    const presentApi = options.presentApi || null;

    const bar = document.createElement("div");
    bar.id = "mitchell-live-toolbar";
    bar.className = "mitchell-live-toolbar";

    let cleanLabLabel = "";
    if (hasLabTarget) {
      const fallbackName = labTargetPath.split("/").pop() || "notebook";
      const rawLabel = labTargetLabel || `Open ${fallbackName} in JupyterLab`;
      cleanLabLabel = rawLabel.replace(/\s*↗\s*$/, "");
    }

    if (hasCodeCells) {
      bar.innerHTML = `
        <div class="mitchell-live-left">
          <button id="mitchell-launch-btn" type="button" class="mitchell-btn mitchell-btn-primary">
            ${ICONS.play}Activate Live Editable Julia Cells
          </button>
          <span id="mitchell-status-pill" class="mitchell-status-pill mitchell-status-idle">
            Static preview
          </span>
          <span id="mitchell-status-msg" class="mitchell-status-msg">
            Default outputs are blurred — launch your private Julia kernel and run each cell to see your results.
          </span>
        </div>
        <div class="mitchell-live-right">
          <button id="mitchell-failover-btn" type="button" class="mitchell-btn mitchell-btn-failover" style="display:none;" title="Switch to a healthy fallback compute server while preserving your code edits">
            ${ICONS.swap}Switch Server
          </button>
          <a class="mitchell-btn mitchell-btn-studio" href="${escapeHtml(getStudioUrl())}" title="Open this chapter in Split-Screen Studio (lessons on the left, live notebook on the right)">
            ${ICONS.split}Split-Screen Studio
          </a>
          <button id="mitchell-present-btn" type="button" class="mitchell-btn mitchell-btn-present" title="Present this chapter as interactive slides in class">
            ${ICONS.slides}Present Slides
          </button>
          <a id="mitchell-lab-link" class="mitchell-btn mitchell-btn-secondary" href="#" target="_blank" rel="noopener" style="display:none;">
            Open JupyterLab ↗
          </a>
          <button id="mitchell-reset-btn" type="button" class="mitchell-btn mitchell-btn-secondary" style="display:none;" title="Discard current container and start a fresh Julia workspace">
            ${ICONS.reset}Reset Session
          </button>
        </div>
      `;
    } else if (hasLabTarget) {
      bar.innerHTML = `
        <div class="mitchell-live-left">
          <button id="mitchell-launch-btn" type="button" class="mitchell-btn mitchell-btn-primary" title="Launch your private JupyterLab server on ${escapeHtml(labTargetPath)}">
            ${ICONS.play}${escapeHtml(cleanLabLabel)} ↗
          </button>
          <span id="mitchell-status-pill" class="mitchell-status-pill mitchell-status-idle">
            Ready to launch
          </span>
          <span id="mitchell-status-msg" class="mitchell-status-msg">
            Launch your private JupyterLab server (with failover across JLP → Server 2 → Server 3) to run each cell side-by-side.
          </span>
        </div>
        <div class="mitchell-live-right">
          <button id="mitchell-failover-btn" type="button" class="mitchell-btn mitchell-btn-failover" style="display:none;" title="Switch to a healthy fallback compute server">
            ${ICONS.swap}Switch Server
          </button>
          <a class="mitchell-btn mitchell-btn-studio" href="${escapeHtml(getStudioUrl())}" title="Open this chapter in Split-Screen Studio (lessons on the left, live notebook on the right)">
            ${ICONS.split}Split-Screen Studio
          </a>
          <button id="mitchell-present-btn" type="button" class="mitchell-btn mitchell-btn-present" title="Present this chapter as interactive slides in class">
            ${ICONS.slides}Present Slides
          </button>
          <a id="mitchell-lab-link" class="mitchell-btn mitchell-btn-secondary" href="#" target="_blank" rel="noopener" style="display:none;">
            Open JupyterLab ↗
          </a>
          <button id="mitchell-reset-btn" type="button" class="mitchell-btn mitchell-btn-secondary" style="display:none;" title="Discard current container and start a fresh JupyterLab workspace">
            ${ICONS.reset}Reset Session
          </button>
        </div>
      `;
    } else {
      bar.classList.add("mitchell-toolbar-nocode");
      bar.innerHTML = `
        <div class="mitchell-live-left">
          <span id="mitchell-status-pill" class="mitchell-status-pill mitchell-status-idle">Reading mode</span>
          <span id="mitchell-status-msg" class="mitchell-status-msg">
            Scroll to read at your own pace, or switch to full-screen Slide Mode for class.
          </span>
        </div>
        <div class="mitchell-live-right">
          <a class="mitchell-btn mitchell-btn-studio" href="${escapeHtml(getStudioUrl())}" title="Open this page in Split-Screen Studio">
            ${ICONS.split}Split-Screen Studio
          </a>
          <button id="mitchell-present-btn" type="button" class="mitchell-btn mitchell-btn-present" title="Present this page as full-screen slides">
            ${ICONS.slides}Present Slides
          </button>
        </div>
      `;
    }

    // Place sticky toolbar right at the top of the article so it stays visible while scrolling
    const article =
      document.querySelector("article.bd-article") ||
      document.querySelector("main#main-content") ||
      document.querySelector("main");
    if (article) {
      article.prepend(bar);
    }

    const presentBtn = bar.querySelector("#mitchell-present-btn");
    if (presentBtn && presentApi) {
      presentBtn.addEventListener("click", () => presentApi.enterPresentMode(0));
    }

    // Add a quick-activate/launch button in the top-right article header bar when applicable
    let headerBtn = null;
    if (hasCodeCells || hasLabTarget) {
      const headerRight = document.querySelector(".article-header-buttons");
      if (headerRight) {
        headerBtn = document.createElement("button");
        headerBtn.type = "button";
        headerBtn.id = "mitchell-header-launch-btn";
        headerBtn.className = "btn btn-sm mitchell-header-live-btn";
        if (hasCodeCells) {
          headerBtn.title = "Activate live editable Julia code cells";
          headerBtn.innerHTML = `${ICONS.play}Live Julia`;
        } else {
          headerBtn.title = `Launch private JupyterLab (${labTargetPath})`;
          headerBtn.innerHTML = `${ICONS.play}Live JupyterLab`;
        }
        headerRight.prepend(headerBtn);
      }
    }

    return {
      bar,
      hasCodeCells,
      hasLabTarget,
      labTargetPath,
      labTargetLabel: cleanLabLabel,
      launchBtn: bar.querySelector("#mitchell-launch-btn"),
      headerBtn,
      statusPill: bar.querySelector("#mitchell-status-pill"),
      statusMsg: bar.querySelector("#mitchell-status-msg"),
      failoverBtn: bar.querySelector("#mitchell-failover-btn"),
      labLink: bar.querySelector("#mitchell-lab-link"),
      resetBtn: bar.querySelector("#mitchell-reset-btn"),
    };
  }

  function addPreActivationCellPills(onActivate) {
    document.querySelectorAll("div.cell").forEach((cell) => {
      const inputDiv = cell.querySelector("div.cell_input");
      if (!inputDiv) return;
      const pill = document.createElement("button");
      pill.type = "button";
      pill.className = "mitchell-cell-activate-pill";
      pill.innerHTML = `${ICONS.play}Click to edit &amp; run live in Julia`;
      pill.addEventListener("click", onActivate);
      inputDiv.appendChild(pill);
    });
  }

  function setStatus(ui, state, pillText, message) {
    if (!ui || !ui.statusPill || !ui.statusMsg) return;
    ui.statusPill.className = `mitchell-status-pill mitchell-status-${state}`;
    ui.statusPill.textContent = pillText;
    ui.statusMsg.textContent = message;
  }

  function readyStatusSummary(serverInfo, restoredEditsCount) {
    const srvName = serverInfo ? serverInfo.serverName : "JLP";
    const pill = serverInfo && serverInfo.isFallback ? `Julia Ready · ${srvName}` : "Julia Ready";
    const baseMsg =
      serverInfo && serverInfo.isFallback
        ? `Connected to fallback server ${srvName} (${serverInfo.primaryName || "JLP"} unavailable). Run each cell below (Shift + Enter or click Run).`
        : `Connected to ${srvName} — run each cell below (Shift + Enter or click Run) to reveal its live output.`;
    const suffix =
      restoredEditsCount > 0 ? " Your live code edits were preserved." : "";
    return { pill, msg: baseMsg + suffix };
  }

  function readyLabSummary(serverInfo, targetPath) {
    const srvName = serverInfo ? serverInfo.serverName : "JLP";
    const pill = `JupyterLab Ready · ${srvName}`;
    const fileLabel = targetPath ? targetPath.split("/").pop() : "";
    const targetDesc = fileLabel ? ` (${fileLabel})` : "";
    const msg =
      serverInfo && serverInfo.isFallback
        ? `Connected to fallback server ${srvName} (${serverInfo.primaryName || "JLP"} unavailable). Click Open JupyterLab ↗${targetDesc} anytime.`
        : `Connected to ${srvName} — click Open JupyterLab ↗${targetDesc} anytime to switch to your private workspace.`;
    return { pill, msg };
  }

  async function switchToFallbackServer(ui, targetServer) {
    if (!targetServer || !targetServer.url) return;
    if (healthMonitor) {
      healthMonitor.stop();
      healthMonitor = null;
    }
    if (ui.failoverBtn) {
      ui.failoverBtn.disabled = true;
      ui.failoverBtn.innerHTML = `${ICONS.spinner}Switching to ${targetServer.serverName}…`;
    }
    setStatus(
      ui,
      "loading",
      "Switching Server…",
      ui.hasCodeCells
        ? `Saving your code edits and connecting to fallback server ${targetServer.serverName}…`
        : `Connecting to fallback server ${targetServer.serverName}…`
    );
    const edits = FAILOVER ? FAILOVER.captureCodeMirrorEdits() : [];
    if (FAILOVER) {
      FAILOVER.saveFailoverState({
        pathname: window.location.pathname,
        preferredUrl: targetServer.url,
        fromServerName: activeServer ? activeServer.serverName : "JLP",
        edits,
      });
    }
    await stopSavedSessions(activeSessionCreds);
    clearSavedSessions();
    window.location.reload();
  }

  function startSessionHealthMonitor(ui, serverInfo) {
    if (!FAILOVER || !serverInfo) return;
    if (healthMonitor) {
      healthMonitor.stop();
      healthMonitor = null;
    }
    healthMonitor = FAILOVER.createHealthMonitor({
      server: serverInfo.server,
      servers: KERNEL_SERVERS,
      intervalMs: 30000,
      consecutiveFailures: 2,
      onDisconnect: ({ fallback }) => {
        pendingFallbackTarget = fallback || null;
        const downName = serverInfo.serverName || "Compute server";
        if (ui.headerBtn) {
          ui.headerBtn.classList.remove("is-ready");
          ui.headerBtn.disabled = false;
          ui.headerBtn.innerHTML = `${ICONS.swap}Switch Server`;
        }
        if (fallback) {
          if (ui.failoverBtn) {
            ui.failoverBtn.disabled = false;
            ui.failoverBtn.innerHTML = `${ICONS.swap}Switch to ${fallback.serverName}`;
            ui.failoverBtn.style.display = "inline-flex";
          }
          const preserveSuffix = ui.hasCodeCells ? " (your code edits are preserved)" : "";
          setStatus(
            ui,
            "error",
            `${downName} Offline`,
            `${downName} appears offline or disconnected. ${fallback.serverName} is online — click Switch to ${fallback.serverName} to continue${preserveSuffix}.`
          );
        } else {
          if (ui.failoverBtn) {
            ui.failoverBtn.style.display = "none";
          }
          setStatus(
            ui,
            "error",
            "Servers Offline",
            `${downName} appears offline and no fallback servers responded. Please wait a moment and click Reset Session.`
          );
        }
      },
      onRecover: () => {
        pendingFallbackTarget = null;
        if (ui.failoverBtn) {
          ui.failoverBtn.style.display = "none";
        }
        if (ui.hasCodeCells) {
          if (ui.headerBtn) {
            ui.headerBtn.classList.add("is-ready");
            ui.headerBtn.disabled = true;
            ui.headerBtn.innerHTML = `${ICONS.check}Julia Live`;
          }
          const summary = readyStatusSummary(serverInfo, 0);
          setStatus(ui, "ready", summary.pill, summary.msg);
        } else {
          if (ui.headerBtn) {
            ui.headerBtn.classList.add("is-ready");
            ui.headerBtn.disabled = false;
            ui.headerBtn.innerHTML = `${ICONS.check}JupyterLab Ready`;
          }
          const summary = readyLabSummary(serverInfo, ui.labTargetPath);
          setStatus(ui, "ready", summary.pill, summary.msg);
        }
      },
    });
    healthMonitor.start();
  }

  function applyDirectLabReadyUI(ui, creds, serverInfo, targetPath) {
    activeSessionCreds = creds;
    activeServer = serverInfo;
    labReady = true;

    const effectivePath = targetPath || (ui ? ui.labTargetPath : "");
    const targetUrl = buildLabUrl(creds.baseUrl, creds.token, effectivePath);

    if (ui && ui.labLink) {
      ui.labLink.href = targetUrl;
      ui.labLink.style.display = "inline-flex";
    }
    if (ui && ui.resetBtn) {
      ui.resetBtn.style.display = "inline-flex";
    }
    if (ui && !ui.hasCodeCells) {
      if (ui.launchBtn) {
        ui.launchBtn.style.display = "none";
      }
      if (ui.headerBtn) {
        ui.headerBtn.disabled = false;
        ui.headerBtn.classList.add("is-ready");
        ui.headerBtn.innerHTML = `${ICONS.check}JupyterLab Ready`;
      }
      const summary = readyLabSummary(serverInfo, effectivePath);
      setStatus(ui, "ready", summary.pill, summary.msg);
    } else if (ui && ui.hasCodeCells && !activated) {
      if (ui.launchBtn) {
        ui.launchBtn.disabled = false;
        ui.launchBtn.innerHTML = `${ICONS.play}Activate Live Editable Julia Cells`;
      }
      if (ui.headerBtn) {
        ui.headerBtn.disabled = false;
        ui.headerBtn.innerHTML = `${ICONS.play}Live Julia`;
      }
      const summary = readyLabSummary(serverInfo, effectivePath);
      setStatus(ui, "ready", summary.pill, summary.msg);
    }

    startSessionHealthMonitor(ui, serverInfo);
    return targetUrl;
  }

  function navigateLabWindow(labWin, targetUrl, autoOpenTab) {
    if (labWin) {
      try {
        labWin.opener = null;
        labWin.location.href = targetUrl;
        return;
      } catch (_err) {
        // Fallback below
      }
    }
    if (autoOpenTab) {
      window.open(targetUrl, "_blank", "noopener");
    }
  }

  /**
   * Launch or reuse an isolated JupyterLab container via the Mitchell Binder SSE
   * spawner (with 3-server failover) and open a target notebook directly.
   */
  async function launchDirectJupyterLab(ui, targetPath, opts) {
    const options = opts || {};
    const autoOpenTab = options.autoOpenTab !== false;
    const reuseOnly = Boolean(options.reuseOnly);
    const pendingFailover = options.pendingFailover || null;
    const triggerEl = options.triggerEl || null;
    const effectivePath = (targetPath || (ui && ui.labTargetPath) || "").trim();

    if (labLaunching) return;

    // Open blank tab synchronously on user click to prevent popup blockers
    let labWin = null;
    if (autoOpenTab) {
      labWin = window.open("about:blank", "_blank");
      if (labWin) {
        try {
          labWin.document.title = "Starting JupyterLab…";
          labWin.document.body.innerHTML =
            '<div style="font-family:system-ui,-apple-system,sans-serif;max-width:520px;margin:4rem auto;padding:1.5rem;border:1px solid #cbd5e1;border-radius:12px;background:#f8fafc;color:#0f172a;">' +
            '<h2 style="margin:0 0 0.5rem 0;font-size:1.25rem;">Starting your private Mitchell Lab JupyterLab session…</h2>' +
            '<p style="margin:0;color:#475569;font-size:0.95rem;">Checking compute server availability and preparing your workspace. You will be redirected automatically in a few seconds.</p>' +
            "</div>";
        } catch (_err) {
          // Ignore document write restrictions
        }
      }
    }

    labLaunching = true;
    const origTriggerHtml = triggerEl ? triggerEl.innerHTML : "";
    const origTriggerDisabled = triggerEl ? triggerEl.disabled : false;
    if (triggerEl) {
      triggerEl.disabled = true;
      triggerEl.innerHTML = `${ICONS.spinner}Launching JupyterLab…`;
    }

    if (ui && ui.failoverBtn) {
      ui.failoverBtn.style.display = "none";
    }
    if (!reuseOnly && ui) {
      if (!ui.hasCodeCells && ui.launchBtn) {
        ui.launchBtn.disabled = true;
        ui.launchBtn.innerHTML = `${ICONS.spinner}Starting JupyterLab…`;
      }
      if (!ui.hasCodeCells && ui.headerBtn) {
        ui.headerBtn.disabled = true;
        ui.headerBtn.innerHTML = `${ICONS.spinner}Starting…`;
      }
      setStatus(
        ui,
        "loading",
        "Checking servers…",
        "Checking for an existing workspace or available compute server (JLP → fallback servers)…"
      );
    }

    try {
      const queryOverride = FAILOVER ? FAILOVER.readQueryOverride(KERNEL_SERVERS) : null;

      // 1. Reuse any healthy saved session unless switching due to failover or explicit server override
      if (!pendingFailover) {
        const savedTargets = collectSavedSessions(activeSessionCreds);
        for (const t of savedTargets) {
          if (queryOverride) {
            const overrideOrigin = FAILOVER
              ? FAILOVER.normalizeOrigin(queryOverride.url)
              : queryOverride.url.replace(/\/+$/, "");
            if (overrideOrigin && overrideOrigin !== t.origin) continue;
          }
          const ok = await probeSessionStatus(t, 3000);
          if (ok) {
            const baseUrl = normalizeBaseUrl(`${t.origin}/user/${t.sid}/`);
            const creds = { baseUrl, token: t.token };
            const serverInfo = resolveServerInfoByOrigin(t.origin);
            persistDirectSession(baseUrl, t.token, "");
            const targetUrl = applyDirectLabReadyUI(ui, creds, serverInfo, effectivePath);
            navigateLabWindow(labWin, targetUrl, autoOpenTab);
            return;
          }
        }
      }

      // If this was only a silent page-load resume check, stop here without launching a container
      if (reuseOnly) {
        clearSavedSessions();
        return;
      }

      // 2. No healthy saved session: spawn via Binder SSE with failover
      clearSavedSessions();
      const preferredUrl =
        (pendingFailover && pendingFailover.preferredUrl) ||
        (queryOverride && queryOverride.url) ||
        "";
      const failedUrls = [];
      let creds = null;
      let chosenSelection = null;
      let spawnError = "";

      while (failedUrls.length < KERNEL_SERVERS.length) {
        let selection;
        if (FAILOVER) {
          selection = await FAILOVER.selectServerForLaunch({
            servers: KERNEL_SERVERS,
            preferredUrl: failedUrls.length === 0 ? preferredUrl : "",
            excludeUrls: failedUrls,
            timeoutMs: 3000,
          });
        } else {
          const fallbackSrv = KERNEL_SERVERS.find((s) => !failedUrls.includes(s.url));
          selection = {
            selected: fallbackSrv
              ? {
                  server: fallbackSrv,
                  url: fallbackSrv.url,
                  serverName: fallbackSrv.name,
                  imageId: "",
                  ok: true,
                }
              : null,
            probes: [],
            isFallback: Boolean(fallbackSrv && fallbackSrv.url !== KERNEL_SERVERS[0].url),
            savedServerDown: false,
            primaryName: KERNEL_SERVERS[0].name,
          };
        }

        if (!selection.selected) {
          const checkedNames = KERNEL_SERVERS.map((s) => s.name).join(", ");
          throw new Error(
            spawnError ||
              `None of our compute servers (${checkedNames}) responded. Please try again in a minute.`
          );
        }

        const target = selection.selected;
        const targetInfo = {
          server: target.server,
          url: target.url,
          serverName: target.serverName,
          imageId: target.imageId || "",
          isFallback: selection.isFallback,
          primaryName: selection.primaryName || KERNEL_SERVERS[0].name,
        };
        activeServer = targetInfo;

        setStatus(
          ui,
          "loading",
          selection.isFallback
            ? `Fallback: ${target.serverName}…`
            : `Starting (${target.serverName})…`,
          selection.isFallback
            ? `${targetInfo.primaryName} is unavailable — starting JupyterLab on fallback server ${target.serverName}…`
            : `Starting your isolated JupyterLab workspace on ${target.serverName}…`
        );

        try {
          const buildUrl = `${target.url}/build/${BINDER_CONFIG.repoProvider}/${BINDER_CONFIG.repo}/${BINDER_CONFIG.ref}`;
          const resp = await fetch(buildUrl, {
            method: "GET",
            headers: { Accept: "text/event-stream" },
            cache: "no-store",
          });
          if (!resp.ok || !resp.body) {
            throw new Error(`HTTP ${resp.status} from ${target.serverName}`);
          }

          const reader = resp.body.getReader();
          const decoder = new TextDecoder("utf-8");
          let buffer = "";
          let readyCreds = null;

          const processLine = (line) => {
            const trimmed = line.trim();
            if (!trimmed.startsWith("data:")) return;
            const jsonStr = trimmed.slice(5).trim();
            if (!jsonStr) return;
            let msg;
            try {
              msg = JSON.parse(jsonStr);
            } catch (_parseErr) {
              return;
            }
            if (!msg || typeof msg !== "object") return;
            if (msg.phase === "failed") {
              throw new Error(msg.message || `Server ${target.serverName} failed to start.`);
            }
            if (msg.phase === "ready") {
              const readyUrl = normalizeBaseUrl(msg.url);
              if (!readyUrl) {
                throw new Error(`Server ${target.serverName} returned an empty session URL.`);
              }
              readyCreds = { baseUrl: readyUrl, token: String(msg.token || "") };
              return;
            }
            if (msg.message) {
              setStatus(
                ui,
                "loading",
                `Starting (${target.serverName})…`,
                msg.message
              );
            }
          };

          while (!readyCreds) {
            const { value, done } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            const lines = buffer.split(/\r?\n/);
            buffer = lines.pop() || "";
            for (const line of lines) {
              processLine(line);
              if (readyCreds) break;
            }
          }
          if (!readyCreds && buffer.trim()) {
            processLine(buffer);
          }
          try {
            reader.cancel().catch(() => {});
          } catch (_cancelErr) {
            // Ignore stream cancel errors
          }

          if (!readyCreds) {
            throw new Error(`Stream ended before ${target.serverName} reported ready.`);
          }

          creds = readyCreds;
          chosenSelection = targetInfo;
          break;
        } catch (attemptErr) {
          console.warn(
            `[mitchell-thebe] Direct JupyterLab launch on ${target.serverName} (${target.url}) failed:`,
            attemptErr
          );
          spawnError = (attemptErr && attemptErr.message) || spawnError;
          failedUrls.push(target.url);
          clearSavedSessions();
          if (failedUrls.length >= KERNEL_SERVERS.length) {
            throw attemptErr;
          }
          setStatus(
            ui,
            "loading",
            "Trying fallback…",
            `${target.serverName} could not start JupyterLab — trying the next available server…`
          );
        }
      }

      if (!creds || !chosenSelection) {
        throw new Error(spawnError || "Could not connect to any compute server.");
      }

      persistDirectSession(creds.baseUrl, creds.token, chosenSelection.imageId);
      const targetUrl = applyDirectLabReadyUI(ui, creds, chosenSelection, effectivePath);
      navigateLabWindow(labWin, targetUrl, autoOpenTab);
    } catch (err) {
      console.error("[mitchell-thebe] Direct JupyterLab launch failed:", err);
      const detail =
        (err && err.message) || "Could not reach any Mitchell Lab compute server.";
      if (ui && !ui.hasCodeCells) {
        if (ui.launchBtn) {
          ui.launchBtn.disabled = false;
          ui.launchBtn.innerHTML = `${ICONS.play}Retry ${escapeHtml(ui.labTargetLabel || "JupyterLab")} ↗`;
        }
        if (ui.headerBtn) {
          ui.headerBtn.disabled = false;
          ui.headerBtn.innerHTML = `${ICONS.play}Retry JupyterLab`;
        }
        if (ui.resetBtn) {
          ui.resetBtn.style.display = "inline-flex";
        }
      }
      setStatus(ui, "error", "Connection Failed", detail);
      if (labWin) {
        try {
          labWin.document.title = "JupyterLab Launch Failed";
          labWin.document.body.innerHTML =
            `<div style="font-family:system-ui,-apple-system,sans-serif;max-width:520px;margin:4rem auto;padding:1.5rem;border:1px solid #fca5a5;border-radius:12px;background:#fef2f2;color:#991b1b;">` +
            `<h2 style="margin:0 0 0.5rem 0;font-size:1.25rem;">Could not start JupyterLab</h2>` +
            `<p style="margin:0;font-size:0.95rem;">${escapeHtml(detail)}</p>` +
            `</div>`;
        } catch (_e) {
          // Ignore document write restrictions
        }
      }
    } finally {
      labLaunching = false;
      if (triggerEl) {
        triggerEl.disabled = origTriggerDisabled;
        triggerEl.innerHTML = origTriggerHtml;
      }
    }
  }

  async function activateThebe(ui, pendingFailover) {
    if (activating || activated) return;
    const retryActivate = () => activateThebe(ui);
    activating = true;
    ui.launchBtn.disabled = true;
    ui.launchBtn.innerHTML = `${ICONS.spinner}Connecting to Julia…`;
    if (ui.headerBtn) {
      ui.headerBtn.disabled = true;
      ui.headerBtn.innerHTML = `${ICONS.spinner}Connecting…`;
    }
    if (ui.failoverBtn) {
      ui.failoverBtn.style.display = "none";
    }
    mountOutputVeils(retryActivate);
    setStatus(
      ui,
      "loading",
      "Checking servers…",
      "Checking compute server availability (JLP → fallback servers)…"
    );

    lastServerError = "";
    try {
      loadStylesheet(THEBE_CSS_URL);
      await loadScript(THEBE_JS_URL);

      const queryOverride = FAILOVER ? FAILOVER.readQueryOverride(KERNEL_SERVERS) : null;
      const preferredUrl =
        (pendingFailover && pendingFailover.preferredUrl) ||
        (queryOverride && queryOverride.url) ||
        "";

      if (!thebeEventsBound && window.thebe && window.thebe.events) {
        thebeEventsBound = true;
        window.thebe.events.on("status", (_evt, data) => {
          if (data && data.subject === "cell") {
            if (data.status === "executing" || data.status === "idle") {
              unlockCellOutputById(data.id, data.object);
            }
            return;
          }
          const msg = data && data.message ? data.message : "";
          const status = data && data.status ? data.status : "launching";
          if (activated && (status === "dead" || status === "disconnected" || status === "failed")) {
            if (healthMonitor) {
              healthMonitor.checkNow(true);
            }
            return;
          }
          if (status === "failed") {
            if (msg) lastServerError = msg;
          } else if (status === "ready") {
            const summary = readyStatusSummary(activeServer, 0);
            setStatus(ui, "ready", summary.pill, summary.msg);
          } else if (!activated) {
            const srvLabel = activeServer ? ` (${activeServer.serverName})` : "";
            setStatus(ui, "loading", `Launching${srvLabel}…`, msg || `Status: ${status}`);
          }
        });

        window.thebe.events.on("error", (_evt, data) => {
          if (data && data.subject === "cell") {
            unlockCellOutputById(data.id, data.object);
            return;
          }
          const msg = (data && data.message) || lastServerError || "Failed to connect to Julia kernel server.";
          lastServerError = msg;
          if (activated && healthMonitor) {
            healthMonitor.checkNow(true);
          }
        });
      }

      const failedUrls = [];
      let result = null;
      let chosenSelection = null;

      while (failedUrls.length < KERNEL_SERVERS.length) {
        const savedOrigin = hasSavedSession() ? getSavedSessionOrigin() : "";
        let selection;
        if (FAILOVER) {
          selection = await FAILOVER.selectServerForLaunch({
            servers: KERNEL_SERVERS,
            savedSessionOrigin: savedOrigin,
            preferredUrl: failedUrls.length === 0 ? preferredUrl : "",
            excludeUrls: failedUrls,
            timeoutMs: 3000,
          });
        } else {
          const fallbackSrv = KERNEL_SERVERS.find((s) => !failedUrls.includes(s.url));
          selection = {
            selected: fallbackSrv
              ? { server: fallbackSrv, url: fallbackSrv.url, serverName: fallbackSrv.name, imageId: "", ok: true }
              : null,
            probes: [],
            isFallback: Boolean(fallbackSrv && fallbackSrv.url !== KERNEL_SERVERS[0].url),
            savedServerDown: false,
            primaryName: KERNEL_SERVERS[0].name,
          };
        }

        if (!selection.selected) {
          const checkedNames = KERNEL_SERVERS.map((s) => s.name).join(", ");
          throw new Error(
            lastServerError ||
              `None of our compute servers (${checkedNames}) responded. Please try again in a minute.`
          );
        }

        const target = selection.selected;
        const targetInfo = {
          server: target.server,
          url: target.url,
          serverName: target.serverName,
          imageId: target.imageId || "",
          isFallback: selection.isFallback,
          primaryName: selection.primaryName || KERNEL_SERVERS[0].name,
        };
        activeServer = targetInfo;

        // Clear dead or mismatched saved sessions before connecting to the chosen server
        if (hasSavedSession()) {
          let savedImageId = "";
          try {
            savedImageId = window.localStorage.getItem(IMAGE_ID_KEY) || "";
          } catch (_e) {
            savedImageId = "";
          }
          const switchingOrigin = savedOrigin && savedOrigin !== target.url;
          const imageUpdated = target.imageId && savedImageId && savedImageId !== target.imageId;
          if (selection.savedServerDown || switchingOrigin || imageUpdated) {
            setStatus(
              ui,
              "loading",
              selection.savedServerDown ? "Failing over…" : "Updating…",
              selection.savedServerDown
                ? `Previous compute server is offline — launching a fresh session on ${target.serverName}…`
                : `Launching a fresh Julia workspace on ${target.serverName}…`
            );
            if (!selection.savedServerDown) {
              await stopSavedSessions();
            }
            clearSavedSessions();
          }
        }

        setStatus(
          ui,
          "loading",
          selection.isFallback ? `Fallback: ${target.serverName}…` : `Connecting (${target.serverName})…`,
          selection.isFallback
            ? `${targetInfo.primaryName} is unavailable — connecting to fallback server ${target.serverName}…`
            : `Loading interactive editor and connecting to ${target.serverName}…`
        );

        prepareCellsForThebe();
        lastServerError = "";

        try {
          const attemptResult = await window.thebe.bootstrap({
            useBinder: true,
            requestKernel: true,
            predefinedOutput: true,
            mountStatusWidget: false,
            mountActivateWidget: false,
            mountRunButton: true,
            mountRunAllButton: true,
            mountRestartButton: true,
            mountRestartAllButton: true,
            selector: "[data-executable]",
            outputSelector: "[data-output]",
            binderOptions: Object.assign({}, BINDER_CONFIG, { binderUrl: target.url }),
            kernelOptions: {
              kernelName: "julia",
              path: "/",
            },
            savedSessionOptions: {
              enabled: true,
              maxAge: 7200,
              storagePrefix: STORAGE_PREFIX,
            },
            codeMirrorConfig: {
              theme: "default",
              mode: "python",
              readOnly: false,
              lineNumbers: true,
              autoRefresh: true,
              matchBrackets: true,
            },
          });

          const credsCheck = extractServerCredentials(attemptResult);
          if (!attemptResult || (!credsCheck && lastServerError)) {
            throw new Error(lastServerError || `Failed to launch kernel on ${target.serverName}`);
          }

          result = attemptResult;
          chosenSelection = targetInfo;
          break;
        } catch (attemptErr) {
          console.warn(
            `[mitchell-thebe] Launch on ${target.serverName} (${target.url}) failed:`,
            attemptErr
          );
          failedUrls.push(target.url);
          clearSavedSessions();
          if (failedUrls.length >= KERNEL_SERVERS.length) {
            throw attemptErr;
          }
          setStatus(
            ui,
            "loading",
            "Trying fallback…",
            `${target.serverName} could not start a kernel — trying the next available server…`
          );
        }
      }

      if (!result || !chosenSelection) {
        throw new Error(lastServerError || "Could not connect to any compute server.");
      }

      if (chosenSelection.imageId) {
        try {
          window.localStorage.setItem(IMAGE_ID_KEY, chosenSelection.imageId);
        } catch (_e) {
          // Ignore storage restrictions
        }
      }

      let restoredEditsCount = 0;
      if (FAILOVER && pendingFailover && Array.isArray(pendingFailover.edits)) {
        restoredEditsCount = FAILOVER.restoreCodeMirrorEdits(pendingFailover.edits);
      }

      activated = true;
      activating = false;
      activeServer = chosenSelection;
      ui.launchBtn.style.display = "none";
      if (ui.headerBtn) {
        ui.headerBtn.innerHTML = `${ICONS.check}Julia Live`;
        ui.headerBtn.classList.add("is-ready");
      }
      ui.resetBtn.style.display = "inline-flex";
      const summary = readyStatusSummary(chosenSelection, restoredEditsCount);
      setStatus(ui, "ready", summary.pill, summary.msg);
      mountOutputVeils(retryActivate);
      startSessionHealthMonitor(ui, chosenSelection);

      const creds = extractServerCredentials(result);
      if (creds) {
        activeSessionCreds = creds;
        let currentLabUrl = buildLabUrl(creds.baseUrl, creds.token, null);
        ui.labLink.href = currentLabUrl;
        ui.labLink.style.display = "inline-flex";

        // Pre-sync the current tutorial notebook into /home/jovyan/work in the background
        // so even middle-click / right-click opens JupyterLab directly on this task.
        syncCurrentNotebookToServer(creds).then((nbName) => {
          if (nbName) {
            currentLabUrl = buildLabUrl(creds.baseUrl, creds.token, nbName);
            ui.labLink.href = currentLabUrl;
          }
        });

        // On normal click, open a tab synchronously (avoids popup blockers), sync any
        // latest live edits from the CodeMirror cells, and navigate into JupyterLab.
        if (!activeLabLinkBound) {
          activeLabLinkBound = true;
          ui.labLink.addEventListener("click", async (evt) => {
            if (evt.metaKey || evt.ctrlKey || evt.shiftKey || evt.altKey || evt.button !== 0) {
              return;
            }
            evt.preventDefault();
            const liveCreds = activeSessionCreds || creds;
            const labWin = window.open("about:blank", "_blank");
            if (labWin) {
              try {
                labWin.document.title = "Opening JupyterLab…";
                labWin.document.body.innerHTML =
                  '<p style="font-family:system-ui,sans-serif;padding:2rem;color:#334155;">Syncing your current tutorial notebook and opening JupyterLab…</p>';
              } catch (_e) {
                // Ignore cross-origin/document errors
              }
            }
            const nbName = await syncCurrentNotebookToServer(liveCreds);
            const targetUrl = buildLabUrl(liveCreds.baseUrl, liveCreds.token, nbName);
            currentLabUrl = targetUrl;
            ui.labLink.href = targetUrl;
            if (labWin) {
              labWin.opener = null;
              labWin.location.href = targetUrl;
            } else {
              window.open(targetUrl, "_blank", "noopener");
            }
          });
        }
      }
    } catch (err) {
      console.error("[mitchell-thebe] Activation failed:", err);
      activating = false;
      ui.launchBtn.disabled = false;
      ui.launchBtn.innerHTML = `${ICONS.play}Retry Connection`;
      if (ui.headerBtn) {
        ui.headerBtn.disabled = false;
        ui.headerBtn.innerHTML = `${ICONS.play}Retry Julia`;
      }
      ui.resetBtn.style.display = "inline-flex";
      const detail =
        lastServerError ||
        (err && err.message) ||
        "Could not reach any Mitchell Lab compute server.";
      setStatus(ui, "error", "Connection Failed", detail);
      mountOutputVeils(retryActivate);
    }
  }

  /**
   * Extract normalized { baseUrl, token } for the active Jupyter Server session.
   */
  function extractServerCredentials(result) {
    const server = result && result.server ? result.server : null;
    if (!server) return null;

    const rawUrl =
      server.userServerUrl ||
      (server.settings && server.settings.baseUrl) ||
      (server.config && server.config.baseUrl) ||
      "";
    if (!rawUrl) return null;

    try {
      const parsed = new URL(rawUrl, window.location.href);
      const basePath = parsed.pathname.replace(/\/+$/, "") + "/";
      const baseUrl = `${parsed.origin}${basePath}`;
      let token =
        parsed.searchParams.get("token") ||
        (server.settings && server.settings.token) ||
        (server.config && server.config.token) ||
        "";

      if (!token) {
        // Fallback: check Thebe's saved session record in localStorage
        for (let i = 0; i < window.localStorage.length; i++) {
          const k = window.localStorage.key(i);
          if (k && k.startsWith(STORAGE_PREFIX)) {
            const saved = JSON.parse(window.localStorage.getItem(k) || "{}");
            if (saved && saved.token) {
              token = saved.token;
              break;
            }
          }
        }
      }

      return { baseUrl, token };
    } catch (_err) {
      return null;
    }
  }

  function buildLabUrl(baseUrl, token, notebookName) {
    const normalizedBase = normalizeBaseUrl(baseUrl);
    const encodedPath = notebookName
      ? String(notebookName)
          .split("/")
          .filter(Boolean)
          .map(encodeURIComponent)
          .join("/")
      : "";
    const path = encodedPath ? `lab/tree/${encodedPath}` : "lab";
    const query = token ? `?token=${encodeURIComponent(token)}` : "";
    return `${normalizedBase}${path}${query}`;
  }

  /**
   * Locate the current page's source .ipynb URL (published by Jupyter Book under _sources/).
   */
  function findCurrentNotebookSource() {
    const dlLink = document.querySelector('a[href$=".ipynb"]');
    if (!dlLink) return null;
    try {
      const url = new URL(dlLink.getAttribute("href"), window.location.href);
      const filename = decodeURIComponent(url.pathname.split("/").pop() || "");
      if (!filename.endsWith(".ipynb")) return null;
      return { url: url.href, filename };
    } catch (_err) {
      return null;
    }
  }

  /**
   * Upload the current tutorial page's .ipynb (with any live CodeMirror edits merged in)
   * into the user's running JupyterLab workspace (/home/jovyan/work/<filename>).
   */
  async function syncCurrentNotebookToServer(creds) {
    const sourceInfo = findCurrentNotebookSource();
    if (!sourceInfo || !creds || !creds.baseUrl) return null;

    try {
      const resp = await fetch(sourceInfo.url);
      if (!resp.ok) return null;
      const nb = await resp.json();

      // Merge any live edits the student has already made in the in-page CodeMirror cells
      if (Array.isArray(nb.cells)) {
        const liveEditors = Array.from(document.querySelectorAll(".thebelab-cell .CodeMirror, .thebe-cell .CodeMirror"))
          .map((el) => (el.CodeMirror ? el.CodeMirror.getValue() : null))
          .filter((val) => val !== null);
        const codeCells = nb.cells.filter((c) => c && c.cell_type === "code");
        if (liveEditors.length > 0 && liveEditors.length === codeCells.length) {
          codeCells.forEach((cell, idx) => {
            cell.source = liveEditors[idx];
          });
        }
      }

      // Ensure JupyterLab opens the notebook directly on our precompiled Julia kernel
      nb.metadata = nb.metadata || {};
      nb.metadata.kernelspec = {
        display_name: "Julia",
        language: "julia",
        name: "julia",
      };

      const putUrl = `${creds.baseUrl}api/contents/${encodeURIComponent(sourceInfo.filename)}${
        creds.token ? `?token=${encodeURIComponent(creds.token)}` : ""
      }`;
      const putResp = await fetch(putUrl, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "notebook",
          format: "json",
          content: nb,
        }),
      });
      return putResp.ok ? sourceInfo.filename : null;
    } catch (err) {
      console.warn("[mitchell-thebe] Could not sync notebook to JupyterLab:", err);
      return null;
    }
  }

  runWhenReady(() => {
    wireSidebarToggles();
    const presentApi = wirePresentMode();

    const cells = document.querySelectorAll("div.cell");
    const hasCodeCells = cells.length > 0;

    const labTargetEl = document.querySelector(".mitchell-lab-target[data-lab-path]");
    const labTargetPath = labTargetEl
      ? (labTargetEl.getAttribute("data-lab-path") || "").trim()
      : "";
    const labTargetLabel = labTargetEl
      ? (labTargetEl.getAttribute("data-lab-label") || "").trim()
      : "";
    const hasLabTarget = Boolean(labTargetPath);

    if (hasCodeCells) {
      initPredefinedOutputLock();
    }

    const ui = createToolbar({
      hasCodeCells,
      hasLabTarget,
      labTargetPath,
      labTargetLabel,
      presentApi,
    });

    // Support inline JupyterLab trigger buttons inside markdown or .ipynb HTML blocks
    document.addEventListener("click", (evt) => {
      const targetEl = evt.target instanceof Element ? evt.target : evt.target.parentElement;
      if (!targetEl) return;
      const inlineBtn = targetEl.closest(".mitchell-open-lab-inline[data-lab-path]");
      if (!inlineBtn) return;
      evt.preventDefault();
      const targetPath = (inlineBtn.getAttribute("data-lab-path") || "").trim();
      if (!targetPath) return;
      launchDirectJupyterLab(ui, targetPath, { triggerEl: inlineBtn });
    });

    if (ui.failoverBtn) {
      ui.failoverBtn.addEventListener("click", () => {
        if (pendingFallbackTarget) {
          switchToFallbackServer(ui, pendingFallbackTarget);
        }
      });
    }

    if (ui.resetBtn) {
      ui.resetBtn.addEventListener("click", async () => {
        if (healthMonitor) {
          healthMonitor.stop();
          healthMonitor = null;
        }
        ui.resetBtn.disabled = true;
        ui.resetBtn.innerHTML = `${ICONS.spinner}Resetting…`;
        await stopSavedSessions(activeSessionCreds);
        clearSavedSessions();
        window.location.reload();
      });
    }

    const pendingFailover = FAILOVER
      ? FAILOVER.consumeFailoverState(window.location.pathname)
      : null;

    if (hasCodeCells) {
      const triggerActivate = () => activateThebe(ui);
      ui.launchBtn.addEventListener("click", triggerActivate);
      if (ui.headerBtn) {
        ui.headerBtn.addEventListener("click", () => {
          if ((activated || labReady) && pendingFallbackTarget) {
            switchToFallbackServer(ui, pendingFallbackTarget);
          } else {
            triggerActivate();
          }
        });
      }

      addPreActivationCellPills(triggerActivate);
      mountOutputVeils(triggerActivate);

      // Auto-connect if returning from a mid-session failover OR if the student
      // already launched a Julia session on another chapter.
      if (pendingFailover) {
        activateThebe(ui, pendingFailover);
      } else if (hasSavedSession()) {
        activateThebe(ui);
      }
    } else if (hasLabTarget) {
      const triggerLabLaunch = () => launchDirectJupyterLab(ui, labTargetPath);
      if (ui.launchBtn) {
        ui.launchBtn.addEventListener("click", triggerLabLaunch);
      }
      if (ui.headerBtn) {
        ui.headerBtn.addEventListener("click", () => {
          if (labReady && pendingFallbackTarget) {
            switchToFallbackServer(ui, pendingFallbackTarget);
          } else {
            triggerLabLaunch();
          }
        });
      }

      if (pendingFailover) {
        launchDirectJupyterLab(ui, labTargetPath, {
          autoOpenTab: false,
          pendingFailover,
        });
      } else if (hasSavedSession()) {
        launchDirectJupyterLab(ui, labTargetPath, {
          autoOpenTab: false,
          reuseOnly: true,
        });
      }
    }
  });
})();
