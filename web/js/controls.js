/**
 * Control Room panel, process monitor table, and typed DELETE reset modal.
 * Supports both Local Mode (FastAPI) and Demo Mode (client-side simulation).
 */

function setButtonLabel(btn, label) {
  if (!btn) return;
  const lines = btn.querySelectorAll(".fx-roll-line");
  if (lines.length) {
    lines.forEach((el) => {
      el.textContent = label;
    });
    return;
  }
  const span = btn.querySelector("span");
  if (span) span.textContent = label;
}

export function initControls(apiClient) {
  const isDemo = Boolean(apiClient?.isDemo);
  const slider = document.getElementById("instances-slider");
  const output = document.getElementById("instances-output");
  const btnDec = document.getElementById("btn-dec");
  const btnInc = document.getElementById("btn-inc");
  const btnStart = document.getElementById("btn-start");
  const btnStop = document.getElementById("btn-stop");
  const btnResetOpen = document.getElementById("btn-reset-open");
  const modeNote = document.getElementById("controls-mode-note");

  const demoBanner = document.getElementById("demo-mode-banner");
  const extBanner = document.getElementById("external-procs-banner");
  const extText = document.getElementById("external-procs-text");
  const cutoffBanner = document.getElementById("cutoff-banner");
  const cutoffText = document.getElementById("cutoff-reason-text");
  const errBanner = document.getElementById("control-error-banner");
  const errText = document.getElementById("control-error-text");

  const procTbody = document.getElementById("process-tbody");
  const monitorTabs = document.getElementById("monitor-tabs");

  const resetModal = document.getElementById("reset-modal");
  const resetInput = document.getElementById("reset-confirm-input");
  const resetConfirm = document.getElementById("btn-reset-confirm");
  const resetClose = document.getElementById("btn-reset-close");
  const resetError = document.getElementById("reset-modal-error");

  let backendOnline = isDemo;
  let atlasOk = isDemo;
  let running = false;
  let sliderSyncedOnce = false;
  let cutoffTriggered = false;
  let hasExternalGenerators = false;
  let busy = false;
  let activeTab = "all";
  let lastProcesses = [];
  let lastTriggerEl = null;

  if (isDemo) {
    if (demoBanner) demoBanner.hidden = false;
    setButtonLabel(btnStart, "Start Simulation");
    setButtonLabel(btnStop, "Stop Simulation");
    setButtonLabel(btnResetOpen, "Reset Unavailable");
  }

  function showError(message) {
    if (!errBanner || !errText) return;
    if (!message) {
      errBanner.hidden = true;
      errText.textContent = "";
      return;
    }
    errBanner.hidden = false;
    errText.textContent = message;
  }

  function syncButtonStates() {
    const canOperate = backendOnline && atlasOk && !busy;
    if (slider) slider.disabled = !backendOnline || busy;
    if (btnDec) btnDec.disabled = !backendOnline || busy || Number(slider?.value || 20) <= 1;
    if (btnInc) btnInc.disabled = !backendOnline || busy || Number(slider?.value || 20) >= 20;

    if (btnStart) {
      btnStart.disabled = !canOperate || running || cutoffTriggered || hasExternalGenerators;
    }
    if (btnStop) {
      btnStop.disabled = !backendOnline || busy || !running;
    }
    if (btnResetOpen) {
      btnResetOpen.disabled = isDemo || !canOperate || hasExternalGenerators;
      btnResetOpen.setAttribute("aria-disabled", isDemo ? "true" : String(btnResetOpen.disabled));
    }

    if (modeNote) {
      if (isDemo) {
        modeNote.textContent = cutoffTriggered
          ? "Demo data - simulated: 90% simulated limit reached — reload page to reset simulation (real Reset unavailable)."
          : running
            ? "Demo data - simulated: Start/Stop controls simulated workers only; real Reset unavailable."
            : "Demo data - simulated: simulation paused — click Start Simulation or adjust 1–20 simulated workers.";
      } else if (!backendOnline) {
        modeNote.textContent = "Backend disconnected — run uvicorn backend.app:app --host 127.0.0.1 --port 8000.";
      } else if (!atlasOk) {
        modeNote.textContent = "Atlas unreachable — check network or config.py on server.";
      } else if (hasExternalGenerators) {
        modeNote.textContent = "Start & Reset paused while external generator.py scripts are running.";
      } else if (cutoffTriggered) {
        modeNote.textContent = "Start blocked at 90% storage limit. Reset readings to free space.";
      } else if (running) {
        modeNote.textContent = "Managed generators active — slider scales workers live.";
      } else {
        modeNote.textContent = "Local mode ready — controls connected to 127.0.0.1 backend.";
      }
    }
  }

  function renderProcesses() {
    if (!procTbody) return;
    procTbody.textContent = "";

    if (!backendOnline) {
      const tr = document.createElement("tr");
      const td = document.createElement("td");
      td.colSpan = 5;
      td.className = "empty-row-box";
      td.textContent = "Disconnected — process monitor unavailable until local backend connects.";
      tr.appendChild(td);
      procTbody.appendChild(tr);
      return;
    }

    const filtered = lastProcesses.filter((p) => {
      if (activeTab === "managed") return p.origin === "managed";
      if (activeTab === "external") return p.origin === "external";
      return true;
    });

    if (!filtered.length) {
      const tr = document.createElement("tr");
      const td = document.createElement("td");
      td.colSpan = 5;
      td.className = "empty-row-box";
      td.textContent = isDemo
        ? lastProcesses.length === 0
          ? "Simulation stopped — click Start Simulation to spawn simulated workers."
          : `No ${activeTab} simulated scripts active.`
        : lastProcesses.length === 0
          ? "No generator.py or load scripts currently running."
          : `No ${activeTab} scripts running.`;
      tr.appendChild(td);
      procTbody.appendChild(tr);
      return;
    }

    for (const p of filtered) {
      const tr = document.createElement("tr");
      const est =
        p.est_upload_kbps !== null && p.est_upload_kbps !== undefined
          ? `${Number(p.est_upload_kbps).toFixed(1)} KB/s (estimated${isDemo ? " · simulated" : ""})`
          : "—";
      const cells = [
        String(p.pid),
        String(p.script),
        `${Number(p.memory_mb).toFixed(1)} MB`,
        est,
        isDemo ? "SIMULATED" : String(p.origin).toUpperCase(),
      ];
      cells.forEach((val) => {
        const td = document.createElement("td");
        td.textContent = val;
        tr.appendChild(td);
      });
      procTbody.appendChild(tr);
    }
  }

  function setInstancesUi(val) {
    const clamped = Math.min(20, Math.max(1, Number(val) || 1));
    if (slider) slider.value = String(clamped);
    if (output) output.textContent = String(clamped);
    syncButtonStates();
    return clamped;
  }

  async function applyScaleIfRunning(count) {
    if (!running || !backendOnline) return;
    busy = true;
    syncButtonStates();
    showError("");
    try {
      await apiClient.scaleWorkers(count);
    } catch (err) {
      showError(err.message);
    } finally {
      busy = false;
      syncButtonStates();
    }
  }

  if (slider) {
    slider.addEventListener("input", () => {
      if (output) output.textContent = slider.value;
      syncButtonStates();
    });
    slider.addEventListener("change", () => {
      applyScaleIfRunning(Number(slider.value));
    });
  }

  if (btnDec) {
    btnDec.addEventListener("click", () => {
      const next = setInstancesUi(Number(slider?.value || 20) - 1);
      applyScaleIfRunning(next);
    });
  }

  if (btnInc) {
    btnInc.addEventListener("click", () => {
      const next = setInstancesUi(Number(slider?.value || 20) + 1);
      applyScaleIfRunning(next);
    });
  }

  if (btnStart) {
    btnStart.addEventListener("click", async () => {
      busy = true;
      syncButtonStates();
      showError("");
      try {
        await apiClient.startWorkers(Number(slider?.value || 20));
        running = true;
      } catch (err) {
        showError(err.message);
      } finally {
        busy = false;
        syncButtonStates();
      }
    });
  }

  if (btnStop) {
    btnStop.addEventListener("click", async () => {
      busy = true;
      syncButtonStates();
      showError("");
      try {
        await apiClient.stopWorkers();
        running = false;
      } catch (err) {
        showError(err.message);
      } finally {
        busy = false;
        syncButtonStates();
      }
    });
  }

  if (monitorTabs) {
    monitorTabs.querySelectorAll(".tab-btn").forEach((tab) => {
      tab.addEventListener("click", () => {
        activeTab = tab.dataset.tab || "all";
        renderProcesses();
      });
    });
  }

  // Typed DELETE Modal (Local Mode only)
  function openResetModal() {
    if (isDemo || !resetModal) return;
    lastTriggerEl = document.activeElement;
    resetModal.hidden = false;
    if (resetInput) resetInput.value = "";
    if (resetConfirm) resetConfirm.disabled = true;
    if (resetError) {
      resetError.hidden = true;
      resetError.textContent = "";
    }
    resetInput?.focus();
  }

  function closeResetModal() {
    if (!resetModal || resetModal.hidden) return;
    resetModal.hidden = true;
    if (lastTriggerEl && typeof lastTriggerEl.focus === "function") {
      lastTriggerEl.focus();
    }
  }

  if (btnResetOpen) {
    btnResetOpen.addEventListener("click", openResetModal);
  }
  if (resetClose) {
    resetClose.addEventListener("click", closeResetModal);
  }
  if (resetModal) {
    resetModal.addEventListener("click", (e) => {
      if (e.target === resetModal) closeResetModal();
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && !resetModal.hidden) {
        closeResetModal();
      }
    });
  }
  if (resetInput && resetConfirm) {
    resetInput.addEventListener("input", () => {
      resetConfirm.disabled = isDemo || resetInput.value !== "DELETE";
    });
  }
  if (resetConfirm) {
    resetConfirm.addEventListener("click", async () => {
      if (isDemo || !resetInput || resetInput.value !== "DELETE") return;
      resetConfirm.disabled = true;
      if (resetError) resetError.hidden = true;
      try {
        await apiClient.resetReadings("DELETE");
        running = false;
        cutoffTriggered = false;
        closeResetModal();
        showError("");
      } catch (err) {
        if (resetError) {
          resetError.hidden = false;
          resetError.textContent = err.message;
        }
        resetConfirm.disabled = resetInput.value !== "DELETE";
      }
    });
  }

  return {
    updateFromTelemetry(telemetry, storage) {
      backendOnline = true;
      atlasOk = Boolean(telemetry?.atlas_connected);
      running = Boolean(telemetry?.running);
      hasExternalGenerators = Array.isArray(telemetry?.external_generators) && telemetry.external_generators.length > 0;
      lastProcesses = Array.isArray(telemetry?.processes) ? telemetry.processes : [];
      if (storage) cutoffTriggered = Boolean(storage.cutoff_triggered);

      if (slider && (!running || !sliderSyncedOnce) && telemetry?.target_instances) {
        sliderSyncedOnce = true;
        slider.value = String(telemetry.target_instances);
        if (output) output.textContent = String(telemetry.target_instances);
      }

      if (extBanner && extText) {
        if (telemetry?.external_warning) {
          extBanner.hidden = false;
          extText.textContent = telemetry.external_warning;
        } else {
          extBanner.hidden = true;
          extText.textContent = "";
        }
      }

      if (cutoffBanner && cutoffText) {
        if (cutoffTriggered || (telemetry?.stop_reason && telemetry.stop_reason.includes("90%"))) {
          cutoffBanner.hidden = false;
          cutoffText.textContent =
            telemetry?.stop_reason || "Storage reached 90% of 512 MB limit (460.8 MB).";
        } else {
          cutoffBanner.hidden = true;
          cutoffText.textContent = "";
        }
      }

      if (telemetry?.last_error) {
        showError(telemetry.last_error);
      } else {
        showError("");
      }

      syncButtonStates();
      renderProcesses();
    },

    updateStorage(storage) {
      if (!storage) return;
      cutoffTriggered = Boolean(storage.cutoff_triggered);
      if (cutoffBanner && cutoffText && cutoffTriggered) {
        cutoffBanner.hidden = false;
        cutoffText.textContent = `Auto-stopped at ${Number(storage.percent).toFixed(1)}% (${Number(storage.used_mb).toFixed(2)} / 512 MB; 90% cutoff).`;
      }
      syncButtonStates();
    },

    handleEvent(eventData) {
      if (!eventData) return;
      if (eventData.kind === "auto_stopped_90pct") {
        running = false;
        cutoffTriggered = true;
        if (cutoffBanner && cutoffText) {
          cutoffBanner.hidden = false;
          cutoffText.textContent = eventData.message;
        }
        syncButtonStates();
      } else if (eventData.kind === "reset_complete") {
        cutoffTriggered = false;
        if (cutoffBanner) cutoffBanner.hidden = true;
        syncButtonStates();
      }
    },

    setDisconnected(message) {
      backendOnline = false;
      atlasOk = false;
      running = false;
      lastProcesses = [];
      showError(message || "Disconnected from local backend (127.0.0.1:8000). Retrying…");
      syncButtonStates();
      renderProcesses();
    },
  };
}
