/**
 * Live record feed renderer with PID dropdown filter and metric quick-filter chips.
 * Uses DOM nodes + textContent only (no innerHTML XSS risk).
 */
export function initFeed() {
  const tbody = document.getElementById("feed-tbody");
  const pidSelect = document.getElementById("instance-filter");
  const chipGroup = document.getElementById("feed-filter-chips");

  let latestDocs = [];
  let activeChip = "all";
  let selectedPid = "all";
  let connected = false;

  function renderRows() {
    if (!tbody) return;
    tbody.textContent = "";

    if (!connected) {
      const tr = document.createElement("tr");
      const td = document.createElement("td");
      td.colSpan = 5;
      td.className = "empty-row-box";
      td.textContent = "Disconnected — start the FastAPI backend on 127.0.0.1:8000 to stream udb_assignment.readings.";
      tr.appendChild(td);
      tbody.appendChild(tr);
      return;
    }

    const filtered = latestDocs.filter((doc) => {
      if (selectedPid !== "all" && String(doc.instance) !== selectedPid) return false;
      if (activeChip === "hot") return Number(doc.temperature) >= 35;
      if (activeChip === "humid") return Number(doc.humidity) >= 70;
      if (activeChip === "high-p") return Number(doc.pressure) >= 1015;
      return true;
    });

    if (!filtered.length) {
      const tr = document.createElement("tr");
      const td = document.createElement("td");
      td.colSpan = 5;
      td.className = "empty-row-box";
      td.textContent =
        latestDocs.length === 0
          ? "No records in udb_assignment.readings yet. Start load generation to stream documents."
          : "No recent records match the active PID or metric filter.";
      tr.appendChild(td);
      tbody.appendChild(tr);
      return;
    }

    for (const doc of filtered.slice(0, 40)) {
      const tr = document.createElement("tr");

      const cells = [
        String(doc.instance),
        `${Number(doc.temperature).toFixed(2)} °C`,
        `${Number(doc.humidity).toFixed(2)} %`,
        `${Number(doc.pressure).toFixed(2)} hPa`,
        String(doc.time || "").replace("T", " ").slice(0, 19) + "Z",
      ];

      cells.forEach((txt) => {
        const td = document.createElement("td");
        td.textContent = txt;
        tr.appendChild(td);
      });

      tbody.appendChild(tr);
    }
  }

  function syncPidOptions(distinctPids) {
    if (!pidSelect) return;
    const current = pidSelect.value || "all";
    const pids = Array.isArray(distinctPids) ? distinctPids.map(String) : [];

    pidSelect.textContent = "";
    const allOpt = document.createElement("option");
    allOpt.value = "all";
    allOpt.textContent = "All instances";
    pidSelect.appendChild(allOpt);

    pids.forEach((pid) => {
      const opt = document.createElement("option");
      opt.value = pid;
      opt.textContent = `PID ${pid}`;
      pidSelect.appendChild(opt);
    });

    if (current !== "all" && pids.includes(current)) {
      pidSelect.value = current;
      selectedPid = current;
    } else {
      pidSelect.value = "all";
      selectedPid = "all";
    }
  }

  if (pidSelect) {
    pidSelect.addEventListener("change", () => {
      selectedPid = pidSelect.value;
      renderRows();
    });
  }

  if (chipGroup) {
    chipGroup.querySelectorAll(".filter-chip").forEach((chip) => {
      chip.addEventListener("click", () => {
        activeChip = chip.dataset.filter || "all";
        renderRows();
      });
    });
  }

  return {
    update(telemetry) {
      connected = true;
      latestDocs = Array.isArray(telemetry?.recent_docs) ? telemetry.recent_docs : [];
      syncPidOptions(telemetry?.distinct_pids || []);
      renderRows();
    },
    setDisconnected() {
      connected = false;
      latestDocs = [];
      syncPidOptions([]);
      renderRows();
    },
  };
}
