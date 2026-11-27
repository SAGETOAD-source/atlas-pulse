/**
 * Original softened generative Coral data artwork rendered underneath the Hero dark grid.
 * Reads all palette tokens dynamically from CSS custom properties in tokens.css.
 */
export function initHeroCoralArtwork(canvas) {
  if (!canvas) return () => {};
  const ctx = canvas.getContext("2d");
  if (!ctx) return () => {};

  const styles = getComputedStyle(document.documentElement);
  const tok = (name) => styles.getPropertyValue(name).trim();

  const colors = {
    gridDark: tok("--art-grid-dark"),
    bars: tok("--art-bars"),
    ringLight: tok("--art-ring-light"),
    ringDark: tok("--art-ring-dark"),
    waveLight: tok("--art-wave-light"),
    waveDark: tok("--art-wave-dark"),
    link: tok("--art-link"),
    nodeOuter: tok("--art-node-outer"),
    nodeInner: tok("--art-node-inner"),
    nodeLabel: tok("--art-node-label"),
  };

  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  let width = 0;
  let height = 0;
  let dpr = 1;
  let rafId = null;
  let visible = true;

  const nodes = [
    { x: 0.16, y: 0.34, label: "PID:01" },
    { x: 0.31, y: 0.62, label: "BATCH:42" },
    { x: 0.52, y: 0.28, label: "ATLAS:M0" },
    { x: 0.68, y: 0.56, label: "500B" },
    { x: 0.84, y: 0.38, label: "CUTOFF:90%" },
  ];

  function resize() {
    const rect = canvas.getBoundingClientRect();
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    width = Math.max(1, Math.floor(rect.width));
    height = Math.max(1, Math.floor(rect.height));
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    draw(0);
  }

  function draw(timeMs) {
    const t = reduceMotion ? 0 : timeMs * 0.001;
    ctx.clearRect(0, 0, width, height);

    ctx.strokeStyle = colors.gridDark;
    ctx.lineWidth = 1;
    const step = 64;
    ctx.beginPath();
    for (let x = 0; x <= width; x += step) {
      ctx.moveTo(x + 0.5, 0);
      ctx.lineTo(x + 0.5, height);
    }
    for (let y = 0; y <= height; y += step) {
      ctx.moveTo(0, y + 0.5);
      ctx.lineTo(width, y + 0.5);
    }
    ctx.stroke();

    const barCount = Math.max(24, Math.floor(width / 26));
    ctx.fillStyle = colors.bars;
    for (let b = 0; b < barCount; b++) {
      const bx = (b + 0.5) * (width / barCount);
      const wave = 0.5 + 0.5 * Math.sin(b * 0.55 + t * 1.8);
      const bh = 12 + wave * 34;
      ctx.fillRect(bx - 1.5, height - bh - 18, 3, bh);
    }

    const cx = width * 0.72;
    const cy = height * 0.5;
    const baseR = Math.min(width, height) * 0.28;
    [0.65, 1, 1.38].forEach((mult, idx) => {
      ctx.beginPath();
      ctx.setLineDash(idx === 1 ? [6, 8] : []);
      ctx.strokeStyle = idx === 0 ? colors.ringLight : colors.ringDark;
      ctx.lineWidth = idx === 0 ? 1.4 : 1;
      ctx.arc(cx, cy, baseR * mult, 0, Math.PI * 2);
      ctx.stroke();
    });
    ctx.setLineDash([]);

    const strands = 9;
    for (let s = 0; s < strands; s++) {
      const ratio = s / (strands - 1);
      const yCenter = height * (0.28 + ratio * 0.46);
      ctx.beginPath();
      for (let x = 0; x <= width; x += 14) {
        const norm = x / width;
        const env = Math.sin(norm * Math.PI);
        const y =
          yCenter +
          Math.sin(norm * 7.5 + t * (1.1 + ratio * 0.5) + s * 0.65) * 34 * env +
          Math.cos(norm * 14 - t * 0.8 + s) * 12 * env;
        if (x === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = s % 3 === 0 ? colors.waveLight : colors.waveDark;
      ctx.lineWidth = s % 3 === 0 ? 1.9 : 1.15;
      ctx.stroke();
    }

    ctx.strokeStyle = colors.link;
    ctx.lineWidth = 1;
    ctx.beginPath();
    nodes.forEach((n, i) => {
      const nx = n.x * width;
      const ny = n.y * height + Math.sin(t * 1.4 + i) * (reduceMotion ? 0 : 8);
      if (i === 0) ctx.moveTo(nx, ny);
      else ctx.lineTo(nx, ny);
    });
    ctx.stroke();

    ctx.font = '600 11px "Geist Mono Variable", monospace';
    nodes.forEach((n, i) => {
      const nx = n.x * width;
      const ny = n.y * height + Math.sin(t * 1.4 + i) * (reduceMotion ? 0 : 8);

      ctx.fillStyle = colors.nodeOuter;
      ctx.beginPath();
      ctx.arc(nx, ny, 5, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = colors.nodeInner;
      ctx.beginPath();
      ctx.arc(nx, ny, 2.2, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = colors.nodeLabel;
      ctx.fillText(n.label, nx + 10, ny + 4);
    });
  }

  function tick(now) {
    if (visible && !reduceMotion) {
      draw(now);
      rafId = window.requestAnimationFrame(tick);
    }
  }

  const ro = new ResizeObserver(() => resize());
  ro.observe(canvas);

  const io = new IntersectionObserver(
    (entries) => {
      visible = entries[0]?.isIntersecting ?? true;
      if (visible && !reduceMotion && rafId === null) {
        rafId = window.requestAnimationFrame(tick);
      } else if (!visible && rafId !== null) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      }
    },
    { threshold: 0.05 }
  );
  io.observe(canvas);

  resize();
  if (!reduceMotion) {
    rafId = window.requestAnimationFrame(tick);
  }

  return () => {
    ro.disconnect();
    io.disconnect();
    if (rafId !== null) window.cancelAnimationFrame(rafId);
  };
}
