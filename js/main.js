import { createProject, addPhoto, removePhoto, createSaver, createRepo } from './model.js';
import * as store from './store.js';
import { importPhoto } from './camera.js';
import { openEditor } from './editor.js';
import { buildPdf } from './pdf.js';
import { renderReport, fileName } from './report.js';
import { serialize, parse } from './backup.js';
import { drawPhoto } from './render.js';
import { el, button, sheet, confirmSheet, toast, shareOrSave, closeSheets } from './ui.js';

const app = document.getElementById('app'), banner = document.getElementById('banner');
const saver = createSaver(async p => { await store.saveProject(p); showSaveState(); }, message => {
  banner.replaceChildren(el('span', {}, message), button('Erneut versuchen', async () => {
    await repo.retry();
    showSaveState();
  }));
  banner.hidden = false;
});
// Neuester Stand im Arbeitsspeicher, damit nichts verloren geht, wenn das Speichern scheitert.
const channel = 'BroadcastChannel' in window ? new BroadcastChannel('massfoto') : null;
const repo = createRepo(store.getProject, saver, id => channel?.postMessage(id));
function showSaveState() { setTimeout(async () => { await saver.idle(); banner.hidden = !saver.pending; }); }
addEventListener('beforeunload', e => { if (saver.pending) e.preventDefault(); });

const go = hash => { location.hash = hash; };
// „Zurück“ geht im Verlauf zurück, statt neue Einträge anzuhäufen.
let depth = history.state?.d ?? 0;
if (history.state == null) history.replaceState({ d: 0 }, '');
function goBack(parent) {
  if (depth > 0) history.back();
  else { history.replaceState({ d: 0 }, '', parent); render(); }
}

function filePicker(text, attrs, onFiles, cls) {
  const input = el('input', { type: 'file', hidden: true, ...attrs, onchange: async () => {
    const files = [...input.files];
    input.value = '';
    if (files.length) await onFiles(files);
  } });
  return el('span', { class: 'picker' }, button(text, () => input.click(), cls), input);
}

async function listScreen() {
  await saver.idle();
  const all = new Map((await store.listProjects()).map(p => [p.id, p]));
  repo.unsaved().forEach(p => all.set(p.id, p));
  const projects = [...all.values()].sort((a, b) => String(b.created).localeCompare(String(a.created)));
  return el('section', {},
    el('header', {}, el('h1', {}, 'MaßFoto')),
    projects.length ? el('ul', { class: 'rows' }, ...projects.map(p => el('li', {},
      el('a', { href: `#/a/${p.id}` }, el('strong', {}, p.name),
        el('span', {}, `${new Date(p.created).toLocaleDateString('de-DE')}, ${p.photos.length === 1 ? '1 Foto' : `${p.photos.length} Fotos`}`)))))
      : el('p', { class: 'empty' }, 'Noch kein Auftrag. Lege einen an und fotografiere die Stelle, die du messen willst.'),
    el('footer', {}, button('Neuer Auftrag', newProject, 'primary'),
      filePicker('Sicherung laden', { accept: '.json,application/json' }, restore)));
}

async function newProject() {
  const { action, values } = await sheet({ title: 'Neuer Auftrag',
    fields: [{ name: 'name', label: 'Kunde oder Bauvorhaben' }],
    actions: [{ text: 'Anlegen', value: 'ok', cls: 'primary' }, { text: 'Abbrechen', value: 'cancel' }] });
  if (action !== 'ok') return;
  const project = createProject(values.name, '', new Date().toISOString());
  store.requestPersistence();
  await repo.put(project);
  go(`#/a/${project.id}`);
}

async function restore([file]) {
  const written = [];
  try {
    const { project, images } = parse(await file.text());
    for (const [id, bytes] of images) {
      const blob = new Blob([bytes], { type: 'image/jpeg' });
      try { (await createImageBitmap(blob)).close(); }
      catch { throw new Error('Das ist keine MaßFoto-Sicherung.'); }
      await store.saveImage(id, blob); written.push(id);
    }
    await store.saveProject(project);
    toast(`„${project.name}“ wurde geladen.`);
    render();
  } catch (e) {
    for (const id of written) await store.deleteImage(id).catch(() => {});
    toast(e.message === 'Das ist keine MaßFoto-Sicherung.' ? e.message : 'Laden fehlgeschlagen. Ist der Speicher voll?');
  }
}

async function projectScreen(project) {
  const id = project.id;
  const stillHere = () => location.hash === `#/a/${id}`;
  const addFiles = async files => {
    toast(files.length > 1 ? `${files.length} Fotos werden hinzugefügt …` : 'Foto wird hinzugefügt …');
    for (const file of files) {
      try {
        const { blob, width, height } = await importPhoto(file);
        const imageId = crypto.randomUUID();
        await store.saveImage(imageId, blob);
        await repo.update(id, p => addPhoto(p, { imageId, width, height }));
      } catch (e) {
        toast(e.message === 'Dieses Foto kann nicht gelesen werden.' ? e.message : 'Das Foto konnte nicht gespeichert werden. Ist der Speicher voll?');
      }
    }
    if (stillHere()) render();
  };
  const tiles = await Promise.all(project.photos.map(async (photo, i) => {
    const canvas = el('canvas', {});
    try {
      const blob = await store.getImage(photo.imageId);
      const image = await createImageBitmap(blob), scale = 600 / photo.width;
      canvas.width = 600; canvas.height = Math.round(photo.height * scale);
      drawPhoto(canvas.getContext('2d'), image, photo, scale, { unit: 1.7 });
      image.close();
    } catch { canvas.replaceWith(); }
    return el('li', {},
      el('a', { href: `#/a/${project.id}/f/${photo.id}`, 'aria-label': `Foto ${i + 1} bearbeiten` }, canvas),
      button(`Foto ${i + 1} löschen`, async () => {
        if (!await confirmSheet('Foto löschen?', 'Das Foto und seine Maße sind dann weg.', 'Löschen')) return;
        if (await repo.update(id, p => removePhoto(p, photo.id))) await store.deleteImage(photo.imageId);
        if (stillHere()) render();
      }, 'quiet'));
  }));
  const note = el('textarea', { rows: 3, oninput: () => repo.update(id, p => ({ ...p, note: note.value })) });
  note.value = project.note;

  const exportPdf = async () => {
    await saver.idle();
    project = await repo.get(id);
    toast('PDF wird erstellt …');
    try {
      const pages = await renderReport(project, store.getImage);
      await shareOrSave(new Blob([buildPdf(pages)], { type: 'application/pdf' }), fileName(project.name));
    } catch { toast('Das PDF konnte nicht erstellt werden.'); }
  };
  const backup = async () => {
    project = await repo.get(id);
    try {
      const images = new Map();
      for (const p of project.photos) images.set(p.imageId, new Uint8Array(await (await store.getImage(p.imageId)).arrayBuffer()));
      await shareOrSave(new Blob([serialize(project, images)], { type: 'application/json' }), fileName(project.name, 'massfoto.json'));
    } catch { toast('Die Sicherung konnte nicht erstellt werden.'); }
  };
  const remove = async () => {
    project = await repo.get(id);
    if (!await confirmSheet(`„${project.name}“ löschen?`, 'Alle Fotos und Maße dieses Auftrags sind dann weg. Ohne Sicherung lässt sich das nicht rückgängig machen.', 'Löschen')) return;
    await saver.idle();
    await store.deleteProject(id);
    repo.drop(id); showSaveState();
    goBack('#/');
  };

  return el('section', {},
    el('header', {}, button('Zurück', () => goBack('#/')), el('h1', {}, project.name)),
    el('label', { class: 'note' }, 'Notiz zum Auftrag', note),
    project.photos.length ? el('ul', { class: 'photos' }, ...tiles)
      : el('p', { class: 'empty' }, 'Noch kein Foto. Möglichst gerade von vorn fotografieren.'),
    el('div', { class: 'more' }, button('Als PDF exportieren', exportPdf), button('Auftrag sichern', backup), button('Auftrag löschen', remove, 'quiet danger')),
    el('footer', {},
      filePicker('Foto aufnehmen', { accept: 'image/*', capture: 'environment' }, addFiles, 'primary'),
      filePicker('Aus Galerie', { accept: 'image/*', multiple: true }, addFiles)));
}

let turn = 0;
async function render() {
  const mine = ++turn;
  closeSheets();
  const [, , projectId, , photoId] = location.hash.split('/');
  const project = projectId && await repo.get(projectId);
  if (mine !== turn) return;
  if (project && photoId && project.photos.some(p => p.id === photoId)) {
    await openEditor(app, project, photoId,
      photo => repo.update(projectId, p => ({ ...p, photos: p.photos.map(f => f.id === photo.id ? photo : f) })),
      () => goBack(`#/a/${projectId}`));
    return;
  }
  const screen = project ? await projectScreen(project) : await listScreen();
  if (mine === turn) app.replaceChildren(screen);
}
addEventListener('hashchange', () => {
  if (history.state?.d == null) history.replaceState({ d: ++depth }, '');
  else depth = history.state.d;
});
// Änderungen aus einem zweiten Fenster anzeigen, ohne eine offene Eingabe zu stören.
channel?.addEventListener('message', () => { if (!document.querySelector('dialog')) render(); });
addEventListener('hashchange', () => render().catch(() => { toast('Das konnte nicht geöffnet werden.'); go('#/'); }));
render().catch(() => { app.textContent = 'Die App kann den Speicher nicht öffnen. Bitte nicht im privaten Modus verwenden.'; });

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
