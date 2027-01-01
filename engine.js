(() => {
  'use strict';

  const {
    D, S, CDNS, QUALITY, setState, showError, showWarning, clearNotice,
    setIndeterminate, setProgress, onLog, onProgress, videoDims, processReady,
  } = window.WM;

  function loadScript(url) {
    return new Promise((resolve, reject) => {
      const s = document.createElement('script');
      const timer = setTimeout(() => reject(new Error('Таймаут загрузки ' + url)), 45000);
      s.src = url;
      s.onload = () => { clearTimeout(timer); resolve(); };
      s.onerror = () => { clearTimeout(timer); reject(new Error('Не удалось загрузить ' + url)); };
      document.head.appendChild(s);
    });
  }

  function onEngineDownload({ total, received }) {
    if (S.state !== 'busy' || S.phase !== 'engine') return;
    if (total > 0) {
      setProgress(received / total, 'Загрузка движка: ' + Math.round(received / total * 100) + '%');
    } else {
      setIndeterminate(true);
      D.progressLabel.textContent = 'Загрузка движка: ' + (received / 1048576).toFixed(1) + ' МБ';
    }
  }

  async function ensureEngine() {
    if (S.engineReady && S.engine) return;
    if (S.engineLoading) return S.engineLoading;
    S.engineLoading = (async () => {
      let lastErr = null;
      for (const cdn of CDNS) {
        let f = null;
        try {
          if (!window.FFmpegWASM) await loadScript(cdn.ff + '/ffmpeg.js');
          if (!window.FFmpegUtil) await loadScript(cdn.util + '/index.js');
          const { toBlobURL } = window.FFmpegUtil;
          f = new window.FFmpegWASM.FFmpeg();
          f.on('log', onLog);
          f.on('progress', onProgress);
          const coreURL = await toBlobURL(cdn.core + '/ffmpeg-core.js', 'text/javascript');
          const wasmURL = await toBlobURL(cdn.core + '/ffmpeg-core.wasm', 'application/wasm', true, onEngineDownload);
          const classWorkerURL = await toBlobURL(cdn.ff + '/814.ffmpeg.js', 'text/javascript');
          await f.load({ coreURL, wasmURL, classWorkerURL });
          S.engine = f;
          S.engineReady = true;
          return;
        } catch (e) {
          lastErr = e;
          try { if (f) f.terminate(); } catch (_) { /* noop */ }
        }
      }
      throw new Error('Не удалось загрузить движок обработки. Проверьте интернет-соединение и попробуйте ещё раз. ' + (lastErr ? lastErr.message : ''));
    })();
    try {
      await S.engineLoading;
    } finally {
      S.engineLoading = null;
    }
  }

  function buildGraph(grain) {
    const { W, H } = videoDims();
    const odd = (W % 2 || H % 2);
    const delogos = S.regions.map((r) => 'delogo=x=' + r.x + ':y=' + r.y + ':w=' + r.w + ':h=' + r.h).join(',');
    const chains = ['[0:v]' + delogos + '[d]'];
    let last = 'd';
    if (grain > 0) {
      const n = S.regions.length;
      const labels = ['m'].concat(S.regions.map((_, i) => 'c' + i));
      chains.push('[d]split=' + (n + 1) + '[' + labels.join('][') + ']');
      S.regions.forEach((r, i) => {
        chains.push('[c' + i + ']crop=' + r.w + ':' + r.h + ':' + r.x + ':' + r.y + ',noise=alls=' + grain + ':allf=t[g' + i + ']');
      });
      let prev = 'm';
      S.regions.forEach((r, i) => {
        chains.push('[' + prev + '][g' + i + ']overlay=' + r.x + ':' + r.y + '[o' + i + ']');
        prev = 'o' + i;
      });
      last = prev;
    }
    chains.push(odd ? '[' + last + ']scale=trunc(iw/2)*2:trunc(ih/2)*2[v]' : '[' + last + ']null[v]');
    return chains.join(';');
  }

  function buildCloneGraph(t, s) {
    const { W, H } = videoDims();
    const odd = (W % 2 || H % 2);
    const aExpr = 'min(255,min(min(X,W-1-X),min(Y,H-1-Y))*51)';
    const geq = "geq=lum='lum(X,Y)':cb='cb(X,Y)':cr='cr(X,Y)':a='" + aExpr + "'";
    const chains = [
      '[0:v]split[b1][b2]',
      '[b2]crop=' + s.w + ':' + s.h + ':' + s.x + ':' + s.y + ',scale=' + t.w + ':' + t.h + ',format=yuva420p,' + geq + '[sp]',
      '[b1][sp]overlay=' + t.x + ':' + t.y + '[o0]',
    ];
    chains.push(odd ? '[o0]scale=trunc(iw/2)*2:trunc(ih/2)*2[v]' : '[o0]null[v]');
    return chains.join(';');
  }

  async function process() {
    if (S.state !== 'edit' || !processReady() || !S.file) return;
    clearNotice();
    S.cancelled = false;
    const cancelPromise = new Promise((_, reject) => { S.cancelReject = reject; });
    cancelPromise.catch(() => {});
    setState('busy');
    D.srcVideo.pause();
    S.phase = 'engine';
    setIndeterminate(true);
    D.progressLabel.textContent = 'Подготовка движка…';
    try {
      await ensureEngine();
      if (S.cancelled) throw new DOMException('Отменено', 'AbortError');
      S.phase = 'encode';
      setProgress(0, 'Подготовка файла…');
      const ext = ((S.file.name.split('.').pop() || 'mp4').toLowerCase().replace(/[^a-z0-9]/g, '')) || 'mp4';
      const inName = 'input.' + ext;
      await S.engine.writeFile(inName, await window.FFmpegUtil.fetchFile(S.file));
      if (S.cancelled) throw new DOMException('Отменено', 'AbortError');
      const q = QUALITY[D.qualitySel.value] || QUALITY.balanced;
      const graph = S.mode === 'clone'
        ? buildCloneGraph(S.regions[0], S.regions[1])
        : buildGraph(parseInt(D.grainSel.value, 10) || 0);
      setProgress(0, 'Обработка: 0%');
      const execPromise = S.engine.exec([
        '-i', inName,
        '-filter_complex', graph,
        '-map', '[v]', '-map', '0:a?',
        '-c:v', 'libx264', '-preset', q.preset, '-crf', String(q.crf),
        '-pix_fmt', 'yuv420p',
        '-c:a', 'aac', '-b:a', '160k',
        '-movflags', '+faststart',
        'output.mp4',
      ]);
      execPromise.catch(() => {});
      const code = await Promise.race([execPromise, cancelPromise]);
      if (code !== 0) {
        throw new Error('Обработка не удалась (код ' + code + '). Подробности в журнале ниже.');
      }
      const data = await S.engine.readFile('output.mp4');
      if (!data || !data.length) throw new Error('Результат пуст. Подробности в журнале ниже.');
      if (S.outURL) URL.revokeObjectURL(S.outURL);
      S.outURL = URL.createObjectURL(new Blob([data], { type: 'video/mp4' }));
      D.outVideo.src = S.outURL;
      D.downloadBtn.href = S.outURL;
      D.downloadBtn.download = S.file.name.replace(/\.[^.]+$/, '') + '-bez-znaka.mp4';
      try {
        await S.engine.deleteFile(inName);
        await S.engine.deleteFile('output.mp4');
      } catch (_) { /* noop */ }
      setState('done');
    } catch (err) {
      if (S.cancelled || (err && err.name === 'AbortError')) {
        showWarning('Обработка отменена.');
      } else {
        showError((err && err.message) ? err.message : 'Неизвестная ошибка обработки.');
      }
      setState('edit');
    } finally {
      S.phase = null;
      S.cancelReject = null;
    }
  }

  D.cancelBtn.addEventListener('click', () => {
    if (S.state !== 'busy') return;
    S.cancelled = true;
    if (S.cancelReject) S.cancelReject(new DOMException('Отменено', 'AbortError'));
    try { if (S.engine) S.engine.terminate(); } catch (_) { /* noop */ }
    S.engine = null;
    S.engineReady = false;
  });

  D.processBtn.addEventListener('click', process);
})();
