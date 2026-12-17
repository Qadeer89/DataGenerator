import zlib
import gen

class Run:
    """One export run: produces bytes per chunk and keeps a running CRC32 and byte count."""
    def __init__(self, seed, fmt):
        self.seed, self.fmt, self.crc, self.bytes, self.rows = seed, fmt, 0, 0, 0
    def next(self, start, n, first):
        t = gen.make_chunk(self.seed, start, n)
        if self.fmt == "csv": b = gen.csv_bytes(t, header=first, guard=True)
        elif self.fmt == "sql": b = gen.sql_bytes(t)
        elif self.fmt == "ndjson": b = gen.ndjson_bytes_pandas(t)
        else: raise ValueError(self.fmt)
        self.crc = zlib.crc32(b, self.crc)
        self.bytes += len(b); self.rows += n
        return b
