// IndexedDB: Aufträge und Bilder getrennt.
let opened;
function db() {
  opened ??= new Promise((resolve, reject) => {
    const req = indexedDB.open('massfoto', 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore('projects', { keyPath: 'id' });
      req.result.createObjectStore('images');
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => { opened = null; reject(req.error); };
  });
  return opened;
}

async function tx(stores, mode, work) {
  const t = (await db()).transaction(stores, mode);
  return new Promise((resolve, reject) => {
    const req = work(t);
    t.oncomplete = () => resolve(req?.result);
    t.onerror = t.onabort = () => reject(t.error);
  });
}

export const listProjects = () => tx('projects', 'readonly', t => t.objectStore('projects').getAll());
export const getProject = id => tx('projects', 'readonly', t => t.objectStore('projects').get(id));
export const saveProject = p => tx('projects', 'readwrite', t => t.objectStore('projects').put(p));
export const saveImage = (id, blob) => tx('images', 'readwrite', t => t.objectStore('images').put(blob, id));
export const getImage = id => tx('images', 'readonly', t => t.objectStore('images').get(id));
export const deleteImage = id => tx('images', 'readwrite', t => t.objectStore('images').delete(id));

export async function deleteProject(id) {
  const project = await getProject(id);
  return tx(['projects', 'images'], 'readwrite', t => {
    project?.photos.forEach(p => t.objectStore('images').delete(p.imageId));
    t.objectStore('projects').delete(id);
  });
}

export const requestPersistence = () => navigator.storage?.persist?.() ?? Promise.resolve(false);
