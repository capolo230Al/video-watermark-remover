(() => {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const D = {
    dropzone: $('dropzone'), fileInput: $('fileInput'), pickBtn: $('pickBtn'),
    editor: $('editor'), result: $('result'), panel: $('panel'),
    srcVideo: $('srcVideo'), outVideo: $('outVideo'),
    overlay: $('overlay'), videoWrap: $('videoWrap'),
    playBtn: $('playBtn'), timeLabel: $('timeLabel'), seek: $('seek'),
    fileMeta: $('fileMeta'),
    regionList: $('regionList'), noRegions: $('noRegions'), clearBtn: $('clearBtn'),
    manualForm: $('manualForm'), qualitySel: $('quality'), grainSel: $('grain'),
    modeSel: $('mode'), grainWrap: $('grainWrap'), modeHint: $('modeHint'), drawHint: $('drawHint'),
    processBtn: $('processBtn'), downloadBtn: $('downloadBtn'), resetBtn: $('resetBtn'),
    progressWrap: $('progressWrap'), barFill: $('barFill'), progressLabel: $('progressLabel'),
    cancelBtn: $('cancelBtn'),
    errorBox: $('errorBox'), logDetails: $('logDetails'), logPre: $('log'),
    regionsBlock: $('regionsBlock'), settingsBlock: $('settingsBlock'),
  };

  const CDNS = [
    {
      ff: 'https://unpkg.com/@ffmpeg/ffmpeg@0.12.10/dist/umd',
      util: 'https://unpkg.com/@ffmpeg/util@0.12.1/dist/umd',
      core: 'https://unpkg.com/@ffmpeg/core@0.12.6/dist/esm',
    },
    {
      ff: 'https://cdn.jsdelivr.net/npm/@ffmpeg/ffmpeg@0.12.10/dist/umd',
      util: 'https://cdn.jsdelivr.net/npm/@ffmpeg/util@0.12.1/dist/umd',
      core: 'https://cdn.jsdelivr.net/npm/@ffmpeg/core@0.12.6/dist/esm',
    },
  ];
  const QUALITY = {
    fast: { preset: 'ultrafast', crf: 26 },
    balanced: { preset: 'veryfast', crf: 23 },
    best: { preset: 'medium', crf: 20 },
  };
  const SIZE_WARN = 300 * 1024 * 1024;

  const S = {
    state: 'empty', mode: 'delogo', file: null, srcURL: null, outURL: null,
    regions: [], draft: null, draftEl: null, drawing: false,
    engine: null, engineReady: false, engineLoading: null,
    phase: null, cancelled: false, cancelReject: null,
    logs: [], logRenderTimer: null,
  };

  function setState(next) {
    S.state = next;
    D.dropzone.hidden = next !== 'empty';
    D.editor.hidden = !(next === 'edit' || next === 'busy');
    D.result.hidden = next !== 'done';
    D.panel.hidden = next === 'empty';
    D.regionsBlock.hidden = next === 'done';
    D.settingsBlock.hidden = next === 'done';
    D.processBtn.hidden = next !== 'edit';
    D.processBtn.disabled = next !== 'edit' || !processReady();
    D.progressWrap.hidden = next !== 'busy';
    D.downloadBtn.hidden = next !== 'done';
    D.resetBtn.hidden = next === 'empty' || next === 'busy';
    D.overlay.classList.toggle('disabled', next !== 'edit');
    D.playBtn.disabled = next === 'busy';
    D.seek.disabled = next === 'busy';
    if (next !== 'busy') setIndeterminate(false);
  }

  function showError(msg) {
    D.errorBox.textContent = msg;
    D.errorBox.classList.remove('warn');
    D.errorBox.hidden = false;
  }
  function showWarning(msg) {
    D.errorBox.textContent = msg;
    D.errorBox.classList.add('warn');
    D.errorBox.hidden = false;
  }
  function clearNotice() { D.errorBox.hidden = true; }

  function setIndeterminate(on) {
    D.barFill.parentElement.classList.toggle('indeterminate', on);
    if (on) D.barFill.style.width = '';
  }
  function setProgress(pct, label) {
    setIndeterminate(false);
    D.barFill.style.width = Math.round(Math.max(0, Math.min(1, pct)) * 100) + '%';
    D.progressLabel.textContent = label;
  }

  function onLog({ message }) {
    S.logs.push(message);
    if (S.logs.length > 250) S.logs.splice(0, S.logs.length - 250);
    if (D.logDetails.open && !S.logRenderTimer) {
      S.logRenderTimer = setTimeout(() => {
        S.logRenderTimer = null;
        D.logPre.textContent = S.logs.join('\n');
        D.logPre.scrollTop = D.logPre.scrollHeight;
      }, 300);
    }
  }
  D.logDetails.addEventListener('toggle', () => {
    if (D.logDetails.open) {
      D.logPre.textContent = S.logs.join('\n');
      D.logPre.scrollTop = D.logPre.scrollHeight;
    }
  });

  function onProgress({ progress }) {
    if (S.state === 'busy' && S.phase === 'encode') {
      const pct = Math.max(0, Math.min(1, progress || 0));
      setProgress(pct, pct >= 0.995 ? 'Почти готово…' : 'Обработка: ' + Math.round(pct * 100) + '%');
    }
  }

  function fmtTime(s) {
    if (!isFinite(s)) return '0:00';
    const m = Math.floor(s / 60), sec = Math.floor(s % 60);
    return m + ':' + String(sec).padStart(2, '0');
  }
  function fmtSize(bytes) {
    if (bytes >= 1048576) return (bytes / 1048576).toFixed(1) + ' МБ';
    return Math.max(1, Math.round(bytes / 1024)) + ' КБ';
  }

  function videoDims() {
    return { W: D.srcVideo.videoWidth, H: D.srcVideo.videoHeight };
  }

  function processReady() {
    return S.mode === 'clone' ? S.regions.length >= 2 : S.regions.length >= 1;
  }

  window.WM = {
    D, S, CDNS, QUALITY, SIZE_WARN,
    setState, showError, showWarning, clearNotice,
    setIndeterminate, setProgress, onLog, onProgress,
    fmtTime, fmtSize, videoDims, processReady,
  };
})();
