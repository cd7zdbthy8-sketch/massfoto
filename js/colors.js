// Linienfarben, je Gerät im Browser gespeichert.
export const DEFAULTS = { length: '#f2c200', area: '#f2c200', angle: '#f2c200', ref: '#35b6ff' };
export const COLOR_NAMES = { length: 'Länge', area: 'Fläche', angle: 'Winkel', ref: 'Referenz' };
const KEY = 'massfoto-colors';
const HEX = /^#[0-9a-f]{6}$/i;

export function loadColors(storage) {
  const colors = { ...DEFAULTS };
  try {
    const stored = JSON.parse((storage ?? localStorage).getItem(KEY));
    for (const key in DEFAULTS) if (HEX.test(stored?.[key])) colors[key] = stored[key].toLowerCase();
  } catch {}
  return colors;
}

export function saveColors(colors, storage) {
  try { (storage ?? localStorage).setItem(KEY, JSON.stringify(colors)); return true; }
  catch { return false; }
}

// Dunkle oder weiße Schrift, je nachdem, was auf der Farbe lesbar ist.
export function textColor(hex) {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
  return 0.299 * r + 0.587 * g + 0.114 * b > 140 ? '#1d2226' : '#ffffff';
}
