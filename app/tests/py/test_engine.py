"""Independent engine tests, run with native CPython (the same module runs inside Pyodide).
python -I tests/py/test_engine.py   (needs numpy + pyarrow)"""
import csv, hashlib, io, json, os, sys, unittest, uuid
sys.path.insert(0, 'public/py')
import numpy as np
import tdg_engine as e

e.configure(open('src/lib/limits.json').read())
LIM = json.load(open('src/lib/limits.json'))
G = dict(nullable=False, nullProbability=0, guard='default')


def fld(i, name, ty, **kw):
    return dict(id=i, name=name, type=ty, **{**G, **kw})


def table(tid, name, fields, rows=1000, **kw):
    return dict(id=tid, name=name, rows=rows, fields=fields, **kw)


def spec2(tables, fmt='csv', seed=7, csvopt=None):
    return dict(version=2, seed=seed, format=fmt, csv=csvopt or dict(nullValue='', formulaGuard=True), tables=tables)


def spec(fields, rows=1000, fmt='csv', seed=7, csvopt=None):
    return spec2([table(1, 't', fields, rows)], fmt, seed, csvopt)


def render_all(sp, chunk=50000):
    r = e.Run(json.dumps(sp)); outs = []
    for ti, en in enumerate(r.entries):
        if en['static']:
            outs.append(r.static_bytes(ti)); continue
        total = en['rows']; out = b''
        for s in range(0, total, chunk):
            out += r.next(ti, s, min(chunk, total - s))
        outs.append(out)
    return outs, r


def render(sp, chunk):
    outs, r = render_all(sp, chunk)
    return outs[0], r


def parse_csv(b):
    rows = list(csv.reader(io.StringIO(b.decode())))
    return rows[0], rows[1:]


STD = [fld(1, 'id', 'sequence', start=1, step=1), fld(2, 'n', 'integer', min=0, max=99, unique=False), fld(3, 'x', 'float', min=0, max=10, decimals=2),
       fld(4, 'b', 'boolean', trueProbability=0.3), fld(5, 'd', 'date', min='2000-01-01', max='2000-12-31'), fld(6, 'u', 'uuid'),
       fld(7, 'e', 'enum', values=['a', 'b "q"', 'c\\d', "it's"]), fld(8, 'fn', 'first_name'), fld(9, 'em', 'email', unique=True),
       fld(10, 'ph', 'phone', phoneFormat='international'), fld(11, 'ci', 'city', nullable=True, nullProbability=0.2), fld(12, 'pc', 'postal_code'),
       fld(13, 'sa', 'street_address'), fld(14, 'co', 'country'), fld(15, 'ln', 'last_name'), fld(16, 'full', 'full_name')]


class Phase1Compat(unittest.TestCase):
    def test_chunk_size_independence(self):
        for fmt in ('csv', 'json'):
            outs = {render(spec(STD, 25000, fmt), c)[0] for c in (1000, 7000, 10000, 33333, 50000)}
            self.assertEqual(len(outs), 1, fmt)

    def test_seed_changes_output(self):
        self.assertNotEqual(render(spec(STD, 500), 500)[0], render(spec(STD, 500, seed=8), 500)[0])

    def test_field_order_does_not_change_values(self):
        a = render(spec(STD, 300, 'json'), 300)[0]; b = render(spec(list(reversed(STD)), 300, 'json'), 300)[0]
        self.assertEqual(json.loads(a), json.loads(b))

    def test_csv_parses_and_types(self):
        out, r = render(spec(STD, 5000), 1500)
        h, rows = parse_csv(out)
        self.assertEqual(len(rows), 5000); self.assertEqual(len(set(map(len, rows))), 1)
        col = lambda n: [x[h.index(n)] for x in rows]
        self.assertEqual(col('id'), [str(i) for i in range(1, 5001)])
        self.assertEqual(len(set(col('em'))), 5000)
        self.assertTrue(all(0 <= int(v) <= 99 for v in col('n')))
        self.assertTrue(all(0 <= float(v) <= 10 for v in col('x')))
        self.assertTrue(all('2000-01-01' <= v <= '2000-12-31' for v in col('d')))
        for v in col('u')[:200]:
            self.assertEqual(uuid.UUID(v).version, 4)
        self.assertTrue(set(col('e')) <= {'a', 'b "q"', 'c\\d', "it's"})
        self.assertTrue(800 < col('ci').count('') < 1200)
        self.assertEqual(r.done, [5000]); self.assertEqual(r.bytes, [len(out)])

    def test_formula_guard_options(self):
        f = [fld(1, 'ph', 'phone', phoneFormat='international')]
        on = render(spec(f, 20), 20)[0].decode(); off = render(spec(f, 20, csvopt=dict(nullValue='', formulaGuard=False)), 20)[0].decode()
        self.assertIn("'+1", on); self.assertNotIn("'", off)
        self.assertNotIn("'", render(spec([fld(1, 'ph', 'phone', phoneFormat='international', guard='off')], 20), 20)[0].decode())
        body = render(spec([fld(1, 'e', 'enum', values=['=cmd|x', '@a', '-1', 'ok'])], 400), 400)[0].decode()
        self.assertNotIn('"=cmd', body); self.assertIn("\"'=cmd|x\"", body)

    def test_null_token(self):
        f = [fld(1, 'n', 'integer', min=0, max=9, nullable=True, nullProbability=0.5), fld(2, 'c', 'city', nullable=True, nullProbability=0.5)]
        _, rows = parse_csv(render(spec(f, 400, csvopt=dict(nullValue='NULL', formulaGuard=True)), 400)[0])
        self.assertTrue(any(r[0] == 'NULL' for r in rows) and any(r[1] == 'NULL' for r in rows))
        self.assertTrue(all(r[0] != '' and r[1] != '' for r in rows))

    def test_json_valid_and_nulls(self):
        out, _ = render(spec(STD, 3000, 'json'), 999)
        j = json.loads(out); self.assertEqual(len(j), 3000); self.assertEqual(list(j[0]), [f['name'] for f in STD])
        self.assertTrue(any(r['ci'] is None for r in j)); self.assertTrue(out.startswith(b'[\n{') and out.endswith(b'}\n]\n'))
        self.assertEqual(len(json.loads(render(spec(STD, 1, 'json'), 1)[0])), 1)

    def test_json_escaping(self):
        vals = ['quote " here', 'back\\slash', 'unicode é ✓ 日本', '{"a":1}']
        j = json.loads(render(spec([fld(1, 'e', 'enum', values=vals)], 300, 'json'), 300)[0])
        self.assertEqual({r['e'] for r in j}, set(vals))

    def test_unique_integer_is_exact_permutation(self):
        j = [r['n'] for r in json.loads(render(spec([fld(1, 'n', 'integer', min=10, max=1009, unique=True)], 1000, 'json'), 300)[0])]
        self.assertEqual(sorted(j), list(range(10, 1010))); self.assertNotEqual(j, sorted(j))

    def test_golden_digest_unchanged_since_phase1(self):
        """Phase 1 output must be reproduced byte for byte by engine v2 for the same fields, seed and rows."""
        out, _ = render(spec(STD, 20000, 'csv', seed=2024), 6000)
        self.assertEqual(hashlib.sha256(out).hexdigest(), open('tests/py/golden.txt').read().strip())

    def test_validation_rejects(self):
        bad = [
            spec([fld(1, 'a b', 'city')]), spec([fld(1, 'a', 'city'), fld(2, 'A', 'city')]), spec([fld(1, 'a', 'nope')]), spec(STD, rows=0), spec(STD, rows=LIM['maxRows'] + 1),
            spec(STD, seed=-1), spec([fld(1, 'n', 'integer', min=5, max=1, unique=False)]), spec([fld(1, 'n', 'integer', min=0, max=5, unique=True)], rows=100),
            spec([fld(1, 'e', 'enum', values=['a', 'a'])]), spec([fld(1, 'e', 'enum', values=['a\nb'])]), spec([fld(1, 'd', 'date', min='2024-02-30', max='2024-12-31')]),
            spec([fld(1, 'x', 'float', min=0, max=1, decimals=9)]), spec([fld(1, 'n', 'integer', min=0, max=10 ** 13, unique=False)]), spec([fld(1, 'a', 'city', nullable=True, nullProbability=2)]),
            dict(version=1), spec(STD, fmt='yaml'), spec(STD, csvopt=dict(nullValue='x', formulaGuard=True)), spec([fld(1, 'p', 'phone', phoneFormat='weird')]),
            spec([fld(0, 'a', 'city')]), spec([fld(1, 'n', 'integer', min=True, max=5, unique=False)]),
        ]
        for b in bad:
            with self.assertRaises(ValueError, msg=json.dumps(b)[:120]):
                e.validate_spec(b)

    def test_run_enforces_order(self):
        r = e.Run(json.dumps(spec(STD, 100)))
        with self.assertRaises(ValueError): r.next(0, 50, 10)
        r.next(0, 0, 100)
        with self.assertRaises(ValueError): r.next(0, 100, 1)

    def test_preview_matches_export_prefix(self):
        sp = spec(STD, 500, 'json'); p = json.loads(e.preview(json.dumps(sp), 1, 5)); full = json.loads(render(sp, 500)[0])
        for i in range(5): self.assertEqual(p['rows'][i], [full[i][c] for c in p['columns']])


class NewTypes(unittest.TestCase):
    def j(self, fields, rows=3000):
        return json.loads(render(spec(fields, rows, 'json'), 1200)[0])

    def test_pattern(self):
        j = self.j([fld(1, 'p', 'pattern', pattern='ORD-{n:6}-{A:3}{d:2-4}-{{x}}', unique=True)])
        import re
        for i, r in enumerate(j):
            self.assertRegex(r['p'], r'^ORD-%06d-[A-Z]{3}\d{2,4}-\{x\}$' % (i + 1))
        self.assertEqual(len({r['p'] for r in j}), 3000)
        self.assertGreater(len({len(r['p']) for r in j}), 2)  # variable length is really variable
        j = self.j([fld(1, 'p', 'pattern', pattern='{X:8}'), fld(2, 'q', 'pattern', pattern='{w:3}{a}{W:2}')])
        self.assertTrue(all(re.fullmatch(r'[0-9A-F]{8}', r['p']) and re.fullmatch(r'[a-z0-9]{3}[a-z][A-Z0-9]{2}', r['q']) for r in j))

    def test_pattern_shared_vectors(self):
        v = json.load(open('tests/pattern-vectors.json'))
        for c in v['valid']:
            self.assertEqual(e.pattern_has_row_number(c['p']), c['num'], c['p'])
        for p in v['invalid']:
            with self.assertRaises(ValueError, msg=repr(p)): e.parse_pattern(p)

    def test_pattern_rejects(self):
        for p in ['', 'abc', '{d', '}', '{z}', '{d:0}', '{d:33}', '{d:5-2}', '{n:13}', '{d:a}', '{d:2-}', '{w:32}{w:32}{w:1}', 'x' * 120 + '{d}', '{d}' * 31]:
            with self.assertRaises(ValueError, msg=p): e.parse_pattern(p)
        with self.assertRaises(ValueError): e.validate_spec(spec([fld(1, 'p', 'pattern', pattern='{d:4}', unique=True)]))

    def test_distributions(self):
        n = 40000
        mid = lambda d, **kw: np.array([r['x'] for r in self.j([fld(1, 'x', 'float', min=0, max=100, decimals=6, distribution=d, **kw)], n)])
        u, b, lo, hi = mid('uniform'), mid('bell'), mid('skew_low', skew=3), mid('skew_high', skew=3)
        self.assertTrue(48 < u.mean() < 52); self.assertTrue(48 < b.mean() < 52)
        self.assertLess(b.std(), 12); self.assertGreater(u.std(), 27)   # bell is narrower than uniform (28.9)
        self.assertLess(lo.mean(), 30); self.assertGreater(hi.mean(), 70)
        self.assertTrue(all(0 <= v <= 100 for v in np.concatenate([u, b, lo, hi])))
        ints = [r['n'] for r in self.j([fld(1, 'n', 'integer', min=1, max=10, distribution='skew_low', skew=2)], n)]
        self.assertEqual(set(ints), set(range(1, 11))); self.assertGreater(ints.count(1), ints.count(10) * 3)

    def test_weighted_enum(self):
        j = self.j([fld(1, 'e', 'enum', values=['a', 'b', 'c'], weights=[6, 3, 1])], 30000)
        c = {k: sum(1 for r in j if r['e'] == k) / 30000 for k in 'abc'}
        self.assertTrue(0.57 < c['a'] < 0.63 and 0.27 < c['b'] < 0.33 and 0.08 < c['c'] < 0.12, c)
        j = self.j([fld(1, 'e', 'enum', values=['a', 'b'], weights=[0, 1])], 500)
        self.assertEqual({r['e'] for r in j}, {'b'})

    def test_other_types(self):
        j = self.j([fld(1, 'dt', 'datetime', min='2020-01-01T00:00:00', max='2020-01-02T00:00:00'), fld(2, 'co', 'company'), fld(3, 'jt', 'job_title'), fld(4, 'un', 'username', unique=True),
                    fld(5, 'ur', 'url'), fld(6, 'ip', 'ipv4'), fld(7, 's', 'sentence', minWords=3, maxWords=8)])
        import re
        for i, r in enumerate(j):
            self.assertRegex(r['dt'], r'^2020-01-0[12]T\d\d:\d\d:\d\d$'); self.assertTrue('2020-01-01T00:00:00' <= r['dt'] <= '2020-01-02T00:00:00')
            self.assertRegex(r['co'], r'^\w+ \w+ [\w ]+$'); self.assertTrue(r['un'].endswith(str(i + 1)))
            self.assertRegex(r['ur'], r'^https://[a-z]+\.example\.com/[a-z]+/\d+$'); self.assertRegex(r['ip'], r'^(192\.0\.2|198\.51\.100|203\.0\.113)\.\d{1,3}$')
            self.assertTrue(3 <= len(r['s'].split()) <= 8 and r['s'][0].isupper())
        self.assertEqual(len({r['un'] for r in j}), len(j))
        csvout = render(spec([fld(1, 'dt', 'datetime', min='2020-01-01T00:00:00', max='2020-01-02T00:00:00')], 3), 3)[0].decode()
        self.assertRegex(csvout.splitlines()[1], r'^"?2020-01-0\d \d\d:\d\d:\d\d"?$')

    def test_rules(self):
        f = [fld(1, 'id', 'sequence', start=1, step=1), fld(2, 'st', 'enum', values=['active', 'closed']),
             fld(3, 'n', 'integer', min=0, max=100, rules=[dict(when=dict(field=2, op='eq', value='closed'), then=dict(action='set_value', value=-1))]),
             fld(4, 'c', 'city', nullable=False, rules=[dict(when=dict(field=2, op='in', value=['closed', 'x']), then=dict(action='set_null')),
                                                         dict(when=dict(field=3, op='ge', value=90), then=dict(action='set_value', value='HIGH'))])]
        j = self.j(f, 4000)
        for r in j:
            if r['st'] == 'closed': self.assertEqual(r['n'], -1); self.assertIsNone(r['c'])
            elif r['n'] >= 90: self.assertEqual(r['c'], 'HIGH')
        self.assertTrue(any(r['st'] == 'closed' for r in j) and any(r['n'] >= 90 for r in j if r['st'] == 'active'))
        bad = [
            [fld(1, 'id', 'sequence', start=1, step=1, rules=[dict(when=dict(field=1, op='is_null'), then=dict(action='set_null'))])],
            [fld(1, 'a', 'city', rules=[dict(when=dict(field=2, op='eq', value='x'), then=dict(action='set_null'))]), fld(2, 'b', 'city')],  # forward reference
            [fld(1, 'a', 'integer', min=0, max=9), fld(2, 'b', 'integer', min=0, max=9, rules=[dict(when=dict(field=1, op='eq', value='x'), then=dict(action='set_null'))])],
            [fld(1, 'a', 'integer', min=0, max=9), fld(2, 'b', 'integer', min=0, max=9, rules=[dict(when=dict(field=1, op='eq', value=1), then=dict(action='set_value', value=1.5))])],
            [fld(1, 'a', 'integer', min=0, max=9), fld(2, 'b', 'integer', min=0, max=9, rules=[dict(when=dict(field=1, op='nope'), then=dict(action='set_null'))])],
        ]
        for b in bad:
            with self.assertRaises(ValueError): e.validate_spec(spec(b))
        too_many = [fld(1, 'a', 'integer', min=0, max=9), fld(2, 'b', 'integer', min=0, max=9, rules=[dict(when=dict(field=1, op='eq', value=1), then=dict(action='set_null'))] * 6)]
        with self.assertRaises(ValueError): e.validate_spec(spec(too_many))


def shop(customers=500, order_count=None, fmt='csv', seed=11, skew=1, nullable_fk=False):
    cust = table(1, 'customers', [fld(1, 'id', 'sequence', start=1, step=1), fld(2, 'name', 'full_name'), fld(3, 'email', 'email', unique=True),
                                  fld(4, 'signup', 'date', min='2020-01-01', max='2022-12-31'), fld(5, 'country', 'country')], customers)
    order_count = order_count or dict(mode='range', min=1, max=9)
    orders = table(2, 'orders', [
        fld(1, 'order_id', 'pattern', pattern='ORD-{n:7}', unique=True),
        fld(2, 'customer_id', 'reference', table=1, field=1, skew=skew, nullable=nullable_fk, nullProbability=0.1 if nullable_fk else 0),
        fld(3, 'customer_email', 'lookup', via=2, field=3),
        fld(4, 'customer_signup', 'lookup', via=2, field=4),
        fld(5, 'ordered_on', 'date', min='2020-01-01', max='2024-12-31', after=dict(field=4, maxGapDays=400)),
        fld(6, 'total', 'float', min=5, max=500, decimals=2, distribution='skew_low', skew=2),
    ], 0, perParent=dict(parent=1, via=2, count=order_count))
    del orders['rows']
    return spec2([orders, cust], fmt, seed)   # deliberately listed child first: output order must still be parents first


class MultiTable(unittest.TestCase):
    def test_parents_first_and_fk_integrity(self):
        outs, r = render_all(shop(), 700)
        self.assertEqual([r.ctx.T[t]['name'] for t in r.order], ['customers', 'orders'])
        ch, cr = parse_csv(outs[0]); oh, orow = parse_csv(outs[1])
        ids = {x[0] for x in cr}; self.assertEqual(len(ids), 500)
        fk = [x[oh.index('customer_id')] for x in orow]
        self.assertTrue(all(v in ids for v in fk))
        counts = {}
        for v in fk: counts[v] = counts.get(v, 0) + 1
        self.assertEqual(set(counts), ids)                           # every customer has orders (min is 1)
        self.assertTrue(all(1 <= c <= 9 for c in counts.values()))
        self.assertEqual(len(orow), r.plan.rows[2])
        self.assertEqual(fk, sorted(fk, key=int))                    # per-parent rows are emitted grouped by parent
        self.assertEqual(len({x[0] for x in orow}), len(orow))       # unique order ids

    def test_lookup_and_date_after_match_parent(self):
        outs, _ = render_all(shop(), 900)
        _, cr = parse_csv(outs[0]); oh, orow = parse_csv(outs[1])
        cust = {x[0]: x for x in cr}
        for x in orow:
            c = cust[x[oh.index('customer_id')]]
            self.assertEqual(x[oh.index('customer_email')], c[2]); self.assertEqual(x[oh.index('customer_signup')], c[3])
            self.assertGreaterEqual(x[oh.index('ordered_on')], c[3])
            gap = (np.datetime64(x[oh.index('ordered_on')]) - np.datetime64(c[3])).astype(int); self.assertTrue(0 <= gap <= 400)

    def test_chunk_size_independent_and_json(self):
        for fmt in ('csv', 'json'):
            a, _ = render_all(shop(fmt=fmt), 100); b, _ = render_all(shop(fmt=fmt), 7777)
            self.assertEqual(a, b)
        o, _ = render_all(shop(fmt='json'), 5000)
        self.assertEqual(len(json.loads(o[0])), 500); orders = json.loads(o[1]); ids = {c['id'] for c in json.loads(o[0])}
        self.assertTrue(all(x['customer_id'] in ids for x in orders))

    def test_fixed_and_weighted_counts(self):
        outs, r = render_all(shop(customers=300, order_count=dict(mode='fixed', n=4)), 500)
        self.assertEqual(r.plan.rows[2], 1200)
        outs, r = render_all(shop(customers=3000, order_count=dict(mode='weighted', values=[0, 1, 5], weights=[1, 1, 2])), 5000)
        _, orow = parse_csv(outs[1]); per = {}
        for x in orow: per[x[1]] = per.get(x[1], 0) + 1
        zero = 3000 - len(per); self.assertTrue(600 < zero < 900, zero)          # about 25 percent of parents get zero children
        self.assertTrue(set(per.values()) <= {1, 5})

    def test_skewed_references(self):
        sp = shop(customers=1000, order_count=None)
        orders = sp['tables'][0]; orders.pop('perParent'); orders['rows'] = 20000
        orders['fields'][1]['skew'] = 3
        outs, _ = render_all(sp, 4000)
        oh, orow = parse_csv(outs[1]); fk = np.array([int(x[1]) for x in orow])
        self.assertTrue(fk.min() >= 1 and fk.max() <= 1000); self.assertLess(fk.mean(), 400)   # popular low ids
        self.assertTrue(set(map(str, fk)) <= {str(i) for i in range(1, 1001)})

    def test_nullable_fk_gives_null_lookup(self):
        sp = shop(customers=200, nullable_fk=True); orders = sp['tables'][0]; orders.pop('perParent'); orders['rows'] = 3000
        outs, _ = render_all(sp, 1000); j = None
        sp['format'] = 'json'; outs, _ = render_all(sp, 1000); orders = json.loads(outs[1])
        nulls = [o for o in orders if o['customer_id'] is None]
        self.assertTrue(150 < len(nulls) < 450); self.assertTrue(all(o['customer_email'] is None and o['ordered_on'] is None for o in nulls))
        self.assertTrue(all(o['customer_email'] is not None for o in orders if o['customer_id'] is not None))

    def test_three_level_chain(self):
        a = table(1, 'a', [fld(1, 'id', 'sequence', start=1, step=1)], 20)
        b = table(2, 'b', [fld(1, 'id', 'uuid'), fld(2, 'a_id', 'reference', table=1, field=1)], 0, perParent=dict(parent=1, via=2, count=dict(mode='fixed', n=3))); del b['rows']
        c = table(3, 'c', [fld(1, 'id', 'sequence', start=100, step=5), fld(2, 'b_id', 'reference', table=2, field=1), fld(3, 'a_id', 'lookup', via=2, field=2)], 0,
                  perParent=dict(parent=2, via=2, count=dict(mode='range', min=1, max=2))); del c['rows']
        outs, r = render_all(spec2([c, b, a], 'json'), 40)
        A, B, C = (json.loads(o) for o in outs)
        self.assertEqual([len(A), len(B)], [20, 60]); self.assertTrue(60 <= len(C) <= 120)
        bmap = {x['id']: x['a_id'] for x in B}
        self.assertTrue(all(bmap[x['b_id']] == x['a_id'] for x in C))

    def test_many_to_many_unique_pairs(self):
        s = table(1, 'students', [fld(1, 'id', 'sequence', start=1, step=1)], 40)
        c = table(2, 'courses', [fld(1, 'id', 'sequence', start=1, step=1)], 25)
        en = table(3, 'enrollments', [fld(1, 'student_id', 'reference', table=1, field=1), fld(2, 'course_id', 'reference', table=2, field=1)], 1000, uniquePair=[1, 2])
        o, _ = render_all(spec2([en, s, c], 'json'), 300)
        pairs = [(x['student_id'], x['course_id']) for x in json.loads(o[2])]
        self.assertEqual(len(pairs), len(set(pairs)))
        self.assertEqual(set(pairs), {(i, j) for i in range(1, 41) for j in range(1, 26)})   # 40 x 25 = 1000: every pair exactly once
        en['rows'] = 300
        o, _ = render_all(spec2([en, s, c], 'json'), 77)
        pairs = [(x['student_id'], x['course_id']) for x in json.loads(o[2])]
        self.assertEqual((len(pairs), len(set(pairs))), (300, 300)); self.assertGreater(len({p[0] for p in pairs}), 30)
        en['rows'] = 1001
        with self.assertRaises(ValueError): e.validate_spec(spec2([en, s, c]))

    def test_structural_rejections(self):
        a = table(1, 'a', [fld(1, 'id', 'sequence', start=1, step=1), fld(2, 'b_id', 'reference', table=2, field=1)], 10)
        b = table(2, 'b', [fld(1, 'id', 'sequence', start=1, step=1), fld(2, 'a_id', 'reference', table=1, field=1)], 10)
        with self.assertRaises(ValueError, msg='cycle'): e.validate_spec(spec2([a, b]))
        selfref = table(1, 'a', [fld(1, 'id', 'sequence', start=1, step=1), fld(2, 'p', 'reference', table=1, field=1)], 10)
        with self.assertRaises(ValueError, msg='self reference'): e.validate_spec(spec2([selfref]))
        par = table(1, 'p', [fld(1, 'id', 'sequence', start=1, step=1), fld(2, 'x', 'integer', min=0, max=9)], 10)
        for tgt in (2, 99):
            ch = table(2, 'c', [fld(1, 'p_id', 'reference', table=1, field=tgt)], 10)
            with self.assertRaises(ValueError, msg=f'bad target {tgt}'): e.validate_spec(spec2([par, ch]))
        nullable_key = table(1, 'p', [fld(1, 'id', 'integer', min=1, max=100, unique=True, nullable=True, nullProbability=0.1)], 10)
        with self.assertRaises(ValueError): e.validate_spec(spec2([nullable_key, table(2, 'c', [fld(1, 'p_id', 'reference', table=1, field=1)], 10)]))
        with self.assertRaises(ValueError): e.validate_spec(spec2([par, par]))                           # duplicate table id
        dup = dict(par, id=2); with_name = spec2([par, dup])
        with self.assertRaises(ValueError): e.validate_spec(with_name)                                   # duplicate table name
        big = table(1, 'p', [fld(1, 'id', 'sequence', start=1, step=1)], 10)
        ch = table(2, 'c', [fld(1, 'p_id', 'reference', table=1, field=1)], 0, perParent=dict(parent=1, via=1, count=dict(mode='fixed', n=LIM['maxPerParent']))); del ch['rows']
        big['rows'] = 2000
        with self.assertRaises(ValueError, msg='2M child rows > maxRows'): e.validate_spec(spec2([big, ch]))
        many = [table(i, f't{i}', [fld(1, 'id', 'sequence', start=1, step=1)], LIM['maxRows']) for i in range(1, 5)]
        with self.assertRaises(ValueError, msg='total rows'): e.validate_spec(spec2(many))
        with self.assertRaises(ValueError): e.validate_spec(spec2([par] * 1 + [table(i, f'x{i}', [fld(1, 'a', 'city')], 1) for i in range(2, 13)]))   # too many tables

    def test_words_at_random_access_matches_sequential(self):
        seq = e.words_at(5, 2, 3, 0, np.arange(0, 35000, dtype=np.int64), 2)
        idx = np.array([34999, 0, 10000, 9999, 20001, 20001, 5], dtype=np.int64)
        np.testing.assert_array_equal(e.words_at(5, 2, 3, 0, idx, 2), seq[idx])

    def test_preview_of_child_table(self):
        sp = shop(); p = json.loads(e.preview(json.dumps(sp), 2, 6))
        self.assertEqual(len(p['rows']), 6); self.assertGreater(p['totalRows'], 500)
        full, _ = render_all(dict(sp, format='json'), 1000); orders = json.loads(full[1])
        for i in range(6): self.assertEqual(p['rows'][i], [orders[i][c] for c in p['columns']])
        info = json.loads(e.plan_info(json.dumps(sp))); self.assertEqual([t['name'] for t in info['tables']], ['customers', 'orders'])

    def test_multi_table_golden_digest(self):
        outs, _ = render_all(shop(customers=2000, seed=99), 3000)
        d = hashlib.sha256(b''.join(outs)).hexdigest()
        path = 'tests/py/golden_multi.txt'
        if not os.path.exists(path):
            with open(path, 'w') as fh: fh.write(d)
            self.skipTest('golden created ' + d)
        self.assertEqual(d, open(path).read().strip(), 'engine output changed: bump ENGINE_VERSION deliberately and regenerate')


class EmailFromName(unittest.TestCase):
    """An email or username can be built from the name columns of the same row (nameFrom)."""

    def people(self, extra, rows=800):
        base = [fld(1, 'id', 'sequence', start=1, step=1), fld(2, 'first', 'first_name'), fld(3, 'last', 'last_name'), fld(4, 'name', 'full_name')]
        return spec(base + extra, rows)

    def test_email_matches_first_and_last(self):
        h, rows = parse_csv(render(self.people([fld(5, 'email', 'email', unique=True, nameFrom=dict(first=2, last=3))]), 300)[0])
        for r in rows:
            local = r[h.index('email')].split('@')[0]
            self.assertEqual(local, f"{r[h.index('first')].lower()}.{r[h.index('last')].lower()}.{r[h.index('id')]}")

    def test_email_matches_full_name(self):
        h, rows = parse_csv(render(self.people([fld(5, 'email', 'email', unique=True, nameFrom=dict(full=4))]), 300)[0])
        for r in rows:
            local = r[h.index('email')].split('@')[0]
            self.assertEqual(local, f"{r[h.index('name')].lower().replace(' ', '.')}.{r[h.index('id')]}")

    def test_username_matches_name(self):
        h, rows = parse_csv(render(self.people([fld(5, 'user', 'username', unique=True, nameFrom=dict(first=2, last=3))]), 300)[0])
        for r in rows:
            self.assertEqual(r[h.index('user')], f"{r[h.index('first')].lower()}{r[h.index('last')][0].lower()}{r[h.index('id')]}")

    def test_without_link_output_is_unchanged(self):
        a = render(self.people([fld(5, 'email', 'email', unique=True)]), 300)[0]
        b = render(self.people([fld(5, 'email', 'email', unique=True, nameFrom=None)]), 300)[0]
        self.assertEqual(a, b)
        h, rows = parse_csv(a)
        self.assertTrue(any(r[h.index('email')].split('.')[0] != r[h.index('first')].lower() for r in rows))

    def test_rule_changed_name_flows_into_email_and_nulls_fall_back(self):
        rules = [dict(when=dict(field=1, op='le', value=5), then=dict(action='set_value', value="O'Brien-Smith"))]
        first = fld(2, 'first', 'first_name', rules=rules, nullable=True, nullProbability=0.3)
        sp = spec([fld(1, 'id', 'sequence', start=1, step=1), first, fld(3, 'last', 'last_name'), fld(4, 'email', 'email', unique=True, nameFrom=dict(first=2, last=3))], 400)
        h, rows = parse_csv(render(sp, 400)[0])
        for r in rows:
            local = r[h.index('email')].split('@')[0]
            self.assertRegex(local, r'^[a-z0-9]+\.[a-z0-9]+\.\d+$')           # no apostrophe, hyphen or empty part
            if int(r[0]) <= 5:
                self.assertTrue(local.startswith('obriensmith.'))
            elif r[h.index('first')] != '':
                self.assertTrue(local.startswith(r[h.index('first')].lower() + '.'))

    def test_chunk_size_independent(self):
        sp = self.people([fld(5, 'email', 'email', unique=True, nameFrom=dict(first=2, last=3)), fld(6, 'user', 'username', nameFrom=dict(full=4))], 1000)
        self.assertEqual(render(sp, 100)[0], render(sp, 999)[0])

    def test_invalid_links_are_refused(self):
        bad = [dict(first=2), dict(first=2, last=2), dict(first=3, last=2), dict(full=2), dict(full=99), dict(first=2, last=3, full=4), dict(first=6, last=3), 'x']
        for nf in bad:
            with self.subTest(nf=nf), self.assertRaises(ValueError):
                e.validate_spec(self.people([fld(5, 'email', 'email', nameFrom=nf), fld(6, 'late', 'first_name')]))
        with self.assertRaises(ValueError):      # the name field must be listed before the email
            e.validate_spec(spec([fld(1, 'email', 'email', nameFrom=dict(full=2)), fld(2, 'name', 'full_name')]))
        e.validate_spec(self.people([fld(5, 'email', 'email', nameFrom=dict(full=4))]))


if __name__ == '__main__':
    unittest.main(verbosity=1)
