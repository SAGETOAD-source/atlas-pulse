/**
 * Signature Mouse Reveal controller.
 * Drives an organic 3-lobe radial CSS mask via requestAnimationFrame lerp on
 * Hero and Stream Cards. Falls back to scroll-linked reveal on touch devices
 * and static opacity shift under prefers-reduced-motion.
 */
export function initMouseReveal() {
  const stages = Array.from(document.querySelectorAll("[data-reveal-stage]"));
  if (!stages.length) return () => {};

  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const isCoarsePointer = window.matchMedia("(hover: none), (pointer: coarse)").matches;

  const instances = stages
    .map((stage) => {
      const topLayer = stage.querySelector("[data-reveal-top]");
      if (!topLayer) return null;
      const isHero = stage.dataset.revealStage === "hero";
      const baseRadius = isHero ? 190 : 128;

      const state = {
        stage,
        topLayer,
        isHero,
        baseRadius,
        rect: stage.getBoundingClientRect(),
        hovering: false,
        tx: 0.5,
        ty: 0.5,
        cx: 0.5,
        cy: 0.5,
        cr: 0,
        tr: 0,
        phase: Math.random() * Math.PI * 2,
      };

      // Keyboard / Inspect toggle for stream cards
      const inspectBtn = stage.querySelector(".stream-card-inspect");
      if (inspectBtn) {
        inspectBtn.addEventListener("click", () => {
          const pinned = stage.classList.toggle("is-pinned-reveal");
          inspectBtn.setAttribute("aria-pressed", String(pinned));
          inspectBtn.textContent = pinned ? "Hide" : "Chart";
        });
      }

      if (!reduceMotion && !isCoarsePointer) {
        stage.addEventListener("pointerenter", (e) => {
          state.rect = stage.getBoundingClientRect();
          const w = Math.max(1, state.rect.width);
          const h = Math.max(1, state.rect.height);
          state.tx = (e.clientX - state.rect.left) / w;
          state.ty = (e.clientY - state.rect.top) / h;
          if (state.cr < 2) {
            state.cx = state.tx;
            state.cy = state.ty;
          }
          state.hovering = true;
          state.tr = state.baseRadius;
        });

        stage.addEventListener("pointermove", (e) => {
          const w = Math.max(1, state.rect.width);
          const h = Math.max(1, state.rect.height);
          state.tx = Math.min(1, Math.max(0, (e.clientX - state.rect.left) / w));
          state.ty = Math.min(1, Math.max(0, (e.clientY - state.rect.top) / h));
          state.hovering = true;
          state.tr = state.baseRadius;
        });

        stage.addEventListener("pointerleave", () => {
          state.hovering = false;
          state.tr = 0;
        });
      }

      return state;
    })
    .filter(Boolean);

  let rectDirty = false;
  function refreshRects() {
    for (const s of instances) {
      s.rect = s.stage.getBoundingClientRect();
    }
    rectDirty = false;
  }

  // Touch devices: reveal smoothly based on viewport scroll band
  function updateTouchReveal() {
    if (!isCoarsePointer || reduceMotion) return;
    const vh = Math.max(1, window.innerHeight);
    for (const s of instances) {
      const rect = s.stage.getBoundingClientRect();
      s.rect = rect;
      const center = rect.top + rect.height * 0.5;
      const distNorm = Math.abs(center - vh * 0.5) / (vh * 0.65);
      const visibility = Math.max(0, 1 - distNorm);
      s.tx = 0.52;
      s.ty = 0.52;
      s.tr = visibility > 0.15 ? s.baseRadius * (0.45 + visibility * 0.7) : 0;
    }
    rectDirty = false;
  }

  let rafId = null;
  function tick(now) {
    if (rectDirty) refreshRects();
    const t = now * 0.0018;
    for (const s of instances) {
      s.cx += (s.tx - s.cx) * 0.14;
      s.cy += (s.ty - s.cy) * 0.14;
      s.cr += (s.tr - s.cr) * 0.12;

      if (s.cr < 0.6 && s.tr === 0) {
        if (s.cr !== 0) {
          s.cr = 0;
          s.topLayer.style.setProperty("--r1", "0px");
          s.topLayer.style.setProperty("--r2", "0px");
          s.topLayer.style.setProperty("--r3", "0px");
        }
        continue;
      }

      const w = Math.max(1, s.rect.width);
      const h = Math.max(1, s.rect.height);
      const px = (s.cx * w).toFixed(1);
      const py = (s.cy * h).toFixed(1);

      const p = t + s.phase;
      const r1 = (s.cr * (1 + Math.sin(p) * 0.09)).toFixed(1);
      const r2 = (s.cr * (0.92 + Math.cos(p * 1.15) * 0.11)).toFixed(1);
      const r3 = (s.cr * (0.86 + Math.sin(p * 0.8 + 1.4) * 0.12)).toFixed(1);

      const ox1 = (Math.cos(p * 0.9) * (s.cr * 0.19)).toFixed(1);
      const oy1 = (Math.sin(p * 1.1) * (s.cr * 0.16)).toFixed(1);
      const ox2 = (Math.sin(p * 0.75 + 2.1) * (s.cr * 0.18)).toFixed(1);
      const oy2 = (Math.cos(p * 0.95 + 1.2) * (s.cr * 0.15)).toFixed(1);

      s.topLayer.style.setProperty("--mx", `${px}px`);
      s.topLayer.style.setProperty("--my", `${py}px`);
      s.topLayer.style.setProperty("--r1", `${r1}px`);
      s.topLayer.style.setProperty("--r2", `${r2}px`);
      s.topLayer.style.setProperty("--r3", `${r3}px`);
      s.topLayer.style.setProperty("--ox1", `${ox1}px`);
      s.topLayer.style.setProperty("--oy1", `${oy1}px`);
      s.topLayer.style.setProperty("--ox2", `${ox2}px`);
      s.topLayer.style.setProperty("--oy2", `${oy2}px`);
    }

    rafId = window.requestAnimationFrame(tick);
  }

  let resizeTimer = null;
  const onResize = () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      refreshRects();
      updateTouchReveal();
    }, 120);
  };

  const onScroll = () => {
    rectDirty = true;
    if (isCoarsePointer) updateTouchReveal();
  };

  window.addEventListener("resize", onResize, { passive: true });
  window.addEventListener("scroll", onScroll, { passive: true });
  if (isCoarsePointer) {
    updateTouchReveal();
  }

  if (!reduceMotion) {
    rafId = window.requestAnimationFrame(tick);
  }

  return () => {
    window.removeEventListener("resize", onResize);
    window.removeEventListener("scroll", onScroll);
    if (rafId !== null) window.cancelAnimationFrame(rafId);
  };
}
