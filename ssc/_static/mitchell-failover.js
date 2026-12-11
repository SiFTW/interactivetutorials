/**
 * Mitchell Lab Multi-Server Failover Engine
 *
 * Manages automatic primary-first server selection, capacity-aware failover,
 * mid-session disconnect detection, and live CodeMirror edit preservation across
 * our 3 Ubuntu compute servers:
 *   1. JLP      (primary)   -> https://kernels.mitchell.science
 *   2. Server 2 (fallback)  -> https://kernels2.mitchell.science
 *   3. Server 3 (fallback)  -> https://kernels3.mitchell.science
 *
 * Works both in the browser (exposes window.MitchellFailover) and in Node.js
 * (module.exports) for automated unit testing.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.MitchellFailover = factory();
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const DEFAULT_SERVERS = Object.freeze([
    Object.freeze({ id: "jlp", name: "JLP", url: "https://kernels.mitchell.science" }),
    Object.freeze({ id: "server2", name: "Server 2", url: "https://kernels2.mitchell.science" }),
    Object.freeze({ id: "server3", name: "Server 3", url: "https://kernels3.mitchell.science" }),
  ]);

  const FAILOVER_STATE_KEY = "mitchell-thebe-failover-state-v1";
  const DEFAULT_PROBE_TIMEOUT_MS = 3000;
  const DEFAULT_HEARTBEAT_INTERVAL_MS = 30000;
  const DEFAULT_CONSECUTIVE_FAILURES = 2;

  function normalizeOrigin(rawUrl) {
    if (!rawUrl || typeof rawUrl !== "string") return "";
    const trimmed = rawUrl.trim().replace(/\/+$/, "");
    if (!trimmed) return "";
    try {
      const parsed = new URL(trimmed.includes("://") ? trimmed : `https://${trimmed}`);
      return parsed.origin;
    } catch (_err) {
      return trimmed;
    }
  }

  function findServerByUrlOrId(servers, query) {
    if (!query || typeof query !== "string") return null;
    const q = query.trim().toLowerCase();
    if (!q) return null;
    const qOrigin = normalizeOrigin(q).toLowerCase();
    for (const s of servers) {
      if (
        s.id.toLowerCase() === q ||
        s.name.toLowerCase() === q ||
        normalizeOrigin(s.url).toLowerCase() === qOrigin ||
        s.url.toLowerCase().includes(q)
      ) {
        return s;
      }
    }
    return null;
  }

  function readQueryOverride(servers, searchStr) {
    try {
      const search =
        typeof searchStr === "string"
          ? searchStr
          : typeof window !== "undefined" && window.location
            ? window.location.search
            : "";
      if (!search) return null;
      const params = new URLSearchParams(search);
      const val = params.get("kernel_server") || params.get("server");
      if (!val) return null;
      return findServerByUrlOrId(servers || DEFAULT_SERVERS, val);
    } catch (_err) {
      return null;
    }
  }

  /**
   * Probe a single spawner node's /health endpoint with a strict timeout.
   */
  async function probeServerHealth(server, opts) {
    const options = opts || {};
    const fetchFn =
      options.fetchFn || (typeof fetch === "function" ? fetch.bind(globalThis) : null);
    const timeoutMs =
      typeof options.timeoutMs === "number" ? options.timeoutMs : DEFAULT_PROBE_TIMEOUT_MS;
    const origin = normalizeOrigin(server.url);

    if (!fetchFn || !origin) {
      return {
        server,
        url: origin,
        ok: false,
        reachable: false,
        hasCapacity: false,
        activeSessions: 0,
        maxSessions: 0,
        availableSlots: 0,
        serverName: server.name,
        imageId: "",
        error: "Fetch API unavailable",
      };
    }

    const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
    const started = Date.now();
    try {
      const resp = await fetchFn(`${origin}/health`, {
        method: "GET",
        cache: "no-store",
        signal: ctrl ? ctrl.signal : undefined,
      });
      if (!resp || !resp.ok) {
        return {
          server,
          url: origin,
          ok: false,
          reachable: Boolean(resp),
          hasCapacity: false,
          activeSessions: 0,
          maxSessions: 0,
          availableSlots: 0,
          serverName: server.name,
          imageId: "",
          latencyMs: Date.now() - started,
          error: resp ? `HTTP ${resp.status}` : "No response",
        };
      }
      const data = await resp.json();
      const statusOk = Boolean(data && data.status === "ok");
      const activeSessions = Number(data && data.active_sessions) || 0;
      const maxSessions = Number(data && data.max_sessions) || 0;
      const availableSlots =
        data && typeof data.available_slots === "number"
          ? Math.max(0, data.available_slots)
          : maxSessions > 0
            ? Math.max(0, maxSessions - activeSessions)
            : 1;
      const hasCapacity = statusOk && (maxSessions <= 0 || availableSlots > 0);
      const reportedName =
        data && typeof data.server_name === "string" && data.server_name.trim()
          ? data.server_name.trim()
          : "";
      // Prefer the friendly configured label if the host only returned a raw Docker container hex ID
      const looksLikeContainerId = /^[0-9a-f]{12}$/i.test(reportedName);
      const serverName = reportedName && !looksLikeContainerId ? reportedName : server.name;
      const imageId = (data && (data.kernel_image_id || data.kernel_git_sha)) || "";

      return {
        server,
        url: origin,
        ok: statusOk,
        reachable: true,
        hasCapacity,
        activeSessions,
        maxSessions,
        availableSlots,
        serverName,
        imageId,
        latencyMs: Date.now() - started,
        error: statusOk ? "" : "Unhealthy status",
      };
    } catch (err) {
      return {
        server,
        url: origin,
        ok: false,
        reachable: false,
        hasCapacity: false,
        activeSessions: 0,
        maxSessions: 0,
        availableSlots: 0,
        serverName: server.name,
        imageId: "",
        latencyMs: Date.now() - started,
        error: err && err.name === "AbortError" ? "Timed out" : (err && err.message) || "Unreachable",
      };
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  /**
   * Probe all candidate servers in parallel and choose the best server in
   * primary-first order (JLP -> Server 2 -> Server 3), respecting:
   *  - explicit preferredUrl / ?kernel_server= override
   *  - warm savedSessionOrigin (sticks to it if still healthy; flags failover if down)
   *  - excludeUrls (servers that already failed to spawn in this attempt)
   *  - capacity (prefers a healthy server with available_slots > 0 over a full one)
   */
  async function selectServerForLaunch(opts) {
    const options = opts || {};
    const servers = Array.isArray(options.servers) && options.servers.length > 0
      ? options.servers
      : DEFAULT_SERVERS;
    const excluded = new Set(
      (options.excludeUrls || []).map((u) => normalizeOrigin(u)).filter(Boolean)
    );
    const savedOrigin = normalizeOrigin(options.savedSessionOrigin || "");
    const preferredOrigin = normalizeOrigin(options.preferredUrl || "");

    const probes = await Promise.all(
      servers.map((srv) => {
        const origin = normalizeOrigin(srv.url);
        if (excluded.has(origin)) {
          return Promise.resolve({
            server: srv,
            url: origin,
            ok: false,
            reachable: false,
            hasCapacity: false,
            activeSessions: 0,
            maxSessions: 0,
            availableSlots: 0,
            serverName: srv.name,
            imageId: "",
            excluded: true,
            error: "Previously failed",
          });
        }
        return probeServerHealth(srv, options);
      })
    );

    const byOrigin = new Map(probes.map((p) => [p.url, p]));
    const primaryOrigin = normalizeOrigin(servers[0].url);
    const primaryProbe = byOrigin.get(primaryOrigin) || null;
    const savedProbe = savedOrigin ? byOrigin.get(savedOrigin) || null : null;
    const savedServerDown = Boolean(savedOrigin && (!savedProbe || !savedProbe.ok));

    let chosen = null;
    let reason = "primary";

    // 1. Explicit preferred server (manual override or mid-session failover target)
    if (preferredOrigin && !excluded.has(preferredOrigin)) {
      const pref = byOrigin.get(preferredOrigin);
      if (pref && pref.ok) {
        chosen = pref;
        reason = preferredOrigin === primaryOrigin ? "primary" : "preferred";
      }
    }

    // 2. Reuse warm saved session's server if it is still healthy
    if (!chosen && savedOrigin && !excluded.has(savedOrigin) && savedProbe && savedProbe.ok) {
      chosen = savedProbe;
      reason = savedOrigin === primaryOrigin ? "saved-primary" : "saved-fallback";
    }

    // 3. Primary-first: highest-priority healthy server with free capacity
    if (!chosen) {
      chosen = probes.find((p) => p.ok && p.hasCapacity) || null;
      if (chosen) {
        if (chosen.url === primaryOrigin) {
          reason = "primary";
        } else if (primaryProbe && primaryProbe.ok && !primaryProbe.hasCapacity) {
          reason = "failover-capacity";
        } else {
          reason = "failover-offline";
        }
      }
    }

    // 4. Last resort: highest-priority healthy server even if currently at max_sessions
    //    (spawner may still reclaim an abandoned idle container during /build)
    if (!chosen) {
      chosen = probes.find((p) => p.ok) || null;
      if (chosen) {
        reason = chosen.url === primaryOrigin ? "primary-full" : "failover-full";
      }
    }

    const isFallback = Boolean(chosen && chosen.url !== primaryOrigin);
    const primaryName = (primaryProbe && primaryProbe.serverName) || servers[0].name;

    return {
      selected: chosen,
      probes,
      isFallback,
      savedServerDown,
      reason,
      primaryName,
      primaryProbe,
    };
  }

  /**
   * Persist live CodeMirror cell contents + chosen fallback server in sessionStorage
   * before reloading the page cleanly onto a fallback server.
   */
  function saveFailoverState(state, storage) {
    const store =
      storage || (typeof window !== "undefined" ? window.sessionStorage : null);
    if (!store) return false;
    try {
      const payload = Object.assign({ savedAt: Date.now() }, state);
      store.setItem(FAILOVER_STATE_KEY, JSON.stringify(payload));
      return true;
    } catch (_err) {
      return false;
    }
  }

  /**
   * Read and remove any pending failover state for the current page (max age 5 min).
   */
  function consumeFailoverState(pathname, storage) {
    const store =
      storage || (typeof window !== "undefined" ? window.sessionStorage : null);
    if (!store) return null;
    try {
      const raw = store.getItem(FAILOVER_STATE_KEY);
      if (!raw) return null;
      store.removeItem(FAILOVER_STATE_KEY);
      const data = JSON.parse(raw);
      if (!data || typeof data !== "object") return null;
      if (data.savedAt && Date.now() - data.savedAt > 5 * 60 * 1000) return null;
      if (pathname && data.pathname && data.pathname !== pathname) return null;
      return data;
    } catch (_err) {
      return null;
    }
  }

  function captureCodeMirrorEdits(doc) {
    const rootDoc = doc || (typeof document !== "undefined" ? document : null);
    if (!rootDoc) return [];
    return Array.from(rootDoc.querySelectorAll(".thebelab-cell .CodeMirror, .thebe-cell .CodeMirror"))
      .map((el) => (el && el.CodeMirror ? el.CodeMirror.getValue() : null));
  }

  function restoreCodeMirrorEdits(edits, doc) {
    if (!Array.isArray(edits) || edits.length === 0) return 0;
    const rootDoc = doc || (typeof document !== "undefined" ? document : null);
    if (!rootDoc) return 0;
    const editors = Array.from(
      rootDoc.querySelectorAll(".thebelab-cell .CodeMirror, .thebe-cell .CodeMirror")
    )
      .map((el) => (el && el.CodeMirror ? el.CodeMirror : null))
      .filter(Boolean);
    if (editors.length !== edits.length) return 0;
    let restored = 0;
    editors.forEach((cm, idx) => {
      if (typeof edits[idx] === "string" && cm.getValue() !== edits[idx]) {
        cm.setValue(edits[idx]);
        restored += 1;
      }
    });
    return restored;
  }

  /**
   * Background health monitor for an active session.
   * Pings /health periodically (only when tab is visible) and calls onDisconnect
   * after `consecutiveFailures` failed probes, along with probing fallback servers.
   */
  function createHealthMonitor(opts) {
    const options = opts || {};
    const activeServer = options.server;
    const servers = options.servers || DEFAULT_SERVERS;
    const intervalMs =
      typeof options.intervalMs === "number"
        ? options.intervalMs
        : DEFAULT_HEARTBEAT_INTERVAL_MS;
    const maxFailures =
      typeof options.consecutiveFailures === "number"
        ? options.consecutiveFailures
        : DEFAULT_CONSECUTIVE_FAILURES;
    const probeTimeoutMs =
      typeof options.timeoutMs === "number" ? options.timeoutMs : DEFAULT_PROBE_TIMEOUT_MS;
    const fetchFn = options.fetchFn;
    const onDisconnect = typeof options.onDisconnect === "function" ? options.onDisconnect : null;
    const onRecover = typeof options.onRecover === "function" ? options.onRecover : null;

    let timerId = null;
    let stopped = false;
    let inFlight = false;
    let failures = 0;
    let disconnected = false;

    async function checkNow(forceImmediateFail) {
      if (stopped || inFlight || !activeServer) return null;
      inFlight = true;
      try {
        const probe = await probeServerHealth(activeServer, {
          fetchFn,
          timeoutMs: probeTimeoutMs,
        });
        if (probe.ok) {
          const wasDown = disconnected;
          failures = 0;
          disconnected = false;
          if (wasDown && onRecover) {
            onRecover(probe);
          }
          return { healthy: true, probe, fallback: null };
        }

        failures += 1;
        if (forceImmediateFail || failures >= maxFailures) {
          disconnected = true;
          const fallbackSel = await selectServerForLaunch({
            servers,
            excludeUrls: [activeServer.url],
            fetchFn,
            timeoutMs: probeTimeoutMs,
          });
          const payload = {
            healthy: false,
            probe,
            fallback: fallbackSel.selected,
            allProbes: fallbackSel.probes,
          };
          if (onDisconnect) {
            onDisconnect(payload);
          }
          return payload;
        }
        return { healthy: false, probe, fallback: null, pending: true };
      } finally {
        inFlight = false;
      }
    }

    function onVisibilityChange() {
      if (
        !stopped &&
        typeof document !== "undefined" &&
        document.visibilityState === "visible"
      ) {
        checkNow(false);
      }
    }

    function start() {
      if (stopped || timerId !== null) return;
      timerId = setInterval(() => {
        if (typeof document !== "undefined" && document.visibilityState === "hidden") {
          return;
        }
        checkNow(false);
      }, intervalMs);
      if (typeof document !== "undefined" && document.addEventListener) {
        document.addEventListener("visibilitychange", onVisibilityChange);
      }
    }

    function stop() {
      stopped = true;
      if (timerId !== null) {
        clearInterval(timerId);
        timerId = null;
      }
      if (typeof document !== "undefined" && document.removeEventListener) {
        document.removeEventListener("visibilitychange", onVisibilityChange);
      }
    }

    return { start, stop, checkNow };
  }

  return {
    DEFAULT_SERVERS,
    normalizeOrigin,
    findServerByUrlOrId,
    readQueryOverride,
    probeServerHealth,
    selectServerForLaunch,
    saveFailoverState,
    consumeFailoverState,
    captureCodeMirrorEdits,
    restoreCodeMirrorEdits,
    createHealthMonitor,
  };
});
