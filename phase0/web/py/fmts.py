import io, base64, zlib, time
import numpy as np
import pyarrow as pa
import pyarrow.parquet as pq
import gen

class JsSink:
    """File-like object whose write() forwards bytes to a JS callback (the OPFS handle) and keeps a CRC32."""
    def __init__(self, cb): self.cb, self.pos, self.closed, self.crc = cb, 0, False, 0
    def write(self, b):
        self.crc = zlib.crc32(b, self.crc); n = len(b); self.cb(b); self.pos += n; return n
    def tell(self): return self.pos
    def flush(self): pass
    def close(self): self.closed = True
    def writable(self): return True
    def seekable(self): return False
    def readable(self): return False

def codecs():
    return {c: bool(pa.Codec.is_available(c)) for c in ["snappy", "gzip", "brotli", "zstd", "lz4", "lz4_raw", "bz2"]}

class ParquetRun:
    def __init__(self, cb, seed, compression):
        self.sink, self.w, self.seed, self.comp, self.groups = JsSink(cb), None, seed, compression, 0
    def write_chunk(self, start, n):
        t = gen.make_chunk(self.seed, start, n)
        if self.w is None:
            self.w = pq.ParquetWriter(pa.PythonFile(self.sink, mode="w"), t.schema, compression=self.comp)
        self.w.write_table(t, row_group_size=n); self.groups += 1
    def close(self): self.w.close()
    @property
    def crc(self): return self.sink.crc
    @property
    def bytes(self): return self.sink.pos

def xlsx_b64(rows, constant_memory=False):
    import xlsxwriter
    t0 = time.perf_counter(); tbl = gen.make_chunk(7, 0, rows)
    cols = [tbl[n].to_pylist() for n in tbl.schema.names]
    bio = io.BytesIO(); wb = xlsxwriter.Workbook(bio, {"constant_memory": constant_memory, "in_memory": True, "default_date_format": "yyyy-mm-dd hh:mm:ss"}); ws = wb.add_worksheet("data")
    ws.write_row(0, 0, tbl.schema.names)
    for j, c in enumerate(cols):
        for i, v in enumerate(c):
            if v is None: continue
            if isinstance(v, (int, float)): ws.write_number(i + 1, j, v)
            else: ws.write_string(i + 1, j, str(v))
    wb.close(); data = bio.getvalue()
    return {"seconds": round(time.perf_counter() - t0, 2), "bytes": len(data), "b64": base64.b64encode(data).decode()}
