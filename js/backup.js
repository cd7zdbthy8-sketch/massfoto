// Sicherungsdatei: ein Auftrag samt Fotos als JSON.
const INVALID = 'Das ist keine MaßFoto-Sicherung.';

function toBase64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
const fromBase64 = text => Uint8Array.from(atob(text), c => c.charCodeAt(0));

export function serialize(project, images) {
  const data = {};
  for (const photo of project.photos) data[photo.imageId] = toBase64(images.get(photo.imageId));
  return JSON.stringify({ format: 'massfoto', version: 1, project, images: data });
}

const isPoint = p => p && Number.isFinite(p.x) && Number.isFinite(p.y);
const TYPES = { length: 2, angle: 3, area: 0, note: 1 };
const positive = n => Number.isFinite(n) && n > 0;
// Fläche braucht mindestens drei Punkte.
function isAnnotation(a) {
  return a && a.type in TYPES && typeof a.text === 'string' && (a.typed === null || a.type === 'note' && a.typed === undefined || positive(a.typed))
    && (a.sides == null || positive(a.sides.widthMm) && positive(a.sides.heightMm)) && Array.isArray(a.points) && a.points.every(isPoint)
    && a.points.length >= (a.type === 'area' ? 3 : TYPES[a.type]);
}
const isReference = r => r === null || (r && Array.isArray(r.points) && r.points.every(isPoint)
  && (r.type === 'rect' ? r.points.length === 4 && r.widthMm > 0 && r.heightMm > 0
    : r.type === 'line' && r.points.length === 2 && r.lengthMm > 0));

// Wirft bei allem, was nicht vollständig passt. Vergibt neue IDs, damit nichts überschrieben wird.
export function parse(text) {
  try {
    const { format, version, project, images } = JSON.parse(text);
    if (format !== 'massfoto' || version !== 1 || typeof project.name !== 'string'
      || typeof project.note !== 'string' || typeof project.created !== 'string') throw new Error();
    const out = new Map();
    const photos = project.photos.map(photo => {
      if (typeof images[photo.imageId] !== 'string' || !(photo.width > 0) || !(photo.height > 0)) throw new Error();
      if (!photo.annotations.every(isAnnotation) || !isReference(photo.reference)) throw new Error();
      const imageId = crypto.randomUUID();
      out.set(imageId, fromBase64(images[photo.imageId]));
      return { ...photo, imageId };
    });
    return { project: { ...project, id: crypto.randomUUID(), photos }, images: out };
  } catch {
    throw new Error(INVALID);
  }
}
