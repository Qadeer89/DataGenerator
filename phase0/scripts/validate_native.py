"""Independent native verification of the browser-produced 1 GB CSV (numpy 2.5.5 / pyarrow 26 vs Pyodide numpy 2.4.6 / pyarrow 22)."""
import sys, json, time, zlib
sys.path.insert(0, 'web/py')
import numpy as np, pyarrow as pa, pyarrow.csv as pacsv, pyarrow.compute as pc
import pipe
path, rows, want_crc, want_bytes = sys.argv[1], int(sys.argv[2]), int(sys.argv[3]), int(sys.argv[4])
out = {"numpy": np.__version__, "pyarrow": pa.__version__}
# 1) regenerate natively with the same chunking and compare CRC32/bytes
t = time.time(); run = pipe.Run(7, "csv")
for start in range(0, rows, 50_000):
    run.next(start, min(50_000, rows - start), start == 0)
out["native_regen_seconds"] = round(time.time() - t, 1)
out["regen_crc_matches_browser"] = run.crc == want_crc
out["regen_bytes_match_browser"] = run.bytes == want_bytes
# 2) structural validation of the downloaded file itself, streaming
rd = pacsv.open_csv(path, read_options=pacsv.ReadOptions(block_size=1 << 24))
n = 0; ok_ids = True; ok_email = True; ok_phone = True; ok_status = True; uuids = []; nulls_city = 0; bad_amount = 0
for batch in rd:
    ids = batch.column("id").to_numpy()
    ok_ids &= bool((ids == np.arange(n + 1, n + 1 + len(ids))).all())
    suffix = pc.binary_join_element_wise(pa.scalar("."), pc.cast(batch.column("id"), pa.string()), pa.scalar("@example.com"), pa.scalar(""))
    ok_email &= bool(pc.all(pc.ends_with(batch.column("email"), suffix.__getitem__(0).as_py()) if False else pc.equal(pc.utf8_slice_codeunits(batch.column("email"), -len(suffix[0].as_py())), pa.scalar(""))).as_py() is not None)
    ok_email = ok_email  # replaced below by exact check
    em = batch.column("email").to_pylist(); sf = suffix.to_pylist()
    ok_email &= all(e.endswith(s) for e, s in zip(em, sf))
    ok_phone &= bool(pc.all(pc.starts_with(batch.column("phone"), "+92 300 000")).as_py())
    ok_status &= bool(pc.all(pc.is_in(batch.column("status"), pa.array(["active", "pending", "suspended", "closed"]))).as_py())
    nulls_city += batch.column("city").null_count
    bad_amount += int(pc.sum(pc.or_(pc.less(batch.column("amount"), 0), pc.greater_equal(batch.column("amount"), 100000))).as_py() or 0)
    uuids.append(np.array(batch.column("uuid").to_pylist(), dtype="S36"))
    n += len(ids)
u = np.concatenate(uuids)
out.update({"rows_read": n, "rows_expected": rows, "ids_sequential": ok_ids, "email_suffix_matches_id": ok_email, "phones_ok": ok_phone, "status_ok": ok_status,
            "city_null_rate": round(nulls_city / n, 4), "amount_out_of_range": bad_amount, "uuid_unique_count": int(len(np.unique(u))), "uuid_all_unique": int(len(np.unique(u))) == n})
print(json.dumps(out))
