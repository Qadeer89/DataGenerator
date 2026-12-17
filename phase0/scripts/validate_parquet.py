import sys, json
sys.path.insert(0, 'web/py')
import numpy as np, pyarrow as pa, pyarrow.parquet as pq, duckdb, gen
path, rows = sys.argv[1], int(sys.argv[2])
pf = pq.ParquetFile(path); md = pf.metadata
out = {"pyarrow": pa.__version__, "num_rows": md.num_rows, "row_groups": md.num_row_groups, "columns": md.num_columns, "codec": md.row_group(0).column(0).compression,
       "schema": {f.name: str(f.type) for f in pf.schema_arrow}, "created_by": md.created_by}
con = duckdb.connect()
q = con.execute(f"select count(*), count(distinct uuid), min(id), max(id), round(sum(amount),2), count(*) filter (where city is null), min(created), max(created) from read_parquet('{path.replace(chr(92), '/')}')").fetchone()
out["duckdb_independent_reader"] = {"count": q[0], "distinct_uuid": q[1], "min_id": q[2], "max_id": q[3], "sum_amount": q[4], "null_city": q[5], "min_created": str(q[6]), "max_created": str(q[7])}
# native regeneration of the same logical data (chunk size is irrelevant for content)
tot_amount = 0.0; nulls = 0; uu = set()
for s in range(0, rows, 100_000):
    t = gen.make_chunk(7, s, min(100_000, rows - s)); tot_amount += float(np.sum(t["amount"].to_numpy())); nulls += t["city"].null_count
exp = round(tot_amount, 2)
out["matches_native_regen"] = {"sum_amount": abs(exp - q[4]) < 0.5, "null_city": nulls == q[5], "count": q[0] == rows, "distinct_uuid": q[1] == rows}
a = pf.read_row_group(0); b = gen.make_chunk(7, 0, a.num_rows)
out["first_row_group_equals_native"] = bool(a.equals(b))
last = pf.read_row_group(md.num_row_groups - 1); startl = md.num_rows - last.num_rows
out["last_row_group_equals_native"] = bool(last.equals(gen.make_chunk(7, startl, last.num_rows)))
print(json.dumps(out))
