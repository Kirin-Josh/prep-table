/**
 * Draws the week (classes + study sessions) as a PNG to download or share.
 * Always uses the light theme so the picture reads the same on any screen or on paper.
 * Loaded with a dynamic import from the plan page, so it costs nothing on other screens.
 */
import { isStudy, STUDY_PREFIX, toMinutes, type Class } from "@timetable/core";

export interface ImageLabels {
  title: string;
  subtitle: string;
  days: string[]; // short names, Monday first
  legendClass: string;
  legendStudy: string;
  study: string;
}

const C = {
  bg: "#f2f2f5",
  surface: "#ffffff",
  surface2: "#e7e7ee",
  line: "#e1e1e8",
  lineStrong: "#b4b5c6",
  ink: "#191a3a",
  muted: "#5a5c78",
  accent: "#2e2f8f",
};

const W = 1600;
const PAD = 56;
const GUTTER = 92;
const HEAD = 60;
const HOUR = 112;

function fonts() {
  const css = getComputedStyle(document.documentElement);
  const fam = (v: string, fb: string) => (css.getPropertyValue(v).trim() || fb) + `, ${fb}`;
  return { sans: fam("--font-inter", "system-ui, sans-serif"), display: fam("--font-jakarta", "system-ui, sans-serif") };
}

/** Splits overlapping classes of one day into side-by-side lanes. */
function lanes(list: Class[]): { c: Class; lane: number; of: number }[] {
  const sorted = [...list].sort((a, b) => a.start.localeCompare(b.start) || a.end.localeCompare(b.end));
  const out: { c: Class; lane: number; of: number }[] = [];
  let cluster: { c: Class; lane: number; of: number }[] = [];
  let ends: number[] = [];
  let clusterEnd = -1;
  const flush = () => {
    for (const x of cluster) x.of = ends.length;
    out.push(...cluster);
    cluster = [];
    ends = [];
  };
  for (const c of sorted) {
    const s = toMinutes(c.start);
    if (s >= clusterEnd) flush();
    let lane = ends.findIndex((e) => e <= s);
    if (lane < 0) lane = ends.push(0) - 1;
    ends[lane] = toMinutes(c.end);
    clusterEnd = Math.max(clusterEnd, ends[lane]!);
    cluster.push({ c, lane, of: 0 });
  }
  flush();
  return out;
}

/** Cuts `text` with an ellipsis so it fits `max` pixels. */
function fit(ctx: CanvasRenderingContext2D, text: string, max: number): string {
  if (ctx.measureText(text).width <= max) return text;
  let t = text;
  while (t.length > 1 && ctx.measureText(t + "…").width > max) t = t.slice(0, -1);
  return t + "…";
}

export function drawTimetable(classes: Class[], labels: ImageLabels): HTMLCanvasElement {
  const f = fonts();
  const live = classes.filter((c) => c.deletedAt === null);
  const days = [0, 1, 2, 3, 4, 5, 6].filter((d) => d < 5 || live.some((c) => c.day === d));
  const startH = Math.min(8, ...live.map((c) => Math.floor(toMinutes(c.start) / 60)));
  const endH = Math.max(startH + 4, ...live.map((c) => Math.ceil(toMinutes(c.end) / 60)));

  const titleH = 150;
  const gridTop = PAD + titleH;
  const gridH = HEAD + (endH - startH) * HOUR;
  const legendH = 80;
  const H = gridTop + gridH + legendH + PAD - 16;

  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d")!;
  ctx.textBaseline = "alphabetic";

  ctx.fillStyle = C.bg;
  ctx.fillRect(0, 0, W, H);

  // Title
  ctx.fillStyle = C.ink;
  ctx.font = `700 56px ${f.display}`;
  ctx.fillText(fit(ctx, labels.title, W - PAD * 2), PAD, PAD + 56);
  ctx.fillStyle = C.muted;
  ctx.font = `400 26px ${f.sans}`;
  ctx.fillText(fit(ctx, labels.subtitle, W - PAD * 2), PAD, PAD + 104);

  // Grid card
  const gx = PAD;
  const gw = W - PAD * 2;
  ctx.fillStyle = C.surface;
  ctx.strokeStyle = C.line;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(gx, gridTop, gw, gridH, 24);
  ctx.fill();
  ctx.stroke();

  const colX0 = gx + GUTTER;
  const colW = (gw - GUTTER) / days.length;
  const yOf = (min: number) => gridTop + HEAD + ((min - startH * 60) / 60) * HOUR;

  // Day headers
  ctx.font = `700 24px ${f.display}`;
  ctx.textAlign = "center";
  ctx.fillStyle = C.ink;
  days.forEach((d, i) => ctx.fillText(labels.days[d] ?? "", colX0 + colW * i + colW / 2, gridTop + 40));

  // Hour lines and labels
  ctx.textAlign = "right";
  ctx.font = `500 20px ${f.sans}`;
  for (let h = startH; h <= endH; h++) {
    const y = yOf(h * 60);
    ctx.strokeStyle = C.line;
    ctx.lineWidth = h === startH ? 2 : 1;
    ctx.beginPath();
    ctx.moveTo(colX0, y);
    ctx.lineTo(gx + gw, y);
    ctx.stroke();
    if (h < endH) {
      ctx.fillStyle = C.muted;
      ctx.fillText(`${String(h).padStart(2, "0")}:00`, colX0 - 16, y + 22);
    }
  }
  // Column separators
  ctx.strokeStyle = C.line;
  ctx.lineWidth = 1;
  for (let i = 0; i < days.length; i++) {
    const x = colX0 + colW * i;
    ctx.beginPath();
    ctx.moveTo(x, gridTop + (i === 0 ? HEAD : 0));
    ctx.lineTo(x, gridTop + gridH);
    ctx.stroke();
  }

  // Blocks
  ctx.textAlign = "left";
  days.forEach((d, i) => {
    for (const { c, lane, of } of lanes(live.filter((x) => x.day === d))) {
      const study = isStudy(c);
      const laneW = (colW - 12) / of;
      const x = colX0 + colW * i + 6 + laneW * lane;
      const w = laneW - (of > 1 ? 4 : 0);
      const y = yOf(toMinutes(c.start)) + 3;
      const h = Math.max(24, yOf(toMinutes(c.end)) - y - 3);

      ctx.save();
      ctx.beginPath();
      ctx.roundRect(x, y, w, h, 12);
      if (study) {
        ctx.fillStyle = C.surface;
        ctx.fill();
        ctx.setLineDash([8, 6]);
        ctx.strokeStyle = C.lineStrong;
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.setLineDash([]);
      } else {
        ctx.fillStyle = C.surface; // opaque, so hour lines don't show through the tint
        ctx.fill();
        ctx.fillStyle = c.color;
        ctx.globalAlpha = 0.14;
        ctx.fill();
        ctx.globalAlpha = 1;
      }
      ctx.clip();
      ctx.fillStyle = c.color;
      ctx.fillRect(x, y, 7, h);

      const tx = x + 18;
      const tw = w - 26;
      const name = c.name.startsWith(STUDY_PREFIX) ? c.name.slice(STUDY_PREFIX.length) : c.name === "Study" ? labels.study : c.name;
      const lines: [string, string, string][] = [
        [`700 22px ${f.sans}`, C.ink, name],
        [`500 18px ${f.sans}`, C.muted, `${c.start}–${c.end}`],
        [`400 18px ${f.sans}`, C.muted, study ? labels.study : c.room],
      ];
      let ty = y + 30;
      for (const [font, color, text] of lines) {
        if (!text || ty > y + h - 6) break;
        ctx.font = font;
        ctx.fillStyle = color;
        ctx.fillText(fit(ctx, text, tw), tx, ty);
        ty += 26;
      }
      ctx.restore();
    }
  });

  // Legend
  const ly = gridTop + gridH + 50;
  ctx.font = `500 22px ${f.sans}`;
  ctx.fillStyle = C.accent;
  ctx.globalAlpha = 0.14;
  ctx.beginPath();
  ctx.roundRect(PAD, ly - 22, 40, 28, 6);
  ctx.fill();
  ctx.globalAlpha = 1;
  ctx.fillRect(PAD, ly - 22, 6, 28);
  ctx.fillStyle = C.ink;
  ctx.fillText(labels.legendClass, PAD + 54, ly);
  const sx = PAD + 54 + ctx.measureText(labels.legendClass).width + 48;
  ctx.setLineDash([6, 5]);
  ctx.strokeStyle = C.lineStrong;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(sx, ly - 22, 40, 28, 6);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillText(labels.legendStudy, sx + 54, ly);

  return canvas;
}

export async function timetablePng(classes: Class[], labels: ImageLabels): Promise<Blob> {
  await document.fonts.ready;
  const canvas = drawTimetable(classes, labels);
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("toBlob"))), "image/png"));
}
