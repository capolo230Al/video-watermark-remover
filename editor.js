(() => {
  'use strict';

  const {
    D, S, SIZE_WARN, setState, showError, showWarning, clearNotice,
    fmtTime, fmtSize, videoDims, processReady,
  } = window.WM;

  async function handleFile(f) {
    if (!f) return;
    clearNotice();
    const looksVideo = (f.type && f.type.startsWith('video/')) ||
      /\.(mp4|webm|mov|m4v|mkv|avi|ogv|3gp|ts)$/i.test(f.name);
    if (!looksVideo) {
      showError('Это не похоже на видеофайл. Подойдут MP4, WebM, MOV и похожие форматы.');
      return;
    }
    cleanupSource();
    S.file = f;
    S.regions = [];
    renderRegions();
    S.srcURL = URL.createObjectURL(f);
    D.srcVideo.src = S.srcURL;
    try {
      await new Promise((resolve, reject) => {
        D.srcVideo.onloadedmetadata = resolve;
        D.srcVideo.onerror = () => reject(new Error('meta'));
      });
    } catch (_) {
      cleanupSource();
      S.file = null;
      setState('empty');
      showError('Браузер не смог открыть это видео. Возможно, кодек не поддерживается (например, HEVC). Попробуйте MP4 с H.264 или WebM.');
      return;
    } finally {
      D.srcVideo.onloadedmetadata = null;
      D.srcVideo.onerror = null;
    }
    D.seek.max = String(D.srcVideo.duration || 0);
    D.seek.value = '0';
    D.timeLabel.textContent = fmtTime(0) + ' / ' + fmtTime(D.srcVideo.duration);
    D.fileMeta.replaceChildren(...[
      f.name,
      fmtSize(f.size),
      D.srcVideo.videoWidth + '×' + D.srcVideo.videoHeight,
      fmtTime(D.srcVideo.duration),
    ].map((text) => {
      const span = document.createElement('span');
      span.textContent = text;
      return span;
    }));
    setState('edit');
    if (f.size > SIZE_WARN) {
      showWarning('Файл больше 300 МБ: браузеру может не хватить памяти. Если обработка упадёт, попробуйте ролик поменьше.');
    }
  }

  function cleanupSource() {
    D.srcVideo.pause();
    if (S.srcURL) { URL.revokeObjectURL(S.srcURL); S.srcURL = null; }
    D.srcVideo.removeAttribute('src');
    D.srcVideo.load();
  }

  function resetAll() {
    clearNotice();
    cleanupSource();
    if (S.outURL) { URL.revokeObjectURL(S.outURL); S.outURL = null; }
    D.outVideo.removeAttribute('src');
    D.outVideo.load();
    D.downloadBtn.removeAttribute('href');
    S.file = null;
    S.regions = [];
    renderRegions();
    D.fileInput.value = '';
    setState('empty');
  }

  function normalizeRect(x, y, w, h) {
    const { W, H } = videoDims();
    if (W < 8 || H < 8) return null;
    x = Math.max(1, Math.min(Math.round(x), W - 3));
    y = Math.max(1, Math.min(Math.round(y), H - 3));
    w = Math.max(2, Math.min(Math.round(w), W - 1 - x));
    h = Math.max(2, Math.min(Math.round(h), H - 1 - y));
    return { x, y, w, h };
  }

  function renderRegions() {
    D.overlay.querySelectorAll('.region').forEach((el) => el.remove());
    const { W, H } = videoDims();
    S.regions.forEach((r, i) => {
      const el = document.createElement('div');
      el.className = 'region';
      el.style.left = (r.x / W * 100) + '%';
      el.style.top = (r.y / H * 100) + '%';
      el.style.width = (r.w / W * 100) + '%';
      el.style.height = (r.h / H * 100) + '%';
      const num = document.createElement('span');
      num.className = 'num';
      num.textContent = String(i + 1);
      if (S.mode === 'clone' && i === 1) el.classList.add('source');
      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'del';
      del.setAttribute('aria-label', 'Удалить область ' + (i + 1));
      del.innerHTML = '<i class="ph ph-x" aria-hidden="true"></i>';
      del.addEventListener('click', (e) => {
        e.stopPropagation();
        S.regions.splice(i, 1);
        renderRegions();
      });
      el.append(num, del);
      D.overlay.appendChild(el);
    });

    D.regionList.innerHTML = '';
    S.regions.forEach((r, i) => {
      const li = document.createElement('li');
      const name = document.createElement('span');
      name.textContent = S.mode === 'clone'
        ? (i === 0 ? 'Знак' : i === 1 ? 'Источник' : 'Область ' + (i + 1))
        : 'Область ' + (i + 1);
      const dims = document.createElement('span');
      dims.className = 'dims mono';
      dims.textContent = r.w + '×' + r.h;
      const del = document.createElement('button');
      del.type = 'button';
      del.setAttribute('aria-label', 'Удалить область ' + (i + 1));
      del.innerHTML = '<i class="ph ph-trash" aria-hidden="true"></i>';
      del.addEventListener('click', () => {
        S.regions.splice(i, 1);
        renderRegions();
      });
      li.append(name, dims, del);
      D.regionList.appendChild(li);
    });
    D.noRegions.hidden = S.regions.length > 0;
    D.clearBtn.disabled = S.regions.length === 0;
    D.processBtn.disabled = S.state !== 'edit' || !processReady();
  }

  function pointerToVideo(e) {
    const rect = D.overlay.getBoundingClientRect();
    const { W, H } = videoDims();
    return {
      x: Math.max(0, Math.min(W, (e.clientX - rect.left) * W / rect.width)),
      y: Math.max(0, Math.min(H, (e.clientY - rect.top) * H / rect.height)),
    };
  }

  D.overlay.addEventListener('pointerdown', (e) => {
    if (S.state !== 'edit' || e.button > 0) return;
    if (e.target.closest('.region')) return;
    e.preventDefault();
    D.overlay.setPointerCapture(e.pointerId);
    const p = pointerToVideo(e);
    S.drawing = true;
    S.draft = { x0: p.x, y0: p.y, x1: p.x, y1: p.y };
    S.draftEl = document.createElement('div');
    S.draftEl.className = 'draft';
    D.overlay.appendChild(S.draftEl);
  });

  D.overlay.addEventListener('pointermove', (e) => {
    if (!S.drawing || !S.draft) return;
    const p = pointerToVideo(e);
    S.draft.x1 = p.x;
    S.draft.y1 = p.y;
    const { W, H } = videoDims();
    const x = Math.min(S.draft.x0, S.draft.x1), y = Math.min(S.draft.y0, S.draft.y1);
    const w = Math.abs(S.draft.x1 - S.draft.x0), h = Math.abs(S.draft.y1 - S.draft.y0);
    S.draftEl.style.left = (x / W * 100) + '%';
    S.draftEl.style.top = (y / H * 100) + '%';
    S.draftEl.style.width = (w / W * 100) + '%';
    S.draftEl.style.height = (h / H * 100) + '%';
  });

  D.overlay.addEventListener('pointerup', () => {
    if (!S.drawing) return;
    S.drawing = false;
    if (S.draftEl) { S.draftEl.remove(); S.draftEl = null; }
    if (!S.draft) return;
    const x = Math.min(S.draft.x0, S.draft.x1), y = Math.min(S.draft.y0, S.draft.y1);
    const w = Math.abs(S.draft.x1 - S.draft.x0), h = Math.abs(S.draft.y1 - S.draft.y0);
    S.draft = null;
    if (w < 6 && h < 6) {
      togglePlay();
      return;
    }
    const r = normalizeRect(x, y, Math.max(w, 2), Math.max(h, 2));
    if (r && !(S.mode === 'clone' && S.regions.length >= 2)) {
      S.regions.push(r);
      renderRegions();
    }
  });

  D.overlay.addEventListener('pointercancel', () => {
    S.drawing = false;
    S.draft = null;
    if (S.draftEl) { S.draftEl.remove(); S.draftEl = null; }
  });

  D.clearBtn.addEventListener('click', () => {
    S.regions = [];
    renderRegions();
  });

  D.manualForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const r = normalizeRect(
      parseInt(document.getElementById('mX').value, 10) || 0,
      parseInt(document.getElementById('mY').value, 10) || 0,
      parseInt(document.getElementById('mW').value, 10) || 0,
      parseInt(document.getElementById('mH').value, 10) || 0
    );
    if (!r) { showError('Не удалось добавить область: проверьте координаты.'); return; }
    if (S.mode === 'clone' && S.regions.length >= 2) {
      showError('В клон-режиме две рамки: знак и источник. Нажмите «Очистить», чтобы задать заново.');
      return;
    }
    clearNotice();
    S.regions.push(r);
    renderRegions();
  });

  function togglePlay() {
    if (S.state === 'busy') return;
    if (D.srcVideo.paused) D.srcVideo.play().catch(() => {});
    else D.srcVideo.pause();
  }
  D.playBtn.addEventListener('click', togglePlay);
  D.srcVideo.addEventListener('play', () => {
    D.playBtn.innerHTML = '<i class="ph ph-pause" aria-hidden="true"></i>';
    D.playBtn.setAttribute('aria-label', 'Пауза');
  });
  D.srcVideo.addEventListener('pause', () => {
    D.playBtn.innerHTML = '<i class="ph ph-play" aria-hidden="true"></i>';
    D.playBtn.setAttribute('aria-label', 'Воспроизвести');
  });
  D.srcVideo.addEventListener('timeupdate', () => {
    if (!D.seek.matches(':active')) D.seek.value = String(D.srcVideo.currentTime);
    D.timeLabel.textContent = fmtTime(D.srcVideo.currentTime) + ' / ' + fmtTime(D.srcVideo.duration);
  });
  D.seek.addEventListener('input', () => {
    D.srcVideo.currentTime = parseFloat(D.seek.value) || 0;
  });

  D.modeSel.addEventListener('change', () => {
    S.mode = D.modeSel.value;
    const clone = S.mode === 'clone';
    D.grainWrap.hidden = clone;
    D.modeHint.textContent = clone
      ? 'Сначала выделите знак (рамка 1), затем чистую похожую область (рамка 2). Текстура источника копируется на знак каждый кадр, без «мыла» и без мерцания.'
      : 'Заполнение знака фоном + возврат зерна против «мыла».';
    D.drawHint.textContent = clone
      ? 'Рамка 1 — знак, рамка 2 — чистый источник похожей текстуры (лучше того же размера). Клик по видео ставит паузу.'
      : 'Выделяйте рамку вплотную к знаку: чем меньше область, тем чище результат. Несколько областей можно объединить. Клик по видео ставит паузу.';
    renderRegions();
  });

  D.pickBtn.addEventListener('click', () => D.fileInput.click());
  D.fileInput.addEventListener('change', () => handleFile(D.fileInput.files[0]));
  D.resetBtn.addEventListener('click', resetAll);

  ['dragover', 'dragenter'].forEach((ev) =>
    D.dropzone.addEventListener(ev, (e) => {
      e.preventDefault();
      D.dropzone.classList.add('dragover');
    })
  );
  ['dragleave', 'drop'].forEach((ev) =>
    D.dropzone.addEventListener(ev, (e) => {
      e.preventDefault();
      D.dropzone.classList.remove('dragover');
    })
  );
  D.dropzone.addEventListener('drop', (e) => {
    const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
    handleFile(f);
  });

  window.addEventListener('beforeunload', (e) => {
    if (S.state === 'busy') {
      e.preventDefault();
      e.returnValue = '';
    }
  });

  setState('empty');
})();
