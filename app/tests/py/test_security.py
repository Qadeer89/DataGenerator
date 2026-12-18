"""Hostile input tests for the engine and writers. Run: python -I tests/py/test_security.py"""
import csv, io, json, sqlite3, sys, time, unittest, zipfile
import xml.etree.ElementTree as ET
sys.path.insert(0, 'public/py'); sys.path.insert(0, 'tests/py')
import tdg_engine as e
from test_engine import fld, spec, table, spec2, render_all
from test_formats import with_fmt

HOSTILE = ["'; DROP TABLE t; --", '"><script>alert(1)</script>', '=cmd|\' /C calc\'!A0', '+1+1', '-2+3', '@SUM(A1)', 'a\\\'; SELECT 1; --', '$(rm -rf /)', '{{7*7}}', '${x}', ']]>&amp;', 'NULL', '\u202egnp.exe']


def values_spec(rows=400):
    return spec([fld(1, 'id', 'sequence', start=1, step=1), fld(2, 'v', 'enum', values=HOSTILE)], rows)


def expected(rows=400):
    return [r['v'] for r in json.loads(render_all(with_fmt(values_spec(rows), 'json'))[0][0])]


class Injection(unittest.TestCase):
    def test_all_hostile_values_are_used(self):
        self.assertEqual(set(expected()), set(HOSTILE))

    def test_sql_values_are_stored_as_text(self):
        out = render_all(with_fmt(values_spec(), 'sql'))[0][0].decode()
        con = sqlite3.connect(':memory:'); con.executescript(out)
        self.assertEqual([r[0] for r in con.execute('SELECT v FROM t ORDER BY id')], expected())
        self.assertEqual(con.execute("SELECT COUNT(*) FROM sqlite_master WHERE type='table'").fetchone()[0], 1)

    def test_csv_and_tsv_formulas_are_neutralised(self):
        for fmt, delim in (('csv', ','), ('tsv', '\t')):
            out = render_all(with_fmt(values_spec(), fmt))[0][0].decode()
            cells = [r[1] for r in list(csv.reader(io.StringIO(out), delimiter=delim))[1:]]
            self.assertFalse([c for c in cells if c[:1] in '=+-@'], fmt)
            self.assertEqual([c[1:] if c[:1] == "'" and c[1:2] in '=+-@' else c for c in cells], expected(), fmt)

    def test_xlsx_has_no_formula_cells(self):
        import openpyxl
        ws = openpyxl.load_workbook(io.BytesIO(render_all(with_fmt(values_spec(), 'xlsx'))[0][0])).active
        cells = [row[1] for row in list(ws.iter_rows())[1:]]
        self.assertEqual({c.data_type for c in cells} - {'s', 'inlineStr'}, set())
        self.assertEqual([c.value for c in cells], expected())

    def test_markup_and_json_formats_round_trip(self):
        x = ET.fromstring(render_all(with_fmt(values_spec(), 'xml'))[0][0])
        self.assertEqual([r.find('v').text for r in x], expected())
        lines = render_all(with_fmt(values_spec(), 'ndjson'))[0][0].decode().split('\n')[:-1]
        self.assertEqual([json.loads(line)['v'] for line in lines], expected())


class Names(unittest.TestCase):
    def test_reserved_and_path_like_names_are_refused(self):
        for bad in ('__proto__', 'constructor', 'prototype', '../x', 'a/b', 'a.b', 'x y', ''):
            for sp in (spec2([table(1, bad, [fld(1, 'c', 'city')], 5)]), spec([fld(1, bad, 'city')], 5)):
                with self.assertRaises(ValueError, msg=repr(bad)):
                    e.validate_spec(sp)

    def test_windows_device_names_get_a_safe_file_name(self):
        sp = spec2([table(1, 'CON', [fld(1, 'c', 'city')], 5), table(2, 'nul', [fld(1, 'c', 'city')], 5), table(3, 'ok', [fld(1, 'c', 'city')], 5)])
        outs, r = render_all(sp)
        self.assertEqual(sorted(x['file'] for x in r.entries), ['CON-table.csv', 'nul-table.csv', 'ok.csv'])


class Exhaustion(unittest.TestCase):
    def test_oversized_requests_are_refused_quickly(self):
        bad = [spec([fld(1, 'c', 'city')], 10**12), spec([fld(1, 'v', 'enum', values=['a'] * 100_000)], 5), spec([fld(i, f'c{i}', 'city') for i in range(1, 500)], 5),
               spec([fld(1, 's', 'sentence', minWords=1, maxWords=10**9)], 5)]
        for p in ('(a+)+$', 'A{100000000}', '#' * 5000, '{{{{{{', 'A{1,1000}{1,1000}{1,1000}'):
            bad.append(spec([fld(1, 'p', 'pattern', pattern=p)], 5))
        for i, sp in enumerate(bad):
            t = time.perf_counter()
            try:
                out = render_all(sp)[0][0]
                self.assertLess(len(out), 100_000, i)   # accepted as a harmless literal template: output must stay small
            except ValueError:
                pass
            self.assertLess(time.perf_counter() - t, 2, i)


if __name__ == '__main__':
    unittest.main(verbosity=1)
