import { distance, polygonArea, angleDeg, isConvexQuad, isSimplePolygon, homography, applyHomography } from './geometry.js';

export function parseNumber(text) {
  const raw = String(text).trim();
  if (/^[1-9]\d{0,2}(\.\d{3})+$/.test(raw)) return null; // Tausenderpunkt, nicht als Komma lesen
  const t = raw.replace(',', '.');
  if (!/^(\d+(\.\d*)?|\.\d+)$/.test(t)) return null;
  const n = Number(t);
  return Number.isFinite(n) && n > 0 ? n : null;
}

export function referenceProblem(ref) {
  if (!ref) return null;
  if (ref.type === 'line') {
    return distance(ref.points[0], ref.points[1]) < 10 ? 'Die Referenzlinie ist zu kurz.' : null;
  }
  return isConvexQuad(ref.points) ? null
    : 'Die vier Ecken passen nicht. Bitte im Uhrzeigersinn ab oben links setzen.';
}

// Funktion Bildpunkt -> Millimeter in der Referenzebene, oder null.
function mapper(ref) {
  if (!ref || referenceProblem(ref)) return null;
  if (ref.type === 'line') {
    const f = ref.lengthMm / distance(ref.points[0], ref.points[1]);
    return p => ({ x: p.x * f, y: p.y * f });
  }
  const { widthMm: w, heightMm: h } = ref;
  const m = homography(ref.points, [{ x: 0, y: 0 }, { x: w, y: 0 }, { x: w, y: h }, { x: 0, y: h }]);
  return m && (p => applyHomography(m, p));
}

function estimate(a, ref) {
  const map = mapper(ref);
  if (!map) return null;
  const p = a.points.map(map);
  if (p.some(q => !q)) return null;
  if (a.type === 'length') return distance(p[0], p[1]);
  if (a.type === 'angle') return angleDeg(p[0], p[1], p[2]);
  if (a.type === 'area') return isSimplePolygon(p) ? polygonArea(p) / 1e6 : null;
  return null;
}

export function valueOf(a, ref) {
  if (a.type === 'note') return null;
  if (a.typed != null) return { value: a.typed, estimated: false };
  if (a.type === 'area' && a.sides) return { value: a.sides.widthMm * a.sides.heightMm / 1e6, estimated: false };
  const value = estimate(a, ref);
  return value == null || !Number.isFinite(value) ? null : { value, estimated: true };
}

// Mindestens min, höchstens max Nachkommastellen, deutsches Komma.
export function formatNumber(n, min = 0, max = 3) {
  let text = n.toFixed(max);
  const keep = text.indexOf('.') + min;
  while (text.includes('.') && text.endsWith('0') && text.length - 1 > keep) text = text.slice(0, -1);
  return text.replace(/\.$/, '').replace('.', ',');
}

// Eingetippte Werte erscheinen wie eingegeben, Schätzungen gerundet.
export function formatValue(type, result) {
  if (!result) return '?';
  const { value, estimated } = result;
  let text;
  if (type === 'area') {
    const digits = value < 0.1 ? 3 : 2;
    text = `${formatNumber(value, 2, estimated ? digits : 6)} m²`;
  } else if (type === 'angle') text = `${formatNumber(value, 0, estimated ? 1 : 2)}°`;
  else text = `${formatNumber(value, 0, estimated ? 0 : 3)} mm`;
  return estimated ? `ca. ${text}` : text;
}

// Prüft die Eingabefelder eines Eintrags, liefert eine Meldung oder null.
export function inputProblem(type, values) {
  const filled = k => !!values[k]?.trim();
  if (['typed', 'w', 'h'].some(k => filled(k) && parseNumber(values[k]) == null)) {
    return 'Bitte eine Zahl größer als 0 eingeben, ohne Tausenderpunkt (z. B. 1250 oder 12,5).';
  }
  if (type !== 'area') return null;
  if (filled('typed') && (filled('w') || filled('h'))) return 'Bitte entweder Breite und Höhe oder die Fläche angeben.';
  return filled('w') !== filled('h') ? 'Bitte Breite und Höhe angeben.' : null;
}

// Dreht die vier Ecken (Reihenfolge bleibt), sodass die obere linke zuerst kommt.
export function orderCorners(points) {
  const start = points.reduce((best, p, i) => p.x + p.y < points[best].x + points[best].y ? i : best, 0);
  return [...points.slice(start), ...points.slice(0, start)];
}
