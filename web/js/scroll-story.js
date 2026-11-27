import { setActiveNav } from "./interactions.js";

/**
 * Scroll Story Choreography (Chapters 0-5 -> Control Room Ch.6).
 * Desktop: Pinned story theater for Chapters 1-3 (One script -> Now twenty -> Feel the spike)
 *          with envelope flap lift, fly-out cards, dark-to-coral crossfade, and spike chart morph,
 *          followed by scrubbed line-by-line unveils in Chapters 4 & 5.
 * Mobile:  Simpler unpinned vertical scroll transitions without heavy pinning.
 * Reduced Motion: Immediate visible static layout, zero motion, intact progress bar & anchor links.
 */
export function initScrollStory() {
  const gsap = window.gsap;
  const ScrollTrigger = window.ScrollTrigger;
  const ScrollToPlugin = window.ScrollToPlugin;
  if (!gsap || !ScrollTrigger) return () => {};

  gsap.registerPlugin(ScrollTrigger);
  if (ScrollToPlugin) gsap.registerPlugin(ScrollToPlugin);
  ScrollTrigger.config({ ignoreMobileResize: true });

  const progressFill = document.getElementById("scroll-progress-fill");
  const beatLabel = document.getElementById("story-beat-label");
  const pocketRight = document.getElementById("envelope-pocket-right");

  // 1. Global Scroll Progress Indicator (pure transform: scaleX)
  const progressST = ScrollTrigger.create({
    id: "global-scroll-progress",
    start: 0,
    end: "max",
    onUpdate: (self) => {
      if (progressFill) {
        progressFill.style.transform = `scaleX(${self.progress.toFixed(4)})`;
      }
    },
  });

  // 2. Smooth Scroll & Pinned-Chapter Anchor Jump (never traps user wheel/touch via autoKill: true)
  const pinnedBeatRatios = {
    "chapter-1": 0.06,
    "chapter-2": 0.47,
    "chapter-3": 0.86,
  };

  function jumpToTarget(hashId) {
    const cleanId = hashId.replace(/^#/, "");
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const pinnedActive = document.documentElement.classList.contains("has-pinned-story");
    const theaterST = ScrollTrigger.getById("story-theater-pin");

    let targetY = null;
    if (pinnedActive && theaterST && cleanId in pinnedBeatRatios) {
      targetY = theaterST.start + (theaterST.end - theaterST.start) * pinnedBeatRatios[cleanId];
    } else {
      const targetEl = document.getElementById(cleanId);
      if (!targetEl) return;
      targetY = cleanId === "chapter-0" ? 0 : Math.max(0, targetEl.getBoundingClientRect().top + window.scrollY - 76);
    }

    if (reduce || !ScrollToPlugin) {
      window.scrollTo({ top: targetY, behavior: "auto" });
      return;
    }

    gsap.to(window, {
      scrollTo: { y: targetY, autoKill: true },
      duration: 0.7,
      ease: "power3.out",
      overwrite: "auto",
    });
  }

  const anchorSelector = '.nav-links a[href^="#"], .mobile-menu a[href^="#"], .skip-controls-btn[href^="#"], .hero-actions a[href^="#"]';
  const anchorLinks = Array.from(document.querySelectorAll(anchorSelector));
  const onAnchorClick = (e) => {
    const href = e.currentTarget.getAttribute("href");
    if (!href || !href.startsWith("#")) return;
    e.preventDefault();
    jumpToTarget(href);
  };
  anchorLinks.forEach((a) => a.addEventListener("click", onAnchorClick));

  // 3. Responsive & Accessible MatchMedia Choreography (top-to-bottom order)
  const mm = gsap.matchMedia();

  mm.add(
    {
      isDesktop: "(min-width: 960px)",
      isMobile: "(max-width: 959px)",
      reduceMotion: "(prefers-reduced-motion: reduce)",
    },
    (context) => {
      const { isDesktop, isMobile, reduceMotion } = context.conditions;

      if (reduceMotion) {
        document.documentElement.classList.remove("has-pinned-story");
        if (beatLabel) beatLabel.textContent = "STORY // CH.01–03";
        return undefined;
      }

      if (isDesktop) {
        document.documentElement.classList.add("has-pinned-story");

        // Chapter 0 Hero subtle parallax out
        gsap.to(".hero-foreground", {
          y: -32,
          opacity: 0.84,
          ease: "none",
          scrollTrigger: {
            id: "hero-exit",
            trigger: "#chapter-0",
            start: "top top",
            end: "bottom top",
            scrub: 0.45,
            invalidateOnRefresh: true,
            onEnter: () => setActiveNav("chapter-1"),
            onEnterBack: () => setActiveNav("chapter-1"),
          },
        });

        // Chapters 1-3 Unified Pinned Theater
        const theaterTl = gsap.timeline({
          defaults: { ease: "power2.out" },
          scrollTrigger: {
            id: "story-theater-pin",
            trigger: "#story-theater",
            pin: ".story-pin-viewport",
            pinSpacing: true,
            start: "top top",
            end: "+=2500",
            scrub: 0.55,
            anticipatePin: 1,
            invalidateOnRefresh: true,
            onUpdate: (self) => {
              const p = self.progress;
              if (p < 0.32) {
                if (beatLabel) beatLabel.textContent = "STORY // CH.01 — ONE SCRIPT";
                if (pocketRight) pocketRight.textContent = "SEALED";
                setActiveNav("chapter-1");
              } else if (p < 0.68) {
                if (beatLabel) beatLabel.textContent = "STORY // CH.02 — NOW TWENTY";
                if (pocketRight) pocketRight.textContent = "OPEN // 20X";
                setActiveNav("chapter-2");
              } else {
                if (beatLabel) beatLabel.textContent = "STORY // CH.03 — FEEL THE SPIKE";
                if (pocketRight) pocketRight.textContent = "OPEN // 20X";
                setActiveNav("chapter-3");
              }
            },
          },
        });

        // Beat 1: One script (envelope closed, line-by-line unveil)
        theaterTl
          .addLabel("beat1", 0)
          .fromTo(
            "#chapter-1 [data-reveal-line]",
            { autoAlpha: 0.32, y: 14 },
            { autoAlpha: 1, y: 0, stagger: 0.08, duration: 0.3 },
            "beat1"
          )
          .fromTo(
            "#chapter-1 .spec-chip",
            { autoAlpha: 0.35, y: 8 },
            { autoAlpha: 1, y: 0, stagger: 0.05, duration: 0.25 },
            "beat1+=0.1"
          );

        // Beat 2: Dark turns coral, flap lifts, tucked & tilted cards fly out
        theaterTl
          .addLabel("beat2", 0.85)
          .to("#chapter-1", { autoAlpha: 0, y: -22, duration: 0.38 }, "beat2")
          .to(".story-bg-coral", { opacity: 1, duration: 0.65, ease: "none" }, "beat2")
          .to("#story-envelope-seal", { scale: 0.45, autoAlpha: 0, duration: 0.22 }, "beat2+=0.04")
          .to("#story-envelope-flap", { rotationX: 166, duration: 0.45, ease: "power2.inOut" }, "beat2+=0.1")
          .set("#story-envelope-flap", { zIndex: 1 }, "beat2+=0.32")
          .to(
            "#story-envelope .envelope-tuck-slice--back",
            { y: -44, x: -12, rotation: -5.5, duration: 0.38 },
            "beat2+=0.22"
          )
          .to(
            "#story-envelope .envelope-tuck-slice--front",
            { y: -24, x: 10, rotation: 4, duration: 0.38 },
            "beat2+=0.22"
          )
          .to("#story-envelope", { y: 108, scale: 0.84, duration: 0.46 }, "beat2+=0.22")
          .fromTo(
            "#chapter-2",
            { autoAlpha: 0, y: 24 },
            { autoAlpha: 1, y: 0, duration: 0.32 },
            "beat2+=0.22"
          )
          .fromTo(
            "#chapter-2 [data-reveal-line]",
            { autoAlpha: 0.22, y: 16 },
            { autoAlpha: 1, y: 0, stagger: 0.12, duration: 0.34 },
            "beat2+=0.28"
          )
          .fromTo(
            "#theater-cards-actor",
            { autoAlpha: 0, scale: 0.72, y: 68 },
            { autoAlpha: 1, scale: 1, y: -42, duration: 0.46 },
            "beat2+=0.28"
          )
          .fromTo(
            "#theater-cards-actor .fly-card",
            { y: 42, scale: 0.82, opacity: 0 },
            {
              y: (i) => (i === 1 ? -8 : i === 3 ? -4 : 0),
              scale: 1,
              opacity: 1,
              stagger: 0.05,
              duration: 0.34,
            },
            "beat2+=0.3"
          );

        // Beat 3: Envelope exits, cards converge & morph into the Spike Chart
        theaterTl
          .addLabel("beat3", 2.35)
          .to("#chapter-2", { autoAlpha: 0, y: -22, duration: 0.38 }, "beat3")
          .to("#theater-envelope-actor", { autoAlpha: 0, y: 84, scale: 0.84, duration: 0.42 }, "beat3")
          .to(
            "#theater-cards-actor .fly-card",
            { rotation: 0, y: 0, scale: 0.88, opacity: 0.12, stagger: 0.04, duration: 0.45 },
            "beat3"
          )
          .to("#theater-cards-actor", { autoAlpha: 0, scale: 0.92, duration: 0.34 }, "beat3+=0.24")
          .fromTo(
            "#theater-spike-actor",
            { autoAlpha: 0, scale: 0.84, y: 26 },
            { autoAlpha: 1, scale: 1, y: 0, duration: 0.58 },
            "beat3+=0.2"
          )
          .fromTo(
            "#chapter-3",
            { autoAlpha: 0, y: 24 },
            { autoAlpha: 1, y: 0, duration: 0.34 },
            "beat3+=0.18"
          )
          .fromTo(
            "#chapter-3 [data-reveal-line]",
            { autoAlpha: 0.18, y: 18 },
            { autoAlpha: 1, y: 0, stagger: 0.16, duration: 0.4 },
            "beat3+=0.26"
          )
          .to({}, { duration: 0.32 });

        // Chapter 4: Every MB Counts (coral bg + dark cards line-by-line & stagger)
        gsap
          .timeline({
            scrollTrigger: {
              id: "chapter-4-reveal",
              trigger: "#chapter-4",
              start: "top 82%",
              end: "top 24%",
              scrub: 0.45,
              invalidateOnRefresh: true,
              onEnter: () => setActiveNav("chapter-4"),
              onEnterBack: () => setActiveNav("chapter-4"),
            },
          })
          .fromTo("#ch4-heading", { autoAlpha: 0.25, y: 24 }, { autoAlpha: 1, y: 0, duration: 0.35 })
          .fromTo("#chapter-4 .section-header .body-copy", { autoAlpha: 0.2, y: 18 }, { autoAlpha: 1, y: 0, duration: 0.35 }, "<0.1")
          .fromTo(
            "#chapter-4 .dark-metric-card",
            { autoAlpha: 0.15, y: 32 },
            { autoAlpha: 1, y: 0, stagger: 0.1, duration: 0.55 },
            "<0.1"
          );

        // Chapter 5: Pull It Back (stream cards with Mouse Reveal + feed)
        gsap
          .timeline({
            scrollTrigger: {
              id: "chapter-5-reveal",
              trigger: "#chapter-5",
              start: "top 82%",
              end: "top 26%",
              scrub: 0.45,
              invalidateOnRefresh: true,
              onEnter: () => setActiveNav("chapter-5"),
              onEnterBack: () => setActiveNav("chapter-5"),
            },
          })
          .fromTo("#ch5-heading", { autoAlpha: 0.25, y: 24 }, { autoAlpha: 1, y: 0, duration: 0.35 })
          .fromTo("#chapter-5 .section-header .body-copy", { autoAlpha: 0.2, y: 18 }, { autoAlpha: 1, y: 0, duration: 0.35 }, "<0.1")
          .fromTo(
            "#chapter-5 .stream-card",
            { autoAlpha: 0.18, y: 28 },
            { autoAlpha: 1, y: 0, stagger: 0.08, duration: 0.5 },
            "<0.1"
          )
          .fromTo("#chapter-5 .feed-panel", { autoAlpha: 0.25, y: 22 }, { autoAlpha: 1, y: 0, duration: 0.4 }, "<0.15");

        // Chapter 6: Control Room anchor spy + crisp entry
        ScrollTrigger.create({
          id: "chapter-6-spy",
          trigger: "#chapter-6",
          start: "top 65%",
          end: "bottom bottom",
          onEnter: () => setActiveNav("chapter-6"),
          onEnterBack: () => setActiveNav("chapter-6"),
        });

        return () => {
          document.documentElement.classList.remove("has-pinned-story");
        };
      }

      if (isMobile) {
        document.documentElement.classList.remove("has-pinned-story");

        // Simpler, unpinned vertical reveals on mobile
        gsap.utils.toArray("[data-reveal-line]").forEach((line) => {
          gsap.fromTo(
            line,
            { autoAlpha: 0.25, y: 14 },
            {
              autoAlpha: 1,
              y: 0,
              ease: "none",
              scrollTrigger: {
                trigger: line,
                start: "top 92%",
                end: "top 68%",
                scrub: 0.35,
              },
            }
          );
        });

        gsap.to("#story-envelope-flap", {
          rotationX: 155,
          ease: "none",
          scrollTrigger: {
            trigger: "#story-envelope",
            start: "top 78%",
            end: "top 34%",
            scrub: 0.4,
            onUpdate: (self) => {
              const flap = document.getElementById("story-envelope-flap");
              if (flap) flap.style.zIndex = self.progress > 0.45 ? "1" : "6";
            },
          },
        });

        gsap.utils.toArray(".fly-card, .dark-metric-card, .stream-card").forEach((card) => {
          gsap.fromTo(
            card,
            { autoAlpha: 0.45, y: 14 },
            {
              autoAlpha: 1,
              y: 0,
              ease: "none",
              scrollTrigger: {
                trigger: card,
                start: "top 98%",
                end: "top 78%",
                scrub: 0.3,
              },
            }
          );
        });
      }

      return undefined;
    }
  );

  // Recalculate trigger geometry once web fonts finish settling
  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(() => ScrollTrigger.refresh());
  }

  return () => {
    anchorLinks.forEach((a) => a.removeEventListener("click", onAnchorClick));
    progressST.kill();
    mm.revert();
  };
}
