// Kleine Helfer für die Oberfläche. Texte immer als textContent.
export function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else if (k === 'class') node.className = v;
    else if (v !== false && v != null) node.setAttribute(k, v === true ? '' : v);
  }
  node.append(...children.filter(c => c != null && c !== false));
  return node;
}

export const button = (text, onclick, cls = '') => el('button', { type: 'button', class: cls, onclick }, text);

export function toast(message) {
  const t = el('div', { class: 'toast', role: 'status' }, message);
  document.body.append(t);
  setTimeout(() => t.remove(), 4000);
}

export function closeSheets() { document.querySelectorAll('dialog').forEach(d => d.remove()); }

// fields: [{name,label,value,numeric}], actions: [{text,value,cls}]. Liefert {action, values}.
// check(values, action) gibt eine Fehlermeldung zurück, dann bleibt das Fenster offen.
export function sheet({ title, hint, fields = [], actions, check }) {
  return new Promise(resolve => {
    const inputs = {}, error = el('p', { class: 'error', role: 'alert' });
    const values = () => Object.fromEntries(Object.entries(inputs).map(([k, i]) => [k, i.value]));
    const done = action => {
      const problem = check?.(values(), action);
      if (problem) { error.textContent = problem; return; }
      const result = { action, values: values() };
      dialog.remove();
      resolve(result);
    };
    const form = el('form', { method: 'dialog', onsubmit: e => { e.preventDefault(); done(actions[0].value); } },
      el('h2', {}, title),
      hint && el('p', { class: 'hint' }, hint),
      ...fields.map(f => el('label', {}, f.label, inputs[f.name] = el('input', {
        name: f.name, value: f.value ?? '', inputmode: f.numeric ? 'decimal' : null, autocomplete: 'off' }))),
      error,
      el('div', { class: 'actions' }, ...actions.map((a, i) =>
        el('button', { type: i ? 'button' : 'submit', class: a.cls ?? '', style: a.color && `--swatch:${a.color}`, onclick: i ? () => done(a.value) : null }, a.text))));
    const dialog = el('dialog', {}, form);
    dialog.addEventListener('cancel', e => { e.preventDefault(); dialog.remove(); resolve({ action: 'cancel', values: {} }); });
    document.body.append(dialog);
    dialog.showModal();
  });
}

export const confirmSheet = async (title, hint, yes) =>
  (await sheet({ title, hint, actions: [{ text: 'Abbrechen', value: 'no' }, { text: yes, value: 'yes', cls: 'danger' }] })).action === 'yes';

export async function shareOrSave(blob, name) {
  const file = new File([blob], name, { type: blob.type });
  const save = () => { const a = el('a', { href: URL.createObjectURL(file), download: name }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); };
  const canShare = navigator.canShare?.({ files: [file] });
  // Eigenes Fenster, weil Teilen einen frischen Fingertipp braucht.
  const { action } = await sheet({ title: name, actions: [
    ...(canShare ? [{ text: 'Teilen', value: 'share', cls: 'primary' }] : []),
    { text: 'Auf dem Gerät speichern', value: 'save', cls: canShare ? '' : 'primary' },
    { text: 'Schließen', value: 'close' }] });
  if (action === 'save') save();
  if (action === 'share') {
    try { await navigator.share({ files: [file], title: name }); }
    catch (e) { if (e.name !== 'AbortError') { save(); toast('Teilen ging nicht. Die Datei wurde gespeichert.'); } }
  }
}
