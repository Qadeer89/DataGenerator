/** Minimal streaming ZIP writer: stored (no compression), data descriptors, no ZIP64 (the export cap is far below 4 GB). */
const enc = new TextEncoder();
const MAX32 = 0xffffffff;

export interface IZipEntry {
  name: string;
  offset: number;
  crc: number;
  size: number;
}

const u16 = (v: DataView, o: number, x: number) => v.setUint16(o, x, true);
const u32 = (v: DataView, o: number, x: number) => v.setUint32(o, x >>> 0, true);

// DOS date/time fixed to 2000-01-01 00:00 so the archive bytes do not depend on the clock.
const DOS_TIME = 0;
const DOS_DATE = ((2000 - 1980) << 9) | (1 << 5) | 1;

export class ZipWriter {
  private offset = 0;
  private entries: IZipEntry[] = [];
  private current: { name: string; offset: number } | null = null;

  constructor(private emit: (chunk: Uint8Array) => Promise<void> | void) {}

  private async out(b: Uint8Array) {
    this.offset += b.byteLength;
    if (this.offset > MAX32) throw new Error('ZIP output would exceed 4 GB');
    await this.emit(b);
  }

  async startEntry(name: string) {
    if (this.current) throw new Error('previous entry still open');
    const nameBytes = enc.encode(name);
    const h = new Uint8Array(30 + nameBytes.length);
    const v = new DataView(h.buffer);
    u32(v, 0, 0x04034b50);
    u16(v, 4, 20);
    u16(v, 6, 0x0808); // bit 3 data descriptor, bit 11 UTF-8 names
    u16(v, 8, 0); // stored
    u16(v, 10, DOS_TIME);
    u16(v, 12, DOS_DATE);
    u16(v, 26, nameBytes.length);
    h.set(nameBytes, 30);
    this.current = { name, offset: this.offset };
    await this.out(h);
  }

  async write(chunk: Uint8Array) {
    if (!this.current) throw new Error('no open entry');
    await this.out(chunk);
  }

  async endEntry(crc: number, size: number) {
    if (!this.current) throw new Error('no open entry');
    const d = new Uint8Array(16);
    const v = new DataView(d.buffer);
    u32(v, 0, 0x08074b50);
    u32(v, 4, crc);
    u32(v, 8, size);
    u32(v, 12, size);
    await this.out(d);
    this.entries.push({ name: this.current.name, offset: this.current.offset, crc: crc >>> 0, size });
    this.current = null;
  }

  async finish() {
    const cdStart = this.offset;
    for (const e of this.entries) {
      const nameBytes = enc.encode(e.name);
      const c = new Uint8Array(46 + nameBytes.length);
      const v = new DataView(c.buffer);
      u32(v, 0, 0x02014b50);
      u16(v, 4, 20);
      u16(v, 6, 20);
      u16(v, 8, 0x0808);
      u16(v, 10, 0);
      u16(v, 12, DOS_TIME);
      u16(v, 14, DOS_DATE);
      u32(v, 16, e.crc);
      u32(v, 20, e.size);
      u32(v, 24, e.size);
      u16(v, 28, nameBytes.length);
      u32(v, 42, e.offset);
      c.set(nameBytes, 46);
      await this.out(c);
    }
    const cdSize = this.offset - cdStart;
    const end = new Uint8Array(22);
    const v = new DataView(end.buffer);
    u32(v, 0, 0x06054b50);
    u16(v, 8, this.entries.length);
    u16(v, 10, this.entries.length);
    u32(v, 12, cdSize);
    u32(v, 16, cdStart);
    await this.out(end);
  }
}
