"use client";

import { useEffect, useRef } from "react";

export type NexusLetterBinaryBgProps = {
  fontSize?: number;
  glitchSpeed?: number;
  theme?: "auto" | "light" | "dark";
};

type Theme = "light" | "dark";
type Digit = "0" | "1";
type RGB = [number, number, number];

const PALETTES = {
  dark: {
    background: "#0a0a0a",
    ramp: ["#1e293b", "#2563eb", "#60a5fa", "#93c5fd", "#dbeafe"],
  },
  light: {
    background: "#ececef",
    ramp: ["#a1b6d5", "#547cb8", "#2563eb", "#1d4ed8", "#123b91"],
  },
} as const;

const COLOR_STEPS = 128;
const ALPHA_STEPS = 64;
const SMOOTH_SPEED = 0.16;
const CENTER_CLEAR_RADIUS = 0.38;

const clamp01 = (n: number) => Math.max(0, Math.min(1, n));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

function smoothstep(edge0: number, edge1: number, x: number) {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

// Deterministic spatial hash: stable digits/nodes when the viewport is resized.
function hashCell(col: number, row: number, seed: number) {
  let h = Math.imul(col + 1, 374761393)
    ^ Math.imul(row + 1, 668265263)
    ^ Math.imul(seed + 1, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function hexToRgb(hex: string): RGB {
  const n = Number.parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function createColorRamp(theme: Theme): string[] {
  const colors = PALETTES[theme].ramp.map(hexToRgb);
  return Array.from({ length: COLOR_STEPS + 1 }, (_, i) => {
    const p = (i / COLOR_STEPS) * (colors.length - 1);
    const j = Math.min(colors.length - 2, Math.floor(p));
    const t = p - j;
    const a = colors[j];
    const b = colors[j + 1];
    return `rgb(${Math.round(lerp(a[0], b[0], t))}, ${Math.round(lerp(a[1], b[1], t))}, ${Math.round(lerp(a[2], b[2], t))})`;
  });
}

type Cell = {
  x: number;
  y: number;
  digit: Digit;
  wave1Phase: number;
  wave2Phase: number;
  driftPhase: number;
  bend1: number;
  bend2: number;
  filamentPhase: number;
  grain: number;
  centerFeather: number;
  outerFeather: number;
  node: number;
  lastEnergy: number;
  color: number;
  swapPulse: number;
  swapTint: number;
  drawnDigit: Digit | null;
  drawnColor: number;
  drawnAlpha: number;
};

function makeCell(col: number, row: number, cols: number, rows: number, cw: number, ch: number): Cell {
  const u = (col + 0.5) / Math.max(1, cols);
  const v = (row + 0.5) / Math.max(1, rows);
  const nx = (u - 0.5) * 2;
  const ny = (v - 0.48) * 2;
  const radial = Math.hypot(nx * 0.85, ny * 1.05);

  return {
    x: col * cw,
    y: row * ch,
    digit: hashCell(col, row, 7) < 0.5 ? "0" : "1",
    // Spatial terms are cached; only time-dependent terms change each frame.
    wave1Phase: u * 6.4 + v * 2.8,
    wave2Phase: u * 4.8 - v * 4.6,
    driftPhase: u * 3.4 - v * 2.1,
    bend1: u * 7.2 - v * 4.5,
    bend2: u * 5.5 + v * 8.0,
    filamentPhase: u * 10.1 + v * 7.7,
    grain: 0.88 + 0.24 * hashCell(col, row, 81),
    centerFeather: smoothstep(CENTER_CLEAR_RADIUS * 0.72, CENTER_CLEAR_RADIUS + 0.46, radial),
    outerFeather: 1 - smoothstep(1.05, 1.52, radial) * 0.55,
    node: hashCell(col, row, 23) < 0.06 ? 0.14 : 0,
    lastEnergy: 0,
    color: 0,
    swapPulse: 0,
    swapTint: 0,
    drawnDigit: null,
    drawnColor: -1,
    drawnAlpha: 0,
  };
}

function fieldAt(cell: Cell, time: number) {
  const warp1 = 0.48 * Math.sin(cell.bend1 + time * 0.31);
  const warp2 = 0.40 * Math.sin(cell.bend2 - time * 0.29);
  const w1 = Math.sin(cell.wave1Phase - time * 0.75 + warp1) * 0.5 + 0.5;
  const w2 = Math.cos(cell.wave2Phase + time * 0.56 + warp2) * 0.5 + 0.5;
  const ridge = Math.pow(Math.max(0, (w1 * 0.56 + w2 * 0.44 - 0.36) / 0.64), 1.4);
  const filament = 0.5 + 0.5 * Math.sin(cell.filamentPhase - time * 0.38);
  const raw = Math.max(cell.node, ridge * (0.9 + 0.18 * filament) * cell.grain);
  const energy = cell.centerFeather <= 0.02 || raw <= 0.05
    ? 0
    : Math.min(1, raw * cell.centerFeather * cell.outerFeather);

  const drift = 0.5 + 0.5 * Math.sin(cell.driftPhase + time * 0.45);
  const colorT = Math.min(1, 0.16 + ridge * 0.66 + drift * 0.18);
  return { energy, colorT };
}

function resolveTheme(canvas: HTMLCanvasElement, pref: NexusLetterBinaryBgProps["theme"], systemDark: boolean): Theme {
  if (pref === "light" || pref === "dark") return pref;

  // Honor common app-level theme selectors before the operating-system theme.
  for (let el: HTMLElement | null = canvas.parentElement; el; el = el.parentElement) {
    const explicit = el.getAttribute("data-theme") ?? el.getAttribute("data-mode");
    if (explicit === "light" || explicit === "dark") return explicit;
    if (el.classList.contains("dark")) return "dark";
    if (el.classList.contains("light")) return "light";
  }

  const colorScheme = getComputedStyle(canvas).colorScheme;
  if (colorScheme === "dark" || colorScheme === "light") return colorScheme;
  return systemDark ? "dark" : "light";
}

function mountBinaryAnimation(canvas: HTMLCanvasElement, {
  fontSize = 13,
  glitchSpeed = 44,
  theme = "auto",
}: NexusLetterBinaryBgProps = {}) {
  const context = canvas.getContext("2d", { alpha: false });
  if (!context) return { destroy: () => {}, setPaused: (_value: boolean) => {} };
  const ctx = context;

  const size = Number.isFinite(fontSize) && fontSize > 0 ? fontSize : 13;
  const speed = Number.isFinite(glitchSpeed) && glitchSpeed > 0 ? Math.max(1, glitchSpeed) : 44;
  const charWidth = Math.max(11, Math.round(size * 1.15));
  const charHeight = Math.max(16, Math.round(size * 1.54));
  const font = `500 ${size}px "JetBrains Mono", ui-monospace, monospace`;

  const systemTheme = window.matchMedia("(prefers-color-scheme: dark)");
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  let activeTheme = resolveTheme(canvas, theme, systemTheme.matches);
  let background = PALETTES[activeTheme].background;
  let colorRamp = createColorRamp(activeTheme);

  let cells: Cell[] = [];
  let width = 0;
  let height = 0;
  let simTime = 1.4;
  let glitchElapsed = 0;
  let previousTime: number | null = null;
  let frameId = 0;
  let intersects = true;
  let disposed = false;
  let paused = false;
  // Reuse mutation pools to avoid allocating two arrays on every glitch tick.
  const preferred: Cell[] = [];
  const remaining: Cell[] = [];

  function invalidate() {
    ctx.globalAlpha = 1;
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, width, height);
    for (const cell of cells) {
      cell.drawnDigit = null;
      cell.drawnAlpha = 0;
      cell.drawnColor = -1;
    }
  }

  function mutateDigits() {
    preferred.length = 0;
    remaining.length = 0;
    for (const cell of cells) {
      (cell.lastEnergy >= 0.08 ? preferred : remaining).push(cell);
    }

    const count = Math.min(cells.length, Math.max(2, Math.floor(cells.length * 0.012)));
    for (let i = 0; i < count; i++) {
      const pool = preferred.length ? preferred : remaining;
      const index = Math.floor(Math.random() * pool.length);
      const cell = pool[index];
      pool[index] = pool[pool.length - 1];
      pool.pop();

      cell.digit = cell.digit === "0" ? "1" : "0";
      cell.swapPulse = 0.28;
      cell.swapTint = (Math.random() - 0.5) * 0.16;
    }
  }

  function paint(dt: number, initialize = false) {
    for (const cell of cells) {
      // The permanently empty center needs no wave evaluation or draw calls.
      if (cell.centerFeather <= 0.02) continue;
      const { energy, colorT } = fieldAt(cell, simTime);
      cell.lastEnergy = energy;

      cell.swapPulse = Math.max(0, cell.swapPulse - dt * 0.45);
      const swapping = cell.swapPulse > 0;
      const target = clamp01(colorT + (activeTheme === "dark" ? 0.035 : 0) + cell.swapTint * (cell.swapPulse / 0.28));
      cell.color = initialize
        ? target
        : lerp(cell.color, target, swapping ? SMOOTH_SPEED : 0.14);

      const alpha = energy * (activeTheme === "dark" ? 1.18 : 1.07) + cell.swapPulse * energy;
      const alphaIndex = alpha < 0.04 ? 0 : Math.round(clamp01(alpha) * ALPHA_STEPS);
      const colorIndex = Math.round(clamp01(cell.color) * COLOR_STEPS);

      // Hidden cells cost no canvas draw calls.
      if (alphaIndex === 0 && cell.drawnAlpha === 0) continue;
      if (cell.drawnAlpha === alphaIndex && cell.drawnColor === colorIndex
          && cell.drawnDigit === cell.digit) continue;

      ctx.globalAlpha = 1;
      ctx.fillStyle = background;
      ctx.fillRect(cell.x, cell.y, charWidth, charHeight);

      if (alphaIndex > 0) {
        ctx.globalAlpha = alphaIndex / ALPHA_STEPS;
        ctx.fillStyle = colorRamp[colorIndex];
        ctx.fillText(cell.digit, cell.x + charWidth / 2, cell.y + charHeight / 2);
      }

      cell.drawnAlpha = alphaIndex;
      cell.drawnColor = colorIndex;
      cell.drawnDigit = cell.digit;
    }
    ctx.globalAlpha = 1;
  }

  function resize() {
    const rect = canvas.getBoundingClientRect();
    width = Math.max(0, Math.ceil(rect.width));
    height = Math.max(0, Math.ceil(rect.height));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    canvas.width = Math.max(1, Math.round(width * dpr));
    canvas.height = Math.max(1, Math.round(height * dpr));
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.font = font;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";

    const cols = Math.ceil(width / charWidth);
    const rows = Math.ceil(height / charHeight);
    cells = [];
    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < cols; col++) {
        cells.push(makeCell(col, row, cols, rows, charWidth, charHeight));
      }
    }

    invalidate();
    paint(0, true);
  }

  function updateTheme() {
    const next = resolveTheme(canvas, theme, systemTheme.matches);
    if (next === activeTheme) return;
    activeTheme = next;
    background = PALETTES[next].background;
    colorRamp = createColorRamp(next);
    invalidate();
    paint(0);
  }

  const shouldAnimate = () => !disposed && !paused && intersects && !document.hidden && !reducedMotion.matches;

  function tick(now: number) {
    frameId = 0;
    if (!shouldAnimate()) {
      previousTime = null;
      return;
    }

    const dt = previousTime === null ? 0 : Math.min(0.05, Math.max(0, (now - previousTime) / 1000));
    previousTime = now;
    simTime += dt * (44 / Math.max(16, speed));
    glitchElapsed += dt * 1000;
    while (glitchElapsed >= speed) {
      glitchElapsed -= speed;
      mutateDigits();
    }

    paint(dt);
    frameId = window.requestAnimationFrame(tick);
  }

  function syncAnimation() {
    if (shouldAnimate()) {
      if (!frameId) {
        previousTime = null;
        frameId = window.requestAnimationFrame(tick);
      }
    } else {
      if (frameId) window.cancelAnimationFrame(frameId);
      frameId = 0;
      previousTime = null;
    }
  }

  const observer = typeof IntersectionObserver !== "undefined"
    ? new IntersectionObserver(([entry]) => {
      intersects = entry.isIntersecting;
      syncAnimation();
    })
    : null;
  observer?.observe(canvas);

  const themeObserver = new MutationObserver(updateTheme);
  for (let el = canvas.parentElement; el; el = el.parentElement) {
    themeObserver.observe(el, {
      attributes: true,
      attributeFilter: ["class", "data-theme", "data-mode", "style"],
    });
  }

  const redrawFont = () => {
    if (disposed) return;
    invalidate();
    paint(0);
  };

  window.addEventListener("resize", resize);
  document.addEventListener("visibilitychange", syncAnimation);
  systemTheme.addEventListener("change", updateTheme);
  reducedMotion.addEventListener("change", syncAnimation);
  document.fonts?.addEventListener("loadingdone", redrawFont);

  resize();
  syncAnimation();

  function destroy() {
    disposed = true;
    if (frameId) window.cancelAnimationFrame(frameId);
    observer?.disconnect();
    themeObserver.disconnect();
    window.removeEventListener("resize", resize);
    document.removeEventListener("visibilitychange", syncAnimation);
    systemTheme.removeEventListener("change", updateTheme);
    reducedMotion.removeEventListener("change", syncAnimation);
    document.fonts?.removeEventListener("loadingdone", redrawFont);
  }

  return {
    destroy,
    setPaused(value: boolean) {
      paused = value;
      syncAnimation();
    },
  };
}

export function NexusLetterBinaryBg({
  fontSize = 13,
  glitchSpeed = 44,
  theme = "auto",
}: NexusLetterBinaryBgProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    if (!canvasRef.current) return;
    const engine = mountBinaryAnimation(canvasRef.current, { fontSize, glitchSpeed, theme });
    return engine.destroy;
  }, [fontSize, glitchSpeed, theme]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="fixed inset-0 pointer-events-none z-0"
      style={{
        position: "fixed",
        inset: 0,
        width: "100%",
        height: "100%",
        display: "block",
        pointerEvents: "none",
        zIndex: 0,
      }}
    />
  );
}

export default NexusLetterBinaryBg;
