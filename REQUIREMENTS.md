# Atlas Pulse — Requirements & Verification Ledger

Statuses: `PASS` (verified in browser/test with evidence) · `FAIL` (defect found) · `NOT YET` (scheduled for Phase 3–5).

---

## 1. Architecture, Stack & Repo Hygiene
| ID | Requirement | Target Phase | Status | Evidence |
|---|---|---|---|---|
| ARCH-01 | `.gitignore` created before other files; ignores `config.py`, `__pycache__/`, `.env` | Phase 2 | PASS | Created at `11:47:52` before `/web` files; ignores `config.py`, `__pycache__/`, `.env` |
| ARCH-02 | Existing 9 `.py` files untouched (`config.py`, `generator.py`, `gauge_updater.py`, `launcher.py`, `monitor.py`, `pipeline.py`, `puller.py`, `reset.py`, `test_connection.py`) | All | PASS (Phase 4) | Verified timestamps unchanged (`26-11-2026`) via directory listing |
| ARCH-03 | Frontend in `/web` using vanilla HTML, CSS, ES JS modules, vendored GSAP + ScrollTrigger + Chart.js + Geist fonts in `/web/vendor` (zero external runtime calls, no Redis) | Phase 2 | PASS | 8 vendored files in `web/vendor/`; `badRequests: []`, `fontsLoaded: 4` in Playwright |
| ARCH-04 | FastAPI backend (`127.0.0.1` bind) with WebSocket `/ws` and REST endpoints | Phase 4 | PASS (Local Live + Mocked) | Live 30s 2-instance Atlas run on `127.0.0.1:8000` (`454,207 -> 456,356` docs, 19 `/ws` frames, `Application shutdown complete.`); mocked `pytest` 8/8 & `selfcheck_phase4.js` 9/9 |

## 2. Design & Visual Craft
| ID | Requirement | Target Phase | Status | Evidence |
|---|---|---|---|---|
| DES-01 | Original content, copy, and artwork inspired in mood by clean dark architectural grids and bold coral editorial pacing | Phase 2 | PASS | Original copy in `web/index.html` and generative canvas in `web/js/coral-artwork.js` |
| DES-02 | Dark opening (`#0E0E11`) with `#17171B` cards, `1px` grid lines, `+` corner marks, and monospace labels (`Geist Mono`) | Phase 2 | PASS | Tokens in `tokens.css`; verified in `vp-1920-hero.png`, `vp-1366-hero.png`, `vp-390-hero.png` |
| DES-03 | Coral (`#C94B45` -> `#A83C3A` subtle depth gradient) story chapters with `#F3EDE6` headlines, WCAG AA `#FFFFFF` body copy, black (`#0B0B0D`) arrow buttons, and `#F44748` reserved for small accents only | Phase 2 | PASS | Contrast verified (`#FFFFFF` on `#C94B45` = 4.59:1, on `#A83C3A` = 6.23:1); verified in `ch2-envelope.png`, `ch3-spike.png`, `ch4-coral-dark.png` |
| DES-04 | Chapter 4 stays on `#C94B45 -> #A83C3A` coral background with `#17171B` dark metric & gauge cards (`Script Memory`, `PC Upload`, `PC Download`, `Atlas Storage Gauge / 512 MB`) | Phase 2 | PASS | Verified in `ch4-coral-dark.png` |
| DES-08 | Single-source color tokens in `web/css/tokens.css` (no hardcoded color literals in other CSS/JS files) | Phase 2 | PASS | Token check across `web/css/*`, `web/js/*`, `web/index.html` |
| DES-05 | Envelope-style capsule in Ch 1–2 with real physical depth, top flap that opens, and layered tilted cards emerging | Phase 2 / 3 | PASS | Static depth + scrubbed 3D flap lift (`rotationX: 166deg`) and card fly-out verified in `p3-beat1-one-script.png`, `p3-beat2-cards-out.png`, `p3-mobile-390-ch2.png` |
| DES-06 | Decorative sample cards clearly labeled `"Illustrative"`; local/static view never shows invented live telemetry values | Phase 2 | PASS | Verified `illustrativeBadges: 13` and `hudValues: ["— / 20", "— docs/s", "— / 512 MB", "90% (460.8 MB)"]` |
| DES-07 | Per-process upload explicitly labeled `"estimated"` | Phase 2 | PASS | Verified `Est. Upload (estimated)` header and `estimatedTextPresent: true` |

## 3. Signature Mouse Reveal
| ID | Requirement | Target Phase | Status | Evidence |
|---|---|---|---|---|
| REV-01 | Two stacked layers in Hero: dark architectural layer on top, original coral generative artwork underneath | Phase 2 | PASS | `.reveal-top` over `#hero-coral-canvas` verified in `vp-1920-hero.png`, `vp-1366-hero.png` |
| REV-02 | Soft organic aperture follows cursor smoothly via CSS `mask-image` + `requestAnimationFrame` lerp | Phase 2 | PASS | Verified 3-lobe mask (`--mx`, `--my`, `--r1..3`, `--ox1..2`, `--oy1..2`) in `web/js/mouse-reveal.js` |
| REV-03 | Stream cards in Chapter 5 use Mouse Reveal to uncover their coral Chart.js chart underneath (plus keyboard toggle) | Phase 2 | PASS | Verified hover reveal in `ch5-stream-reveal.png` and `Chart` button `aria-pressed="true"` |
| REV-04 | Touch devices reveal on scroll; `prefers-reduced-motion` avoids continuous motion | Phase 2 | PASS | Verified `vp-390-hero.png` touch scroll reveal (`touchHintVisible: true`) and reduced-motion pass |

## 4. Button & Navigation Interactions (`web/js/interactions.js`)
| ID | Requirement | Target Phase | Status | Evidence |
|---|---|---|---|---|
| INT-01 | Shared sliding pill (`clip-path` + `opacity`) across navbar, tabs, filter chips, and button groups; returns to active item on leave | Phase 2 | PASS | Verified `navPill`, `chipActiveState`, `#monitor-tabs`, and `#hero-actions` pill glide & return |
| INT-02 | Text roll (label slides up, duplicate slides in) on hover and keyboard focus | Phase 2 | PASS | Verified `rollY: -18.75` (`-1.25em`) in `verify_interactions.js` & `polish-hero-wipe-and-pill.png` |
| INT-03 | Primary buttons wipe background from cursor entry side and swap dual arrows | Phase 2 | PASS | Verified `ctaHover.wiped: true`, directional `clipPath: inset(0%)`, and dual `.fx-arrow-slot` swap |
| INT-04 | Subtle magnetic pull (`<= 6px`) on main CTAs only; no magnetic/hover on touch | Phase 2 | PASS | Verified `ctaHover: { tx: 6, ty: 3.52 }` clamped by `gsap.utils.clamp(-6, 6, ...)` and coarse-pointer guard |
| INT-05 | Press scales to `0.97` and springs back; cards lift gently with border glow | Phase 2 | PASS | Verified `pressScale: 0.97 -> releaseScale: 1` and `flyCardHover` lift `-5px` preserving `-2.5deg` tilt |
| INT-06 | Keyboard `:focus-visible` matches highlight; disabled controls do not animate; Reset keeps clear danger style | Phase 2 | PASS | Verified `kbState.focusVisible: true`, `disabledCheck` (`startWiped: false`, `startTx: 0`, `controlsPillOpacity: "0"`), `.btn-danger` verified |
| INT-07 | Smooth `200–450ms` timing using `transform`, `opacity`, `clip-path` only; fast pointer interruptions cause no jump or flicker | Phase 2 | PASS | Verified 4–5 rapid hover/sweep bursts settle cleanly (`wiped: false`, `tx: 0`, `ty: 0`, `scale: 1`) |

## 5. Scroll Story Choreography (Phase 3)
| ID | Requirement | Target Phase | Status | Evidence |
|---|---|---|---|---|
| SCR-01 | Pinned scroll stages across Chapters 0–5 with line-by-line text unveil, top progress indicator, `Skip to controls`, and no scroll trapping (`GSAP + ScrollTrigger`) | Phase 3 | PASS | Verified `story-theater-pin` (`900..3400px`), `progressScaleX`, `skipJumpY: 5963` (`ch6Top: 157`), and `autoKill: true` |
| SCR-02 | Capsule envelope flap lifts on scroll, then cards slide and fly out as dark turns coral (`#0E0E11` -> `#C94B45`) | Phase 3 | PASS | Verified `coralOpacity: 0 -> 1`, `flapTransform` (`166deg`), `cardsOpacity: 1` in `p3-beat2-cards-out.png` & `phase3-scroll-story.gif` |
| SCR-03 | Cards morph into `Illustrative`-labeled spike chart (`Ch 3`), scrubbed telemetry (`Ch 4`), Mouse-Reveal stream (`Ch 5`); survives fast/reverse scroll, mid-page refresh, resize, mobile, reduced-motion | Phase 3 | PASS | Verified `beat3State` (`illustrativeVisible: true`), `reverseBeat2`, `midRefreshState`, `mobileResize -> desktopRestore`, `streamCardMask: 134.0px`, `keyboardAnchorJump`, `rmState`, `1920/1366/390` zero overflow |

## 6. Backend, Safety & Modes (Phases 4–5)
| ID | Requirement | Target Phase | Status | Evidence |
|---|---|---|---|---|
| BKD-01 | Process manager: 1–20 workers, no duplicates, kills all children on exit | Phase 4 | PASS (Local Live + Dummy OS Exit Test) | Live Start spawned 2 `generator.py` PIDs (`15088`, `19036`), Stop ended both (`[]` remaining), server `Application shutdown complete.` left `[]`; no-duplicate & exit child kill verified in `test_process_manager_real_dummy_no_duplicates_scale_and_cleanup` |
| BKD-02 | External `generator.py` detection (`pipeline.py` etc.): warns user, blocks Start & Reset while running, never kills without asking | Phase 4 | PASS (Mocked) | `test_external_generator_and_pipeline_warning_and_block` (`409` Start/Reset, external PIDs untouched) + Playwright `p4-external-warning.png` |
| BKD-03 | Collector: PC stats + doc count every `2s`, storage (`dataSize + indexSize` skipping `admin`, `local`, `config`, `/512 MB`) & `storage_status` every `10s`; `gauge_updater.py` not run alongside collector | Phase 4 | PASS (Local Live + Mocked) | Live run tracked `82.2 MB` RSS, `56.9–66.87 KB/s` upload, `103.6 docs/s` peak, `284.17 -> 285.38 MB` (`55.74%`), `storage_status` updated; `admin`/`local`/`config` skip verified in `FakeMongoClient` unit test |
| BKD-04 | Auto-stop generators at `90%` storage and display explicit reason | Phase 4 | PASS (Mocked) | `test_90_percent_cutoff_autostop_and_start_block` + Playwright `p4-cutoff-90pct.png` (`92.2%`, `472.00 / 512 MB`, Start blocked) |
| BKD-05 | Reset requires exact typed `"DELETE"`, stops managed generators, drops **only** `udb_assignment.readings` (never touches `bms`); ask user before testing reset | Phase 4 | NOT YET (Live) / PASS (Mocked) | Mocked `400` on `"delete"`, `200` on `"DELETE"`, `bms` untouched (`FakeMongoClient`) + Playwright `p4-reset-modal.png`; live Reset held awaiting explicit user approval |
| SEC-01 | `MONGO_URI` stays in gitignored `config.py`, never sent to browser or logs; Host & Origin validated on all `POST` endpoints and `/ws` | Phase 4 | PASS (Live + Mocked) | Live test confirmed `0` secret tokens/`mongodb://` hits in 41-line `uvicorn` log and browser/WS/API dumps; `test_host_and_origin_enforcement_on_all_post_and_ws` (`403` / WS `1008`) & `sanitize_error` verified |
| MOD-01 | Local mode (`127.0.0.1`) real data + controls; Demo mode (static Vercel `/web`) simulated `"Demo data"`, controls disabled, zero secrets/backend; ask user before deploying | Phase 5 | PASS (Static Build Verified; Deploy Held) | `selfcheck_phase5.js` verified public static `/web` (`https://atlas-pulse-demo.vercel.app/` + CSP `connect-src 'none'`): `"Demo data - simulated"` persistent badge, Start/Stop simulation, real Reset disabled, `0` `/api`/`/ws`/`localhost` requests, `0` console/CSP errors, Local Mode & `?demo=1` verified unchanged, `web/vercel.json`, `.vercelignore`, and `README.md` ready; Vercel deploy awaits user approval |

## 7. Multi-Viewport Quality
| ID | Requirement | Target Phase | Status | Evidence |
|---|---|---|---|---|
| QA-01 | Zero horizontal overflow and crisp layout at `1920×1080`, `1440×900`, `1366×768`, and `390×844` | Phase 2+ | PASS (Phase 4) | Phase 4 mocked E2E verified zero horizontal overflow on `1440×900` and `390×844` (`p4-mobile-390-controls.png`); earlier `1920`/`1366` verified in Phase 2/3 |
| QA-02 | Zero `console.error`, zero `pageerror`, zero failed network requests (`status >= 400`), readable contrast | Phase 2+ | PASS (Phase 4) | Playwright Phase 4 E2E recorded `0` page errors and `0` unexpected console errors across connected/error/mobile/disconnect flows (`p4-disconnected-state.png`) |
