// Reine Geometrie. Punkte {x, y}, y zeigt nach unten.
export const distance = (a, b) => Math.hypot(b.x - a.x, b.y - a.y);

export function polygonArea(points) {
  let sum = 0;
  points.forEach((p, i) => {
    const q = points[(i + 1) % points.length];
    sum += p.x * q.y - q.x * p.y;
  });
  return Math.abs(sum) / 2;
}

export function angleDeg(a, vertex, b) {
  const u = { x: a.x - vertex.x, y: a.y - vertex.y };
  const v = { x: b.x - vertex.x, y: b.y - vertex.y };
  return Math.abs(Math.atan2(u.x * v.y - u.y * v.x, u.x * v.x + u.y * v.y)) * 180 / Math.PI;
}

// Konvex und im Uhrzeigersinn (am Bildschirm).
export function isConvexQuad(points) {
  return points.length === 4 && points.every((a, i) => {
    const b = points[(i + 1) % 4], c = points[(i + 2) % 4];
    return (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x) > 1e-9;
  });
}

// 3x3-Matrix (9 Zahlen), die vier src-Punkte auf vier dst-Punkte abbildet.
export function homography(src, dst) {
  const m = [];
  for (let i = 0; i < 4; i++) {
    const { x, y } = src[i], { x: u, y: v } = dst[i];
    m.push([x, y, 1, 0, 0, 0, -u * x, -u * y, u]);
    m.push([0, 0, 0, x, y, 1, -v * x, -v * y, v]);
  }
  for (let col = 0; col < 8; col++) {
    let best = col;
    for (let r = col + 1; r < 8; r++) if (Math.abs(m[r][col]) > Math.abs(m[best][col])) best = r;
    if (Math.abs(m[best][col]) < 1e-10) return null;
    [m[col], m[best]] = [m[best], m[col]];
    for (let r = 0; r < 8; r++) {
      if (r === col) continue;
      const f = m[r][col] / m[col][col];
      for (let k = col; k < 9; k++) m[r][k] -= f * m[col][k];
    }
  }
  const h = m.map((row, i) => row[8] / row[i]);
  h.push(1);
  // Vorzeichen so wählen, dass der Nenner im Referenzbereich positiv ist.
  const w = h[6] * src[0].x + h[7] * src[0].y + h[8];
  return w < 0 ? h.map(n => -n) : h;
}

// null, wenn der Punkt jenseits der Fluchtlinie liegt.
export function applyHomography(h, p) {
  const w = h[6] * p.x + h[7] * p.y + h[8];
  if (w <= 1e-9) return null;
  return { x: (h[0] * p.x + h[1] * p.y + h[2]) / w, y: (h[3] * p.x + h[4] * p.y + h[5]) / w };
}

// false, wenn sich zwei nicht benachbarte Kanten kreuzen.
export function isSimplePolygon(points) {
  const side = (a, b, c) => Math.sign((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x));
  const n = points.length;
  for (let i = 0; i < n; i++) {
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;
      const a = points[i], b = points[i + 1], c = points[j], d = points[(j + 1) % n];
      if (side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0) return false;
    }
  }
  return true;
}
