"""Test Data Generator engine, Phase 1.

Runs unchanged in CPython (for independent verification) and in Pyodide.
Rules (from Phase 0): counter-based Philox raw words + own transforms, explicit dtypes everywhere
(wasm intp is 32 bit), no Faker, no pandas on the hot path, row i depends only on (seed, field id, i).
"""
import json
import zlib

import numpy as np
import pyarrow as pa
import pyarrow.compute as pc
import pyarrow.csv as pacsv

ENGINE_VERSION = "1.0.0"
STREAM_ID = "philox4x64-10/raw-words/own-transforms/v1"
BLOCK = 10_000
U64 = np.uint64
LIMITS = {}

FIRST = ["Ali", "Sara", "Ahmed", "Ayesha", "John", "Maria", "David", "Fatima", "Omar", "Emma", "Hassan", "Zainab", "Liam", "Noor", "Bilal", "Sophia", "Usman", "Hina", "Noah", "Mia",
         "Imran", "Sana", "Lucas", "Ava", "Kamran", "Iqra", "Ethan", "Zara", "Faisal", "Amna", "Mason", "Layla", "Tariq", "Nida", "Logan", "Ella", "Saad", "Rabia", "Owen", "Aria",
         "Adeel", "Maham", "Jack", "Chloe", "Haris", "Bushra", "Henry", "Ruby", "Asad", "Komal", "Leo", "Ivy", "Waqas", "Sidra", "Ryan", "Eva", "Zeeshan", "Mehwish", "Adam", "Lily"]
LAST = ["Khan", "Ahmad", "Malik", "Smith", "Garcia", "Brown", "Sheikh", "Butt", "Johnson", "Qureshi", "Lee", "Iqbal", "Chaudhry", "Davis", "Mirza", "Wilson", "Raza", "Moore", "Siddiqui", "Taylor",
        "Hussain", "Clark", "Ansari", "Lewis", "Javed", "Walker", "Aslam", "Hall", "Farooq", "Young", "Rehman", "King", "Anwar", "Wright", "Nawaz", "Scott", "Baig", "Green", "Rana", "Baker",
        "Abbasi", "Adams", "Cheema", "Nelson", "Gill", "Hill", "Zafar", "Carter", "Bhatti", "Mitchell", "Dar", "Roberts", "Awan", "Turner", "Mughal", "Phillips", "Kazmi", "Evans", "Lodhi", "Collins"]
CITIES = ["Lahore", "Karachi", "Islamabad", "Rawalpindi", "Faisalabad", "Multan", "Peshawar", "Quetta", "London", "Manchester", "Dubai", "Abu Dhabi", "Doha", "Riyadh", "Toronto", "Vancouver",
          "New York", "Austin", "Chicago", "Seattle", "Boston", "Denver", "Berlin", "Munich", "Paris", "Madrid", "Rome", "Amsterdam", "Sydney", "Melbourne", "Singapore", "Tokyo",
          "Mumbai", "Delhi", "Dhaka", "Istanbul", "Cairo", "Nairobi", "Lagos", "Sao Paulo"]
COUNTRIES = ["Pakistan", "United States", "United Kingdom", "Canada", "Australia", "Germany", "France", "Spain", "Italy", "Netherlands", "United Arab Emirates", "Saudi Arabia", "Qatar",
             "India", "Bangladesh", "Turkey", "Egypt", "Kenya", "Nigeria", "Brazil", "Mexico", "Japan", "Singapore", "Sweden", "Norway", "Ireland", "New Zealand", "South Africa", "Malaysia", "Indonesia"]
STREETS = ["Maple", "Oak", "Cedar", "Pine", "Elm", "Willow", "Lake", "Hill", "Park", "River", "Sunset", "Highland", "Garden", "Station", "Church", "Market", "Mill", "Bridge", "Spring", "Forest"]
SUFFIX = ["Street", "Avenue", "Road", "Lane", "Drive", "Court", "Boulevard", "Way"]
DOMAINS = ["example.com", "example.org", "example.net", "test.example"]  # reserved by RFC 2606, never real mailboxes
AREA = ["212", "415", "310", "202", "312", "617", "206", "512", "303", "404"]  # exchange 555 + line 01xx is reserved for fiction

_P = {
    "first": pa.array(FIRST), "last": pa.array(LAST), "city": pa.array(CITIES), "country": pa.array(COUNTRIES),
    "street": pa.array(STREETS), "suffix": pa.array(SUFFIX), "domain": pa.array(DOMAINS), "area": pa.array(AREA),
    "first_l": pc.utf8_lower(pa.array(FIRST)), "last_l": pc.utf8_lower(pa.array(LAST)),
}
HEX = np.frombuffer(b"0123456789abcdef", dtype=np.uint8)
_FORMULA = r"^[=+\-@\t\r]"


def configure(limits_json):
    LIMITS.clear()
    LIMITS.update(json.loads(limits_json))


# ---- validation (defence in depth: the UI validated already, the engine never trusts it) -------------
def _int(v, lo, hi, what):
    if isinstance(v, bool) or not isinstance(v, int) or v < lo or v > hi:
        raise ValueError(f"{what} must be an integer between {lo} and {hi}")
    return v


def _num(v, lo, hi, what):
    if isinstance(v, bool) or not isinstance(v, (int, float)) or v != v or v < lo or v > hi:
        raise ValueError(f"{what} must be a number between {lo} and {hi}")
    return float(v)


def _date(s, what):
    try:
        d = np.datetime64(s, "D")
    except Exception:
        raise ValueError(f"{what} must be YYYY-MM-DD")
    if str(d) != s:
        raise ValueError(f"{what} must be YYYY-MM-DD")
    return d


_NAME_OK = set("abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ_0123456789")
TYPES = {"sequence", "integer", "float", "boolean", "date", "uuid", "enum", "first_name", "last_name", "full_name", "email", "phone", "street_address", "city", "country", "postal_code"}


def validate_spec(spec):
    L = LIMITS
    if not isinstance(spec, dict) or spec.get("version") != 1:
        raise ValueError("unsupported spec version")
    _int(spec.get("seed"), 0, L["maxSeed"], "seed")
    _int(spec.get("rows"), 1, L["maxRows"], "rows")
    if spec.get("format") not in ("csv", "json"):
        raise ValueError("format must be csv or json")
    csv_o = spec.get("csv", {})
    if csv_o.get("nullValue", "") not in ("", "NULL", "\\N"):
        raise ValueError("invalid csv nullValue")
    t = spec.get("table", {})
    fields = t.get("fields")
    if not isinstance(fields, list) or not 1 <= len(fields) <= L["maxFields"]:
        raise ValueError("fields count out of range")
    seen_n, seen_i = set(), set()
    for f in fields:
        n = f.get("name")
        if not isinstance(n, str) or not 1 <= len(n) <= L["maxNameLength"] or n[0].isdigit() or any(c not in _NAME_OK for c in n):
            raise ValueError(f"invalid field name {n!r}")
        if n.lower() in seen_n:
            raise ValueError(f"duplicate field name {n!r}")
        seen_n.add(n.lower())
        fid = _int(f.get("id"), 1, L["maxFieldId"], "field id")
        if fid in seen_i:
            raise ValueError("duplicate field id")
        seen_i.add(fid)
        ty = f.get("type")
        if ty not in TYPES:
            raise ValueError(f"unknown type {ty!r}")
        if f.get("nullable") and not 0 <= _num(f.get("nullProbability", 0), 0, 1, "nullProbability") <= 1:
            raise ValueError("bad nullProbability")
        A = L["maxAbsInteger"]
        if ty == "sequence":
            _int(f.get("start"), -A, A, "start"); _int(f.get("step"), -A, A, "step")
        elif ty == "integer":
            lo, hi = _int(f.get("min"), -A, A, "min"), _int(f.get("max"), -A, A, "max")
            if lo > hi:
                raise ValueError("min > max")
            if f.get("unique"):
                span = hi - lo + 1
                if span < spec["rows"] or span > L["maxUniqueIntegerSpan"]:
                    raise ValueError("unique integer range invalid for this row count")
        elif ty == "float":
            lo, hi = _num(f.get("min"), -A, A, "min"), _num(f.get("max"), -A, A, "max")
            if lo > hi:
                raise ValueError("min > max")
            _int(f.get("decimals"), 0, 8, "decimals")
        elif ty == "boolean":
            _num(f.get("trueProbability"), 0, 1, "trueProbability")
        elif ty == "date":
            if _date(f.get("min"), "min") > _date(f.get("max"), "max"):
                raise ValueError("min date > max date")
        elif ty == "enum":
            vals = f.get("values")
            if not isinstance(vals, list) or not 1 <= len(vals) <= L["maxEnumValues"] or len(set(vals)) != len(vals):
                raise ValueError("enum values invalid")
            for v in vals:
                if not isinstance(v, str) or not 1 <= len(v) <= L["maxEnumValueLength"] or any(ord(c) < 32 or ord(c) == 127 for c in v):
                    raise ValueError("enum value invalid")
        elif ty == "phone":
            if f.get("phoneFormat") not in ("national", "international", "digits"):
                raise ValueError("bad phoneFormat")
    return spec


# ---- counter based RNG ---------------------------------------------------------------------------------
def _bitgen(seed, fid, tag, block):
    key = np.random.SeedSequence([seed, 1, fid, tag]).generate_state(2, dtype=np.uint64)
    return np.random.Philox(key=key, counter=np.array([0, block, 0, 0], dtype=np.uint64))


def words(seed, fid, tag, start, n, k=1):
    """uint64 raw words, shape (n, k), for rows [start, start+n). Independent of how rows are chunked."""
    b0, b1 = start // BLOCK, (start + n - 1) // BLOCK
    parts = [_bitgen(seed, fid, tag, b).random_raw(BLOCK * k).reshape(BLOCK, k) for b in range(b0, b1 + 1)]
    off = start - b0 * BLOCK
    return np.concatenate(parts)[off: off + n]


def u01(r):
    return (r >> U64(11)).astype(np.float64) * (1.0 / 9007199254740992.0)


def rint(r, span):
    return ((r >> U64(11)) % U64(span)).astype(np.int64)


def feistel(idx, n_total, key):
    """Bijection on [0, n_total) via a 4 round Feistel network with cycle walking (no set, random access)."""
    bits = max(2, int(n_total - 1).bit_length())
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
        todo = x >= U64(n_total)
    return x.astype(np.int64)


def _uuid_v4(w):
    n = w.shape[0]
    raw = w.astype("<u8").view(np.uint8).reshape(n, 16).copy()
    raw[:, 6] = (raw[:, 6] & 0x0F) | 0x40
    raw[:, 8] = (raw[:, 8] & 0x3F) | 0x80
    hx = np.empty((n, 32), dtype=np.uint8)
    hx[:, 0::2] = HEX[raw >> 4]
    hx[:, 1::2] = HEX[raw & 15]
    out = np.empty((n, 36), dtype=np.uint8)
    out[:, 0:8] = hx[:, 0:8]; out[:, 8] = 45; out[:, 9:13] = hx[:, 8:12]; out[:, 13] = 45
    out[:, 14:18] = hx[:, 12:16]; out[:, 18] = 45; out[:, 19:23] = hx[:, 16:20]; out[:, 23] = 45; out[:, 24:36] = hx[:, 20:32]
    return pa.array(out.view("S36").ravel()).cast(pa.string())


def _join(sep, *arrs):
    return pc.binary_join_element_wise(*arrs, pa.scalar(sep))


def _gen_field(f, seed, start, n):
    ty, fid = f["type"], f["id"]
    rows = np.arange(start, start + n, dtype=np.int64)
    if ty == "sequence":
        return pa.array(f["start"] + f["step"] * rows)
    if ty == "integer":
        lo, hi = f["min"], f["max"]
        span = hi - lo + 1
        if f.get("unique"):
            key = int(words(seed, fid, 2, 0, 1, 1)[0, 0] & U64(0xFFFFFFFF))
            return pa.array(lo + feistel(rows, span, key))
        return pa.array(lo + rint(words(seed, fid, 0, start, n)[:, 0], span))
    if ty == "float":
        v = f["min"] + u01(words(seed, fid, 0, start, n)[:, 0]) * (f["max"] - f["min"])
        return pa.array(np.round(v, f["decimals"]))
    if ty == "boolean":
        return pa.array(u01(words(seed, fid, 0, start, n)[:, 0]) < f["trueProbability"])
    if ty == "date":
        lo, hi = np.datetime64(f["min"], "D"), np.datetime64(f["max"], "D")
        span = int((hi - lo).astype(np.int64)) + 1
        days = rint(words(seed, fid, 0, start, n)[:, 0], span)
        return pa.array((lo + days.astype("timedelta64[D]")).astype("datetime64[D]"))
    if ty == "uuid":
        return _uuid_v4(words(seed, fid, 0, start, n, 2))
    if ty == "enum":
        vals = pa.array(f["values"])
        return vals.take(pa.array(rint(words(seed, fid, 0, start, n)[:, 0], len(f["values"]))))
    w = words(seed, fid, 0, start, n, 4)
    fi, la = pa.array(rint(w[:, 0], len(FIRST))), pa.array(rint(w[:, 1], len(LAST)))
    if ty == "first_name":
        return _P["first"].take(fi)
    if ty == "last_name":
        return _P["last"].take(la)
    if ty == "full_name":
        return _join(" ", _P["first"].take(fi), _P["last"].take(la))
    if ty == "email":
        num = pa.array(rows + 1) if f.get("unique") else pa.array(rint(w[:, 2], 10000))
        local = _join(".", _P["first_l"].take(fi), _P["last_l"].take(la), pc.cast(num, pa.string()))
        return _join("@", local, _P["domain"].take(pa.array(rint(w[:, 3], len(DOMAINS)))))
    if ty == "phone":
        area = _P["area"].take(pa.array(rint(w[:, 0], len(AREA))))
        line = pc.cast(pa.array(100 + rint(w[:, 1], 100)), pa.string())  # 0100..0199 after the leading zero below
        line = _join("", pa.scalar("0"), line)
        fmt = f["phoneFormat"]
        if fmt == "national":
            return _join("", pa.scalar("("), area, pa.scalar(") 555-"), line)
        if fmt == "international":
            return _join("", pa.scalar("+1 "), area, pa.scalar(" 555 "), line)
        return _join("", area, pa.scalar("555"), line)
    if ty == "city":
        return _P["city"].take(pa.array(rint(w[:, 0], len(CITIES))))
    if ty == "country":
        return _P["country"].take(pa.array(rint(w[:, 0], len(COUNTRIES))))
    if ty == "postal_code":
        return pc.utf8_lpad(pc.cast(pa.array(rint(w[:, 0], 100000)), pa.string()), 5, "0")
    if ty == "street_address":
        num = pc.cast(pa.array(1 + rint(w[:, 0], 9999)), pa.string())
        st = _join(" ", _P["street"].take(pa.array(rint(w[:, 1], len(STREETS)))), _P["suffix"].take(pa.array(rint(w[:, 2], len(SUFFIX)))))
        return _join(" ", num, st)
    raise ValueError("unreachable type " + ty)


def make_table(spec, start, n):
    cols, names = [], []
    for f in spec["table"]["fields"]:
        arr = _gen_field(f, spec["seed"], start, n)
        if f.get("nullable") and f.get("nullProbability", 0) > 0:
            mask = u01(words(spec["seed"], f["id"], 1, start, n)[:, 0]) < f["nullProbability"]
            arr = pc.if_else(pa.array(mask), pa.scalar(None, arr.type), arr)
        cols.append(arr)
        names.append(f["name"])
    return pa.table(cols, names=names)


# ---- serialisers -------------------------------------------------------------------------------------
def _bytes_of(arr):
    """Concatenated bytes of a string array (no per-row Python objects)."""
    arr = arr.combine_chunks() if isinstance(arr, pa.ChunkedArray) else arr
    if arr.null_count:
        raise ValueError("internal: null in serialised column")
    offs = np.frombuffer(arr.buffers()[1], dtype=np.int32)[arr.offset: arr.offset + len(arr) + 1]
    data = arr.buffers()[2]
    return b"" if data is None else data.to_pybytes()[int(offs[0]): int(offs[-1])]


def csv_chunk(table, spec, first):
    opts = spec.get("csv", {})
    guard_all, null_value = opts.get("formulaGuard", True), opts.get("nullValue", "")
    fields = {f["name"]: f for f in spec["table"]["fields"]}
    cols = []
    for name in table.schema.names:
        c = table[name].combine_chunks()
        f = fields[name]
        is_text = pa.types.is_string(c.type)
        if is_text and guard_all and f.get("guard", "default") != "off":
            c = pc.if_else(pc.match_substring_regex(c, _FORMULA), _join("", pa.scalar("'"), c), c)
        if null_value != "" and c.null_count:
            c = pc.fill_null(pc.cast(c, pa.string()), null_value)
        cols.append(c)
    t = pa.table(cols, names=table.schema.names)
    sink = pa.BufferOutputStream()
    pacsv.write_csv(t, sink, pacsv.WriteOptions(include_header=first, quoting_style="needed"))
    return sink.getvalue().to_pybytes()


def _json_str(a):
    a = pc.replace_substring(a, "\\", "\\\\")
    a = pc.replace_substring(a, '"', '\\"')
    return _join("", pa.scalar('"'), a, pa.scalar('"'))


def _json_value(c):
    t = c.type
    if pa.types.is_string(t):
        s = _json_str(c)
    elif pa.types.is_boolean(t):
        s = pc.if_else(c, "true", "false")
    elif pa.types.is_date(t):
        s = _join("", pa.scalar('"'), pc.cast(c, pa.string()), pa.scalar('"'))
    else:
        s = pc.cast(c, pa.string())
    return pc.fill_null(s, "null")


def json_chunk(table, spec, first, last):
    frags = []
    for name in table.schema.names:
        c = table[name].combine_chunks()
        frags.append(_join("", pa.scalar(json.dumps(name) + ":"), _json_value(c)))
    obj = _join(",", *frags)
    rows = _join("", pa.scalar(",\n{"), obj, pa.scalar("}"))
    body = _bytes_of(rows)
    if first:
        body = b"[\n" + body[2:]
    if last:
        body += b"\n]\n"
    return body


class Run:
    """One export run. JS calls next() for each chunk then finish(); CRC32 and byte count are tracked here."""

    def __init__(self, spec_json):
        self.spec = validate_spec(json.loads(spec_json))
        self.rows_total = self.spec["rows"]
        self.crc, self.bytes, self.rows = 0, 0, 0

    def next(self, start, n):
        if start != self.rows or n < 1 or start + n > self.rows_total:
            raise ValueError("chunks must be requested in order and stay inside the row count")
        t = make_table(self.spec, start, n)
        last = start + n == self.rows_total
        if self.spec["format"] == "csv":
            b = csv_chunk(t, self.spec, start == 0)
        else:
            b = json_chunk(t, self.spec, start == 0, last)
        self.crc = zlib.crc32(b, self.crc)
        self.bytes += len(b)
        self.rows += n
        return b


def preview(spec_json, n):
    spec = validate_spec(json.loads(spec_json))
    n = max(1, min(int(n), LIMITS["maxPreviewRows"], spec["rows"]))
    t = make_table(spec, 0, n)
    cols = {name: t[name].to_pylist() for name in t.schema.names}
    rows = [[cols[name][i] for name in t.schema.names] for i in range(n)]
    return json.dumps({"columns": t.schema.names, "rows": rows}, default=str)
