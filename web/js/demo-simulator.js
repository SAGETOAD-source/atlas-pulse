/**
 * Client-side telemetry simulator for Demo Mode (static /web deployment).
 * Models realistic ranges from generator.py and monitor.py without any backend,
 * Atlas connection, or loopback/backend network calls.
 */

const BASE_DOC_BYTES = 680;
const LIMIT_BYTES = 512 * 1024 * 1024;
const CUTOFF_RATIO = 0.9;

function randBetween(min, max) {
  return min + Math.random() * (max - min);
}

function nowUtcTimeLabel(offsetSec = 0) {
  const d = new Date(Date.now() + offsetSec * 1000);
  return d.toISOString().slice(11, 19);
}

export function createDemoSimulator() {
  let targetInstances = 8;
  let running = true;
  let cutoffTriggered = false;
  let stopReason = null;
  let usedBytes = 142.4 * 1024 * 1024;
  let docCount = 184260;
  let seq = 1;
  let timerId = null;

  const labels = [];
  const insertsHist = [];
  const memoryHist = [];
  const uploadHist = [];
  const downloadHist = [];
  const recentDocs = [];
  const subscribers = new Set();

  // Seed realistic 30-sample rolling history so charts & feed render immediately
  for (let i = 29; i >= 0; i -= 1) {
    const activeAtPoint = Math.max(1, Math.min(targetInstances, Math.round(((30 - i) / 30) * targetInstances)));
    const rate = Number((activeAtPoint * randBetween(44, 54)).toFixed(2));
    const mem = Number((activeAtPoint * randBetween(39.4, 41.8)).toFixed(2));
    const up = Number(((rate * BASE_DOC_BYTES) / 1024 * randBetween(0.96, 1.06)).toFixed(2));
    const down = Number((3.8 + activeAtPoint * 0.42 + randBetween(0.1, 0.9)).toFixed(2));
    labels.push(nowUtcTimeLabel(-i * 2));
    insertsHist.push(rate);
    memoryHist.push(mem);
    uploadHist.push(up);
    downloadHist.push(down);
  }

  for (let i = 0; i < 24; i += 1) {
    const pid = 9101 + (i % targetInstances);
    recentDocs.unshift({
      id: `sim_${String(seq++).padStart(8, "0")}`,
      instance: pid,
      temperature: Number(randBetween(20.5, 44.5).toFixed(2)),
      humidity: Number(randBetween(31.0, 89.0).toFixed(2)),
      pressure: Number(randBetween(981.0, 1029.0).toFixed(2)),
      time: new Date(Date.now() - (24 - i) * 350).toISOString(),
    });
  }

  function buildProcesses(eachEst) {
    if (!running || cutoffTriggered) return [];
    const list = [];
    for (let i = 0; i < targetInstances; i += 1) {
      list.push({
        pid: 9101 + i,
        script: "generator.py (sim)",
        memory_mb: Number(randBetween(39.6, 41.9).toFixed(2)),
        est_upload_kbps: eachEst,
        origin: "managed",
      });
    }
    return list;
  }

  function buildSnapshot() {
    const active = running && !cutoffTriggered ? targetInstances : 0;
    const rate = insertsHist[insertsHist.length - 1] ?? 0;
    const eachEst = active > 0 ? Number(((rate * BASE_DOC_BYTES) / 1024 / active).toFixed(2)) : 0;
    const processes = buildProcesses(eachEst);
    const totalMem = active > 0 ? Number(processes.reduce((acc, p) => acc + p.memory_mb, 0).toFixed(2)) : 0;
    const usedMb = Number((usedBytes / (1024 * 1024)).toFixed(2));
    const leftMb = Number((512 - usedMb).toFixed(2));
    const percent = Number(((usedBytes / LIMIT_BYTES) * 100).toFixed(2));
    const distinctPids = Array.from(new Set(recentDocs.map((d) => d.instance))).sort((a, b) => a - b);

    return {
      mode: "demo",
      telemetry: {
        timestamp: new Date().toISOString(),
        atlas_connected: true,
        running: active > 0,
        target_instances: targetInstances,
        active_generators: active,
        stop_reason: stopReason,
        last_error: null,
        doc_count: docCount,
        inserts_per_sec: rate,
        script_memory_mb: totalMem,
        upload_kbps: uploadHist[uploadHist.length - 1] ?? 0,
        download_kbps: downloadHist[downloadHist.length - 1] ?? 0,
        est_upload_per_gen_kbps: eachEst,
        processes,
        external_generators: [],
        external_warning: null,
        recent_docs: recentDocs.slice(0, 60),
        distinct_pids: distinctPids,
        history: {
          labels: [...labels],
          inserts_per_sec: [...insertsHist],
          script_memory_mb: [...memoryHist],
          upload_kbps: [...uploadHist],
          download_kbps: [...downloadHist],
        },
      },
      storage: {
        used_bytes: Math.round(usedBytes),
        used_mb: usedMb,
        left_mb: leftMb,
        limit_mb: 512,
        percent,
        cutoff_percent: 90,
        cutoff_triggered: cutoffTriggered,
        updated_at: new Date().toISOString(),
      },
    };
  }

  function notify() {
    const snap = buildSnapshot();
    subscribers.forEach((cb) => cb(snap));
  }

  function pushSample() {
    const active = running && !cutoffTriggered ? targetInstances : 0;
    const rate = active > 0 ? Number((active * randBetween(43, 55)).toFixed(2)) : 0;
    const inserted = Math.round(rate * 2);
    docCount += inserted;
    usedBytes += inserted * BASE_DOC_BYTES;

    if (usedBytes >= CUTOFF_RATIO * LIMIT_BYTES) {
      usedBytes = CUTOFF_RATIO * LIMIT_BYTES + 120 * 1024;
      cutoffTriggered = true;
      running = false;
      stopReason =
        "Simulated 90% storage safety stop (460.9 MB / 512 MB). Real Reset is unavailable in Demo Mode — reload page to restart simulation.";
    }

    if (active > 0) {
      const batchSample = Math.min(active, 6);
      for (let i = 0; i < batchSample; i += 1) {
        const pid = 9101 + ((seq + i) % active);
        recentDocs.unshift({
          id: `sim_${String(seq++).padStart(8, "0")}`,
          instance: pid,
          temperature: Number(randBetween(20.2, 44.8).toFixed(2)),
          humidity: Number(randBetween(30.5, 89.6).toFixed(2)),
          pressure: Number(randBetween(980.4, 1029.6).toFixed(2)),
          time: new Date().toISOString(),
        });
      }
      if (recentDocs.length > 60) recentDocs.length = 60;
    }

    const mem = active > 0 ? Number((active * randBetween(39.8, 41.7)).toFixed(2)) : 0;
    const up = active > 0 ? Number(((rate * BASE_DOC_BYTES) / 1024 * randBetween(0.95, 1.07)).toFixed(2)) : 0.4;
    const down = active > 0 ? Number((3.6 + active * 0.44 + randBetween(0.1, 0.8)).toFixed(2)) : 0.6;

    labels.push(nowUtcTimeLabel());
    insertsHist.push(rate);
    memoryHist.push(mem);
    uploadHist.push(up);
    downloadHist.push(down);

    if (labels.length > 60) {
      labels.shift();
      insertsHist.shift();
      memoryHist.shift();
      uploadHist.shift();
      downloadHist.shift();
    }

    notify();
  }

  function ensureTicker() {
    if (timerId !== null) return;
    timerId = window.setInterval(pushSample, 2000);
  }

  ensureTicker();

  return {
    getSnapshot: buildSnapshot,
    subscribe(fn) {
      subscribers.add(fn);
      fn(buildSnapshot());
      return () => subscribers.delete(fn);
    },
    start(instances) {
      if (cutoffTriggered) {
        throw new Error("Simulated 90% storage limit reached; real Reset is unavailable in Demo Mode.");
      }
      targetInstances = Math.min(20, Math.max(1, Number(instances) || 1));
      running = true;
      stopReason = null;
      pushSample();
      return buildSnapshot();
    },
    scale(instances) {
      targetInstances = Math.min(20, Math.max(1, Number(instances) || 1));
      if (running && !cutoffTriggered) {
        pushSample();
      } else {
        notify();
      }
      return buildSnapshot();
    },
    stop() {
      running = false;
      stopReason = "Demo simulation stopped by user.";
      pushSample();
      return buildSnapshot();
    },
    destroy() {
      if (timerId !== null) {
        window.clearInterval(timerId);
        timerId = null;
      }
      subscribers.clear();
    },
  };
}
