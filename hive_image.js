// ZynoX Hive: paste, drop or pick an image and Hive solves what is in it.
// Shared by zynox_dashboard.html (zynox_server.py) and index.html (server.js).
// Saved images stay in this browser (IndexedDB) and are never uploaded anywhere else.
(() => {
  const MAX_SIDE = 2000;           // px, enough for small text in screenshots
  const MAX_BASE64 = 5_000_000;    // keep in step with the servers

  let opts = {};
  let blob = null;                 // current image, always JPEG
  let savedId = null;              // set when the current image is from the collection
  let run = 0;                     // bumped to drop answers for an image that was replaced
  let previewUrl = '';
  let thumbUrls = [];

  const css = `
  #hive-image{margin:auto;width:min(94vw,640px);max-height:92vh;overflow-y:auto;padding:20px;border:1px solid #7b5ea7;border-radius:10px;background:#0a0a12;color:#e8e8f0;font:14px/1.5 Inter,system-ui,sans-serif;cursor:auto}
  #hive-image::backdrop{background:rgba(0,0,0,.75)}
  #hive-image [hidden]{display:none!important}
  #hive-image header{all:unset;display:flex;align-items:center;justify-content:space-between;margin-bottom:14px}
  #hive-image h2{font:700 15px 'Share Tech Mono',monospace;letter-spacing:2px;color:#b79be0}
  #hive-image button{font:13px 'Share Tech Mono',monospace;padding:10px 14px;border:1px solid #3a3a5a;border-radius:6px;background:transparent;color:#c8c8e8;cursor:pointer}
  #hive-image button:hover,#hive-image button:focus-visible{border-color:#b79be0;color:#fff}
  #hive-image button:disabled{opacity:.45;cursor:not-allowed}
  #hive-image .hi-drop{display:block;width:100%;min-height:130px;border:2px dashed #3a3a5a;font:inherit;padding:14px}
  #hive-image .hi-drop.over{border-color:#4fc3f7;background:rgba(79,195,247,.08)}
  #hive-image .hi-drop img{display:block;max-width:100%;max-height:300px;margin:auto;border-radius:4px}
  #hive-image textarea{display:block;width:100%;margin:12px 0;padding:10px;min-height:60px;resize:vertical;border:1px solid #3a3a5a;border-radius:6px;background:#0f0f1a;color:inherit;font:inherit}
  #hive-image .hi-row{display:flex;gap:8px;flex-wrap:wrap}
  #hive-image .hi-solve{flex:1;border-color:#7b5ea7;background:rgba(123,94,167,.25);color:#fff}
  #hive-image .hi-msg{margin-top:12px;color:#ffab40}
  #hive-image .hi-answer{margin-top:12px;padding:12px;border:1px solid #1e1e3a;border-radius:6px;background:#0f0f1a;white-space:pre-wrap;overflow-wrap:anywhere}
  #hive-image h3{margin:18px 0 8px;font:12px 'Share Tech Mono',monospace;letter-spacing:2px;color:#9a9ab8}
  #hive-image .hi-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(84px,1fr));gap:8px}
  #hive-image .hi-grid button{padding:0;aspect-ratio:1;overflow:hidden}
  #hive-image .hi-grid img{width:100%;height:100%;object-fit:cover;display:block}`;

  const html = `
  <header><h2>LØS ET BILDE</h2><button type="button" data-x="close" aria-label="Lukk">✕</button></header>
  <button type="button" class="hi-drop" data-x="drop"><span data-x="hint">Lim inn med Ctrl+V, dra et bilde hit, eller trykk for å velge</span><img data-x="preview" alt="Bildet du har valgt" hidden></button>
  <input type="file" accept="image/*" data-x="file" hidden>
  <textarea data-x="question" maxlength="4000" aria-label="Spørsmål" placeholder="Spørsmål (valgfritt). Uten spørsmål løser Hive det som er i bildet."></textarea>
  <div class="hi-row"><button type="button" class="hi-solve" data-x="solve" disabled>LØS</button><button type="button" data-x="save" hidden>LAGRE I SAMLINGEN</button><button type="button" data-x="remove" hidden>SLETT FRA SAMLINGEN</button></div>
  <div class="hi-msg" data-x="msg" role="status"></div>
  <div class="hi-answer" data-x="answer" hidden></div>
  <section data-x="collection" hidden><h3>MIN SAMLING</h3><div class="hi-grid" data-x="grid"></div></section>`;

  const style = document.createElement('style');
  style.textContent = css;
  document.head.append(style);
  const dialog = document.createElement('dialog');
  dialog.id = 'hive-image';
  dialog.innerHTML = html;
  document.body.append(dialog);
  const el = Object.fromEntries([...dialog.querySelectorAll('[data-x]')].map(n => [n.dataset.x, n]));

  const token = () => sessionStorage.getItem('zynox_token') || '';
  const usable = () => dialog.open || (token() && (!opts.active || opts.active()));
  const say = text => { el.msg.textContent = text; };

  // ── Collection ──
  function store(mode, work) {
    return new Promise((resolve, reject) => {
      const open = indexedDB.open('zynox_hive_images', 1);
      open.onupgradeneeded = () => open.result.createObjectStore('images', { keyPath: 'id', autoIncrement: true });
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const db = open.result;
        const tx = db.transaction('images', mode);
        const req = work(tx.objectStore('images'));
        tx.oncomplete = () => { db.close(); resolve(req.result); };
        tx.onabort = () => { db.close(); reject(tx.error); };
      };
    });
  }

  async function showCollection() {
    let items = [];
    try { items = await store('readonly', s => s.getAll()); } catch { /* private window: no collection */ }
    thumbUrls.forEach(URL.revokeObjectURL);
    thumbUrls = [];
    el.collection.hidden = !items.length;
    el.grid.replaceChildren(...items.reverse().map(item => {
      const button = document.createElement('button');
      button.type = 'button';
      button.title = item.question || new Date(item.time).toLocaleString('nb-NO');
      const img = document.createElement('img');
      img.src = URL.createObjectURL(item.blob);
      img.alt = 'Åpne ' + button.title;
      thumbUrls.push(img.src);
      button.append(img);
      button.onclick = () => {
        show(item.blob, item.id);
        el.question.value = item.question;
        showAnswer(item.answer);
        dialog.scrollTop = 0;
      };
      return button;
    }));
  }

  async function save() {
    try {
      savedId = await store('readwrite', s => s.add({ blob, question: el.question.value.trim(), answer: el.answer.textContent, time: Date.now() }));
      buttons();
      say('Lagret i samlingen på denne maskinen.');
      showCollection();
    } catch { say('Kunne ikke lagre bildet i denne nettleseren.'); }
  }

  async function remove() {
    try {
      await store('readwrite', s => s.delete(savedId));
      savedId = null;
      buttons();
      say('Slettet fra samlingen.');
      showCollection();
    } catch { say('Kunne ikke slette bildet.'); }
  }

  // ── Current image ──
  function buttons() {
    el.solve.disabled = !blob;
    el.solve.textContent = 'LØS';
    el.save.hidden = !blob || savedId !== null;
    el.remove.hidden = savedId === null;
  }

  function showAnswer(text) {
    el.answer.textContent = text;
    el.answer.hidden = !text;
  }

  function show(newBlob, id = null) {
    run++;
    blob = newBlob;
    savedId = id;
    URL.revokeObjectURL(previewUrl);
    previewUrl = URL.createObjectURL(blob);
    el.preview.src = previewUrl;
    el.preview.hidden = false;
    el.hint.hidden = true;
    showAnswer('');
    say('');
    buttons();
  }

  // Redraws as JPEG: shrinks big photos, covers formats the API does not take, and drops GPS data
  async function toJpeg(file) {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    for (const quality of [0.92, 0.8, 0.6]) {
      const out = await new Promise(done => canvas.toBlob(done, 'image/jpeg', quality));
      if (out && Math.ceil(out.size / 3) * 4 <= MAX_BASE64) return out;
    }
    throw new Error('too large');
  }

  async function take(file) {
    open();
    const mine = ++run;
    buttons();
    say('Leser bildet...');
    try {
      const jpeg = await toJpeg(file);
      if (mine !== run) return;
      show(jpeg);
      el.question.focus();
    } catch {
      if (mine === run) say('Klarte ikke å lese bildet. Prøv PNG, JPG eller WebP.');
    }
  }

  const base64 = b => new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result.split(',')[1]);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(b);
  });

  async function solve() {
    const mine = ++run;
    el.solve.disabled = true;
    el.solve.textContent = 'HIVE LØSER...';
    showAnswer('');
    say('');
    try {
      const r = await fetch((opts.api || '') + '/api/solve_image', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-session-token': token() },
        body: JSON.stringify({ image: await base64(blob), media_type: 'image/jpeg', question: el.question.value.trim() })
      });
      const d = await r.json();
      if (mine !== run) return;
      if (r.status === 401) {
        dialog.close();
        say('Logg inn på nytt og trykk LØS igjen. Bildet er fortsatt her.');
        opts.onLogin?.();
      } else if (!r.ok) {
        say('Hive klarte det ikke: ' + (d.error?.message || d.error || r.status));
      } else {
        showAnswer(d.result);
        savedId = null;            // a new answer can be saved as its own entry
      }
    } catch {
      if (mine === run) say('Får ikke kontakt med Hive-serveren. Kjører den?');
    }
    if (mine === run) buttons();
  }

  function open() {
    if (dialog.open) return;
    dialog.showModal();
    showCollection();
  }

  // ── Events ──
  el.close.onclick = () => dialog.close();
  el.drop.onclick = () => el.file.click();
  el.file.onchange = () => { if (el.file.files[0]) take(el.file.files[0]); el.file.value = ''; };
  el.solve.onclick = solve;
  el.save.onclick = save;
  el.remove.onclick = remove;
  dialog.addEventListener('keydown', e => {
    e.stopPropagation();           // the page has its own J and Esc shortcuts
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !el.solve.disabled) solve();
  });

  document.addEventListener('paste', e => {
    const file = [...(e.clipboardData?.files || [])].find(f => f.type.startsWith('image/'));
    if (!file || !usable()) return;
    e.preventDefault();
    take(file);
  });
  const hasFiles = e => e.dataTransfer?.types.includes('Files') && usable();
  document.addEventListener('dragover', e => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    el.drop.classList.add('over');
  });
  document.addEventListener('dragleave', () => el.drop.classList.remove('over'));
  document.addEventListener('drop', e => {
    el.drop.classList.remove('over');
    if (!hasFiles(e)) return;
    e.preventDefault();
    if (e.dataTransfer.files[0]) take(e.dataTransfer.files[0]);
  });

  // opts: api (server address), active() (may a paste open the window now?), onLogin() (session expired)
  window.HiveImage = { open, init(o) { opts = o; } };
})();
