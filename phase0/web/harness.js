// Exposes window.H: promise based RPC to the spike worker.
let worker, seq = 0; const pend = new Map();
window.H = {
  parts: [], stopped: null,
  start(url = '/worker.js') {
    worker = new Worker(url, { type: 'module' });
    worker.onmessage = e => { if (e.data.chunk) { window.H.parts.push(e.data.chunk); return; } if (e.data.stopped) { window.H.stopped = e.data.stopped; return; } const p = pend.get(e.data.id); pend.delete(e.data.id); e.data.ok ? p.res(e.data.result) : p.rej(new Error(e.data.error)); };
    worker.onerror = e => { for (const p of pend.values()) p.rej(new Error('worker error: ' + e.message)); pend.clear(); };
  },
  call(op, args) { return new Promise((res, rej) => { const id = ++seq; pend.set(id, { res, rej }); worker.postMessage({ id, op, args }); }); },
  kill() { worker && worker.terminate(); },
};
window.HREADY = true;

window.H.downloadOpfs = async (name, filename) => { const root = await navigator.storage.getDirectory(); const dir = await root.getDirectoryHandle('tdg-staging');
  const f = await (await dir.getFileHandle(name)).getFile(); const a = document.createElement('a'); a.href = URL.createObjectURL(f); a.download = filename; document.body.appendChild(a); a.click(); return f.size; };
window.H.downloadParts = (filename, type = 'text/csv') => { const t = performance.now(); const blob = new Blob(window.H.parts, { type }); window.H.parts = []; const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = filename; document.body.appendChild(a); a.click(); return { size: blob.size, ms: performance.now() - t }; };
window.H.mainFeatures = async () => { const f = { showSaveFilePicker: 'showSaveFilePicker' in window, showDirectoryPicker: 'showDirectoryPicker' in window, opfs: !!(navigator.storage && navigator.storage.getDirectory),
  compressionStream: typeof CompressionStream !== 'undefined', webLocks: !!navigator.locks, performanceMemory: !!performance.memory, measureUAMemory: typeof performance.measureUserAgentSpecificMemory === 'function', deviceMemory: navigator.deviceMemory || null,
  crossOriginIsolated: window.crossOriginIsolated, storageEstimate: !!(navigator.storage && navigator.storage.estimate) };
  try { const root = await navigator.storage.getDirectory(); const fh = await root.getFileHandle('m.tmp', { create: true }); const w = await fh.createWritable(); await w.write(new Uint8Array([1, 2, 3])); await w.close(); await root.removeEntry('m.tmp'); f.opfsCreateWritableMainThread = true; } catch (e) { f.opfsCreateWritableMainThread = false; f.createWritableError = String(e); }
  return f; };

window.VIOL = []; document.addEventListener('securitypolicyviolation', e => window.VIOL.push({ directive: e.effectiveDirective, blocked: e.blockedURI, sample: (e.sample || '').slice(0, 60) }));
