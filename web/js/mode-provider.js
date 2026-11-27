import { createDemoSimulator } from "./demo-simulator.js";

/**
 * Mode provider: switches cleanly between Local Mode (127.0.0.1 FastAPI + /ws)
 * and Demo Mode (static Vercel /web deployment with simulated client-side data).
 * Public non-loopback hosts NEVER call localhost, /api, or /ws.
 */
export function isDemoEnvironment() {
  const params = new URLSearchParams(window.location.search);
  const flag = (params.get("demo") || params.get("mode") || "").toLowerCase();
  if (flag === "1" || flag === "true" || flag === "demo") return true;
  if (flag === "0" || flag === "false" || flag === "local") return false;

  const host = (window.location.hostname || "").toLowerCase();
  const isLoopback = host === "127.0.0.1" || host === "localhost" || host === "::1" || host === "[::1]";
  return !isLoopback;
}

export function initModeProvider({ charts, feed, controls }) {
  const modeBadge = document.getElementById("mode-badge");
  const modeText = modeBadge ? modeBadge.querySelector("span:last-child") : null;
  const demoMode = isDemoEnvironment();

  function setBadge(mode, label) {
    if (!modeBadge) return;
    modeBadge.dataset.mode = mode;
    if (modeText) modeText.textContent = label;
  }

  if (demoMode) {
    const sim = createDemoSimulator();
    setBadge("demo", "Demo data - simulated");

    const demoActions = {
      isDemo: true,
      async startWorkers(instances) {
        return sim.start(instances);
      },
      async scaleWorkers(instances) {
        return sim.scale(instances);
      },
      async stopWorkers() {
        return sim.stop();
      },
      async resetReadings() {
        throw new Error("Real Reset is unavailable in Demo Mode.");
      },
    };

    const ctrl = controls(demoActions);
    const unsubscribe = sim.subscribe((snapshot) => {
      charts.updateStorage(snapshot.storage);
      charts.updateTelemetry(snapshot.telemetry, { isDemo: true });
      feed.update(snapshot.telemetry);
      ctrl.updateFromTelemetry(snapshot.telemetry, snapshot.storage);
      setBadge("demo", "Demo data - simulated");
    });

    return () => {
      unsubscribe();
      sim.destroy();
    };
  }

  // --- Local Mode (127.0.0.1 FastAPI backend + WebSocket /ws) ---
  let ws = null;
  let reconnectTimer = null;
  let stopped = false;

  async function postJson(url, body) {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    let data = null;
    try {
      data = await res.json();
    } catch {
      data = null;
    }
    if (!res.ok) {
      throw new Error(data?.detail || `Request failed (${res.status})`);
    }
    return data;
  }

  const localActions = {
    isDemo: false,
    startWorkers(instances) {
      return postJson("/api/generators/start", { instances });
    },
    scaleWorkers(instances) {
      return postJson("/api/generators/scale", { instances });
    },
    stopWorkers() {
      return postJson("/api/generators/stop", {});
    },
    resetReadings(confirm) {
      return postJson("/api/reset", { confirm });
    },
  };

  const ctrl = controls(localActions);

  function applySnapshot(snapshot) {
    if (!snapshot) return;
    const { telemetry, storage } = snapshot;
    if (storage) {
      charts.updateStorage(storage);
    }
    if (telemetry) {
      charts.updateTelemetry(telemetry, { isDemo: false });
      feed.update(telemetry);
      ctrl.updateFromTelemetry(telemetry, storage);
      if (telemetry.atlas_connected) {
        setBadge("local", "LOCAL // LIVE");
      } else {
        setBadge("error", "LOCAL // ATLAS ERR");
      }
    }
  }

  function handleMessage(raw) {
    let msg = null;
    try {
      msg = JSON.parse(raw);
    } catch {
      return;
    }
    if (!msg || !msg.type) return;

    if (msg.type === "snapshot") {
      applySnapshot(msg.data);
    } else if (msg.type === "telemetry") {
      charts.updateTelemetry(msg.data, { isDemo: false });
      feed.update(msg.data);
      ctrl.updateFromTelemetry(msg.data, null);
      setBadge(
        msg.data?.atlas_connected ? "local" : "error",
        msg.data?.atlas_connected ? "LOCAL // LIVE" : "LOCAL // ATLAS ERR"
      );
    } else if (msg.type === "storage") {
      charts.updateStorage(msg.data);
      ctrl.updateStorage(msg.data);
    } else if (msg.type === "event") {
      ctrl.handleEvent(msg.data);
    }
  }

  function scheduleReconnect() {
    if (stopped || reconnectTimer !== null) return;
    reconnectTimer = window.setTimeout(() => {
      reconnectTimer = null;
      connect();
    }, 3000);
  }

  async function connect() {
    setBadge("static", "CONNECTING…");
    try {
      const stateRes = await fetch("/api/state", { cache: "no-store" });
      if (!stateRes.ok) throw new Error(`HTTP ${stateRes.status}`);
      const snapshot = await stateRes.json();
      applySnapshot(snapshot);
    } catch {
      setBadge("error", "DISCONNECTED");
      charts.setDisconnected("Backend unreachable — retrying connection…");
      feed.setDisconnected();
      ctrl.setDisconnected("Backend offline — start FastAPI on 127.0.0.1:8000. Retrying every 3s…");
      scheduleReconnect();
      return;
    }

    const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
    const wsUrl = `${proto}//${window.location.host}/ws`;
    try {
      ws = new WebSocket(wsUrl);
      ws.addEventListener("message", (evt) => handleMessage(evt.data));
      ws.addEventListener("close", () => {
        if (stopped) return;
        setBadge("error", "DISCONNECTED");
        ctrl.setDisconnected("WebSocket disconnected — reconnecting in 3s…");
        scheduleReconnect();
      });
      ws.addEventListener("error", () => {
        ws?.close();
      });
    } catch {
      scheduleReconnect();
    }
  }

  connect();

  return () => {
    stopped = true;
    if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
    ws?.close();
  };
}
