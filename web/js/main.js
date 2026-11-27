import { initHeroCoralArtwork } from "./coral-artwork.js";
import { initMouseReveal } from "./mouse-reveal.js";
import { initInteractions } from "./interactions.js";
import { initScrollStory } from "./scroll-story.js";
import { initCharts } from "./charts.js";
import { initFeed } from "./feed.js";
import { initControls } from "./controls.js";
import { initModeProvider } from "./mode-provider.js";

function initMobileNav() {
  const toggle = document.getElementById("nav-toggle");
  const menu = document.getElementById("mobile-menu");
  if (!toggle || !menu) return;

  const setOpen = (open) => {
    toggle.setAttribute("aria-expanded", String(open));
    menu.hidden = !open;
    menu.classList.toggle("is-open", open);
  };

  toggle.addEventListener("click", () => {
    const isOpen = toggle.getAttribute("aria-expanded") === "true";
    setOpen(!isOpen);
  });

  menu.querySelectorAll("a").forEach((link) => {
    link.addEventListener("click", () => setOpen(false));
  });
}

document.addEventListener("DOMContentLoaded", () => {
  initHeroCoralArtwork(document.getElementById("hero-coral-canvas"));
  initMouseReveal();
  initInteractions();
  initMobileNav();
  initScrollStory();

  const charts = initCharts();
  const feed = initFeed();
  initModeProvider({
    charts,
    feed,
    controls: (apiClient) => initControls(apiClient),
  });
});
