"""Independent readers for downloaded exports. python -I tests/verify_formats.py <kind> <file> [expected_rows]
kinds: tsv ndjson xml sql parquet sqlzip parquetzip. Prints a JSON report, exit 1 on failure. Uses csv/json/xml/sqlite3/pyarrow only (no generator code)."""
import csv, io, json, sqlite3, sys, zipfile
import xml.etree.ElementTree as ET

kind, path = sys.argv[1], sys.argv[2]
want = int(sys.argv[3]) if len(sys.argv) > 3 and sys.argv[3] != '-' else None
ref_file = sys.argv[4] if len(sys.argv) > 4 else None
rep = {"kind": kind}


def check(ok, msg):
    rep.setdefault("checks", []).append([msg, bool(ok)])
    if not ok:
        rep["ok"] = False
        print(json.dumps(rep)); sys.exit(1)


def sqlite_load(scripts):
    con = sqlite3.connect(':memory:'); con.execute('PRAGMA foreign_keys=ON')
    for s in scripts: con.executescript(s)
    return con


if kind == 'tsv':
    rows = list(csv.reader(io.StringIO(open(path, encoding='utf-8', newline='').read()), delimiter='\t'))
    check(len({len(r) for r in rows}) == 1, 'rectangular'); rep['rows'] = len(rows) - 1
elif kind == 'ndjson':
    lines = open(path, encoding='utf-8').read().split('\n'); check(lines.pop() == '', 'final newline')
    objs = [json.loads(x) for x in lines]; check(len({tuple(o) for o in objs}) == 1, 'same keys'); rep['rows'] = len(objs)
elif kind in ('mongodb', 'elasticsearch', 'dynamodb'):
    lines = open(path, encoding='utf-8').read().split('\n'); check(lines.pop() == '', 'final newline'); objs = [json.loads(x) for x in lines]
    rep['rows'] = len(objs) // 2 if kind == 'elasticsearch' else len(objs)
elif kind == 'couchdb':
    rep['rows'] = len(json.load(open(path, encoding='utf-8'))['docs'])
elif kind == 'firebase':
    d = json.load(open(path, encoding='utf-8')); rep['rows'] = len(next(iter(d.values())))
elif kind == 'redis':
    data = open(path, 'rb').read(); pos = n = 0
    while pos < len(data):
        check(data[pos:pos + 1] == b'*', 'array header'); end = data.index(b'\r\n', pos); cnt = int(data[pos + 1:end]); pos = end + 2
        for _ in range(cnt):
            end = data.index(b'\r\n', pos); ln = int(data[pos + 1:end]); pos = end + 2 + ln + 2
        n += 1
    rep['rows'] = n
elif kind == 'xlsx':
    import openpyxl
    ws = openpyxl.load_workbook(open(path, 'rb'), read_only=True).active; rep['rows'] = sum(1 for _ in ws.iter_rows(values_only=True)) - 1
elif kind == 'avro':
    import fastavro
    rep['rows'] = sum(1 for _ in fastavro.reader(open(path, 'rb')))
elif kind == 'xml':
    root = ET.parse(path).getroot(); rep['rows'] = len(root); check(root.tag == 'rows' and all(r.tag == 'row' for r in root), 'structure')
elif kind == 'sql':
    con = sqlite_load([open(path, encoding='utf-8').read()]); t = con.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchone()[0]
    rep['rows'] = con.execute(f'SELECT COUNT(*) FROM "{t}"').fetchone()[0]
elif kind == 'sqlzip':
    z = zipfile.ZipFile(path); check(z.testzip() is None, 'zip integrity'); names = sorted(z.namelist()); rep['files'] = names
    con = sqlite_load([z.read(n).decode('utf-8') for n in names]); check(con.execute('PRAGMA foreign_key_check').fetchall() == [], 'foreign keys')
    rep['counts'] = {t: con.execute(f'SELECT COUNT(*) FROM "{t}"').fetchone()[0] for (t,) in con.execute("SELECT name FROM sqlite_master WHERE type='table'")}
    rep['rows'] = sum(rep['counts'].values())
    check(con.execute('SELECT COUNT(*) FROM orders o JOIN customers c ON c.id=o.customer_id').fetchone()[0] == rep['counts']['orders'], 'every order joins a customer')
elif kind == 'parquet':
    import pyarrow.parquet as pq
    pf = pq.ParquetFile(path); rep['rows'] = pf.metadata.num_rows; rep['row_groups'] = pf.num_row_groups
    t = pf.read(); check(t.num_rows == rep['rows'], 'read all')
    if ref_file:
        r = pq.read_table(ref_file); check(r.schema.equals(t.schema), 'schema equals native reference'); check(r.equals(t), 'values equal native reference')
elif kind == 'parquetzip':
    import pyarrow as pa, pyarrow.parquet as pq
    z = zipfile.ZipFile(path); check(z.testzip() is None, 'zip integrity')
    tb = {n.split('.')[0]: pq.read_table(pa.BufferReader(z.read(n))) for n in z.namelist()}
    ids = set(tb['customers'].column('id').to_pylist()); fks = tb['orders'].column('customer_id').to_pylist()
    check(all(x in ids for x in fks), 'foreign keys'); rep['rows'] = sum(t.num_rows for t in tb.values())
if want is not None: check(rep['rows'] == want, f'row count {rep["rows"]} == {want}')
rep['ok'] = True
print(json.dumps(rep))
