"""Spike generation kernel (NOT production). Counter-based, block-deterministic, runs in CPython and Pyodide."""
import numpy as np
import pyarrow as pa
import pyarrow.compute as pc
import pyarrow.csv as pacsv

BLOCK = 10_000
ENGINE_STREAM = "philox4x64-10/raw-words/own-transforms/v0"

FIRST = ["Ali","Sara","Ahmed","Ayesha","John","Maria","David","Fatima","Omar","Emma","Hassan","Zainab","Liam","Noor","Bilal","Sophia","Usman","Hina","Noah","Mia",
         "Imran","Sana","Lucas","Ava","Kamran","Iqra","Ethan","Zara","Faisal","Amna","Mason","Layla","Tariq","Nida","Logan","Ella","Saad","Rabia","Owen","Aria",
         "Adeel","Maham","Jack","Chloe","Haris","Bushra","Henry","Ruby","Asad","Komal","Leo","Ivy","Waqas","Sidra","Ryan","Eva","Zeeshan","Mehwish","Adam","Lily"]
LAST = ["Khan","Ahmad","Malik","Smith","Garcia","Brown","Sheikh","Butt","Johnson","Qureshi","Lee","Iqbal","Chaudhry","Davis","Mirza","Wilson","Raza","Moore","Siddiqui","Taylor",
        "Hussain","Clark","Ansari","Lewis","Javed","Walker","Aslam","Hall","Farooq","Young","Rehman","King","Anwar","Wright","Nawaz","Scott","Baig","Green","Rana","Baker",
        "Abbasi","Adams","Cheema","Nelson","Gill","Hill","Zafar","Carter","Bhatti","Mitchell","Dar","Roberts","Awan","Turner","Mughal","Phillips","Kazmi","Evans","Lodhi","Collins"]
CITIES = ["Lahore","Karachi","Islamabad","Rawalpindi","London","Dubai","Toronto","Austin","Berlin","Doha","Sydney","Paris"]
STATUS = ["active", "pending", "suspended", "closed"]
STATUS_CUM = np.cumsum([0.6, 0.25, 0.1, 0.05])
POOL = pa.array([f"{a} {b}" for a in FIRST for b in LAST])
POOL_LOWER = pc.utf8_lower(pa.array([f"{a}.{b}" for a in FIRST for b in LAST]))
CITY_POOL = pa.array(CITIES)
STATUS_POOL = pa.array(STATUS)
HEX = np.frombuffer(b"0123456789abcdef", dtype=np.uint8)
U64 = np.uint64


def block_bitgen(seed, table_id, field_id, block):
    key = np.random.SeedSequence([seed, table_id, field_id]).generate_state(2, dtype=np.uint64)
    return np.random.Philox(key=key, counter=np.array([0, block, 0, 0], dtype=np.uint64))


def u01(r):
    return (r >> U64(11)).astype(np.float64) * (1.0 / 9007199254740992.0)


def rint(r, lo, hi):
    return (lo + ((r >> U64(11)) % U64(hi - lo))).astype(np.int64)


def _blocks(fid, seed, tid, start, n, fn, width=1):
    b0, b1 = start // BLOCK, (start + n - 1) // BLOCK
    parts = [fn(block_bitgen(seed, tid, fid, b).random_raw(BLOCK * width)) for b in range(b0, b1 + 1)]
    off = start - b0 * BLOCK
    return np.concatenate(parts)[off: off + n]


def uuid_strings(words):  # words: (n,2) uint64 -> arrow string array of 36 chars
    n = words.shape[0]
    raw = words.astype("<u8").view(np.uint8).reshape(n, 16)
    hx = np.empty((n, 32), dtype=np.uint8)
    hx[:, 0::2] = HEX[raw >> 4]
    hx[:, 1::2] = HEX[raw & 15]
    out = np.empty((n, 36), dtype=np.uint8)
    out[:, 0:8] = hx[:, 0:8]; out[:, 8] = 45; out[:, 9:13] = hx[:, 8:12]; out[:, 13] = 45
    out[:, 14:18] = hx[:, 12:16]; out[:, 18] = 45; out[:, 19:23] = hx[:, 16:20]; out[:, 23] = 45; out[:, 24:36] = hx[:, 20:32]
    return pa.array(out.view("S36").ravel()).cast(pa.string())


def make_chunk(seed, start, n, table_id=1):
    """Rows [start, start+n) of the 10 column customer-like table. Independent of how rows are chunked."""
    ids = np.arange(start + 1, start + n + 1, dtype=np.int64)
    name_idx = _blocks(2, seed, table_id, start, n, lambda r: rint(r, 0, len(POOL)))
    uuid_w = _blocks(1, seed, table_id, start, n, lambda r: r.reshape(BLOCK, 2), width=2)
    phone = _blocks(4, seed, table_id, start, n, lambda r: rint(r, 0, 10000))
    dob = _blocks(5, seed, table_id, start, n, lambda r: rint(r, 0, 20000))
    city_idx = _blocks(6, seed, table_id, start, n, lambda r: rint(r, 0, len(CITIES)))
    city_null = _blocks(7, seed, table_id, start, n, lambda r: u01(r) < 0.02)
    amount = _blocks(8, seed, table_id, start, n, lambda r: np.round(u01(r) * 100000, 2))
    status = _blocks(9, seed, table_id, start, n, lambda r: np.searchsorted(STATUS_CUM, u01(r)))
    created = _blocks(10, seed, table_id, start, n, lambda r: rint(r, 0, 5 * 365 * 86400))
    idx = pa.array(name_idx)
    id_str = pc.cast(pa.array(ids), pa.string())
    email = pc.binary_join_element_wise(pc.binary_join_element_wise(POOL_LOWER.take(idx), id_str, pa.scalar(".")), pa.scalar("example.com"), pa.scalar("@"))
    phone_s = pc.binary_join_element_wise(pa.scalar("+92 300 000"), pc.utf8_lpad(pc.cast(pa.array(phone), pa.string()), 4, "0"), pa.scalar(""))
    return pa.table({
        "id": pa.array(ids),
        "uuid": uuid_strings(uuid_w),
        "name": POOL.take(idx),
        "email": email,
        "phone": phone_s,
        "dob": pa.array((np.datetime64("1960-01-01") + dob.astype("timedelta64[D]")).astype("datetime64[D]")),
        "city": CITY_POOL.take(pa.array(city_idx, mask=city_null)),
        "amount": pa.array(amount),
        "status": STATUS_POOL.take(pa.array(status)),
        "created": pa.array((np.datetime64("2020-01-01T00:00:00") + created.astype("timedelta64[s]")).astype("datetime64[s]")),
    })


# ---- serializers -------------------------------------------------------------------------
_FORMULA = r"^[=+\-@\t\r]"


def guard_text(table):
    cols = []
    for f in table.schema:
        c = table[f.name]
        if pa.types.is_string(f.type):
            c = pc.if_else(pc.match_substring_regex(c, _FORMULA), pc.binary_join_element_wise(pa.scalar("'"), c, pa.scalar("")), c)
        cols.append(c)
    return pa.table(cols, names=table.schema.names)


def csv_bytes(table, header=True, guard=True):
    t = guard_text(table) if guard else table
    sink = pa.BufferOutputStream()
    pacsv.write_csv(t, sink, pacsv.WriteOptions(include_header=header))
    return sink.getvalue().to_pybytes()


def csv_bytes_pandas(table, header=True):
    return table.to_pandas().to_csv(index=False, header=header).encode()


def ndjson_bytes_pandas(table):
    return table.to_pandas().to_json(orient="records", lines=True, date_format="iso").encode()


def _q(a):
    return pc.binary_join_element_wise(pa.scalar("'"), pc.replace_substring(a, "'", "''"), pa.scalar("'"), pa.scalar(""))


def sql_bytes(table, name="t", batch=1000):
    cols = []
    for f in table.schema:
        a = table[f.name].combine_chunks()
        if pa.types.is_string(f.type):
            q = _q(a)
        elif pa.types.is_date(f.type) or pa.types.is_timestamp(f.type):
            q = _q(pc.cast(a, pa.string()))
        else:
            q = pc.cast(a, pa.string())
        cols.append(pc.fill_null(q, "NULL"))
    rows = pc.binary_join_element_wise(*cols, pa.scalar(", "))
    rows = pc.binary_join_element_wise(pa.scalar("("), rows, pa.scalar(")"), pa.scalar(""))
    n = len(rows)
    offs = list(range(0, n, batch)) + [n]
    stmts = pc.binary_join(pa.ListArray.from_arrays(pa.array(offs, pa.int32()), rows), pa.scalar(",\n"))
    head = f'INSERT INTO "{name}" (' + ", ".join('"' + c + '"' for c in table.schema.names) + ") VALUES\n"
    body = pc.binary_join_element_wise(pa.scalar(head), stmts, pa.scalar(";\n"), pa.scalar(""))
    return pc.binary_join(pa.ListArray.from_arrays(pa.array([0, len(body)], pa.int32()), body), pa.scalar(""))[0].as_py().encode()


def sql_bytes_python_loop(table, name="t"):
    out = []
    names = table.schema.names
    for row in table.to_pylist():
        vals = []
        for v in row.values():
            if v is None: vals.append("NULL")
            elif isinstance(v, (int, float)): vals.append(repr(v))
            else: vals.append("'" + str(v).replace("'", "''") + "'")
        out.append("(" + ", ".join(vals) + ")")
    return ('INSERT INTO "%s" VALUES\n' % name + ",\n".join(out) + ";\n").encode()


# ---- Feistel bijection for unique shuffled ids without a set -------------------------------
def feistel_perm(idx, N, key):
    bits = max(2, int(N - 1).bit_length())
    bits += bits % 2
    half = bits // 2
    mask = U64((1 << half) - 1)
    x = np.asarray(idx, dtype=np.uint64).copy()
    todo = np.ones(len(x), dtype=bool)
    while todo.any():
        v = x[todo]
        l = (v >> U64(half)) & mask
        r = v & mask
        for rnd in range(4):
            f = ((r * U64(0x9E3779B1) + U64((key + rnd * 0x85EBCA6B) & 0xFFFFFFFF)) ^ (r >> U64(3))) & mask
            f = (f * U64(0x85EBCA6B)) & mask
            l, r = r, l ^ f
        x[todo] = (l << U64(half)) | r
        todo = x >= U64(N)
    return x
