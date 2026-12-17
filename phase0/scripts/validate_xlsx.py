import sys, json, openpyxl
sys.path.insert(0, 'web/py')
import gen
path, rows = sys.argv[1], int(sys.argv[2])
wb = openpyxl.load_workbook(path, read_only=True); ws = wb["data"]
it = ws.iter_rows(values_only=True); header = next(it); n = 0; first = None; last = None
for r in it:
    n += 1; first = first or r; last = r
exp = gen.make_chunk(7, 0, rows)
out = {"openpyxl": openpyxl.__version__, "header": list(header) == exp.schema.names, "rows": n, "rows_ok": n == rows, "first_id": first[0], "last_id": last[0],
       "first_uuid_ok": first[1] == exp["uuid"][0].as_py(), "last_amount_ok": abs(float(last[7]) - exp["amount"][rows - 1].as_py()) < 1e-6,
       "excel_row_limit": 1048576, "sheet_max_row": ws.max_row}
print(json.dumps(out))
