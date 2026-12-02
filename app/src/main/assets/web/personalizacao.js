(() => {
  const $ = (selector) => document.querySelector(selector);
  const token = (() => {
    try { return localStorage.getItem('ldz-token'); } catch { return null; }
  })();
  let values = {};

  async function api(path, options = {}) {
    const response = await fetch(path, {
      method: options.method || 'GET',
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(options.type ? { 'Content-Type': options.type } : {}),
      },
      body: options.body,
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || 'Não foi possível conectar à TV.');
    return data;
  }

  function notice(text, kind = '') {
    const element = $('#notice');
    element.textContent = text;
    element.className = `notice ${kind}`;
  }

  function paint() {
    document.querySelectorAll('[data-key]').forEach((button) => {
      button.setAttribute('aria-pressed', String(values[button.dataset.key] === button.dataset.value));
    });
    $('#blur').checked = Boolean(values.wallpaperBlurred);
    $('#saver').value = values.saverBackground || 'selected';
    $('#use-photos').checked = Boolean(values.photos);
  }

  async function refreshPhotos() {
    const data = await api('/api/tv/photos');
    const list = $('#photo-list');
    list.replaceChildren();
    $('#photo-count').textContent = `${data.photos.length} ${data.photos.length === 1 ? 'foto na TV' : 'fotos na TV'}`;
    $('#clear-photos').hidden = data.photos.length === 0;
    data.photos.forEach((photo, index) => {
      const row = document.createElement('article');
      row.className = `photo-item${photo.name === data.selectedPhoto ? ' active' : ''}`;
      const image = document.createElement('img');
      if (photo.thumbnail) image.src = photo.thumbnail;
      image.alt = `Prévia da foto ${index + 1}`;
      image.loading = 'lazy';
      const choose = document.createElement('button');
      choose.className = 'choose-photo';
      choose.type = 'button';
      choose.setAttribute('aria-label', `Exibir foto ${index + 1} na TV`);
      const label = document.createElement('span');
      label.className = 'photo-name';
      label.textContent = photo.name === data.selectedPhoto ? `Foto ${index + 1} · Na tela` : `Foto ${index + 1}`;
      choose.append(image, label);
      choose.addEventListener('click', async () => {
        if (photo.name === data.selectedPhoto) return;
        choose.disabled = true;
        try {
          await api('/api/tv/photos/select', { method: 'POST', type: 'application/json', body: JSON.stringify({ name: photo.name }) });
          values = await api('/api/tv/settings');
          paint();
          await refreshPhotos();
          notice('Esta foto está selecionada para a tela da TV.', 'ok');
        } catch (error) {
          choose.disabled = false;
          notice(error.message, 'error');
        }
      });
      const remove = document.createElement('button');
      remove.className = 'remove-photo';
      remove.type = 'button';
      remove.textContent = 'Remover';
      remove.setAttribute('aria-label', `Remover foto ${index + 1}`);
      remove.addEventListener('click', async () => {
        if (!window.confirm(`Remover a foto ${index + 1} da TV?`)) return;
        remove.disabled = true;
        try {
          await api('/api/tv/photos/delete', {
            method: 'POST', type: 'application/json', body: JSON.stringify({ name: photo.name }),
          });
          values = await api('/api/tv/settings');
          paint();
          await refreshPhotos();
          notice('Foto removida da TV.', 'ok');
        } catch (error) {
          remove.disabled = false;
          notice(error.message, 'error');
        }
      });
      row.append(choose, remove);
      list.append(row);
    });
  }

  async function load() {
    try {
      values = await api('/api/tv/settings');
      paint();
      await refreshPhotos();
      notice('Conectado à TV LDZ.', 'ok');
    } catch (error) {
      $('#photo-count').textContent = 'Não foi possível carregar as fotos';
      notice(error.message, 'error');
    }
  }

  async function save(key, value) {
    notice('Salvando…');
    try {
      values = await api('/api/tv/settings', {
        method: 'POST', type: 'application/json', body: JSON.stringify({ key, value: String(value) }),
      });
      paint();
      notice('Alteração aplicada na TV.', 'ok');
    } catch (error) {
      paint();
      notice(error.message, 'error');
    }
  }

  document.querySelectorAll('[data-key]').forEach((button) => {
    button.addEventListener('click', () => save(button.dataset.key, button.dataset.value));
  });
  $('#blur').addEventListener('change', (event) => save('wallpaperBlurred', event.target.checked));
  $('#saver').addEventListener('change', (event) => save('saverBackground', event.target.value));
  $('#use-photos').addEventListener('change', (event) => save('photos', event.target.checked));

  let cropQueue = [], cropIndex = 0, cropImage = null, cropScale = 1, cropX = 0, cropY = 0, cropInitialized = false, drag = null;
  const cropCanvas = $('#crop-canvas'), cropContext = cropCanvas.getContext('2d');
  function drawCrop() {
    if (!cropImage) return;
    const w = cropCanvas.width, h = cropCanvas.height;
    cropScale = Math.max(w / cropImage.naturalWidth, h / cropImage.naturalHeight) * (Number($('#crop-zoom').value) / 100);
    const dw = cropImage.naturalWidth * cropScale, dh = cropImage.naturalHeight * cropScale;
    if (!cropInitialized) { cropX = (w - dw) / 2; cropY = (h - dh) / 2; cropInitialized = true; }
    cropX = Math.min(0, Math.max(w - dw, cropX)); cropY = Math.min(0, Math.max(h - dh, cropY));
    cropContext.clearRect(0, 0, w, h); cropContext.drawImage(cropImage, cropX, cropY, dw, dh);
  }
  function closeCrop(clear = true) {
    $('#crop-dialog').hidden = true; cropImage = null;
    if (clear) { cropQueue = []; $('#photo').value = ''; }
  }
  function openCrop() {
    const file = cropQueue[cropIndex];
    if (!file) { closeCrop(false); return; }
    const url = URL.createObjectURL(file); cropImage = new Image(); cropX = cropY = 0; cropInitialized = false; $('#crop-zoom').value = '100';
    $('#crop-counter').textContent = `${file.name} · ${cropIndex + 1} de ${cropQueue.length}`;
    cropImage.onload = () => { cropCanvas.width = 960; cropCanvas.height = 540; drawCrop(); URL.revokeObjectURL(url); $('#crop-dialog').hidden = false; };
    cropImage.onerror = () => { URL.revokeObjectURL(url); notice(`Não foi possível abrir ${file.name}.`, 'error'); skipCrop(); };
    cropImage.src = url;
  }
  function skipCrop() { cropIndex++; if (cropIndex < cropQueue.length) openCrop(); else closeCrop(); }
  function croppedFile() {
    const scale = cropScale, srcX = -cropX / scale, srcY = -cropY / scale;
    const srcW = cropCanvas.width / scale, srcH = cropCanvas.height / scale;
    const output = document.createElement('canvas'); output.width = 2560; output.height = 1440;
    output.getContext('2d').drawImage(cropImage, srcX, srcY, srcW, srcH, 0, 0, output.width, output.height);
    return new Promise((resolve, reject) => output.toBlob(blob => blob ? resolve(new File([blob], `controle-${Date.now()}.jpg`, { type: 'image/jpeg' })) : reject(new Error('Não foi possível preparar o recorte.')), 'image/jpeg', 0.92));
  }
  cropCanvas.addEventListener('pointerdown', event => { drag = { x: event.clientX, y: event.clientY, cropX, cropY }; cropCanvas.setPointerCapture(event.pointerId); });
  cropCanvas.addEventListener('pointermove', event => { if (!drag) return; const bounds = cropCanvas.getBoundingClientRect(); cropX = drag.cropX + (event.clientX - drag.x) * cropCanvas.width / bounds.width; cropY = drag.cropY + (event.clientY - drag.y) * cropCanvas.height / bounds.height; drawCrop(); });
  ['pointerup','pointercancel','lostpointercapture'].forEach(name => cropCanvas.addEventListener(name, () => { drag = null; }));
  $('#crop-zoom').addEventListener('input', drawCrop);
  $('#crop-close').addEventListener('click', () => closeCrop()); $('#crop-cancel').addEventListener('click', () => closeCrop());
  $('#photo').addEventListener('change', event => { cropQueue = Array.from(event.target.files || []); cropIndex = 0; openCrop(); });
  $('#crop-use').addEventListener('click', async () => {
    const button = $('#crop-use'), file = cropQueue[cropIndex]; button.disabled = true;
    try {
      if (file.size > 40 * 1024 * 1024) throw new Error('A foto original excede 40 MB.');
      const image = await croppedFile();
      if (image.size > 12 * 1024 * 1024) throw new Error('O recorte ainda ficou grande demais. Tente diminuir o zoom ou escolher outra foto.');
      const before = (await api('/api/tv/photos')).photos.length;
      notice(`Enviando recorte ${cropIndex + 1} de ${cropQueue.length}…`);
      await api('/api/tv/photos', { method: 'POST', type: image.type, body: image });
      let imported = false;
      for (let attempt = 0; attempt < 30; attempt++) {
        await new Promise(resolve => setTimeout(resolve, 1000));
        const data = await api('/api/tv/photos');
        if (data.photos.length > before) { imported = true; break; }
      }
      if (!imported) throw new Error('A TV ainda está processando este recorte.');
      cropIndex++;
      if (cropIndex < cropQueue.length) openCrop();
      else {
        const count = cropQueue.length; closeCrop(); values = await api('/api/tv/settings'); paint(); await refreshPhotos();
        notice(`${count} foto${count === 1 ? '' : 's'} recortada${count === 1 ? '' : 's'} e enviada${count === 1 ? '' : 's'}.`, 'ok');
      }
    } catch (error) { notice(error.message, 'error'); }
    finally { button.disabled = false; }
  });

  $('#clear-photos').addEventListener('click', async () => {
    if (!window.confirm('Apagar todas as fotos enviadas para esta TV?')) return;
    const button = $('#clear-photos');
    button.disabled = true;
    try {
      await api('/api/tv/photos', { method: 'DELETE' });
      values = await api('/api/tv/settings');
      paint();
      await refreshPhotos();
      notice('Todas as fotos foram removidas da TV.', 'ok');
    } catch (error) {
      notice(error.message, 'error');
    } finally {
      button.disabled = false;
    }
  });

  setInterval(() => api('/api/status').catch(() => {}), 2200);
  load();
})();
