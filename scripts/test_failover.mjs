import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const Failover = require("../book/_static/mitchell-failover.js");

function makeMockFetch(table) {
  return async (url) => {
    const entry = table[url];
    if (!entry || entry.throw) {
      throw new Error((entry && entry.throw) || "ECONNREFUSED");
    }
    return {
      ok: entry.status >= 200 && entry.status < 300,
      status: entry.status ?? 200,
      async json() {
        return entry.body;
      },
    };
  };
}

test("primary-first selects JLP when all 3 servers are healthy", async () => {
  const fetchFn = makeMockFetch({
    "https://kernels.mitchell.science/health": {
      status: 200,
      body: { status: "ok", server_name: "JLP", active_sessions: 3, max_sessions: 20, available_slots: 17, kernel_image_id: "img1" },
    },
    "https://kernels2.mitchell.science/health": {
      status: 200,
      body: { status: "ok", server_name: "Server 2", active_sessions: 0, max_sessions: 20, available_slots: 20, kernel_image_id: "img1" },
    },
    "https://kernels3.mitchell.science/health": {
      status: 200,
      body: { status: "ok", server_name: "Server 3", active_sessions: 0, max_sessions: 20, available_slots: 20, kernel_image_id: "img1" },
    },
  });

  const sel = await Failover.selectServerForLaunch({ fetchFn });
  assert.equal(sel.selected.url, "https://kernels.mitchell.science");
  assert.equal(sel.selected.serverName, "JLP");
  assert.equal(sel.isFallback, false);
  assert.equal(sel.reason, "primary");
});

test("falls over to Server 2 when JLP is offline", async () => {
  const fetchFn = makeMockFetch({
    "https://kernels.mitchell.science/health": { throw: "network down" },
    "https://kernels2.mitchell.science/health": {
      status: 200,
      body: { status: "ok", server_name: "Riker", active_sessions: 1, max_sessions: 20, available_slots: 19 },
    },
    "https://kernels3.mitchell.science/health": {
      status: 200,
      body: { status: "ok", server_name: "Data", active_sessions: 0, max_sessions: 20, available_slots: 20 },
    },
  });

  const sel = await Failover.selectServerForLaunch({ fetchFn });
  assert.equal(sel.selected.url, "https://kernels2.mitchell.science");
  assert.equal(sel.selected.serverName, "Riker");
  assert.equal(sel.isFallback, true);
  assert.equal(sel.reason, "failover-offline");
});

test("falls over to Server 3 when JLP is offline and Server 2 returns 502", async () => {
  const fetchFn = makeMockFetch({
    "https://kernels.mitchell.science/health": { throw: "timeout" },
    "https://kernels2.mitchell.science/health": { status: 502, body: {} },
    "https://kernels3.mitchell.science/health": {
      status: 200,
      body: { status: "ok", server_name: "Server 3", active_sessions: 2, max_sessions: 20, available_slots: 18 },
    },
  });

  const sel = await Failover.selectServerForLaunch({ fetchFn });
  assert.equal(sel.selected.url, "https://kernels3.mitchell.science");
  assert.equal(sel.isFallback, true);
});

test("falls over to Server 2 when JLP is full (available_slots == 0)", async () => {
  const fetchFn = makeMockFetch({
    "https://kernels.mitchell.science/health": {
      status: 200,
      body: { status: "ok", server_name: "JLP", active_sessions: 20, max_sessions: 20, available_slots: 0 },
    },
    "https://kernels2.mitchell.science/health": {
      status: 200,
      body: { status: "ok", server_name: "Server 2", active_sessions: 5, max_sessions: 20, available_slots: 15 },
    },
    "https://kernels3.mitchell.science/health": { throw: "offline" },
  });

  const sel = await Failover.selectServerForLaunch({ fetchFn });
  assert.equal(sel.selected.url, "https://kernels2.mitchell.science");
  assert.equal(sel.isFallback, true);
  assert.equal(sel.reason, "failover-capacity");
});

test("sticks to warm saved session if healthy, fails over if saved server goes offline", async () => {
  const healthyFetch = makeMockFetch({
    "https://kernels.mitchell.science/health": {
      status: 200,
      body: { status: "ok", server_name: "JLP", active_sessions: 0, max_sessions: 20, available_slots: 20 },
    },
    "https://kernels2.mitchell.science/health": {
      status: 200,
      body: { status: "ok", server_name: "Server 2", active_sessions: 1, max_sessions: 20, available_slots: 19 },
    },
    "https://kernels3.mitchell.science/health": { throw: "offline" },
  });

  const sticky = await Failover.selectServerForLaunch({
    fetchFn: healthyFetch,
    savedSessionOrigin: "https://kernels2.mitchell.science",
  });
  assert.equal(sticky.selected.url, "https://kernels2.mitchell.science");
  assert.equal(sticky.savedServerDown, false);
  assert.equal(sticky.reason, "saved-fallback");

  const downFetch = makeMockFetch({
    "https://kernels.mitchell.science/health": { throw: "jlp rebooting" },
    "https://kernels2.mitchell.science/health": {
      status: 200,
      body: { status: "ok", server_name: "Server 2", active_sessions: 0, max_sessions: 20, available_slots: 20 },
    },
    "https://kernels3.mitchell.science/health": { throw: "offline" },
  });

  const failover = await Failover.selectServerForLaunch({
    fetchFn: downFetch,
    savedSessionOrigin: "https://kernels.mitchell.science",
  });
  assert.equal(failover.savedServerDown, true);
  assert.equal(failover.selected.url, "https://kernels2.mitchell.science");
});

test("excludeUrls skips a server that failed mid-spawn", async () => {
  const fetchFn = makeMockFetch({
    "https://kernels.mitchell.science/health": {
      status: 200,
      body: { status: "ok", server_name: "JLP", active_sessions: 1, max_sessions: 20, available_slots: 19 },
    },
    "https://kernels2.mitchell.science/health": {
      status: 200,
      body: { status: "ok", server_name: "Server 2", active_sessions: 0, max_sessions: 20, available_slots: 20 },
    },
    "https://kernels3.mitchell.science/health": { throw: "offline" },
  });

  const sel = await Failover.selectServerForLaunch({
    fetchFn,
    excludeUrls: ["https://kernels.mitchell.science"],
  });
  assert.equal(sel.selected.url, "https://kernels2.mitchell.science");
  assert.equal(sel.isFallback, true);
});

test("ignores raw 12-hex Docker container hostnames in favor of friendly server label", async () => {
  const fetchFn = makeMockFetch({
    "https://kernels.mitchell.science/health": {
      status: 200,
      body: { status: "ok", server_name: "a1b2c3d4e5f6", active_sessions: 0, max_sessions: 20 },
    },
  });
  const p = await Failover.probeServerHealth(Failover.DEFAULT_SERVERS[0], { fetchFn });
  assert.equal(p.serverName, "JLP");
});

test("health monitor triggers onDisconnect after 2 consecutive failures and discovers fallback", async () => {
  let jlpOnline = true;
  const fetchFn = async (url) => {
    if (url.startsWith("https://kernels.mitchell.science")) {
      if (!jlpOnline) throw new Error("JLP down");
      return { ok: true, status: 200, json: async () => ({ status: "ok", server_name: "JLP", active_sessions: 1, max_sessions: 20 }) };
    }
    if (url.startsWith("https://kernels2.mitchell.science")) {
      return { ok: true, status: 200, json: async () => ({ status: "ok", server_name: "Server 2", active_sessions: 0, max_sessions: 20 }) };
    }
    throw new Error("offline");
  };

  let disconnectPayload = null;
  let recovered = false;
  const mon = Failover.createHealthMonitor({
    server: Failover.DEFAULT_SERVERS[0],
    consecutiveFailures: 2,
    fetchFn,
    onDisconnect: (p) => { disconnectPayload = p; },
    onRecover: () => { recovered = true; },
  });

  // Healthy check
  let r = await mon.checkNow(false);
  assert.equal(r.healthy, true);
  assert.equal(disconnectPayload, null);

  // First failure -> pending (no false alarm on transient blip)
  jlpOnline = false;
  r = await mon.checkNow(false);
  assert.equal(r.healthy, false);
  assert.equal(r.pending, true);
  assert.equal(disconnectPayload, null);

  // Second consecutive failure -> triggers disconnect + discovers Server 2
  r = await mon.checkNow(false);
  assert.equal(r.healthy, false);
  assert.ok(disconnectPayload);
  assert.equal(disconnectPayload.fallback.url, "https://kernels2.mitchell.science");

  // Recovery if JLP comes back before switch
  jlpOnline = true;
  r = await mon.checkNow(false);
  assert.equal(r.healthy, true);
  assert.equal(recovered, true);
  mon.stop();
});

test("query override and sessionStorage failover state round-trip cleanly", () => {
  const ov = Failover.readQueryOverride(Failover.DEFAULT_SERVERS, "?kernel_server=server2");
  assert.equal(ov.url, "https://kernels2.mitchell.science");

  const mem = new Map();
  const mockStore = {
    getItem: (k) => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => mem.set(k, v),
    removeItem: (k) => mem.delete(k),
  };
  assert.equal(
    Failover.saveFailoverState(
      { pathname: "/tutorials/ch1.html", preferredUrl: "https://kernels2.mitchell.science", edits: ["x = 42"] },
      mockStore
    ),
    true
  );
  const consumed = Failover.consumeFailoverState("/tutorials/ch1.html", mockStore);
  assert.equal(consumed.preferredUrl, "https://kernels2.mitchell.science");
  assert.deepEqual(consumed.edits, ["x = 42"]);
  // Consumed once only
  assert.equal(Failover.consumeFailoverState("/tutorials/ch1.html", mockStore), null);
});
