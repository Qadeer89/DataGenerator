import time, json, io, sys
import numpy as np
import pyarrow as pa
import pyarrow.compute as pc
import pyarrow.parquet as pq
import gen

def timeit(fn, min_time=0.6, max_iter=60):
    fn()
    iters, t0 = 0, time.perf_counter()
    while True:
        fn(); iters += 1
        el = time.perf_counter() - t0
        if el >= min_time or iters >= max_iter:
            return el / iters

def rate(n, fn, **kw):
    return round(n / timeit(fn, **kw))

N = 50_000

def numpy_group():
    r = {}
    rng = np.random.Generator(np.random.Philox(key=12345))
    base = np.datetime64("1970-01-01")
    p = np.array([.5, .3, .15, .05]); cum = np.cumsum(p)
    bg = np.random.Philox(key=1)
    r["seq_int"] = rate(N, lambda: np.arange(N, dtype=np.int64))
    r["uniform_int(Generator.integers)"] = rate(N, lambda: rng.integers(1, 1_000_000, N))
    r["normal_float(Generator.normal)"] = rate(N, lambda: rng.normal(50, 10, N))
    r["date(random days)"] = rate(N, lambda: base + rng.integers(0, 20000, N).astype("timedelta64[D]"))
    r["weighted_choice(Generator.choice)"] = rate(N, lambda: rng.choice(4, size=N, p=p))
    r["weighted_choice(searchsorted)"] = rate(N, lambda: np.searchsorted(cum, rng.random(N)))
    r["null_mask"] = rate(N, lambda: rng.random(N) < 0.05)
    r["philox_random_raw"] = rate(N, lambda: bg.random_raw(N))
    r["own_transform_rint(raw)"] = rate(N, lambda: gen.rint(bg.random_raw(N), 0, 1000))
    return r

def string_group():
    r = {}
    names = [f"Name{i}" for i in range(5000)]
    pool = pa.array(names)
    idx = np.random.default_rng(1).integers(0, 5000, N)
    ids = np.arange(N)
    il, jl = idx.tolist(), ids.tolist()
    r["email_unique(python f-string loop)"] = rate(N, lambda: [f"{names[i].lower()}.{j}@example.com" for i, j in zip(il, jl)])
    def email_arrow():
        loc = pc.utf8_lower(pool.take(pa.array(idx)))
        return pc.binary_join_element_wise(pc.binary_join_element_wise(loc, pc.cast(pa.array(ids), pa.string()), pa.scalar(".")), pa.scalar("example.com"), pa.scalar("@"))
    r["email_unique(pyarrow compute)"] = rate(N, email_arrow)
    w = np.random.default_rng(2).integers(0, 2**63, (N, 2), dtype=np.uint64)
    wl = w.tolist()
    r["uuid(python f-string loop)"] = rate(N, lambda: [f"{a>>32:08x}-{(a>>16)&0xffff:04x}-{a&0xffff:04x}-{b>>48:04x}-{b&0xffffffffffff:012x}" for a, b in wl])
    r["uuid(numpy hex table + arrow)"] = rate(N, lambda: gen.uuid_strings(w))
    ph = np.random.default_rng(3).integers(0, 10000, N)
    r["phone_format(pyarrow compute)"] = rate(N, lambda: pc.binary_join_element_wise(pa.scalar("+92 300 000"), pc.utf8_lpad(pc.cast(pa.array(ph), pa.string()), 4, "0"), pa.scalar("")))
    return r

def faker_group():
    r = {}
    t = time.perf_counter()
    from faker import Faker
    r["import_faker_seconds"] = round(time.perf_counter() - t, 3)
    t = time.perf_counter(); f = Faker("en_US"); r["Faker_en_US_construct_seconds"] = round(time.perf_counter() - t, 3)
    f.seed_instance(1)
    for name in ["name", "address", "email", "company", "phone_number", "date_of_birth", "city"]:
        fn = getattr(f, name)
        r[f"faker.{name}"] = rate(300, lambda fn=fn: [fn() for _ in range(300)], min_time=0.5, max_iter=20)
    t = time.perf_counter(); pool = [f.name() for _ in range(5000)]; r["faker_pool_build_5000_seconds"] = round(time.perf_counter() - t, 3)
    return r

def serialize_group():
    r = {}
    tbl = gen.make_chunk(7, 0, N)
    r["make_chunk_10cols(generation only)"] = rate(N, lambda: gen.make_chunk(7, 0, N))
    r["csv(pyarrow write_csv, formula guard ON)"] = rate(N, lambda: gen.csv_bytes(tbl, guard=True))
    r["csv(pyarrow write_csv, guard OFF)"] = rate(N, lambda: gen.csv_bytes(tbl, guard=False))
    r["csv(pandas to_csv)"] = rate(N, lambda: gen.csv_bytes_pandas(tbl), min_time=0.8)
    r["ndjson(pandas to_json lines)"] = rate(N, lambda: gen.ndjson_bytes_pandas(tbl), min_time=0.8)
    r["sql_insert(pyarrow compute, batch 1000)"] = rate(N, lambda: gen.sql_bytes(tbl))
    small = tbl.slice(0, 5000)
    r["sql_insert(python loop, 5k rows)"] = rate(5000, lambda: gen.sql_bytes_python_loop(small), min_time=0.8)
    r["e2e generate+csv(guard ON)"] = rate(N, lambda: gen.csv_bytes(gen.make_chunk(7, 0, N)))
    r["e2e generate+sql"] = rate(N, lambda: gen.sql_bytes(gen.make_chunk(7, 0, N)))
    r["e2e generate+ndjson(pandas)"] = rate(N, lambda: gen.ndjson_bytes_pandas(gen.make_chunk(7, 0, N)), min_time=0.8)
    return r

def format_group():
    r = {}
    tbl = gen.make_chunk(7, 0, 200_000)
    def parquet(comp):
        def f():
            b = pa.BufferOutputStream()
            w = pq.ParquetWriter(b, tbl.schema, compression=comp)
            for i in range(0, 200_000, 50_000): w.write_table(tbl.slice(i, 50_000))
            w.close(); return b.getvalue().size
        return f
    for comp in ["none", "snappy", "zstd"]:
        try:
            f = parquet(comp); size = f(); r[f"parquet_{comp}(200k rows)"] = {"rows_per_s": rate(200_000, f, min_time=0.8, max_iter=5), "bytes": size}
        except Exception as e:
            r[f"parquet_{comp}"] = "ERROR " + str(e)[:150]
    try:
        import xlsxwriter
        small = tbl.slice(0, 20_000).to_pylist()
        def xlsx(constant):
            def f():
                bio = io.BytesIO(); wb = xlsxwriter.Workbook(bio, {"constant_memory": constant, "in_memory": True}); ws = wb.add_worksheet()
                for i, row in enumerate(small):
                    for j, v in enumerate(row.values()):
                        ws.write(i, j, str(v) if v is not None and not isinstance(v, (int, float)) else v)
                wb.close(); return len(bio.getvalue())
            return f
        for c in [True, False]:
            f = xlsx(c); size = f(); r[f"xlsx_constant_memory={c}(20k rows)"] = {"rows_per_s": rate(20_000, f, min_time=0.8, max_iter=3), "bytes": size}
    except Exception as e:
        r["xlsx"] = "ERROR " + str(e)[:150]
    return r

def run_all(groups=None):
    out = {"python": sys.version.split()[0], "numpy": np.__version__, "pyarrow": pa.__version__}
    fns = {"numpy": numpy_group, "strings": string_group, "faker": faker_group, "serialize": serialize_group, "formats": format_group}
    for g in (groups or fns):
        t = time.perf_counter()
        out[g] = fns[g]()
        out[g + "__group_seconds"] = round(time.perf_counter() - t, 1)
    return out

if __name__ == "__main__":
    print(json.dumps(run_all(sys.argv[1:] or None)))
