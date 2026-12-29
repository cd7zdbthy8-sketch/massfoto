// Zeichnet Foto, Referenz und Maße. Gelb = eingetippt, weiß und gestrichelt = geschätzt.
import { valueOf, formatValue } from './measure.js';

export const YELLOW = '#f2c200';
const INK = '#1d2226', BLUE = '#35b6ff';

export function labelText(a, reference) {
  if (a.type === 'note') return a.text;
  return formatValue(a.type, valueOf(a, reference));
}

function path(ctx, pts, closed) {
  ctx.beginPath();
  pts.forEach((p, i) => i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y));
  if (closed) ctx.closePath();
}

function stroke(ctx, pts, closed, color, u, dashed) {
  path(ctx, pts, closed);
  ctx.setLineDash([]);
  ctx.strokeStyle = INK; ctx.lineWidth = 5 * u; ctx.stroke();
  ctx.setLineDash(dashed ? [8 * u, 6 * u] : []);
  ctx.strokeStyle = color; ctx.lineWidth = 2.5 * u; ctx.stroke();
  ctx.setLineDash([]);
}

// Schrägstrich am Ende, wie in einer Bauzeichnung.
function ticks(ctx, pts, color, u) {
  for (const p of pts) stroke(ctx, [{ x: p.x - 6 * u, y: p.y + 6 * u }, { x: p.x + 6 * u, y: p.y - 6 * u }], false, color, u);
}

function label(ctx, text, at, fill, u) {
  ctx.font = `700 ${14 * u}px system-ui, sans-serif`;
  const w = ctx.measureText(text).width + 12 * u, h = 22 * u;
  const x = Math.max(0, Math.min(at.x - w / 2, ctx.canvas.width - w));
  const y = Math.max(0, Math.min(at.y - h / 2, ctx.canvas.height - h));
  ctx.fillStyle = fill; ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = INK; ctx.lineWidth = 1.5 * u; ctx.strokeRect(x, y, w, h);
  ctx.fillStyle = INK; ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
  ctx.fillText(text, x + 6 * u, y + h / 2);
  return { x, y, w, h };
}

const center = pts => ({ x: pts.reduce((s, p) => s + p.x, 0) / pts.length, y: pts.reduce((s, p) => s + p.y, 0) / pts.length });

// Gibt die Rechtecke der Beschriftungen in Canvas-Pixeln zurück.
export function drawPhoto(ctx, image, photo, scale, { unit = 1, draft = null, handles = false, numbered = false } = {}) {
  const u = unit, S = p => ({ x: p.x * scale, y: p.y * scale });
  ctx.drawImage(image, 0, 0, photo.width * scale, photo.height * scale);
  const ref = photo.reference;
  if (ref) {
    const pts = ref.points.map(S);
    stroke(ctx, pts, ref.type === 'rect', BLUE, u, true);
    if (handles) pts.forEach(p => dot(ctx, p, BLUE, u));
  }
  const boxes = [];
  photo.annotations.forEach((a, i) => {
    const pts = a.points.map(S);
    const value = valueOf(a, ref);
    const estimated = !!value?.estimated;
    const fill = a.type === 'note' || (value && !estimated) ? YELLOW : '#fff';
    const color = estimated ? '#fff' : YELLOW;
    let at = center(pts);
    if (a.type === 'length') { stroke(ctx, pts, false, color, u, estimated); ticks(ctx, pts, color, u); }
    if (a.type === 'area') {
      path(ctx, pts, true); ctx.fillStyle = 'rgba(242,194,0,.22)'; ctx.fill();
      stroke(ctx, pts, true, color, u, estimated);
    }
    if (a.type === 'angle') { stroke(ctx, pts, false, color, u, estimated); at = { x: pts[1].x, y: pts[1].y - 20 * u }; }
    if (a.type === 'note') { dot(ctx, pts[0], YELLOW, u); at = { x: pts[0].x, y: pts[0].y - 20 * u }; }
    let text = labelText(a, ref);
    if (a.type === 'note') text = text.length > 24 ? text.slice(0, 23) + '…' : text;
    else if (a.text) text += ' ✎';
    if (numbered) text = `${i + 1}) ${text}`;
    if (handles) pts.forEach(p => dot(ctx, p, color, u));
    boxes.push({ annotationId: a.id, ...label(ctx, text, at, fill, u) });
  });
  if (draft?.points.length) {
    const pts = draft.points.map(S);
    stroke(ctx, pts, false, draft.tool.startsWith('ref') ? BLUE : YELLOW, u, true);
    pts.forEach(p => dot(ctx, p, YELLOW, u));
  }
  return boxes;
}

function dot(ctx, p, color, u) {
  ctx.beginPath(); ctx.arc(p.x, p.y, 4 * u, 0, 7);
  ctx.fillStyle = color; ctx.fill();
  ctx.strokeStyle = INK; ctx.lineWidth = 1.5 * u; ctx.stroke();
}
