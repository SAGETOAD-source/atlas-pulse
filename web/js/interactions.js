/**
 * Reusable GSAP interaction system for Atlas Pulse.
 * Handles:
 *  1. Shared sliding pill (clip-path + opacity only) for navbar, tabs, chips, button groups
 *  2. Text roll on hover / keyboard focus
 *  3. Primary button directional cursor wipe + dual-arrow swap
 *  4. Subtle magnetic pull (max 6px) on main CTAs
 *  5. Press scale (0.97) with spring-back
 *  6. Gentle card lift and border glow on hover / focus-within
 *  7. Disabled guard, touch-device safety, and prefers-reduced-motion support
 */

const EDGE_CLIPS = {
  left: "inset(0% 100% 0% 0%)",
  right: "inset(0% 0% 0% 100%)",
  top: "inset(0% 0% 100% 0%)",
  bottom: "inset(100% 0% 0% 0%)",
  full: "inset(0% 0% 0% 0%)",
};

function isReducedMotion() {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function isCoarsePointer() {
  return window.matchMedia("(hover: none), (pointer: coarse)").matches;
}

function isDisabled(el) {
  if (!el) return true;
  return Boolean(
    el.disabled ||
      el.getAttribute("aria-disabled") === "true" ||
      el.classList.contains("is-disabled")
  );
}

function getHoverEdge(el, clientX, clientY) {
  const r = el.getBoundingClientRect();
  if (!r.width || !r.height) return "left";
  const nx = (clientX - r.left) / r.width - 0.5;
  const ny = (clientY - r.top) / r.height - 0.5;
  if (Math.abs(nx) >= Math.abs(ny)) {
    return nx <= 0 ? "left" : "right";
  }
  return ny <= 0 ? "top" : "bottom";
}

function setupTextRoll(el) {
  if (!el || el.dataset.fxRollReady === "1") return null;

  // Prefer explicit primary text span if present, else first non-empty text node
  let labelSpan = Array.from(el.children).find(
    (c) => c.tagName === "SPAN" && !c.classList.contains("fx-btn-wipe") && !c.classList.contains("fx-arrow-slot")
  );

  let rawText = "";
  if (labelSpan) {
    rawText = labelSpan.textContent.trim();
  } else {
    const textNode = Array.from(el.childNodes).find(
      (n) => n.nodeType === Node.TEXT_NODE && n.textContent.trim().length > 0
    );
    if (!textNode) return null;
    rawText = textNode.textContent.trim();
    labelSpan = document.createElement("span");
    el.replaceChild(labelSpan, textNode);
  }

  if (!rawText) return null;

  labelSpan.classList.add("fx-roll-clip");
  labelSpan.textContent = "";

  const track = document.createElement("span");
  track.className = "fx-roll-track";

  const primary = document.createElement("span");
  primary.className = "fx-roll-line";
  primary.textContent = rawText;

  const clone = document.createElement("span");
  clone.className = "fx-roll-line fx-roll-clone";
  clone.setAttribute("aria-hidden", "true");
  clone.textContent = rawText;

  track.append(primary, clone);
  labelSpan.appendChild(track);
  el.dataset.fxRollReady = "1";
  return track;
}

function rollIn(el) {
  const gsap = window.gsap;
  if (!gsap || isDisabled(el) || isReducedMotion()) return;
  const track = el.querySelector(".fx-roll-track");
  if (!track) return;
  gsap.to(track, { yPercent: -50, duration: 0.3, ease: "power3.out", overwrite: "auto" });
}

function rollOut(el) {
  const gsap = window.gsap;
  if (!gsap) return;
  const track = el.querySelector(".fx-roll-track");
  if (!track) return;
  gsap.to(track, { yPercent: 0, duration: 0.24, ease: "power2.out", overwrite: "auto" });
}

function initPillGroups() {
  const gsap = window.gsap;
  const groups = Array.from(document.querySelectorAll("[data-pill-group]"));
  const controllers = [];

  for (const group of groups) {
    let pill = group.querySelector(":scope > .fx-pill");
    if (!pill) {
      pill = document.createElement("span");
      pill.className = "fx-pill";
      pill.setAttribute("aria-hidden", "true");
      group.prepend(pill);
    }

    const items = Array.from(group.querySelectorAll("a, button"));
    const state = { top: 0, right: 0, bottom: 0, left: 0, opacity: 0, initialized: false };

    function renderPill() {
      const radius = group.dataset.pillGroup === "cta" || group.dataset.pillGroup === "controls" ? 12 : 6;
      pill.style.clipPath = `inset(${state.top.toFixed(1)}px ${state.right.toFixed(1)}px ${state.bottom.toFixed(1)}px ${state.left.toFixed(1)}px round ${radius}px)`;
      pill.style.opacity = state.opacity.toFixed(3);
    }

    function getActiveItem() {
      return items.find(
        (item) =>
          !isDisabled(item) &&
          (item.classList.contains("is-active") ||
            item.getAttribute("aria-current") === "true" ||
            item.getAttribute("aria-selected") === "true" ||
            item.getAttribute("aria-pressed") === "true")
      );
    }

    function measureItem(item) {
      const gr = group.getBoundingClientRect();
      const ir = item.getBoundingClientRect();
      const pad = group.dataset.pillGroup === "cta" || group.dataset.pillGroup === "controls" ? 5 : 0;
      return {
        top: Math.max(0, ir.top - gr.top - pad),
        left: Math.max(0, ir.left - gr.left - pad),
        right: Math.max(0, gr.right - ir.right - pad),
        bottom: Math.max(0, gr.bottom - ir.bottom - pad),
      };
    }

    function moveTo(item, instant = false) {
      if (!item || isDisabled(item)) {
        hidePill(instant);
        return;
      }
      const target = measureItem(item);
      const noAnim = instant || isReducedMotion() || !gsap;

      if (noAnim) {
        if (gsap) gsap.killTweensOf(state);
        Object.assign(state, target, { opacity: 1, initialized: true });
        renderPill();
        return;
      }

      // If pill was invisible, snap bounds first and fade opacity only to avoid sweep jump
      if (!state.initialized || state.opacity < 0.05) {
        gsap.killTweensOf(state);
        Object.assign(state, target, { initialized: true });
        renderPill();
        gsap.to(state, {
          opacity: 1,
          duration: 0.22,
          ease: "power2.out",
          overwrite: "auto",
          onUpdate: renderPill,
        });
        return;
      }

      gsap.to(state, {
        ...target,
        opacity: 1,
        duration: 0.34,
        ease: "power3.out",
        overwrite: "auto",
        onUpdate: renderPill,
      });
    }

    function hidePill(instant = false) {
      if (!gsap || instant || isReducedMotion()) {
        if (gsap) gsap.killTweensOf(state);
        state.opacity = 0;
        renderPill();
        return;
      }
      gsap.to(state, {
        opacity: 0,
        duration: 0.22,
        ease: "power2.out",
        overwrite: "auto",
        onUpdate: renderPill,
      });
    }

    function resetToResting(instant = false) {
      const active = getActiveItem();
      if (active) moveTo(active, instant);
      else hidePill(instant);
    }

    for (const item of items) {
      setupTextRoll(item);

      item.addEventListener("pointerenter", () => {
        if (isCoarsePointer() || isDisabled(item)) return;
        moveTo(item);
        rollIn(item);
      });

      item.addEventListener("pointerleave", () => {
        if (isCoarsePointer()) return;
        rollOut(item);
      });

      item.addEventListener("focusin", () => {
        if (isDisabled(item)) return;
        if (item.matches(":focus-visible")) {
          moveTo(item);
          rollIn(item);
        }
      });

      item.addEventListener("focusout", () => {
        rollOut(item);
      });

      item.addEventListener("click", () => {
        if (isDisabled(item)) return;
        const groupKind = group.dataset.pillGroup;
        if (groupKind === "nav") {
          items.forEach((el) => {
            el.classList.toggle("is-active", el === item);
            if (el === item) el.setAttribute("aria-current", "true");
            else el.removeAttribute("aria-current");
          });
          moveTo(item);
        } else if (groupKind === "tabs") {
          items.forEach((el) => {
            const on = el === item;
            el.classList.toggle("is-active", on);
            el.setAttribute("aria-selected", String(on));
          });
          moveTo(item);
        } else if (groupKind === "chips") {
          items.forEach((el) => {
            const on = el === item;
            el.classList.toggle("is-active", on);
            el.setAttribute("aria-pressed", String(on));
          });
          moveTo(item);
        }
      });
    }

    group.addEventListener("pointerenter", () => {
      group.dataset.hovering = "1";
    });

    group.addEventListener("pointerleave", () => {
      delete group.dataset.hovering;
      if (isCoarsePointer()) return;
      resetToResting();
    });

    group.addEventListener("focusout", (e) => {
      if (!group.contains(e.relatedTarget)) {
        resetToResting();
      }
    });

    const ro = new ResizeObserver(() => resetToResting(true));
    ro.observe(group);
    resetToResting(true);

    controllers.push({ group, items, moveTo, resetToResting, ro });
  }

  return controllers;
}

function initButtons() {
  const gsap = window.gsap;
  const buttons = Array.from(document.querySelectorAll(".btn, .tab-btn, .filter-chip, .stream-card-inspect"));

  for (const btn of buttons) {
    if (!btn.closest("[data-pill-group]")) {
      setupTextRoll(btn);
    }

    const isPrimary = btn.hasAttribute("data-btn-primary");
    const isMagnetic = btn.hasAttribute("data-magnetic");
    const arrowDir = btn.dataset.arrowDir || "right";

    let wipe = null;
    let currArrow = null;
    let nextArrow = null;

    if (isPrimary) {
      wipe = btn.querySelector(":scope > .fx-btn-wipe");
      if (!wipe) {
        wipe = document.createElement("span");
        wipe.className = "fx-btn-wipe";
        wipe.setAttribute("aria-hidden", "true");
        btn.prepend(wipe);
      }

      const rawSvg = btn.querySelector("svg");
      if (rawSvg && !rawSvg.parentElement.classList.contains("fx-arrow-slot")) {
        const slot = document.createElement("span");
        slot.className = "fx-arrow-slot";
        slot.setAttribute("aria-hidden", "true");
        currArrow = rawSvg.cloneNode(true);
        currArrow.classList.add("fx-arrow-curr");
        nextArrow = rawSvg.cloneNode(true);
        nextArrow.classList.add("fx-arrow-next");
        if (gsap) {
          gsap.set(nextArrow, {
            x: arrowDir === "down" ? 0 : -18,
            y: arrowDir === "down" ? -16 : 0,
            opacity: 0,
          });
        } else {
          nextArrow.style.opacity = "0";
        }
        slot.append(currArrow, nextArrow);
        rawSvg.replaceWith(slot);
      } else if (rawSvg) {
        currArrow = btn.querySelector(".fx-arrow-curr");
        nextArrow = btn.querySelector(".fx-arrow-next");
      }
    }

    const xTo = isMagnetic && gsap ? gsap.quickTo(btn, "x", { duration: 0.28, ease: "power3.out" }) : null;
    const yTo = isMagnetic && gsap ? gsap.quickTo(btn, "y", { duration: 0.28, ease: "power3.out" }) : null;
    let cachedRect = null;
    let wipedIn = false;

    function enterPrimary(edge = "left") {
      if (isDisabled(btn)) return;
      btn.classList.add("is-wiped");

      if (!gsap || isReducedMotion()) {
        if (wipe) wipe.style.clipPath = EDGE_CLIPS.full;
        wipedIn = true;
        return;
      }

      if (wipe) {
        if (!wipedIn) {
          gsap.set(wipe, { clipPath: EDGE_CLIPS[edge] || EDGE_CLIPS.left });
        }
        gsap.to(wipe, {
          clipPath: EDGE_CLIPS.full,
          duration: 0.34,
          ease: "power3.out",
          overwrite: "auto",
        });
      }
      wipedIn = true;

      if (currArrow && nextArrow) {
        const outX = arrowDir === "down" ? 0 : 18;
        const outY = arrowDir === "down" ? 16 : 0;
        const inX = arrowDir === "down" ? 0 : -18;
        const inY = arrowDir === "down" ? -16 : 0;

        gsap.to(currArrow, {
          x: outX,
          y: outY,
          opacity: 0,
          duration: 0.26,
          ease: "power2.in",
          overwrite: "auto",
        });
        gsap.fromTo(
          nextArrow,
          { x: inX, y: inY, opacity: 0 },
          { x: 0, y: 0, opacity: 1, duration: 0.34, ease: "power3.out", overwrite: "auto" }
        );
      }
    }

    function leavePrimary(edge = "right") {
      btn.classList.remove("is-wiped");
      wipedIn = false;

      if (!gsap || isReducedMotion()) {
        if (wipe) wipe.style.clipPath = EDGE_CLIPS.left;
        return;
      }

      if (wipe) {
        gsap.to(wipe, {
          clipPath: EDGE_CLIPS[edge] || EDGE_CLIPS.right,
          duration: 0.28,
          ease: "power2.inOut",
          overwrite: "auto",
        });
      }

      if (currArrow && nextArrow) {
        const outX = arrowDir === "down" ? 0 : 18;
        const outY = arrowDir === "down" ? 16 : 0;
        const inX = arrowDir === "down" ? 0 : -18;
        const inY = arrowDir === "down" ? -16 : 0;

        gsap.to(nextArrow, {
          x: outX,
          y: outY,
          opacity: 0,
          duration: 0.22,
          ease: "power2.in",
          overwrite: "auto",
        });
        gsap.fromTo(
          currArrow,
          { x: inX, y: inY, opacity: 0 },
          { x: 0, y: 0, opacity: 1, duration: 0.3, ease: "power3.out", overwrite: "auto" }
        );
      }
    }

    function pressDown() {
      if (!gsap || isDisabled(btn) || isReducedMotion()) return;
      gsap.to(btn, { scale: 0.97, duration: 0.2, ease: "power2.out", overwrite: "auto" });
    }

    function pressSpring() {
      if (!gsap || isReducedMotion()) return;
      gsap.to(btn, { scale: 1, duration: 0.36, ease: "back.out(2.2)", overwrite: "auto" });
    }

    btn.addEventListener("pointerenter", (e) => {
      if (isCoarsePointer() || isDisabled(btn)) return;
      cachedRect = btn.getBoundingClientRect();
      if (!btn.closest("[data-pill-group]")) rollIn(btn);
      if (isPrimary) enterPrimary(getHoverEdge(btn, e.clientX, e.clientY));
    });

    btn.addEventListener("pointermove", (e) => {
      if (!isMagnetic || isCoarsePointer() || isReducedMotion() || isDisabled(btn) || !xTo || !yTo) return;
      const r = cachedRect || btn.getBoundingClientRect();
      const dx = (e.clientX - (r.left + r.width * 0.5)) * 0.22;
      const dy = (e.clientY - (r.top + r.height * 0.5)) * 0.22;
      xTo(gsap.utils.clamp(-6, 6, dx));
      yTo(gsap.utils.clamp(-6, 6, dy));
    });

    btn.addEventListener("pointerleave", (e) => {
      if (!btn.closest("[data-pill-group]")) rollOut(btn);
      if (isPrimary) leavePrimary(getHoverEdge(btn, e.clientX, e.clientY));
      if (xTo && yTo) {
        xTo(0);
        yTo(0);
      }
      pressSpring();
    });

    btn.addEventListener("pointerdown", pressDown);
    btn.addEventListener("pointerup", pressSpring);
    btn.addEventListener("pointercancel", pressSpring);

    btn.addEventListener("focusin", () => {
      if (isDisabled(btn)) return;
      if (btn.matches(":focus-visible")) {
        if (!btn.closest("[data-pill-group]")) rollIn(btn);
        if (isPrimary) enterPrimary("left");
      }
    });

    btn.addEventListener("focusout", () => {
      if (!btn.closest("[data-pill-group]")) rollOut(btn);
      if (isPrimary) leavePrimary("right");
      if (xTo && yTo) {
        xTo(0);
        yTo(0);
      }
      pressSpring();
    });

    btn.addEventListener("keydown", (e) => {
      if ((e.key === "Enter" || e.key === " ") && !isDisabled(btn)) {
        pressDown();
      }
    });
    btn.addEventListener("keyup", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        pressSpring();
      }
    });

    // Guard dynamic disabled changes in Phase 4/5 without re-triggering attribute mutations
    let wasDisabled = isDisabled(btn);
    const mo = new MutationObserver(() => {
      const nowDisabled = isDisabled(btn);
      if (nowDisabled === wasDisabled) return;
      wasDisabled = nowDisabled;
      if (nowDisabled) {
        if (btn.classList.contains("is-wiped")) {
          btn.classList.remove("is-wiped");
        }
        wipedIn = false;
        if (gsap) gsap.set(btn, { x: 0, y: 0, scale: 1 });
        if (wipe) wipe.style.clipPath = EDGE_CLIPS.left;
        rollOut(btn);
      }
    });
    mo.observe(btn, { attributes: true, attributeFilter: ["disabled", "aria-disabled", "class"] });
  }
}

function initCards() {
  const gsap = window.gsap;
  const cards = Array.from(document.querySelectorAll("[data-fx-card]"));
  if (!cards.length) return;

  function syncCardBase(card) {
    if (!gsap) return { baseY: 0, baseRot: 0 };
    const desktop = window.matchMedia("(min-width: 641px)").matches;
    const baseRot = desktop ? Number(card.dataset.tilt || 0) : 0;
    const baseY = desktop ? Number(card.dataset.liftY || 0) : 0;
    gsap.set(card, { rotation: baseRot, y: baseY });
    return { baseY, baseRot };
  }

  for (const card of cards) {
    let base = syncCardBase(card);

    function liftIn() {
      card.classList.add("is-card-hovered");
      if (!gsap || isReducedMotion()) return;
      gsap.to(card, {
        y: base.baseY - 5,
        duration: 0.3,
        ease: "power3.out",
        overwrite: "auto",
      });
    }

    function liftOut() {
      card.classList.remove("is-card-hovered");
      if (!gsap || isReducedMotion()) return;
      gsap.to(card, {
        y: base.baseY,
        duration: 0.34,
        ease: "power2.out",
        overwrite: "auto",
      });
    }

    card.addEventListener("pointerenter", () => {
      if (isCoarsePointer()) return;
      liftIn();
    });

    card.addEventListener("pointerleave", () => {
      if (isCoarsePointer()) return;
      liftOut();
    });

    card.addEventListener("focusin", (e) => {
      if (e.target.matches(":focus-visible")) {
        liftIn();
      }
    });

    card.addEventListener("focusout", (e) => {
      if (!card.contains(e.relatedTarget)) {
        liftOut();
      }
    });

    window.addEventListener(
      "resize",
      () => {
        if (
          card.closest("#theater-cards-actor") &&
          document.documentElement.classList.contains("has-pinned-story")
        ) {
          return;
        }
        base = syncCardBase(card);
      },
      { passive: true }
    );
  }
}

let navController = null;

export function setActiveNav(hrefId) {
  if (!navController) return;
  const target = navController.items.find((el) => el.getAttribute("href") === `#${hrefId}`);
  if (!target) return;
  if (target.classList.contains("is-active")) return;

  navController.items.forEach((el) => {
    const active = el === target;
    el.classList.toggle("is-active", active);
    if (active) el.setAttribute("aria-current", "true");
    else el.removeAttribute("aria-current");
  });

  if (!navController.group.dataset.hovering) {
    navController.moveTo(target);
  }
}

export function initInteractions() {
  const controllers = initPillGroups();
  navController = controllers.find((c) => c.group.dataset.pillGroup === "nav") || null;
  initButtons();
  initCards();
}
