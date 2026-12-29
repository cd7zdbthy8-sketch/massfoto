// Aufträge und Einträge. Alle Funktionen geben neue Objekte zurück.
const id = () => crypto.randomUUID();

export const createProject = (name, note, now) =>
  ({ id: id(), name: name.trim() || 'Auftrag ohne Namen', note, created: now, photos: [] });
export const addPhoto = (project, { imageId, width, height }) =>
  ({ ...project, photos: [...project.photos, { id: id(), imageId, width, height, annotations: [], reference: null }] });
export const removePhoto = (project, photoId) =>
  ({ ...project, photos: project.photos.filter(p => p.id !== photoId) });
export const addAnnotation = (photo, data) =>
  ({ ...photo, annotations: [...photo.annotations, { points: [], typed: null, text: '', ...data, id: id() }] });
export const updateAnnotation = (photo, annotationId, patch) =>
  ({ ...photo, annotations: photo.annotations.map(a => a.id === annotationId ? { ...a, ...patch } : a) });
export const removeAnnotation = (photo, annotationId) =>
  ({ ...photo, annotations: photo.annotations.filter(a => a.id !== annotationId) });
export const setReference = (photo, reference) => ({ ...photo, reference });

export function createHistory(state) {
  const past = [];
  return {
    state,
    push(next) {
      past.push(this.state);
      if (past.length > 50) past.shift();
      this.state = next;
    },
    amend(next) { this.state = next; },
    undo() { if (past.length) this.state = past.pop(); },
    get canUndo() { return past.length > 0; },
  };
}

// Speichert nacheinander und merkt sich je Auftrag den neuesten nicht gespeicherten Stand.
export function createSaver(saveFn, onError) {
  const failed = new Map();
  let queue = Promise.resolve();
  const save = project => {
    queue = queue.then(async () => {
      try { await saveFn(project); failed.delete(project.id); return true; }
      catch { failed.set(project.id, project); onError('Speichern fehlgeschlagen. Ist der Speicher voll?'); return false; }
    });
    return queue;
  };
  return {
    save,
    retry: () => Promise.all([...failed.values()].map(save)),
    forget: projectId => failed.delete(projectId),
    idle: () => queue,
    get pending() { return failed.size; },
  };
}

// Einziger Schreibweg: immer den neuesten Stand lesen, ändern, speichern.
// Im Arbeitsspeicher bleibt nur, was noch nicht gespeichert ist.
export function createRepo(load, saver, onSaved = () => {}) {
  const unsaved = new Map();
  let queue = Promise.resolve();
  const inOrder = work => {
    const result = queue.then(work);
    queue = result.catch(() => {});
    return result;
  };
  const get = async id => unsaved.get(id) ?? load(id);
  const write = async project => {
    unsaved.set(project.id, project);
    const ok = await saver.save(project);
    if (ok) { unsaved.delete(project.id); onSaved(project.id); }
    return ok;
  };
  return {
    get,
    put: project => inOrder(() => write(project)),
    update: (id, change) => inOrder(async () => {
      const project = await get(id);
      return project ? write(change(project)) : false;
    }),
    retry: () => inOrder(async () => { for (const p of [...unsaved.values()]) await write(p); }),
    drop: id => { unsaved.delete(id); saver.forget(id); },
    unsaved: () => [...unsaved.values()],
  };
}
