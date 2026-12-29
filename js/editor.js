import { drawPhoto, YELLOW } from './render.js';
import { DEFAULT, REFERENCE, PALETTE, loadColor, saveColor } from './colors.js';
import { isSimplePolygon } from './geometry.js';
import { parseNumber, referenceProblem, inputProblem, orderCorners } from './measure.js';
import { createHistory, addAnnotation, updateAnnotation, removeAnnotation, setReference } from './model.js';
import { getImage } from './store.js';
import { el, button, sheet, toast } from './ui.js';

// Nächster Punkt innerhalb des Radius (Bildpixel). Die Referenz hat die ID 'ref'.
export function hitTest(photo, point, radius) {
  let best = null, bestDistance = radius;
  const check = (annotationId, points) => points.forEach((p, pointIndex) => {
    const d = Math.hypot(p.x - point.x, p.y - point.y);
    if (d <= bestDistance) { bestDistance = d; best = { annotationId, pointIndex }; }
  });
  if (photo.reference) check('ref', photo.reference.points);
  photo.annotations.forEach(a => check(a.id, a.points));
  return best;
}

// Linie (nicht nur Endpunkt) unter dem Finger; die Referenz hat die ID 'ref'.
export function lineAt(photo, point, radius) {
  let best = null, bestDistance = radius;
  const check = (id, points, closed) => points.forEach((a, i) => {
    if (i === points.length - 1 && !closed) return;
    const b = points[(i + 1) % points.length];
    const dx = b.x - a.x, dy = b.y - a.y;
    const t = Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
    const d = Math.hypot(point.x - a.x - t * dx, point.y - a.y - t * dy);
    if (d <= bestDistance) { bestDistance = d; best = id; }
  });
  if (photo.reference) check('ref', photo.reference.points, photo.reference.type === 'rect');
  photo.annotations.forEach(a => check(a.id, a.points, a.type === 'area'));
  return best;
}

// Entwurf ohne den letzten Punkt, oder null.
export const undoDraft = draft => draft.points.length > 1 ? { ...draft, points: draft.points.slice(0, -1) } : null;

// Was ein Antippen ohne Ziehen bedeutet.
export function tapAction({ label, hit, hitType }) {
  if (label) return 'edit-label';
  if (!hit) return 'place';
  return hitType === 'note' ? 'edit-point' : 'start';
}

// Neuer Punkt rastet auf einem nahen vorhandenen Punkt ein.
export function snapPoint(photo, point, radius) {
  const hit = hitTest(photo, point, radius);
  if (!hit) return point;
  const points = hit.annotationId === 'ref' ? photo.reference.points : photo.annotations.find(a => a.id === hit.annotationId).points;
  return { ...points[hit.pointIndex] };
}

// Zoom und Verschiebung aus zwei Fingern; die Stelle unter der Fingermitte bleibt dort.
export function zoomView(start, mid, dist, size) {
  const zoom = Math.max(1, Math.min(4, start.zoom * dist / start.dist));
  const axis = (m, startMid, startPan, length, stage) => {
    const limit = Math.max(0, (length * zoom - stage) / 2);
    return Math.max(-limit, Math.min(limit, m - (startMid - startPan) / start.zoom * zoom));
  };
  return { zoom, pan: {
    x: axis(mid.x, start.mid.x, start.pan.x, size.width, size.stageWidth),
    y: axis(mid.y, start.mid.y, start.pan.y, size.height, size.stageHeight),
  } };
}

const TOOLS = [
  { id: 'length', name: 'Länge', points: 2, help: 'Anfang und Ende antippen' },
  { id: 'area', name: 'Fläche', points: Infinity, help: 'Ecken antippen, dann „Fertig“' },
  { id: 'angle', name: 'Winkel', points: 3, help: 'Schenkel, Scheitel, Schenkel antippen' },
  { id: 'note', name: 'Notiz', points: 1, help: 'Stelle antippen' },
  { id: 'ref', name: 'Referenz', help: 'Bekanntes Maß für Schätzwerte festlegen' },
];
const REF_POINTS = { 'ref-rect': 4, 'ref-line': 2 };

export async function openEditor(container, project, photoId, savePhoto, onBack) {
  const original = project.photos.find(p => p.id === photoId);
  const history = createHistory(original);
  let photo = original, tool = 'length', draft = null, drag = null, boxes = [], selected = null;

  const image = await createImageBitmap(await getImage(original.imageId));
  const canvas = el('canvas', {}), loupe = el('canvas', { class: 'loupe', width: 260, height: 260, hidden: true });
  const help = el('p', { class: 'help', role: 'status' });
  const stage = el('div', { class: 'stage' }, canvas, loupe);
  const undo = button('Rückgängig', () => {
    selected = null;
    if (draft) draft = undoDraft(draft);
    else { history.undo(); photo = history.state; save(); }
    paint();
  });
  const finish = button('Fertig', () => complete(), 'primary');
  const toolbar = el('nav', { class: 'tools' }, ...TOOLS.map(t => {
    const b = button(t.name, () => choose(t.id));
    b.dataset.tool = t.id;
    return b;
  }));
  container.replaceChildren(el('section', { class: 'editor' },
    el('header', {}, button('Zurück', onBack), button('Farbe', chooseColor), undo), help, stage, el('div', { class: 'finish' }, finish), toolbar));

  let scale = 1, unit = 1, view = { zoom: 1, pan: { x: 0, y: 0 } };
  const fitted = () => {
    const fit = Math.min(stage.clientWidth / photo.width, stage.clientHeight / photo.height);
    return { fit, width: photo.width * fit, height: photo.height * fit, stageWidth: stage.clientWidth, stageHeight: stage.clientHeight };
  };
  function place(size) {
    canvas.style.width = `${size.width * view.zoom}px`;
    canvas.style.transform = `translate(${view.pan.x}px, ${view.pan.y}px)`;
  }
  function layout() {
    const size = fitted();
    // Nach Drehen oder Größenänderung die Verschiebung neu begrenzen.
    view = zoomView({ ...view, mid: { x: 0, y: 0 }, dist: 1 }, { x: 0, y: 0 }, 1, size);
    const cssPixels = size.width * size.height * view.zoom ** 2;
    unit = Math.min(window.devicePixelRatio || 1, Math.sqrt(12e6 / cssPixels));
    scale = size.fit * view.zoom * unit;
    canvas.width = Math.round(photo.width * scale);
    canvas.height = Math.round(photo.height * scale);
    place(size);
    paint();
  }

  function paint() {
    boxes = drawPhoto(canvas.getContext('2d'), image, photo, scale, { unit, draft, handles: true, selected });
    const t = TOOLS.find(x => x.id === tool) ?? { help: tool === 'ref-rect' ? 'Vier Ecken im Uhrzeigersinn antippen' : 'Anfang und Ende der bekannten Strecke' };
    help.textContent = draft ? `${t.help} (${draft.points.length} gesetzt)`
      : selected ? 'Linie ausgewählt. „Farbe“ ändert nur diese. Daneben tippen hebt die Auswahl auf.' : t.help;
    undo.disabled = !history.canUndo && !draft;
    finish.hidden = !(draft?.tool === 'area' && draft.points.length >= 3);
    for (const b of toolbar.children) b.setAttribute('aria-pressed', String(tool.startsWith(b.dataset.tool)));
  }

  function save() { savePhoto(photo); }
  function commit(next) { photo = next; history.push(next); save(); paint(); }
  function amend(next) { photo = next; history.amend(next); save(); paint(); }

  async function choose(id) {
    draft = null;
    selected = null;
    if (id !== 'ref') { tool = id; paint(); return; }
    const { action } = await sheet({
      title: 'Referenz',
      hint: 'Schätzwerte gelten nur für Dinge in derselben Ebene wie die Referenz. Zum Zuschneiden immer nachmessen.',
      actions: [
        { text: 'Rechteck (auch schräg fotografiert)', value: 'ref-rect', cls: 'primary' },
        { text: 'Linie (nur frontal fotografiert)', value: 'ref-line' },
        ...(photo.reference ? [{ text: 'Referenz entfernen', value: 'remove', cls: 'danger' }] : []),
        { text: 'Abbrechen', value: 'cancel' }] });
    if (action === 'remove') commit(setReference(photo, null));
    else if (action !== 'cancel') { tool = action; paint(); }
  }

  async function chooseColor() {
    const target = selected === 'ref' ? photo.reference : photo.annotations.find(a => a.id === selected);
    const isRef = target && selected === 'ref';
    const current = target ? target.color ?? (isRef ? REFERENCE : DEFAULT) : loadColor();
    const { action } = await sheet({
      title: target ? 'Farbe der ausgewählten Linie' : 'Farbe für neue Linien',
      hint: isRef ? 'Gilt nur für die Referenz.' : target ? 'Neue Linien bekommen dieselbe Farbe.'
        : 'Vorhandene Linien bleiben, wie sie sind. Zum Ändern zuerst die Linie antippen.',
      actions: [...PALETTE.map(c => ({ text: c.name, value: c.value, color: c.value, cls: c.value === current ? 'swatch current' : 'swatch' })),
        { text: 'Abbrechen', value: 'cancel' }] });
    if (action === 'cancel') return;
    if (isRef) return commit(setReference(photo, { ...photo.reference, color: action }));
    if (!saveColor(action)) toast('Die Farbe konnte nicht gespeichert werden.');
    if (target) commit(updateAnnotation(photo, selected, { color: action }));
    else paint();
  }

  async function complete() {
    const { tool: kind, points } = draft;
    draft = null;
    if (kind.startsWith('ref')) { paint(); return askReference(kind, points); }
    commit(addAnnotation(photo, { type: kind, points, color: loadColor() }));
    if (kind === 'area' && !isSimplePolygon(points)) toast('Die Ecken kreuzen sich. Bitte der Reihe nach rundherum antippen.');
    await edit(photo.annotations.at(-1).id, true);
  }

  async function askReference(kind, points) {
    const rect = kind === 'ref-rect';
    const probe = { type: rect ? 'rect' : 'line', points: rect ? orderCorners(points) : points };
    const problem = referenceProblem(probe);
    tool = 'length';
    if (problem) { tool = kind; toast(problem); paint(); return; }
    const fields = rect
      ? [{ name: 'w', label: 'Breite in mm (oben)', numeric: true }, { name: 'h', label: 'Höhe in mm (Seite)', numeric: true }]
      : [{ name: 'w', label: 'Länge in mm', numeric: true }];
    const { action, values } = await sheet({
      title: 'Bekanntes Maß', fields,
      actions: [{ text: 'Übernehmen', value: 'ok', cls: 'primary' }, { text: 'Abbrechen', value: 'cancel' }],
      check: (v, a) => a === 'ok' && Object.values(v).some(x => parseNumber(x) == null) ? 'Bitte eine Zahl größer als 0 eingeben, ohne Tausenderpunkt.' : null });
    if (action === 'ok') commit(setReference(photo, rect
      ? { ...probe, widthMm: parseNumber(values.w), heightMm: parseNumber(values.h) }
      : { ...probe, lengthMm: parseNumber(values.w) }));
    else paint();
  }

  async function edit(id, isNew = false) {
    const a = photo.annotations.find(x => x.id === id);
    if (!a) return;
    const show = n => n == null ? '' : String(n).replace('.', ',');
    const fields = [];
    if (a.type === 'length') fields.push({ name: 'typed', label: 'Gemessen in mm', value: show(a.typed), numeric: true });
    if (a.type === 'angle') fields.push({ name: 'typed', label: 'Gemessen in Grad', value: show(a.typed), numeric: true });
    if (a.type === 'area') fields.push(
      { name: 'w', label: 'Breite in mm', value: show(a.sides?.widthMm), numeric: true },
      { name: 'h', label: 'Höhe in mm', value: show(a.sides?.heightMm), numeric: true },
      { name: 'typed', label: 'oder Fläche in m²', value: show(a.typed), numeric: true });
    fields.push({ name: 'text', label: a.type === 'note' ? 'Notiz' : 'Notiz (freiwillig)', value: a.text });

    const { action, values } = await sheet({
      title: TOOLS.find(t => t.id === a.type).name, fields,
      actions: [{ text: 'Übernehmen', value: 'ok', cls: 'primary' }, { text: 'Löschen', value: 'delete', cls: 'danger' }, { text: 'Abbrechen', value: 'cancel' }],
      check: (v, act) => act === 'ok' ? inputProblem(a.type, v) : null });
    if (action === 'delete' || (a.type === 'note' && !(action === 'ok' ? values.text : a.text).trim() && (isNew || action === 'ok'))) {
      selected = null;
      if (isNew) { history.undo(); photo = history.state; save(); paint(); }
      else commit(removeAnnotation(photo, id));
    } else if (action === 'ok') {
      const patch = { text: values.text.trim(), typed: parseNumber(values.typed ?? '') };
      if (a.type === 'area') patch.sides = values.w.trim() ? { widthMm: parseNumber(values.w), heightMm: parseNumber(values.h) } : null;
      (isNew ? amend : commit)(updateAnnotation(photo, id, patch));
    }
  }

  // Zeigen: ein Finger setzt oder zieht (mit Lupe), zwei Finger zoomen und verschieben.
  const toImage = e => {
    const r = canvas.getBoundingClientRect();
    const clamp = (v, max) => Math.max(0, Math.min(v, max));
    return { x: clamp((e.clientX - r.left) / r.width * photo.width, photo.width), y: clamp((e.clientY - r.top) / r.height * photo.height, photo.height) };
  };
  const imagePixels = css => css / canvas.getBoundingClientRect().width * photo.width;

  function showLoupe(point, e) {
    const g = loupe.getContext('2d'), span = imagePixels(44);
    g.fillStyle = '#000'; g.fillRect(0, 0, 260, 260);
    // Aus dem Foto zeichnen, damit keine Markierung das Ziel verdeckt.
    g.drawImage(image, point.x - span / 2, point.y - span / 2, span, span, 0, 0, 260, 260);
    g.strokeStyle = YELLOW; g.lineWidth = 2;
    g.beginPath();
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { g.moveTo(130 + dx * 6, 130 + dy * 6); g.lineTo(130 + dx * 36, 130 + dy * 36); }
    g.stroke();
    loupe.hidden = false;
    const r = stage.getBoundingClientRect();
    loupe.classList.toggle('right', e.clientX - r.left < r.width / 2 && e.clientY - r.top < r.height / 2);
  }

  const withPoint = (base, hit, p) => {
    const swap = points => points.map((q, i) => i === hit.pointIndex ? p : q);
    return hit.annotationId === 'ref'
      ? setReference(base, { ...base.reference, points: swap(base.reference.points) })
      : updateAnnotation(base, hit.annotationId, { points: swap(base.annotations.find(a => a.id === hit.annotationId).points) });
  };

  const fingers = new Map();
  let pinch = null, gesture = false;
  // Mitte und Abstand zweier Finger, bezogen auf die Mitte der Fläche.
  const between = () => {
    const [a, b] = [...fingers.values()], r = stage.getBoundingClientRect();
    return { mid: { x: (a.x + b.x) / 2 - r.left - r.width / 2, y: (a.y + b.y) / 2 - r.top - r.height / 2 },
      dist: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)) };
  };

  function abort() {
    if (drag?.placing) { draft.points.pop(); if (!draft.points.length) draft = null; }
    else if (drag?.base) photo = drag.base;
    drag = null; loupe.hidden = true; paint();
  }

  const need = kind => REF_POINTS[kind] ?? TOOLS.find(t => t.id === kind).points;

  stage.addEventListener('pointerdown', e => {
    if (e.isPrimary) { fingers.clear(); pinch = null; gesture = false; }
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    try { stage.setPointerCapture(e.pointerId); } catch {}
    if (fingers.size === 2 && !gesture) {
      abort();
      gesture = true;
      pinch = { ...view, ...between() };
    }
    if (gesture || !e.isPrimary) return;
    if (e.target !== canvas) {
      if (selected) { selected = null; paint(); }
      return;
    }
    const p = toImage(e), start = { x: e.clientX, y: e.clientY };
    if (!draft) {
      const hit = hitTest(photo, p, imagePixels(22));
      const r = canvas.getBoundingClientRect();
      const x = (e.clientX - r.left) * unit, y = (e.clientY - r.top) * unit;
      const box = boxes.findLast(b => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h);
      if (hit || box) { drag = { hit, label: box?.annotationId, base: photo, start, moved: false }; return; }
      // Antippen wählt eine Linie aus oder hebt die Auswahl auf; erst Ziehen setzt dann einen Punkt.
      const line = lineAt(photo, p, imagePixels(14));
      if (line || selected) { drag = { pending: true, select: line === selected ? null : line, start }; return; }
    }
    const kind = draft?.tool ?? tool;
    draft = { tool: kind, points: [...(draft?.points ?? []), p] };
    drag = { placing: true, start };
    paint(); showLoupe(p, e);
  });
  stage.addEventListener('pointermove', e => {
    if (!fingers.has(e.pointerId)) return;
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch) {
      if (fingers.size < 2) return;
      const now = between(), size = fitted();
      view = zoomView(pinch, now.mid, now.dist, size);
      place(size);
      return;
    }
    if (!drag || !e.isPrimary) return;
    const p = toImage(e);
    if (drag.pending) {
      if (Math.hypot(e.clientX - drag.start.x, e.clientY - drag.start.y) < 6) return;
      selected = null;
      draft = { tool, points: [p] };
      drag = { placing: true, start: drag.start };
    }
    if (drag.placing) draft.points[draft.points.length - 1] = p;
    else {
      if (!drag.hit) return;
      if (!drag.moved && Math.hypot(e.clientX - drag.start.x, e.clientY - drag.start.y) < 6) return;
      drag.moved = true;
      photo = withPoint(drag.base, drag.hit, p);
    }
    paint(); showLoupe(p, e);
  });
  stage.addEventListener('pointerup', e => {
    fingers.delete(e.pointerId);
    if (pinch) { if (fingers.size < 2) { pinch = null; layout(); } return; }
    if (!drag || !e.isPrimary || gesture) return;
    const d = drag;
    drag = null; loupe.hidden = true;
    if (d.pending) { selected = d.select; paint(); }
    else if (d.placing) {
      const last = draft.points.length - 1;
      draft.points[last] = snapPoint(photo, draft.points[last], imagePixels(14));
      if (draft.points.length >= need(draft.tool)) complete(); else paint();
    } else if (d.moved) {
      if (photo.reference) { const problem = referenceProblem(photo.reference); if (problem) toast(problem); }
      commit(photo);
    } else {
      const hitType = photo.annotations.find(a => a.id === d.hit?.annotationId)?.type;
      const action = tapAction({ label: d.label, hit: d.hit, hitType });
      if (action === 'edit-label') { selected = d.label; paint(); edit(d.label); }
      else if (action === 'edit-point') { selected = d.hit.annotationId; paint(); edit(d.hit.annotationId); }
      else if (action === 'start') {
        const point = snapPoint(photo, toImage(e), imagePixels(22));
        selected = null;
        draft = { tool, points: [point] };
        if (need(tool) <= 1) complete(); else paint();
      }
    }
  });
  stage.addEventListener('pointercancel', e => {
    fingers.delete(e.pointerId);
    if (pinch) { pinch = null; layout(); } else abort();
  });

  const observer = new ResizeObserver(() => stage.isConnected ? layout() : (observer.disconnect(), image.close()));
  observer.observe(stage);
}
