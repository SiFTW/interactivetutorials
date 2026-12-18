/**
 * MitchellKernelClient — Live Jupyter Server & Binder SSE client for Split-Screen Studio.
 * Connects directly to the Mitchell Lab 3-server compute pool (JLP -> Server 2 -> Server 3)
 * via window.MitchellFailover and speaks Jupyter Server REST API + Messaging v5 WebSockets.
 */
(function (root) {
  "use strict";

  const STORAGE_PREFIX = "mitchell-thebe-binder";
  const IMAGE_ID_KEY = "mitchell-thebe-kernel-image-id";
  const BINDER_REPO = "SiFTW/interactivetutorials";
  const BINDER_REF = "main";
  const DEFAULT_SERVERS = [
    { id: "jlp", name: "JLP", url: "https://kernels.mitchell.science" },
    { id: "server2", name: "Server 2", url: "https://kernels2.mitchell.science" },
    { id: "server3", name: "Server 3", url: "https://kernels3.mitchell.science" },
  ];

  function stripAnsi(s) {
    return String(s || "").replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, "");
  }

  function normalizeBaseUrl(rawUrl) {
    if (!rawUrl) return "";
    return String(rawUrl).replace(/\/+$/, "") + "/";
  }

  function makeUuid() {
    if (typeof crypto !== "undefined" && crypto.randomUUID) {
      return crypto.randomUUID();
    }
    return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
      const r = (Math.random() * 16) | 0;
      const v = c === "x" ? r : (r & 0x3) | 0x8;
      return v.toString(16);
    });
  }

  function encodeContentsPath(path) {
    return String(path || "")
      .split("/")
      .filter(Boolean)
      .map(encodeURIComponent)
      .join("/");
  }

  function parseSessionTarget(rawUrl, token) {
    if (!rawUrl || !token) return null;
    try {
      const parsed = new URL(rawUrl, DEFAULT_SERVERS[0].url);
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
    const add = (url, token) => {
      const t = parseSessionTarget(url, token);
      if (!t) return;
      const key = `${t.origin}|${t.sid}|${t.token}`;
      if (seen.has(key)) return;
      seen.add(key);
      targets.push(t);
    };
    if (extraCreds && extraCreds.baseUrl && extraCreds.token) {
      add(extraCreds.baseUrl, extraCreds.token);
    }
    try {
      for (let i = 0; i < window.localStorage.length; i++) {
        const k = window.localStorage.key(i);
        if (!k || (!k.startsWith(STORAGE_PREFIX) && !k.startsWith("thebe-binder"))) continue;
        const raw = window.localStorage.getItem(k);
        if (!raw) continue;
        const data = JSON.parse(raw);
        if (data && (data.url || data.wsUrl) && data.token) {
          add(data.url || data.wsUrl, data.token);
        }
      }
    } catch (_e) {
      // Ignore storage access errors
    }
    return targets;
  }

  function clearSavedSessions() {
    try {
      const del = [];
      for (let i = 0; i < window.localStorage.length; i++) {
        const k = window.localStorage.key(i);
        if (k && (k.startsWith(STORAGE_PREFIX) || k.startsWith("thebe-binder") || k === IMAGE_ID_KEY)) {
          del.push(k);
        }
      }
      del.forEach((k) => window.localStorage.removeItem(k));
    } catch (_e) {
      // Ignore
    }
  }

  function persistSession(baseUrl, token, imageId) {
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
    } catch (_e) {
      // Ignore
    }
  }

  function getServers() {
    if (Array.isArray(window.__STUDIO_SERVERS__) && window.__STUDIO_SERVERS__.length) {
      return window.__STUDIO_SERVERS__;
    }
    const f = window.MitchellFailover;
    if (f && Array.isArray(f.DEFAULT_SERVERS) && f.DEFAULT_SERVERS.length) {
      return f.DEFAULT_SERVERS;
    }
    return DEFAULT_SERVERS;
  }

  function resolveServerInfoByOrigin(origin, servers) {
    const f = window.MitchellFailover;
    const norm = f ? f.normalizeOrigin(origin) : String(origin || "").replace(/\/+$/, "");
    const primary = servers[0];
    const primaryOrigin = f ? f.normalizeOrigin(primary.url) : primary.url.replace(/\/+$/, "");
    const matched = servers.find((s) => {
      const so = f ? f.normalizeOrigin(s.url) : s.url.replace(/\/+$/, "");
      return so === norm;
    });
    const srv = matched || { id: "server", name: norm.replace(/^https?:\/\//, ""), url: norm };
    return {
      server: srv,
      url: srv.url,
      serverName: srv.name,
      isFallback: Boolean(norm && primaryOrigin && norm !== primaryOrigin),
      primaryName: primary.name,
    };
  }

  async function probeSessionStatus(target, timeoutMs = 3000) {
    const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
    try {
      const url = `${target.origin}/user/${encodeURIComponent(target.sid)}/api/status?token=${encodeURIComponent(target.token)}`;
      const resp = await fetch(url, {
        method: "GET",
        cache: "no-store",
        signal: ctrl ? ctrl.signal : undefined,
      });
      return Boolean(resp && resp.ok);
    } catch (_e) {
      return false;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  function createClient() {
    const state = {
      status: "idle", // idle | connecting | ready | error
      statusText: "Not connected",
      message: "Click any Run button to start a live kernel on Mitchell Lab servers.",
      serverInfo: null,
      creds: null, // { baseUrl, token }
      kernelId: null,
      kernelName: null, // "julia" | "python3"
      kernelBusy: false,
      workdir: "",
      chapterId: "",
      appliedWorkdir: null,
      appliedChapterId: null,
      fallbackTarget: null,
      error: null,
    };

    const listeners = new Set();
    const pendingMsgs = new Map();
    let ws = null;
    let wsKernelId = null;
    let wsSessionId = makeUuid();
    let connectPromise = null;
    let execQueue = Promise.resolve();
    let healthMonitor = null;
    let intentionalClose = false;

    function emit() {
      const snap = getState();
      listeners.forEach((fn) => {
        try {
          fn(snap);
        } catch (err) {
          console.error("[StudioKernel] listener error:", err);
        }
      });
    }

    function setState(patch) {
      Object.assign(state, patch);
      emit();
    }

    function getState() {
      return {
        status: state.status,
        statusText: state.statusText,
        message: state.message,
        serverInfo: state.serverInfo,
        creds: state.creds,
        kernelId: state.kernelId,
        kernelName: state.kernelName,
        kernelBusy: state.kernelBusy,
        workdir: state.workdir,
        fallbackTarget: state.fallbackTarget,
        error: state.error,
      };
    }

    function onStateChange(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    }

    function buildLabUrl(notebookPath) {
      if (!state.creds || !state.creds.baseUrl) return "";
      const encodedPath = encodeContentsPath(notebookPath || "");
      const path = encodedPath ? `lab/tree/${encodedPath}` : "lab";
      const qs = state.creds.token ? `?token=${encodeURIComponent(state.creds.token)}` : "";
      return `${normalizeBaseUrl(state.creds.baseUrl)}${path}${qs}`;
    }

    function startHealthMonitor() {
      if (healthMonitor) {
        healthMonitor.stop();
        healthMonitor = null;
      }
      const f = window.MitchellFailover;
      if (!f || !state.serverInfo || !state.serverInfo.server) return;
      const servers = getServers();
      if (servers.length < 2) return;
      healthMonitor = f.createHealthMonitor({
        server: state.serverInfo.server,
        servers,
        intervalMs: 30000,
        consecutiveFailures: 2,
        onDisconnect: ({ fallback }) => {
          state.fallbackTarget = fallback || null;
          setState({
            status: "error",
            statusText: `${state.serverInfo.serverName} offline`,
            message: fallback
              ? `${state.serverInfo.serverName} appears disconnected. Click Switch to ${fallback.serverName}.`
              : `${state.serverInfo.serverName} stopped responding.`,
          });
        },
        onReconnect: () => {
          state.fallbackTarget = null;
          if (state.creds && state.kernelId) {
            setState({
              status: "ready",
              statusText: "Idle",
              message: `Reconnected to ${state.serverInfo.serverName}.`,
            });
          }
        },
      });
      healthMonitor.start();
    }

    function closeWs() {
      intentionalClose = true;
      if (ws) {
        try {
          ws.close();
        } catch (_e) {
          // ignore
        }
        ws = null;
        wsKernelId = null;
      }
    }

    function apiFetch(relPath, opts = {}) {
      if (!state.creds || !state.creds.baseUrl) {
        throw new Error("No active server session.");
      }
      const cleanRel = String(relPath || "").replace(/^\/+/, "");
      const sep = cleanRel.includes("?") ? "&" : "?";
      const tokenPart = state.creds.token
        ? `${sep}token=${encodeURIComponent(state.creds.token)}`
        : "";
      const url = `${normalizeBaseUrl(state.creds.baseUrl)}${cleanRel}${tokenPart}`;
      return fetch(url, opts);
    }

    async function spawnBinderOnServer(target) {
      const buildUrl = `${target.url}/build/gh/${BINDER_REPO}/${BINDER_REF}`;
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

      const handleLine = (line) => {
        const trimmed = line.trim();
        if (!trimmed.startsWith("data:")) return;
        const payload = trimmed.slice(5).trim();
        if (!payload) return;
        let msg;
        try {
          msg = JSON.parse(payload);
        } catch (_e) {
          return;
        }
        if (!msg || typeof msg !== "object") return;
        if (msg.phase === "failed") {
          throw new Error(msg.message || `${target.serverName} failed to start.`);
        }
        if (msg.phase === "ready") {
          const baseUrl = normalizeBaseUrl(msg.url);
          if (!baseUrl) {
            throw new Error(`${target.serverName} returned an empty session URL.`);
          }
          readyCreds = { baseUrl, token: String(msg.token || "") };
          return;
        }
        if (msg.message) {
          setState({ message: msg.message });
        }
      };

      while (!readyCreds) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split(/\r?\n/);
        buffer = lines.pop() || "";
        for (const l of lines) {
          handleLine(l);
          if (readyCreds) break;
        }
      }
      if (!readyCreds && buffer.trim()) {
        handleLine(buffer);
      }
      try {
        await reader.cancel();
      } catch (_e) {
        // ignore
      }
      if (!readyCreds) {
        throw new Error(`${target.serverName} stream ended before session became ready.`);
      }
      return readyCreds;
    }

    async function ensureKernel(kernelName) {
      const wanted = kernelName || "julia";
      if (state.kernelId && state.kernelName === wanted) {
        // Quick check kernel still exists
        try {
          const r = await apiFetch(`api/kernels/${encodeURIComponent(state.kernelId)}`, { cache: "no-store" });
          if (r.ok) return state.kernelId;
        } catch (_e) {
          // fall through to recreate
        }
      }

      // Close previous kernel WS before starting/reusing
      closeWs();
      state.appliedWorkdir = null;
      state.appliedChapterId = null;

      // Reuse an existing server kernel with the matching language if already running
      try {
        const listResp = await apiFetch("api/kernels", { cache: "no-store" });
        if (listResp.ok) {
          const kernels = await listResp.json();
          const match = Array.isArray(kernels) ? kernels.find((k) => k && k.name === wanted) : null;
          if (match && match.id) {
            state.kernelId = match.id;
            state.kernelName = wanted;
            return match.id;
          }
        }
      } catch (_e) {
        // fall through to POST
      }

      setState({
        status: "connecting",
        statusText: `Starting ${wanted === "python3" ? "Python 3" : "Julia"} kernel…`,
        message: `Starting ${wanted === "python3" ? "Python 3" : "Julia"} kernel on ${state.serverInfo.serverName}…`,
      });

      const createResp = await apiFetch("api/kernels", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: wanted }),
      });
      if (!createResp.ok) {
        const errTxt = await createResp.text().catch(() => "");
        throw new Error(`Could not start ${wanted} kernel (HTTP ${createResp.status}): ${errTxt}`);
      }
      const created = await createResp.json();
      state.kernelId = created.id;
      state.kernelName = wanted;
      return created.id;
    }

    function openChannels(kernelId) {
      if (ws && wsKernelId === kernelId && ws.readyState === WebSocket.OPEN) {
        return Promise.resolve(ws);
      }
      if (ws && wsKernelId === kernelId && ws.readyState === WebSocket.CONNECTING) {
        return new Promise((resolve, reject) => {
          ws.addEventListener("open", () => resolve(ws), { once: true });
          ws.addEventListener("error", () => reject(new Error("WebSocket connection failed")), { once: true });
        });
      }

      closeWs();
      intentionalClose = false;

      return new Promise((resolve, reject) => {
        const wsBase = normalizeBaseUrl(state.creds.baseUrl).replace(/^http/i, "ws");
        const tokenPart = state.creds.token ? `?token=${encodeURIComponent(state.creds.token)}` : "";
        const wsUrl = `${wsBase}api/kernels/${encodeURIComponent(kernelId)}/channels${tokenPart}`;
        const sock = new WebSocket(wsUrl);
        ws = sock;
        wsKernelId = kernelId;

        let settled = false;
        const timer = setTimeout(() => {
          if (!settled) {
            settled = true;
            reject(new Error("Timed out opening kernel WebSocket channel."));
          }
        }, 20000);

        sock.addEventListener("open", () => {
          clearTimeout(timer);
          settled = true;
          resolve(sock);
        });

        sock.addEventListener("error", () => {
          clearTimeout(timer);
          if (!settled) {
            settled = true;
            reject(new Error("Failed to open WebSocket channel to kernel."));
          }
        });

        sock.addEventListener("message", (evt) => {
          let msg;
          try {
            msg = JSON.parse(evt.data);
          } catch (_e) {
            return;
          }
          const parentId = msg && msg.parent_header && msg.parent_header.msg_id;
          if (!parentId || !pendingMsgs.has(parentId)) return;
          const req = pendingMsgs.get(parentId);
          req.onMessage(msg);
        });

        sock.addEventListener("close", () => {
          if (ws === sock) {
            ws = null;
            wsKernelId = null;
          }
          pendingMsgs.forEach((req) => {
            req.abort(new Error("Kernel WebSocket connection closed unexpectedly."));
          });
          pendingMsgs.clear();
          if (!intentionalClose && state.status === "ready") {
            setState({
              status: "error",
              statusText: "Disconnected",
              message: "Kernel WebSocket closed — click Run to reconnect.",
            });
          }
        });
      });
    }

    function sendExecuteRaw(sock, code, callbacks = {}) {
      return new Promise((resolve) => {
        const msgId = makeUuid();
        const outputs = [];
        let execCount = null;
        let sawReply = false;
        let sawIdle = false;
        let done = false;

        const finish = () => {
          if (done) return;
          if (!sawReply || !sawIdle) return;
          done = true;
          pendingMsgs.delete(msgId);
          resolve({ execCount, outputs });
        };

        const appendStream = (name, text) => {
          if (!text) return;
          const last = outputs[outputs.length - 1];
          if (last && last.type === "stream" && last.name === name) {
            last.text += text;
          } else {
            outputs.push({ type: "stream", name, text });
          }
          if (callbacks.onOutputsChanged) callbacks.onOutputsChanged(outputs.slice(), execCount);
        };

        const pushDisplay = (data, isResult) => {
          if (!data || typeof data !== "object") return;
          if (data["image/svg+xml"]) {
            const svg = Array.isArray(data["image/svg+xml"])
              ? data["image/svg+xml"].join("")
              : String(data["image/svg+xml"]);
            outputs.push({ type: "plot", format: "svg", svg });
          } else if (data["image/png"]) {
            const b64 = String(data["image/png"]).replace(/\s+/g, "");
            outputs.push({ type: "plot", format: "png", dataUrl: `data:image/png;base64,${b64}` });
          } else if (data["image/jpeg"]) {
            const b64 = String(data["image/jpeg"]).replace(/\s+/g, "");
            outputs.push({ type: "plot", format: "jpeg", dataUrl: `data:image/jpeg;base64,${b64}` });
          } else if (data["text/html"]) {
            const html = Array.isArray(data["text/html"])
              ? data["text/html"].join("")
              : String(data["text/html"]);
            outputs.push({ type: "html", html });
          } else if (data["text/plain"] != null) {
            const txt = Array.isArray(data["text/plain"])
              ? data["text/plain"].join("")
              : String(data["text/plain"]);
            // Avoid printing raw Plot{GRBackend} placeholder if another rich mime wasn't sent, or print cleanly
            if (txt && (!isResult || txt !== "nothing")) {
              outputs.push({ type: "text", text: txt });
            }
          }
          if (callbacks.onOutputsChanged) callbacks.onOutputsChanged(outputs.slice(), execCount);
        };

        pendingMsgs.set(msgId, {
          onMessage(msg) {
            const mtype = msg.msg_type || (msg.header && msg.header.msg_type);
            const content = msg.content || {};
            if (mtype === "status") {
              const st = content.execution_state;
              if (st === "busy") {
                setState({ kernelBusy: true });
              } else if (st === "idle") {
                setState({ kernelBusy: false });
                sawIdle = true;
                finish();
              }
            } else if (mtype === "execute_input") {
              if (typeof content.execution_count === "number") {
                execCount = content.execution_count;
              }
            } else if (mtype === "stream") {
              appendStream(content.name || "stdout", content.text || "");
            } else if (mtype === "display_data") {
              pushDisplay(content.data, false);
            } else if (mtype === "execute_result") {
              if (typeof content.execution_count === "number") {
                execCount = content.execution_count;
              }
              pushDisplay(content.data, true);
            } else if (mtype === "error") {
              const tb = Array.isArray(content.traceback)
                ? content.traceback.map(stripAnsi).join("\n")
                : "";
              outputs.push({
                type: "error",
                ename: stripAnsi(content.ename || "Error"),
                evalue: stripAnsi(content.evalue || ""),
                traceback: tb,
              });
              if (callbacks.onOutputsChanged) callbacks.onOutputsChanged(outputs.slice(), execCount);
            } else if (mtype === "clear_output") {
              outputs.length = 0;
              if (callbacks.onOutputsChanged) callbacks.onOutputsChanged([], execCount);
            } else if (mtype === "execute_reply") {
              if (typeof content.execution_count === "number") {
                execCount = content.execution_count;
              }
              sawReply = true;
              finish();
            }
          },
          abort(err) {
            if (done) return;
            done = true;
            setState({ kernelBusy: false });
            outputs.push({
              type: "error",
              ename: "ConnectionError",
              evalue: err.message || "Kernel disconnected",
              traceback: "",
            });
            resolve({ execCount, outputs });
          },
        });

        const payload = {
          header: {
            msg_id: msgId,
            username: "studio",
            session: wsSessionId,
            msg_type: "execute_request",
            version: "5.3",
          },
          parent_header: {},
          metadata: {},
          content: {
            code: String(code || ""),
            silent: false,
            store_history: true,
            user_expressions: {},
            allow_stdin: false,
            stop_on_error: true,
          },
          buffers: [],
          channel: "shell",
        };
        sock.send(JSON.stringify(payload));
      });
    }

    async function ensureWorkdir(sock, kernelName, workdir, chapterId) {
      const target = String(workdir || "").replace(/^\/+|\/+$/g, "");
      const ch = String(chapterId || target || "");
      if (state.appliedWorkdir === target && state.appliedChapterId === ch) return;
      const absTarget = target ? `/home/jovyan/work/${target}` : "/home/jovyan/work";
      const code =
        kernelName === "python3"
          ? `import os\nos.chdir(${JSON.stringify(absTarget)}) if os.path.isdir(${JSON.stringify(absTarget)}) else None`
          : `isdir(${JSON.stringify(absTarget)}) && cd(${JSON.stringify(absTarget)})`;
      await sendExecuteRaw(sock, code);
      state.appliedWorkdir = target;
      state.appliedChapterId = ch;
    }

    async function connect(opts = {}) {
      if (connectPromise && !opts.forceNew && !opts.preferredUrl) {
        return connectPromise;
      }

      const runner = (async () => {
        const kernelName = opts.kernelName || state.kernelName || "julia";
        const workdir = opts.workdir != null ? opts.workdir : state.workdir;
        const chapterId = opts.chapterId != null ? opts.chapterId : state.chapterId;
        const servers = getServers();
        const failover = window.MitchellFailover;
        state.workdir = workdir;
        state.chapterId = chapterId;
        state.fallbackTarget = null;
        state.error = null;

        setState({
          status: "connecting",
          statusText: "Checking servers…",
          message: "Checking compute server availability…",
        });

        // 1. Try reusing an existing alive session unless switching server or forcing new
        if (!opts.forceNew && !opts.preferredUrl) {
          const saved = collectSavedSessions(state.creds);
          for (const t of saved) {
            if (Array.isArray(opts.excludeUrls) && opts.excludeUrls.some((u) => normalizeBaseUrl(u).startsWith(t.origin))) {
              continue;
            }
            const alive = await probeSessionStatus(t, 2500);
            if (alive) {
              const baseUrl = normalizeBaseUrl(`${t.origin}/user/${t.sid}/`);
              state.creds = { baseUrl, token: t.token };
              state.serverInfo = resolveServerInfoByOrigin(t.origin, servers);
              persistSession(baseUrl, t.token, "");
              const kid = await ensureKernel(kernelName);
              const sock = await openChannels(kid);
              await ensureWorkdir(sock, kernelName, workdir, chapterId);
              startHealthMonitor();
              setState({
                status: "ready",
                statusText: "Idle",
                message: `Connected to ${state.serverInfo.serverName}.`,
              });
              return getState();
            }
          }
          clearSavedSessions();
        }

        // 2. Spawn fresh session via failover pool
        const failedUrls = Array.isArray(opts.excludeUrls) ? opts.excludeUrls.slice() : [];
        const preferredUrl = opts.preferredUrl || "";
        let lastErr = null;

        while (failedUrls.length < servers.length) {
          let sel;
          if (failover && typeof failover.selectServerForLaunch === "function") {
            sel = await failover.selectServerForLaunch({
              servers,
              preferredUrl: failedUrls.length === 0 ? preferredUrl : "",
              excludeUrls: failedUrls,
              timeoutMs: 3000,
            });
          } else {
            const srv = servers.find((s) => !failedUrls.includes(s.url));
            sel = {
              selected: srv ? { server: srv, url: srv.url, serverName: srv.name, imageId: "" } : null,
              isFallback: Boolean(srv && srv.url !== servers[0].url),
              primaryName: servers[0].name,
            };
          }

          if (!sel || !sel.selected) {
            break;
          }

          const target = sel.selected;
          state.serverInfo = {
            server: target.server,
            url: target.url,
            serverName: target.serverName,
            imageId: target.imageId || "",
            isFallback: Boolean(sel.isFallback),
            primaryName: sel.primaryName || servers[0].name,
          };

          setState({
            status: "connecting",
            statusText: sel.isFallback
              ? `Fallback: ${target.serverName}…`
              : `Connecting (${target.serverName})…`,
            message: sel.isFallback
              ? `${sel.primaryName || "Primary"} unavailable — starting live workspace on ${target.serverName}…`
              : `Starting isolated compute container on ${target.serverName}…`,
          });

          try {
            const creds = await spawnBinderOnServer(target);
            state.creds = creds;
            persistSession(creds.baseUrl, creds.token, target.imageId || "");
            const kid = await ensureKernel(kernelName);
            const sock = await openChannels(kid);
            await ensureWorkdir(sock, kernelName, workdir, chapterId);
            startHealthMonitor();
            setState({
              status: "ready",
              statusText: "Idle",
              message: sel.isFallback
                ? `Connected to fallback server ${target.serverName}.`
                : `Connected to ${target.serverName}.`,
            });
            return getState();
          } catch (err) {
            console.warn(`[StudioKernel] Server ${target.serverName} failed:`, err);
            lastErr = err;
            failedUrls.push(target.url);
            clearSavedSessions();
            state.creds = null;
            state.kernelId = null;
            closeWs();
          }
        }

        const errMsg =
          (lastErr && lastErr.message) ||
          `Could not reach any Mitchell Lab compute server (${servers.map((s) => s.name).join(", ")}).`;
        setState({
          status: "error",
          statusText: "Unavailable",
          message: errMsg,
          error: errMsg,
        });
        throw new Error(errMsg);
      })();

      connectPromise = runner;
      try {
        return await runner;
      } finally {
        if (connectPromise === runner) {
          connectPromise = null;
        }
      }
    }

    async function ensureContext({ kernelName, workdir, chapterId }) {
      const wantedKernel = kernelName || "julia";
      const wantedWorkdir = workdir != null ? workdir : state.workdir || "";
      const wantedChapter = chapterId != null ? chapterId : state.chapterId || wantedWorkdir;
      state.workdir = wantedWorkdir;
      state.chapterId = wantedChapter;
      if (state.status !== "ready" || !state.creds) {
        return connect({ kernelName: wantedKernel, workdir: wantedWorkdir, chapterId: wantedChapter });
      }
      if (state.kernelName !== wantedKernel || !state.kernelId || !ws || ws.readyState !== WebSocket.OPEN) {
        const kid = await ensureKernel(wantedKernel);
        const sock = await openChannels(kid);
        await ensureWorkdir(sock, wantedKernel, wantedWorkdir, wantedChapter);
        setState({ status: "ready", statusText: "Idle" });
        return getState();
      }
      await ensureWorkdir(ws, wantedKernel, wantedWorkdir, wantedChapter);
      return getState();
    }

    function execute(code, opts = {}) {
      const task = execQueue.then(async () => {
        const wantedKernel = opts.kernelName || state.kernelName || "julia";
        const wantedWorkdir = opts.workdir != null ? opts.workdir : state.workdir;
        const wantedChapter = opts.chapterId != null ? opts.chapterId : state.chapterId;
        try {
          await ensureContext({ kernelName: wantedKernel, workdir: wantedWorkdir, chapterId: wantedChapter });
          const sock = await openChannels(state.kernelId);
          return await sendExecuteRaw(sock, code, opts);
        } catch (err) {
          return {
            execCount: null,
            outputs: [
              {
                type: "error",
                ename: "ServerConnectionError",
                evalue: err.message || "Could not execute cell on server.",
                traceback: "",
              },
            ],
          };
        }
      });
      execQueue = task.catch(() => {});
      return task;
    }

    async function interrupt() {
      if (!state.creds || !state.kernelId) return false;
      const resp = await apiFetch(`api/kernels/${encodeURIComponent(state.kernelId)}/interrupt`, {
        method: "POST",
      });
      setState({ kernelBusy: false });
      return resp.ok;
    }

    async function restart({ kernelName, workdir, chapterId } = {}) {
      if (!state.creds || !state.kernelId) {
        return connect({ kernelName: kernelName || state.kernelName || "julia", workdir, chapterId });
      }
      const wantedKernel = kernelName || state.kernelName || "julia";
      const wantedWorkdir = workdir != null ? workdir : state.workdir;
      const wantedChapter = chapterId != null ? chapterId : state.chapterId;
      state.workdir = wantedWorkdir;
      state.chapterId = wantedChapter;
      setState({
        status: "connecting",
        statusText: "Restarting kernel…",
        message: "Restarting kernel and clearing workspace variables…",
        kernelBusy: false,
      });
      closeWs();
      state.appliedWorkdir = null;
      state.appliedChapterId = null;
      const resp = await apiFetch(`api/kernels/${encodeURIComponent(state.kernelId)}/restart`, {
        method: "POST",
      });
      if (!resp.ok) {
        state.kernelId = null;
        await ensureKernel(wantedKernel);
      }
      const sock = await openChannels(state.kernelId);
      await ensureWorkdir(sock, wantedKernel, wantedWorkdir, wantedChapter);
      setState({
        status: "ready",
        statusText: "Idle",
        message: "Kernel restarted. Variables are cleared; your files on the server are kept.",
      });
      return getState();
    }

    async function switchToFallback(targetServer) {
      const target = targetServer || state.fallbackTarget;
      if (!target || !target.url) return;
      const exclude = state.serverInfo && state.serverInfo.url ? [state.serverInfo.url] : [];
      closeWs();
      clearSavedSessions();
      state.creds = null;
      state.kernelId = null;
      state.appliedWorkdir = null;
      state.appliedChapterId = null;
      return connect({
        kernelName: state.kernelName || "julia",
        workdir: state.workdir,
        chapterId: state.chapterId,
        forceNew: true,
        preferredUrl: target.url,
        excludeUrls: exclude,
      });
    }

    async function listDir(relPath = "") {
      if (!state.creds) return null;
      const encoded = encodeContentsPath(relPath);
      const resp = await apiFetch(`api/contents/${encoded}?content=1`, { cache: "no-store" });
      if (!resp.ok) return null;
      const data = await resp.json();
      const items = Array.isArray(data.content) ? data.content.slice() : [];
      items.sort((a, b) => {
        if (a.type === "directory" && b.type !== "directory") return -1;
        if (a.type !== "directory" && b.type === "directory") return 1;
        return String(a.name).localeCompare(String(b.name));
      });
      return items;
    }

    async function readFile(relPath) {
      if (!state.creds) throw new Error("Not connected to server.");
      const encoded = encodeContentsPath(relPath);
      const resp = await apiFetch(`api/contents/${encoded}?content=1`, { cache: "no-store" });
      if (!resp.ok) throw new Error(`HTTP ${resp.status} reading ${relPath}`);
      return resp.json();
    }

    async function writeFile(relPath, content, type = "file", format = "text") {
      if (!state.creds) throw new Error("Not connected to server.");
      const encoded = encodeContentsPath(relPath);
      const resp = await apiFetch(`api/contents/${encoded}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type, format, content }),
      });
      if (!resp.ok) throw new Error(`HTTP ${resp.status} saving ${relPath}`);
      return resp.json();
    }

    async function syncNotebookAndGetLabUrl(notebookPath, cells, kernelName, workdir, chapterId) {
      await ensureContext({
        kernelName,
        workdir: workdir != null ? workdir : state.workdir,
        chapterId: chapterId != null ? chapterId : state.chapterId,
      });
      if (!notebookPath) {
        return buildLabUrl("");
      }
      const isPy = kernelName === "python3";
      const nbJson = {
        cells: (cells || []).map((c) => ({
          cell_type: "code",
          execution_count: c.count || null,
          metadata: {},
          outputs: [],
          source: String(c.code || "")
            .split("\n")
            .map((line, idx, arr) => (idx < arr.length - 1 ? line + "\n" : line)),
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
      try {
        await writeFile(notebookPath, nbJson, "notebook", "json");
      } catch (err) {
        console.warn("[StudioKernel] Could not sync notebook before Lab launch:", err);
      }
      return buildLabUrl(notebookPath);
    }

    return {
      connect,
      ensureContext,
      execute,
      interrupt,
      restart,
      switchToFallback,
      listDir,
      readFile,
      writeFile,
      syncNotebookAndGetLabUrl,
      buildLabUrl,
      getState,
      onStateChange,
    };
  }

  root.MitchellKernelClient = { createClient };
})(window);
