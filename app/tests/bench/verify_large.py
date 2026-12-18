"""Streaming integrity check of a large default-fields CSV. python -I tests/bench/verify_large.py file.csv rows
Standard library only, never the generator code: header, row count, ids exactly 1..n, unique emails, column count, CRC32."""
import csv, json, sys, zlib

path, want = sys.argv[1], int(sys.argv[2])
crc, size = 0, 0
with open(path, 'rb') as f:
    while True:
        b = f.read(1 << 22)
        if not b:
            break
        crc, size = zlib.crc32(b, crc), size + len(b)
n, bad_id, bad_width, emails = 0, 0, 0, set()
with open(path, encoding='utf-8', newline='') as f:
    r = csv.reader(f)
    head = next(r)
    mail = head.index('email')
    for row in r:
        n += 1
        bad_width += len(row) != len(head)
        bad_id += row[0] != str(n)
        emails.add(row[mail])
rep = {"rows": n, "bytes": size, "crc32": crc, "bad_ids": bad_id, "bad_width": bad_width, "duplicate_emails": n - len(emails)}
rep["ok"] = n == want and not bad_id and not bad_width and not rep["duplicate_emails"]
print(json.dumps(rep))
