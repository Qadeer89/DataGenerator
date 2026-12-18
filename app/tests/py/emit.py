"""Native reference for e2e: python -I tests/py/emit.py spec.json [outdir]
Prints {"tables":[{"name","crc32","bytes","rows"}], "crc32":..., "bytes":...} (crc32/bytes of the first table). Writes each table file into outdir when given."""
import sys, json, zlib, os
sys.path.insert(0, 'public/py')
import tdg_engine as e
e.configure(open('src/lib/limits.json').read())
spec = json.load(open(sys.argv[1]))
outdir = sys.argv[2] if len(sys.argv) > 2 else None
r = e.Run(json.dumps(spec))
info = json.loads(r.table_info())
chunk = 50000
res = []
for t in info:
    out = open(os.path.join(outdir, t['file']), 'wb') if outdir else None
    crc = 0; n = 0
    for s in range(0, t['rows'], chunk):
        b = r.next(t['index'], s, min(chunk, t['rows'] - s)); crc = zlib.crc32(b, crc); n += len(b)
        if out: out.write(b)
    if out: out.close()
    res.append({"name": t['name'], "file": t['file'], "rows": t['rows'], "crc32": crc, "bytes": n})
print(json.dumps({"tables": res, "crc32": res[0]['crc32'], "bytes": res[0]['bytes']}))
