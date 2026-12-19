export interface IGuideFront { title: string; description: string; category: string; order: number; }
export interface IGuide extends IGuideFront { url: string; }

// Read as raw text: importing the .md modules would be circular (their layout imports this list).
const files = import.meta.glob<string>('../pages/guides/*.md', { eager: true, query: '?raw', import: 'default' });

function front(raw: string): IGuideFront {
  const block = /^---\r?\n([\s\S]*?)\r?\n---/.exec(raw)?.[1] ?? '';
  const get = (key: string) => (new RegExp(`^${key}: "?(.*?)"?\\r?$`, 'm').exec(block)?.[1] ?? '');
  return { title: get('title'), description: get('description'), category: get('category'), order: Number(get('order')) };
}

export const GUIDES: IGuide[] = Object.entries(files)
  .map(([path, raw]) => ({ ...front(raw), url: `/guides/${path.slice(path.lastIndexOf('/') + 1, -3)}/` }))
  .sort((a, b) => a.order - b.order);
