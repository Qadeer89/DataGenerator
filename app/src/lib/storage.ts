import { STAGING_DIR } from '../worker/sinks';

export const lockName = (runId: string) => `tdg-run-${runId}`;

/** Hold a Web Lock for the whole life of a run (generation, download, cleanup). If the tab dies the lock is released. */
export function holdRunLock(runId: string): Promise<() => void> {
  if (!navigator.locks) return Promise.resolve(() => undefined);
  return new Promise((resolve) => {
    void navigator.locks.request(lockName(runId), () => new Promise<void>((release) => resolve(() => release())));
  });
}

export function newRunId(): string {
  const b = new Uint8Array(8);
  crypto.getRandomValues(b);
  return Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
}

/** Remove staging files that belong to runs no live tab holds a lock for. */
export async function cleanupOrphans(): Promise<{ removed: string[]; kept: string[] }> {
  const removed: string[] = [];
  const kept: string[] = [];
  if (!navigator.storage?.getDirectory || !navigator.locks) return { removed, kept };
  let dir: FileSystemDirectoryHandle;
  try {
    dir = await (await navigator.storage.getDirectory()).getDirectoryHandle(STAGING_DIR);
  } catch {
    return { removed, kept };
  }
  const names: string[] = [];
  for await (const [name] of dir.entries()) names.push(name);
  for (const name of names) {
    const runId = name.replace(/\.part$/, '');
    const free = await navigator.locks.request(lockName(runId), { ifAvailable: true }, (lock) => !!lock);
    if (free) {
      try {
        await dir.removeEntry(name);
        removed.push(name);
      } catch {
        kept.push(name);
      }
    } else kept.push(name);
  }
  return { removed, kept };
}

export async function removeStaging(runId: string): Promise<void> {
  try {
    const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle(STAGING_DIR);
    await dir.removeEntry(`${runId}.part`);
  } catch {
    /* already removed */
  }
}

function triggerDownload(url: string, fileName: string) {
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
}

export async function downloadFromOpfs(runId: string, fileName: string): Promise<void> {
  const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle(STAGING_DIR);
  const file = await (await dir.getFileHandle(`${runId}.part`)).getFile();
  const url = URL.createObjectURL(file);
  triggerDownload(url, fileName);
  setTimeout(() => URL.revokeObjectURL(url), 120_000);
}

export function downloadBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  triggerDownload(url, fileName);
  setTimeout(() => URL.revokeObjectURL(url), 120_000);
}
