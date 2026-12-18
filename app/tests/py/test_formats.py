"""Format writer tests: every adapter is checked with an independent reader. Run: python -I tests/py/test_formats.py
SQLite output is executed by the real engine (level L1). Other dialects are only parsed by sqlglot (level L2, syntax)."""
import csv, io, json, os, sqlite3, sys, unittest, zipfile
sys.path.insert(0, 'public/py'); sys.path.insert(0, 'tests/py')
import pyarrow as pa
import pyarrow.parquet as pq
import xml.etree.ElementTree as ET
import tdg_engine as e
from test_engine import fld, table, spec2, spec, STD, shop, render_all, parse_csv

LIM = json.load(open('src/lib/limits.json'))
SQL_OPT = dict(dialect='sqlite', batchSize=500, dropTables=False)


def with_fmt(sp, fmt, **opts):
    sp = json.loads(json.dumps(sp)); sp['format'] = fmt
    if fmt == 'sql': sp['sql'] = {**SQL_OPT, **opts}
    if fmt == 'parquet': sp['parquet'] = {'compression': 'snappy', **opts}
    return sp


NASTY = [fld(1, 'id', 'sequence', start=1, step=1), fld(2, 'e', 'enum', values=["it's", 'back\\slash', 'q"uote', 'a&b<c>d', 'ünï ✓', '=cmd', 'x\\\'y']),
         fld(3, 'n', 'integer', min=-5, max=5, nullable=True, nullProbability=0.3), fld(4, 'f', 'float', min=0, max=1, decimals=6), fld(5, 'b', 'boolean', trueProbability=0.5),
         fld(6, 'd', 'date', min='2020-01-01', max='2020-12-31'), fld(7, 'dt', 'datetime', min='2020-01-01T00:00:00', max='2020-01-03T00:00:00'), fld(8, 's', 'sentence', minWords=3, maxWords=12)]


class TextFormats(unittest.TestCase):
    def test_chunk_independent_all_formats(self):
        sp = spec(NASTY, 25000)
        for fmt in ('csv', 'tsv', 'json', 'ndjson', 'xml', 'sql', 'parquet'):
            outs = {render_all(with_fmt(sp, fmt), c)[0][0] for c in (700, 5000, 20000, 25000)}
            self.assertEqual(len(outs), 1, fmt)

    def test_tsv_roundtrip(self):
        out = render_all(with_fmt(spec(NASTY, 2000), 'tsv'))[0][0].decode()
        rows = list(csv.reader(io.StringIO(out), delimiter='\t'))
        self.assertEqual(len(rows), 2001); self.assertEqual(rows[0], [f['name'] for f in NASTY])
        self.assertEqual(len({r[0] for r in rows[1:]}), 2000)
        self.assertTrue({r[1].lstrip("'") for r in rows[1:]} <= {"it's", 'back\\slash', 'q"uote', 'a&b<c>d', 'ünï ✓', '=cmd', "x\\'y"})

    def test_ndjson_matches_json(self):
        a = render_all(with_fmt(spec(NASTY, 3000), 'ndjson'), 700)[0][0].decode()
        b = json.loads(render_all(with_fmt(spec(NASTY, 3000), 'json'), 700)[0][0])
        lines = a.split('\n'); self.assertEqual(lines.pop(), '')
        self.assertEqual([json.loads(x) for x in lines], b)

    def test_xml_wellformed_and_equal_to_json(self):
        out = render_all(with_fmt(spec(NASTY, 1500), 'xml'), 400)[0][0]
        root = ET.fromstring(out)
        j = json.loads(render_all(with_fmt(spec(NASTY, 1500), 'json'))[0][0])
        self.assertEqual(root.tag, 'rows'); self.assertEqual(len(root), 1500)
        for row, ref in zip(root, j):
            for el in row:
                want = ref[el.tag]
                if el.get('nil') == 'true': self.assertIsNone(want)
                else:
                    got = el.text
                    self.assertEqual(got, str(want).lower() if isinstance(want, bool) else str(want) if not isinstance(want, float) else got)
                    if isinstance(want, float): self.assertAlmostEqual(float(got), want)

    def test_options_validated(self):
        for sp in (with_fmt(spec(STD, 10), 'sql', dialect='db2'), with_fmt(spec(STD, 10), 'sql', batchSize=0), with_fmt(spec(STD, 10), 'sql', batchSize=1001),
                   with_fmt(spec(STD, 10), 'parquet', compression='lz4'), with_fmt(spec([fld(1, 'a' * 31, 'city')], 10), 'sql', dialect='oracle')):
            with self.assertRaises(ValueError): e.validate_spec(sp)


class Sql(unittest.TestCase):
    def run_sqlite(self, sp):
        outs, r = render_all(sp, 777)
        con = sqlite3.connect(':memory:'); con.execute('PRAGMA foreign_keys=ON')
        for en, out in zip(r.entries, outs): con.executescript(out.decode('utf-8'))
        return con, outs, r

    def test_sqlite_executes_and_values_match_json(self):
        sp = with_fmt(spec(NASTY, 3000), 'sql', batchSize=250)
        con, _, _ = self.run_sqlite(sp)
        j = json.loads(render_all(with_fmt(spec(NASTY, 3000), 'json'))[0][0])
        rows = con.execute('SELECT id,e,n,f,b,d,dt,s FROM t ORDER BY id').fetchall()
        self.assertEqual(len(rows), 3000)
        for row, ref in zip(rows, j):
            self.assertEqual(row[0], ref['id']); self.assertEqual(row[1], ref['e']); self.assertEqual(row[2], ref['n']); self.assertAlmostEqual(row[3], ref['f'])
            self.assertEqual(row[4], 1 if ref['b'] else 0); self.assertEqual(row[5], ref['d']); self.assertEqual(row[6].replace(' ', 'T'), ref['dt']); self.assertEqual(row[7], ref['s'])
        self.assertEqual(con.execute('SELECT COUNT(*) FROM t WHERE n IS NULL').fetchone()[0], sum(1 for x in j if x['n'] is None))

    def test_sqlite_multi_table_constraints_hold(self):
        sp = with_fmt(shop(300), 'sql', batchSize=100, dropTables=True)
        con, outs, r = self.run_sqlite(sp)
        self.assertEqual([x['file'] for x in r.entries], ['00_drop_tables.sql', '01_customers.sql', '02_orders.sql'])
        self.assertEqual(con.execute('PRAGMA foreign_key_check').fetchall(), [])
        n_o = con.execute('SELECT COUNT(*) FROM orders').fetchone()[0]
        self.assertEqual(n_o, r.plan.rows[2])
        self.assertEqual(con.execute('SELECT COUNT(*) FROM orders o JOIN customers c ON c.id=o.customer_id WHERE o.customer_email=c.email AND o.customer_signup=c.signup').fetchone()[0], n_o)
        self.assertEqual(con.execute("SELECT COUNT(*) FROM pragma_foreign_key_list('orders')").fetchone()[0], 1)
        con.executescript(outs[0].decode())   # drop script removes everything, children first
        self.assertEqual(con.execute("SELECT COUNT(*) FROM sqlite_master WHERE type='table'").fetchone()[0], 0)

    def test_sqlite_many_to_many_unique_pair_enforced(self):
        s = table(1, 'students', [fld(1, 'id', 'sequence', start=1, step=1)], 30); c = table(2, 'courses', [fld(1, 'id', 'sequence', start=1, step=1)], 20)
        en = table(3, 'enrollments', [fld(1, 'student_id', 'reference', table=1, field=1), fld(2, 'course_id', 'reference', table=2, field=1)], 600, uniquePair=[1, 2])
        con, _, _ = self.run_sqlite(with_fmt(spec2([en, s, c]), 'sql'))
        self.assertEqual(con.execute('SELECT COUNT(*) FROM (SELECT DISTINCT student_id, course_id FROM enrollments)').fetchone()[0], 600)
        self.assertEqual(con.execute('PRAGMA foreign_key_check').fetchall(), [])

    def test_single_table_drop_is_inline(self):
        out = render_all(with_fmt(spec(NASTY, 5), 'sql', dropTables=True))[0][0].decode()
        self.assertIn('DROP TABLE IF EXISTS "t";', out)
        con = sqlite3.connect(':memory:'); con.executescript(out); con.executescript(out)  # idempotent

    def test_batches_are_fixed_and_dialect_rules_hold(self):
        out = render_all(with_fmt(spec(NASTY, 1050), 'sql', batchSize=500), 333)[0][0].decode()
        self.assertEqual(out.count('INSERT INTO'), 3)
        ora = render_all(with_fmt(spec(NASTY, 100), 'sql', dialect='oracle', batchSize=1000), 40)[0][0].decode()
        per = [b.count('  INTO ') for b in ora.split('INSERT ALL')[1:]]
        self.assertTrue(all(p * len(NASTY) <= 999 for p in per) and sum(per) == 100)
        self.assertIn('SELECT 1 FROM DUAL;', ora)
        ms = render_all(with_fmt(spec(NASTY, 5), 'sql', dialect='sqlserver'))[0][0].decode()
        self.assertIn("N'", ms); self.assertIn('NVARCHAR(255)', ms); self.assertIn('[id] BIGINT NOT NULL', ms)
        my = render_all(with_fmt(spec([fld(1, 'e', 'enum', values=['a\\b', "c'd"])], 40), 'sql', dialect='mysql'))[0][0].decode()
        self.assertIn("'a\\\\b'", my); self.assertIn("'c''d'", my); self.assertIn('utf8mb4', my)
        bq = render_all(with_fmt(spec([fld(1, 'e', 'enum', values=['a\\b', "c'd"])], 40), 'sql', dialect='bigquery'))[0][0].decode()
        self.assertIn("'a\\\\b'", bq); self.assertIn("'c\\'d'", bq)

    def test_every_dialect_parses_with_sqlglot(self):
        import sqlglot
        names = dict(postgresql='postgres', mysql='mysql', mariadb='mysql', sqlite='sqlite', sqlserver='tsql', oracle='oracle', snowflake='snowflake', redshift='redshift', bigquery='bigquery')
        for dia, g in names.items():
            for tables in (spec(NASTY, 60), shop(40)):
                sp = with_fmt(tables, 'sql', dialect=dia, batchSize=25, dropTables=True)
                outs, r = render_all(sp, 17)
                for en, out in zip(r.entries, outs):
                    text = out.decode()
                    if dia == 'oracle':   # the PL/SQL drop block and the SQL*Plus '/' are not plain SQL: check them by text, parse the rest
                        text = '\n'.join(l for l in text.split('\n') if not l.startswith('BEGIN EXECUTE IMMEDIATE') and l != '/')
                    stmts = sqlglot.parse(text, read=g)
                    if not (dia == 'oracle' and en['static']): self.assertTrue(len([s for s in stmts if s is not None]) >= 1, (dia, en['file']))
                    else: self.assertIn('EXECUTE IMMEDIATE', out.decode())
                    if not en['static']:
                        self.assertEqual(len([x for x in stmts if x is not None and x.key == 'create']), 1, (dia, en['file']))
                        inserts = [x for x in stmts if x is not None and x.key in ('insert', 'multitableinserts')]
                        self.assertGreaterEqual(len(inserts), 1, (dia, en['file']))


class Parquet(unittest.TestCase):
    def test_native_reader_matches_json(self):
        sp = spec(NASTY, 120_000)
        for codec in ('none', 'snappy', 'gzip', 'zstd'):
            out = render_all(with_fmt(sp, 'parquet', compression=codec), 33333)[0][0]
            t = pq.read_table(pa.BufferReader(out))
            self.assertEqual(t.num_rows, 120_000)
            self.assertEqual(pq.ParquetFile(pa.BufferReader(out)).metadata.row_group(0).num_rows, 50_000)
            self.assertEqual(pq.ParquetFile(pa.BufferReader(out)).num_row_groups, 3)
            if codec == 'snappy':
                j = json.loads(render_all(with_fmt(spec(NASTY, 120_000), 'json'))[0][0])
                col = t.to_pydict()
                for i in (0, 1, 7, 59_999, 60_000, 119_999):
                    self.assertEqual(col['id'][i], j[i]['id']); self.assertEqual(col['e'][i], j[i]['e']); self.assertEqual(col['n'][i], j[i]['n'])
                    self.assertAlmostEqual(col['f'][i], j[i]['f']); self.assertEqual(col['b'][i], j[i]['b']); self.assertEqual(str(col['d'][i]), j[i]['d'])
                    self.assertEqual(col['dt'][i].isoformat(), j[i]['dt']); self.assertEqual(col['s'][i], j[i]['s'])
                self.assertEqual(t.schema.field('id').type, pa.int64()); self.assertEqual(t.schema.field('d').type, pa.date32())

    def test_duckdb_reads_it_and_relations_survive(self):
        import duckdb
        outs, r = render_all(with_fmt(shop(400), 'parquet'), 123)
        d = duckdb.connect(); work = os.path.join(os.environ.get('TEMP', '.'), 'tdg_pq_test'); os.makedirs(work, exist_ok=True)
        for en, out in zip(r.entries, outs):
            open(os.path.join(work, en['file']), 'wb').write(out)
        c = d.execute(f"SELECT COUNT(*) FROM '{work}/customers.parquet'").fetchone()[0]; self.assertEqual(c, 400)
        bad = d.execute(f"SELECT COUNT(*) FROM '{work}/orders.parquet' o LEFT JOIN '{work}/customers.parquet' c ON c.id=o.customer_id WHERE c.id IS NULL").fetchone()[0]
        self.assertEqual(bad, 0)
        for en in r.entries: os.remove(os.path.join(work, en['file']))
        os.rmdir(work)


class Zip(unittest.TestCase):
    def test_multi_table_sql_numbering(self):
        outs, r = render_all(with_fmt(shop(20), 'sql'))
        self.assertEqual([x['file'] for x in r.entries], ['01_customers.sql', '02_orders.sql'])
        outs, r = render_all(with_fmt(shop(20), 'ndjson'))
        self.assertEqual([x['file'] for x in r.entries], ['customers.ndjson', 'orders.ndjson'])



# ---------------- part 2 ----------------
import zlib as _zlib


class Part2(unittest.TestCase):
    fmts = ('mongodb', 'elasticsearch', 'couchdb', 'dynamodb', 'firebase', 'redis', 'xlsx', 'avro')

    def test_chunk_independent(self):
        sp = spec(NASTY, 12000)
        for fmt in self.fmts:
            outs = {render_all(with_fmt(sp, fmt), c)[0][0] for c in (700, 5000, 12000)}
            self.assertEqual(len(outs), 1, fmt)

    def j(self, n=800):
        return json.loads(render_all(with_fmt(spec(NASTY, n), 'json'))[0][0])

    def test_mongodb_lines(self):
        lines = render_all(with_fmt(spec(NASTY, 800), 'mongodb'), 300)[0][0].decode().split('\n'); self.assertEqual(lines.pop(), '')
        for got, ref in zip(map(json.loads, lines), self.j()):
            self.assertEqual(got['d'], {'$date': ref['d'] + 'T00:00:00Z'}); self.assertEqual(got['dt'], {'$date': ref['dt'] + 'Z'}); self.assertEqual(got['e'], ref['e']); self.assertEqual(got['n'], ref['n'])

    def test_elasticsearch_bulk(self):
        lines = render_all(with_fmt(spec(NASTY, 800), 'elasticsearch'), 300)[0][0].decode().split('\n'); self.assertEqual(lines.pop(), '')
        self.assertEqual(len(lines), 1600)
        for i, ref in enumerate(self.j()):
            act, doc = json.loads(lines[2 * i]), json.loads(lines[2 * i + 1])
            self.assertEqual(act, {'index': {'_index': 't', '_id': str(ref['id'])}})
            self.assertEqual(doc, {k: v for k, v in ref.items() if v is not None})

    def test_couchdb_bulk_docs(self):
        got = json.loads(render_all(with_fmt(spec(NASTY, 800), 'couchdb'), 300)[0][0])
        self.assertEqual(got['docs'], [{k: v for k, v in r.items() if v is not None} for r in self.j()])

    def test_dynamodb_lines(self):
        lines = render_all(with_fmt(spec(NASTY, 800), 'dynamodb'), 300)[0][0].decode().split('\n'); self.assertEqual(lines.pop(), '')
        for line, ref in zip(lines, self.j()):
            it = json.loads(line)['Item']
            self.assertEqual(it['id'], {'N': str(ref['id'])}); self.assertEqual(it['e'], {'S': ref['e']}); self.assertEqual(it['b'], {'BOOL': ref['b']})
            self.assertEqual(it['n'], {'NULL': True} if ref['n'] is None else {'N': str(ref['n'])})
            self.assertEqual(it['dt'], {'S': ref['dt']})

    def test_firebase_tree(self):
        got = json.loads(render_all(with_fmt(spec(NASTY, 800), 'firebase'), 300)[0][0])
        ref = self.j(); tree = got['t']; self.assertEqual(len(tree), 800)
        for r in ref: self.assertEqual(tree[str(r['id'])], {k: v for k, v in r.items() if v is not None})

    def test_redis_resp_parses(self):
        data = render_all(with_fmt(spec(NASTY, 600), 'redis'), 250)[0][0]
        pos, cmds = 0, []
        while pos < len(data):
            assert data[pos:pos + 1] == b'*'; end = data.index(b'\r\n', pos); n = int(data[pos + 1:end]); pos = end + 2; args = []
            for _ in range(n):
                assert data[pos:pos + 1] == b'$'; end = data.index(b'\r\n', pos); ln = int(data[pos + 1:end]); pos = end + 2
                args.append(data[pos:pos + ln].decode()); pos += ln; assert data[pos:pos + 2] == b'\r\n'; pos += 2
            cmds.append(args)
        self.assertEqual(len(cmds), 600)
        for args, ref in zip(cmds, self.j(600)):
            self.assertEqual(args[0], 'HSET'); self.assertEqual(args[1], f"t:{ref['id']}")
            h = dict(zip(args[2::2], args[3::2]))
            self.assertEqual(set(h), {k for k, v in ref.items() if v is not None}); self.assertEqual(h['e'], ref['e'])

    def test_xlsx_readable_and_equal(self):
        import openpyxl, datetime as dt
        out = render_all(with_fmt(spec(NASTY, 3000), 'xlsx'), 700)[0][0]
        self.assertEqual(zipfile.ZipFile(io.BytesIO(out)).testzip(), None)
        ws = openpyxl.load_workbook(io.BytesIO(out), read_only=True).active
        rows = list(ws.iter_rows(values_only=True)); self.assertEqual(list(rows[0]), [f['name'] for f in NASTY]); self.assertEqual(len(rows), 3001)
        for row, ref in zip(rows[1:], self.j(3000)):
            self.assertEqual(row[0], ref['id']); self.assertEqual(row[1], ref['e']); self.assertEqual(row[2], ref['n']); self.assertAlmostEqual(row[3], ref['f'], places=6)
            self.assertEqual(row[4], ref['b']); self.assertEqual(row[5].date().isoformat(), ref['d']); self.assertLess(abs((row[6] - dt.datetime.fromisoformat(ref['dt'])).total_seconds()), 1)
            self.assertEqual(row[7], ref['s'])

    def test_xlsx_row_cap(self):
        with self.assertRaises(ValueError): e.Run(json.dumps(with_fmt(spec(NASTY, 100001), 'xlsx')))

    def test_avro_readable_and_equal(self):
        import fastavro, datetime as dt
        out = render_all(with_fmt(spec(NASTY, 4000), 'avro'), 700)[0][0]
        recs = list(fastavro.reader(io.BytesIO(out))); self.assertEqual(len(recs), 4000)
        for got, ref in zip(recs, self.j(4000)):
            self.assertEqual(got['id'], ref['id']); self.assertEqual(got['e'], ref['e']); self.assertEqual(got['n'], ref['n']); self.assertEqual(got['f'], ref['f']); self.assertEqual(got['b'], ref['b'])
            self.assertEqual(got['d'].isoformat(), ref['d']); self.assertEqual(got['dt'].replace(tzinfo=None).isoformat(), ref['dt']); self.assertEqual(got['s'], ref['s'])

    def test_avro_large_ints_and_negatives(self):
        import fastavro
        sp = spec([fld(1, 'n', 'integer', min=-1000000000000, max=1000000000000), fld(2, 'x', 'integer', min=-3, max=3)], 5000)
        recs = list(fastavro.reader(io.BytesIO(render_all(with_fmt(sp, 'avro'))[0][0])))
        ref = json.loads(render_all(with_fmt(sp, 'json'))[0][0])
        self.assertEqual([(r['n'], r['x']) for r in recs], [(r['n'], r['x']) for r in ref])


if __name__ == '__main__':
    unittest.main(verbosity=1)
