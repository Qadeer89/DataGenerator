"""Native reference for e2e: python -I tests/py/emit.py spec.json -> prints {"crc32":..,"bytes":..,"sha256":..}. Writes the file to argv[2] if given."""
import sys, json, zlib, hashlib
sys.path.insert(0, 'public/py')
import tdg_engine as e
e.configure(open('src/lib/limits.json').read())
spec = json.load(open(sys.argv[1]))
r = e.Run(json.dumps(spec)); crc = 0; h = hashlib.sha256(); n = 0
out = open(sys.argv[2], 'wb') if len(sys.argv) > 2 else None
chunk = 50000
for s in range(0, spec['rows'], chunk):
    b = r.next(s, min(chunk, spec['rows'] - s)); crc = zlib.crc32(b, crc); h.update(b); n += len(b)
    if out: out.write(b)
print(json.dumps({"crc32": crc, "bytes": n, "sha256": h.hexdigest()}))
