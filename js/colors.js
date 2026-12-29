// Linienfarben. Jede Linie merkt sich ihre Farbe; hier steht die Farbe für neue Linien.
export const DEFAULT = '#f2c200';
export const REFERENCE = '#35b6ff';
export const PALETTE = [
  { name: 'Orange', value: DEFAULT }, { name: 'Rot', value: '#e02424' }, { name: 'Grün', value: '#1e9e3a' },
  { name: 'Blau', value: '#1565c0' }, { name: 'Lila', value: '#8a2be2' }, { name: 'Schwarz', value: '#000000' },
  { name: 'Weiß', value: '#ffffff' },
];
const KEY = 'massfoto-color';
export const isColor = value => /^#[0-9a-f]{6}$/i.test(value);

export function loadColor(storage) {
  try {
    const stored = (storage ?? localStorage).getItem(KEY);
    return isColor(stored) ? stored : DEFAULT;
  } catch { return DEFAULT; }
}

export function saveColor(color, storage) {
  try { (storage ?? localStorage).setItem(KEY, color); return true; }
  catch { return false; }
}

// Dunkle oder weiße Schrift, je nachdem, was auf der Farbe lesbar ist.
export function textColor(hex) {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
  return 0.299 * r + 0.587 * g + 0.114 * b > 140 ? '#1d2226' : '#ffffff';
}
