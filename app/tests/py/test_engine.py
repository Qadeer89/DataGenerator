"""Independent engine tests, run with native CPython (the same module runs inside Pyodide).
python -I tests/py/test_engine.py   (needs numpy + pyarrow)"""
import csv, hashlib, io, json, sys, unittest, uuid
sys.path.insert(0, 'public/py')
import tdg_engine as e

e.configure(open('src/lib/limits.json').read())
LIM = json.load(open('src/lib/limits.json'))
G = dict(nullable=False, nullProbability=0, guard='default')


def fld(i, name, ty, **kw):
    return dict(id=i, name=name, type=ty, **{**G, **kw})


def spec(fields, rows=1000, fmt='csv', seed=7, csvopt=None):
    return dict(version=1, seed=seed, rows=rows, format=fmt, csv=csvopt or dict(nullValue='', formulaGuard=True), table=dict(name='t', fields=fields))


def render(sp, chunk):
    r = e.Run(json.dumps(sp)); out = b''
    for s in range(0, sp['rows'], chunk):
        out += r.next(s, min(chunk, sp['rows'] - s))
    return out, r


STD = [fld(1, 'id', 'sequence', start=1, step=1), fld(2, 'n', 'integer', min=0, max=99, unique=False), fld(3, 'x', 'float', min=0, max=10, decimals=2),
       fld(4, 'b', 'boolean', trueProbability=0.3), fld(5, 'd', 'date', min='2000-01-01', max='2000-12-31'), fld(6, 'u', 'uuid'),
       fld(7, 'e', 'enum', values=['a', 'b "q"', 'c\\d', "it's"]), fld(8, 'fn', 'first_name'), fld(9, 'em', 'email', unique=True),
       fld(10, 'ph', 'phone', phoneFormat='international'), fld(11, 'ci', 'city', nullable=True, nullProbability=0.2), fld(12, 'pc', 'postal_code'),
       fld(13, 'sa', 'street_address'), fld(14, 'co', 'country'), fld(15, 'ln', 'last_name'), fld(16, 'full', 'full_name')]


class T(unittest.TestCase):
    def test_chunk_size_independence(self):
        for fmt in ('csv', 'json'):
            outs = {render(spec(STD, 25000, fmt), c)[0] for c in (1000, 7000, 10000, 33333, 50000)}
            self.assertEqual(len(outs), 1, fmt)

    def test_seed_changes_output(self):
        self.assertNotEqual(render(spec(STD, 500), 500)[0], render(spec(STD, 500, seed=8), 500)[0])

    def test_field_order_does_not_change_values(self):
        a = render(spec(STD, 300, 'json'), 300)[0]; b = render(spec(list(reversed(STD)), 300, 'json'), 300)[0]
        ja, jb = json.loads(a), json.loads(b)
        self.assertEqual(ja, jb)  # same dicts, key order aside

    def test_csv_parses_and_types(self):
        out, r = render(spec(STD, 5000), 1500)
        rows = list(csv.reader(io.StringIO(out.decode())))
        self.assertEqual(len(rows), 5001); self.assertEqual(len(set(map(len, rows))), 1)
        h = rows[0]; col = lambda n: [x[h.index(n)] for x in rows[1:]]
        self.assertEqual(col('id'), [str(i) for i in range(1, 5001)])
        self.assertEqual(len(set(col('em'))), 5000)
        self.assertTrue(all(0 <= int(v) <= 99 for v in col('n')))
        self.assertTrue(all(0 <= float(v) <= 10 for v in col('x')))
        self.assertTrue(all(v in ('true', 'false') for v in col('b')))
        self.assertTrue(all('2000-01-01' <= v <= '2000-12-31' for v in col('d')))
        for v in col('u')[:200]:
            self.assertEqual(str(uuid.UUID(v)), v); self.assertEqual(uuid.UUID(v).version, 4)
        self.assertTrue(set(col('e')) <= {'a', 'b "q"', 'c\\d', "it's"})
        self.assertTrue(all(v.startswith("'+1 ") for v in col('ph')))  # international phone starts with + so the guard prefixes it
        empty = col('ci').count(''); self.assertTrue(800 < empty < 1200, empty)  # 20 percent nulls
        self.assertEqual(r.rows, 5000); self.assertEqual(r.bytes, len(out))

    def test_formula_guard_options(self):
        f = [fld(1, 'ph', 'phone', phoneFormat='international')]
        on = render(spec(f, 20), 20)[0].decode(); off = render(spec(f, 20, csvopt=dict(nullValue='', formulaGuard=False)), 20)[0].decode()
        self.assertIn("'+1", on); self.assertNotIn("'", off); self.assertIn('+1 ', off)
        col_off = [fld(1, 'ph', 'phone', phoneFormat='international', guard='off')]
        self.assertNotIn("'", render(spec(col_off, 20), 20)[0].decode())
        enum = [fld(1, 'e', 'enum', values=['=cmd|x', '@a', '-1', 'ok'])]
        body = render(spec(enum, 400), 400)[0].decode()
        self.assertNotIn('"=cmd', body); self.assertIn("\"'=cmd|x\"", body)

    def test_null_token(self):
        f = [fld(1, 'n', 'integer', min=0, max=9, nullable=True, nullProbability=0.5), fld(2, 'c', 'city', nullable=True, nullProbability=0.5)]
        out = render(spec(f, 400, csvopt=dict(nullValue='NULL', formulaGuard=True)), 400)[0].decode()
        rows = list(csv.reader(io.StringIO(out)))[1:]
        self.assertTrue(any(r[0] == 'NULL' for r in rows) and any(r[1] == 'NULL' for r in rows))
        self.assertTrue(all(r[0] != '' and r[1] != '' for r in rows))

    def test_json_valid_and_nulls(self):
        out, _ = render(spec(STD, 3000, 'json'), 999)
        j = json.loads(out); self.assertEqual(len(j), 3000); self.assertEqual(list(j[0]), [f['name'] for f in STD])
        self.assertTrue(any(r['ci'] is None for r in j)); self.assertTrue(all(isinstance(r['b'], bool) for r in j))
        self.assertTrue(out.startswith(b'[\n{') and out.endswith(b'}\n]\n'))
        one = render(spec(STD, 1, 'json'), 1)[0]; self.assertEqual(len(json.loads(one)), 1)

    def test_json_escaping(self):
        vals = ['quote " here', 'back\\slash', 'unicode é ✓ 日本', '{"a":1}']
        j = json.loads(render(spec([fld(1, 'e', 'enum', values=vals)], 300, 'json'), 300)[0])
        self.assertEqual({r['e'] for r in j}, set(vals))

    def test_unique_integer_is_exact_permutation(self):
        f = [fld(1, 'n', 'integer', min=10, max=1009, unique=True)]
        j = [r['n'] for r in json.loads(render(spec(f, 1000, 'json'), 300)[0])]
        self.assertEqual(sorted(j), list(range(10, 1010)))
        self.assertNotEqual(j, sorted(j))
        f = [fld(1, 'n', 'integer', min=0, max=LIM['maxUniqueIntegerSpan'] - 1, unique=True)]
        j = [r['n'] for r in json.loads(render(spec(f, 20000, 'json'), 7000)[0])]
        self.assertEqual(len(set(j)), 20000)

    def test_distribution_sanity(self):
        f = [fld(1, 'b', 'boolean', trueProbability=0.3), fld(2, 'n', 'integer', min=0, max=9)]
        j = json.loads(render(spec(f, 50000, 'json'), 50000)[0])
        p = sum(r['b'] for r in j) / 50000; self.assertTrue(0.28 < p < 0.32, p)
        counts = [sum(1 for r in j if r['n'] == k) for k in range(10)]
        self.assertTrue(all(4500 < c < 5500 for c in counts), counts)

    def test_extremes(self):
        f = [fld(1, 'n', 'integer', min=-10 ** 12, max=10 ** 12), fld(2, 'x', 'float', min=-1e6, max=1e6, decimals=8), fld(3, 's', 'sequence', start=-10 ** 12, step=10 ** 6)]
        j = json.loads(render(spec(f, 1000, 'json'), 1000)[0])
        self.assertTrue(all(-10 ** 12 <= r['n'] <= 10 ** 12 for r in j)); self.assertEqual(j[-1]['s'], -10 ** 12 + 999 * 10 ** 6)

    def test_golden_digest(self):
        out, _ = render(spec(STD, 20000, 'csv', seed=2024), 6000)
        digest = hashlib.sha256(out).hexdigest()
        golden = open('tests/py/golden.txt').read().strip() if __import__('os').path.exists('tests/py/golden.txt') else None
        if golden is None:
            open('tests/py/golden.txt', 'w').write(digest); self.skipTest('golden digest created: ' + digest)
        self.assertEqual(digest, golden, 'engine output changed: bump STREAM_ID / ENGINE_VERSION deliberately and regenerate golden.txt')

    def test_validation_rejects(self):
        bad = [
            spec([fld(1, 'a b', 'city')]), spec([fld(1, 'a', 'city'), fld(2, 'A', 'city')]), spec([fld(1, 'a', 'nope')]), spec(STD, rows=0), spec(STD, rows=LIM['maxRows'] + 1),
            spec(STD, seed=-1), spec([fld(1, 'n', 'integer', min=5, max=1, unique=False)]), spec([fld(1, 'n', 'integer', min=0, max=5, unique=True)], rows=100),
            spec([fld(1, 'e', 'enum', values=['a', 'a'])]), spec([fld(1, 'e', 'enum', values=['a\nb'])]), spec([fld(1, 'd', 'date', min='2024-02-30', max='2024-12-31')]),
            spec([fld(1, 'x', 'float', min=0, max=1, decimals=9)]), spec([fld(1, 'n', 'integer', min=0, max=10 ** 13, unique=False)]), spec([fld(1, 'a', 'city', nullable=True, nullProbability=2)]),
            dict(version=2), spec(STD, fmt='xml'), spec(STD, csvopt=dict(nullValue='x', formulaGuard=True)), spec([fld(1, 'p', 'phone', phoneFormat='weird')]),
            spec([fld(0, 'a', 'city')]), spec([fld(1, 'n', 'integer', min=True, max=5, unique=False)]),
        ]
        for b in bad:
            with self.assertRaises(ValueError, msg=json.dumps(b)[:120]):
                e.validate_spec(b)

    def test_run_enforces_order(self):
        r = e.Run(json.dumps(spec(STD, 100)))
        with self.assertRaises(ValueError): r.next(50, 10)
        r.next(0, 100)
        with self.assertRaises(ValueError): r.next(100, 1)

    def test_preview_matches_export_prefix(self):
        sp = spec(STD, 500, 'json'); p = json.loads(e.preview(json.dumps(sp), 5)); full = json.loads(render(sp, 500)[0])
        self.assertEqual(len(p['rows']), 5)
        for i in range(5): self.assertEqual(p['rows'][i], [full[i][c] for c in p['columns']])


if __name__ == '__main__':
    unittest.main(verbosity=1)
