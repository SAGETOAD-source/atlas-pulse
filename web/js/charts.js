/**
 * Chart.js lifecycle and live telemetry / storage updaters.
 * Replaces "Illustrative" labels ONLY when real data is displayed.
 * Keeps Chapter 2 decorative story sample cards labeled "Illustrative".
 */

function readToken(name) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

const ILLUSTRATIVE_INSERTS = [14, 28, 52, 88, 146, 212, 268, 294, 260, 316, 344, 332];
const ILLUSTRATIVE_STREAM = [
  [24, 29, 34, 31, 41, 38, 43, 35, 30, 36],
  [45, 58, 62, 54, 71, 82, 76, 65, 69, 74],
  [1002, 1009, 1014, 1011, 1019, 1024, 1017, 1006, 999, 1012],
  [0.4, 0.9, 1.3, 0.6, 1.1, 0.3, 1.4, 0.8, 0.5, 1.0],
];

export function initCharts() {
  const ChartLib = window.Chart;
  if (!ChartLib) {
    return {
      updateTelemetry() {},
      updateStorage() {},
      setDisconnected() {},
    };
  }

  const baseGrid = { color: readToken("--chart-grid-dark") };
  const baseTicks = {
    color: readToken("--chart-tick-dark"),
    font: { family: "Geist Mono Variable, monospace", size: 10 },
  };

  function makeLineShell(id, label, color, initialData = []) {
    const el = document.getElementById(id);
    if (!el) return null;
    return new ChartLib(el, {
      type: "line",
      data: {
        labels: Array.from({ length: 12 }, (_, i) => `${(i - 11) * 2}s`),
        datasets: [
          {
            label,
            data: initialData,
            borderColor: color,
            backgroundColor: readToken("--raw-accent-14"),
            borderWidth: 2,
            fill: initialData.length > 0,
            tension: 0.32,
            pointRadius: 0,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: false,
        plugins: { legend: { display: false } },
        scales: {
          x: { grid: baseGrid, ticks: { ...baseTicks, maxTicksLimit: 6 } },
          y: { grid: baseGrid, ticks: { ...baseTicks, maxTicksLimit: 5 }, min: 0, suggestedMax: 10 },
        },
      },
    });
  }

  const insertsChart = makeLineShell(
    "chart-inserts",
    "Inserts/s (Illustrative)",
    readToken("--chart-inserts-line"),
    ILLUSTRATIVE_INSERTS
  );
  const memoryChart = makeLineShell("chart-memory", "Memory MB", readToken("--chart-memory-line"));
  const uploadChart = makeLineShell("chart-upload", "Upload KB/s", readToken("--chart-upload-line"));
  const downloadChart = makeLineShell("chart-download", "Download KB/s", readToken("--chart-download-line"));

  const gaugeEl = document.getElementById("chart-gauge");
  const gaugeChart = gaugeEl
    ? new ChartLib(gaugeEl, {
        type: "doughnut",
        data: {
          labels: ["Used MB", "Remaining MB"],
          datasets: [
            {
              data: [0, 512],
              backgroundColor: [readToken("--chart-gauge-used"), readToken("--chart-gauge-free")],
              borderWidth: 0,
            },
          ],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          cutout: "76%",
          animation: false,
          plugins: { legend: { display: false }, tooltip: { enabled: false } },
        },
      })
    : null;

  const streamLine = readToken("--chart-stream-line");
  const streamFill = readToken("--chart-stream-fill");
  const streamPointBg = readToken("--chart-stream-point-bg");
  const streamPointBorder = readToken("--chart-stream-point-border");
  const streamGrid = readToken("--chart-stream-grid");
  const streamTick = readToken("--chart-stream-tick");

  const streamCharts = ILLUSTRATIVE_STREAM.map((series, idx) => {
    const el = document.getElementById(`stream-chart-${idx}`);
    if (!el) return null;
    return new ChartLib(el, {
      type: "line",
      data: {
        labels: series.map((_, i) => `t${i + 1}`),
        datasets: [
          {
            data: series,
            borderColor: streamLine,
            backgroundColor: streamFill,
            borderWidth: 2,
            fill: true,
            tension: 0.35,
            pointRadius: 2.5,
            pointBackgroundColor: streamPointBg,
            pointBorderColor: streamPointBorder,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: false,
        plugins: { legend: { display: false }, tooltip: { enabled: false } },
        scales: {
          x: { display: false },
          y: {
            display: true,
            grid: { color: streamGrid },
            ticks: { color: streamTick, font: { family: "Geist Mono Variable, monospace", size: 9 }, maxTicksLimit: 3 },
          },
        },
      },
    });
  });

  const hudGens = document.getElementById("hud-generators");
  const hudRate = document.getElementById("hud-rate");
  const hudStorage = document.getElementById("hud-storage");
  const spikeReadout = document.getElementById("spike-readout");
  const spikeTotalDocs = document.getElementById("spike-total-docs");
  const insertsIllusBadge = document.getElementById("inserts-illustrative-badge");
  const insertsEmptyBar = document.getElementById("inserts-empty-state");
  const metricMemory = document.getElementById("metric-memory");
  const metricUpload = document.getElementById("metric-upload");
  const metricDownload = document.getElementById("metric-download");
  const metricStorage = document.getElementById("metric-storage");
  const metricStorageLeft = document.getElementById("metric-storage-left");
  const gaugePct = document.getElementById("gauge-pct");
  const storageBarFill = document.getElementById("storage-bar-fill");
  const streamIllusBadges = Array.from(document.querySelectorAll("[data-stream-illustrative]"));

  function setLineSeries(chart, labels, values, filled = false) {
    if (!chart) return;
    chart.data.labels = labels;
    chart.data.datasets[0].data = values;
    chart.data.datasets[0].fill = filled;
    chart.update("none");
  }

  function updateStreamCards(recentDocs, historyInserts, isDemo = false) {
    const hasDocs = Array.isArray(recentDocs) && recentDocs.length > 0;
    streamIllusBadges.forEach((b) => {
      if (isDemo) {
        b.hidden = false;
        b.textContent = "Simulated";
      } else {
        b.textContent = "Illustrative";
        b.hidden = hasDocs;
      }
    });

    if (!hasDocs) {
      const defaults = [
        ["20–45°C", "Temperature generator band. Reveal card for chart."],
        ["30–90%", "Humidity generator band. Reveal card for chart."],
        ["980–1030", "Barometric pressure band (hPa). Reveal card for chart."],
        ["0.25–1.5s", "Per-worker batch delay profile. Reveal card for chart."],
      ];
      defaults.forEach(([val, desc], idx) => {
        const vEl = document.getElementById(`stream-val-${idx}`);
        const dEl = document.getElementById(`stream-desc-${idx}`);
        if (vEl) vEl.textContent = val;
        if (dEl) dEl.textContent = desc;
        if (streamCharts[idx]) {
          streamCharts[idx].data.labels = ILLUSTRATIVE_STREAM[idx].map((_, i) => `t${i + 1}`);
          streamCharts[idx].data.datasets[0].data = ILLUSTRATIVE_STREAM[idx];
          streamCharts[idx].update("none");
        }
      });
      return;
    }

    const slice = recentDocs.slice(0, 12).reverse();
    const latest = slice[slice.length - 1];
    const labels = slice.map((_, i) => `#${i + 1}`);
    const temps = slice.map((d) => Number(d.temperature));
    const hums = slice.map((d) => Number(d.humidity));
    const press = slice.map((d) => Number(d.pressure));
    const rates = (historyInserts || []).slice(-12);

    const updates = [
      [`${Number(latest.temperature).toFixed(2)}°C`, `Latest PID ${latest.instance} reading`, temps, labels],
      [`${Number(latest.humidity).toFixed(2)}%`, `Latest PID ${latest.instance} reading`, hums, labels],
      [`${Number(latest.pressure).toFixed(1)}`, `hPa · PID ${latest.instance}`, press, labels],
      [
        `${(rates[rates.length - 1] ?? 0).toFixed(1)} /s`,
        "Live insert velocity across workers",
        rates.length ? rates : [0],
        (rates.length ? rates : [0]).map((_, i) => `s${i + 1}`),
      ],
    ];

    updates.forEach(([val, desc, data, lbls], idx) => {
      const vEl = document.getElementById(`stream-val-${idx}`);
      const dEl = document.getElementById(`stream-desc-${idx}`);
      if (vEl) vEl.textContent = val;
      if (dEl) dEl.textContent = desc;
      if (streamCharts[idx]) {
        streamCharts[idx].data.labels = lbls;
        streamCharts[idx].data.datasets[0].data = data;
        streamCharts[idx].update("none");
      }
    });
  }

  return {
    updateTelemetry(telemetry, opts = {}) {
      if (!telemetry) return;
      const isDemo = Boolean(opts.isDemo);
      if (hudGens) hudGens.textContent = `${telemetry.active_generators} / 20`;
      if (hudRate) hudRate.textContent = `${telemetry.inserts_per_sec.toFixed(1)} docs/s`;
      if (spikeReadout) spikeReadout.textContent = `${telemetry.inserts_per_sec.toFixed(1)} docs/s`;
      if (spikeTotalDocs) spikeTotalDocs.textContent = telemetry.doc_count.toLocaleString();
      if (metricMemory) metricMemory.textContent = `${telemetry.script_memory_mb.toFixed(1)} MB`;
      if (metricUpload) metricUpload.textContent = `${telemetry.upload_kbps.toFixed(1)} KB/s`;
      if (metricDownload) metricDownload.textContent = `${telemetry.download_kbps.toFixed(1)} KB/s`;

      if (insertsIllusBadge) {
        if (isDemo) {
          insertsIllusBadge.hidden = false;
          insertsIllusBadge.textContent = "Demo data - simulated";
        } else {
          insertsIllusBadge.textContent = "Illustrative";
          insertsIllusBadge.hidden = true;
        }
      }
      if (insertsEmptyBar) {
        if (isDemo) {
          insertsEmptyBar.hidden = false;
          const title = insertsEmptyBar.querySelector(".eyebrow-accent");
          const msg = insertsEmptyBar.querySelector(".copy-muted");
          if (title) title.textContent = "DEMO DATA - SIMULATED";
          if (msg) msg.textContent = "Client-side simulation · No backend or Atlas connected";
        } else {
          insertsEmptyBar.hidden = true;
        }
      }

      const hist = telemetry.history || {};
      const labels = hist.labels || [];
      setLineSeries(insertsChart, labels, hist.inserts_per_sec || [], true);
      setLineSeries(memoryChart, labels, hist.script_memory_mb || [], false);
      setLineSeries(uploadChart, labels, hist.upload_kbps || [], false);
      setLineSeries(downloadChart, labels, hist.download_kbps || [], false);

      updateStreamCards(telemetry.recent_docs || [], hist.inserts_per_sec || [], isDemo);
    },

    updateStorage(storage) {
      if (!storage) return;
      const used = Number(storage.used_mb || 0);
      const left = Number(storage.left_mb || 0);
      const pct = Number(storage.percent || 0);
      if (hudStorage) hudStorage.textContent = `${used.toFixed(2)} / 512 MB`;
      if (metricStorage) metricStorage.textContent = `${used.toFixed(2)} / 512 MB`;
      if (metricStorageLeft) metricStorageLeft.textContent = `${left.toFixed(2)} MB`;
      if (gaugePct) gaugePct.textContent = `${pct.toFixed(1)}%`;
      if (storageBarFill) storageBarFill.style.width = `${Math.min(100, Math.max(0, pct)).toFixed(1)}%`;
      if (gaugeChart) {
        gaugeChart.data.datasets[0].data = [Math.max(0, used), Math.max(0, 512 - used)];
        gaugeChart.update("none");
      }
    },

    setDisconnected(reasonText) {
      if (hudGens) hudGens.textContent = "— / 20";
      if (hudRate) hudRate.textContent = "— docs/s";
      if (hudStorage) hudStorage.textContent = "— / 512 MB";
      if (spikeReadout) spikeReadout.textContent = "— docs/s";
      if (spikeTotalDocs) spikeTotalDocs.textContent = "—";
      if (insertsIllusBadge) {
        insertsIllusBadge.textContent = "Illustrative";
        insertsIllusBadge.hidden = false;
      }
      if (insertsEmptyBar) {
        insertsEmptyBar.hidden = false;
        const title = insertsEmptyBar.querySelector(".eyebrow-accent");
        const msg = insertsEmptyBar.querySelector(".copy-muted");
        if (title) title.textContent = "ILLUSTRATIVE SAMPLE CURVE";
        if (msg && reasonText) msg.textContent = reasonText;
      }
      setLineSeries(
        insertsChart,
        Array.from({ length: 12 }, (_, i) => `${(i - 11) * 2}s`),
        ILLUSTRATIVE_INSERTS,
        true
      );
      updateStreamCards([], [], false);
    },
  };
}
