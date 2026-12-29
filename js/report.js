// Seiten eines Auftrags auf Canvas zeichnen (dadurch keine Schriftprobleme im PDF).
import { drawPhoto } from './render.js';
import { valueOf, formatValue, formatNumber } from './measure.js';

const W = 1240, H = 1754, M = 80, LINE = 36;

export function paginate(lines, perPage) {
  const out = [];
  for (let i = 0; i < lines.length; i += perPage) out.push(lines.slice(i, i + perPage));
  return out;
}

export const fileName = (name, ext = 'pdf') => `${name.replace(/[\\/:*?"<>|]/g, '').trim() || 'Auftrag'}.${ext}`;

const NAMES = { length: 'Länge', area: 'Fläche', angle: 'Winkel', note: 'Notiz' };

export function describe(a, i, reference) {
  if (a.type === 'note') return `${i + 1}) Notiz: ${a.text}`;
  let text = `${i + 1}) ${NAMES[a.type]}: ${formatValue(a.type, valueOf(a, reference))}`;
  if (a.sides && a.typed == null) text += ` (${formatNumber(a.sides.widthMm)} × ${formatNumber(a.sides.heightMm)} mm)`;
  return a.text ? `${text} – ${a.text}` : text;
}

function wrap(g, text, max) {
  const lines = [];
  for (const paragraph of String(text).split('\n')) {
    let line = '';
    for (const word of paragraph.split(/\s+/)) {
      const next = line ? `${line} ${word}` : word;
      if (g.measureText(next).width <= max) { line = next; continue; }
      if (line) lines.push(line);
      line = word;
      while (g.measureText(line).width > max) {
        let n = line.length - 1;
        while (n > 1 && g.measureText(line.slice(0, n)).width > max) n--;
        lines.push(line.slice(0, n)); line = line.slice(n);
      }
    }
    lines.push(line);
  }
  return lines;
}

function newPage() {
  const canvas = new OffscreenCanvas(W, H), g = canvas.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, W, H);
  g.fillStyle = '#1d2226'; g.textBaseline = 'top';
  return { canvas, g };
}
const font = (g, size, weight = 400) => { g.font = `${weight} ${size}px system-ui, sans-serif`; g.fillStyle = '#1d2226'; g.textBaseline = 'top'; };
async function toPage({ canvas }) {
  const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.88 });
  return { jpeg: new Uint8Array(await blob.arrayBuffer()), width: W, height: H };
}

export async function renderReport(project, getImage) {
  const pages = [];
  // Schreibt Zeilen ab y und legt bei Bedarf Folgeseiten an.
  async function text(page, lines, y, heading) {
    let rest = lines;
    const first = Math.max(0, Math.floor((H - M - y) / LINE));
    rest.slice(0, first).forEach((l, i) => page.g.fillText(l, M, y + i * LINE));
    rest = rest.slice(first);
    pages.push(await toPage(page));
    for (const chunk of paginate(rest, Math.floor((H - 2 * M - 70) / LINE))) {
      const next = newPage();
      font(next.g, 32, 700); next.g.fillText(`${heading} (Fortsetzung)`, M, M);
      font(next.g, 26);
      chunk.forEach((l, i) => next.g.fillText(l, M, M + 70 + i * LINE));
      pages.push(await toPage(next));
    }
  }

  const cover = newPage();
  font(cover.g, 56, 700);
  let y = M;
  for (const line of wrap(cover.g, project.name, W - 2 * M)) { cover.g.fillText(line, M, y); y += 68; }
  cover.g.fillStyle = '#f2c200'; cover.g.fillRect(M, y + 10, W - 2 * M, 10);
  font(cover.g, 26);
  const date = new Date(project.created).toLocaleDateString('de-DE');
  const info = wrap(cover.g, [`Angelegt am ${date}`, `Fotos: ${project.photos.length}`, '', project.note,
    '', 'Maße mit „ca.“ sind aus dem Foto geschätzt. Vor dem Zuschnitt nachmessen.'].join('\n'), W - 2 * M);
  await text(cover, info, y + 60, project.name);

  for (const [index, photo] of project.photos.entries()) {
    const page = newPage(), title = `Foto ${index + 1}`;
    font(page.g, 32, 700); page.g.fillText(title, M, M);
    const image = await createImageBitmap(await getImage(photo.imageId));
    const scale = Math.min((W - 2 * M) / photo.width, 1050 / photo.height);
    const inner = new OffscreenCanvas(Math.round(photo.width * scale), Math.round(photo.height * scale));
    drawPhoto(inner.getContext('2d'), image, photo, scale, { unit: 2, numbered: true });
    image.close();
    page.g.drawImage(inner, (W - inner.width) / 2, M + 60);
    font(page.g, 26);
    const lines = photo.annotations.flatMap((a, i) => wrap(page.g, describe(a, i, photo.reference), W - 2 * M));
    await text(page, lines, M + 60 + inner.height + 30, title);
  }
  return pages;
}
