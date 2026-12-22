"""Test Data Generator engine, version 2 (Phase 2).

Runs unchanged in CPython (independent verification) and in Pyodide.
Rules carried over from Phase 0/1: counter based Philox raw words + own transforms, explicit dtypes
(wasm intp is 32 bit), no Faker, no per-row Python objects, row i of a table depends only on
(seed, table id, field id, i). New in v2: only +, -, *, / and comparisons shape the distributions
(no log/exp/cos), because those are correctly rounded everywhere, so output stays byte-identical
across native NumPy and Pyodide.
"""
import json
import zlib

import numpy as np
import pyarrow as pa
import pyarrow.compute as pc
import pyarrow.csv as pacsv

ENGINE_VERSION = "2.1.0"  # 2.1.0: optional nameFrom on email and username; existing specs produce identical output
STREAM_ID = "philox4x64-10/raw-words/own-transforms/v2"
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
DOMAINS = ["example.com", "example.org", "example.net", "test.example"]  # reserved by RFC 2606
AREA = ["212", "415", "310", "202", "312", "617", "206", "512", "303", "404"]  # exchange 555, line 01xx reserved for fiction
CO_A = ["Maple", "Summit", "Harbor", "Pioneer", "Northwind", "Bluebird", "Ironwood", "Silverline", "Redwood", "Crescent", "Evergreen", "Atlas", "Meridian", "Orbit", "Lighthouse", "Granite"]
CO_B = ["Systems", "Logistics", "Foods", "Analytics", "Textiles", "Labs", "Holdings", "Partners", "Networks", "Studios", "Energy", "Health", "Trading", "Software", "Works", "Group"]
CO_SUFFIX = ["Ltd", "Inc", "LLC", "Co", "GmbH", "Pvt Ltd", "PLC", "Corp"]
JOBS = ["Software Engineer", "Product Manager", "Data Analyst", "QA Engineer", "Designer", "Accountant", "Sales Manager", "Support Specialist", "Operations Lead", "HR Coordinator",
        "Marketing Manager", "DevOps Engineer", "Project Manager", "Business Analyst", "Customer Success Manager", "Network Administrator", "Content Writer", "Legal Counsel", "Finance Director", "Research Scientist"]
WORDS = ["system", "order", "update", "report", "service", "account", "review", "payment", "customer", "delivery", "request", "project", "team", "market", "design", "support", "record", "plan",
         "schedule", "quality", "invoice", "product", "release", "feature", "issue", "change", "approval", "budget", "meeting", "contract", "supplier", "shipment", "warranty", "inventory",
         "feedback", "policy", "training", "security", "access", "backup", "analysis", "forecast", "target", "campaign", "channel", "partner", "region", "season", "pricing", "discount"]
PATHS = ["products", "blog", "docs", "support", "pricing", "about", "careers", "news", "shop", "help", "status", "contact"]
SUBNETS = ["192.0.2.", "198.51.100.", "203.0.113."]  # RFC 5737 documentation ranges

_P = {
    "first": pa.array(FIRST), "last": pa.array(LAST), "city": pa.array(CITIES), "country": pa.array(COUNTRIES),
    "street": pa.array(STREETS), "suffix": pa.array(SUFFIX), "domain": pa.array(DOMAINS), "area": pa.array(AREA),
    "first_l": pc.utf8_lower(pa.array(FIRST)), "last_l": pc.utf8_lower(pa.array(LAST)),
    "co_a": pa.array(CO_A), "co_b": pa.array(CO_B), "co_s": pa.array(CO_SUFFIX), "job": pa.array(JOBS), "word": pa.array(WORDS),
    "path": pa.array(PATHS), "subnet": pa.array(SUBNETS), "domain_word": pc.utf8_lower(pa.array(CO_A)),
}
HEX = np.frombuffer(b"0123456789abcdef", dtype=np.uint8)
_FORMULA = r"^[=+\-@\t\r]"
CHARSETS = {
    "d": b"0123456789", "a": b"abcdefghijklmnopqrstuvwxyz", "A": b"ABCDEFGHIJKLMNOPQRSTUVWXYZ", "x": b"0123456789abcdef", "X": b"0123456789ABCDEF",
    "w": b"abcdefghijklmnopqrstuvwxyz0123456789", "W": b"ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789",
}
TYPES = {"sequence", "integer", "float", "boolean", "date", "datetime", "uuid", "enum", "first_name", "last_name", "full_name", "email", "phone", "street_address", "city", "country",
         "postal_code", "company", "job_title", "username", "url", "ipv4", "sentence", "pattern", "reference", "lookup"}
DISTS = ("uniform", "bell", "skew_low", "skew_high")
OPS = ("eq", "ne", "gt", "ge", "lt", "le", "in", "is_null", "not_null")
_CMP = {"eq": "equal", "ne": "not_equal", "gt": "greater", "ge": "greater_equal", "lt": "less", "le": "less_equal"}


def configure(limits_json):
    LIMITS.clear()
    LIMITS.update(json.loads(limits_json))


# ---- small validators ---------------------------------------------------------------------------------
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
    if not isinstance(s, str) or str(d) != s:
        raise ValueError(f"{what} must be YYYY-MM-DD")
    return d


def _datetime(s, what):
    try:
        d = np.datetime64(s, "s")
    except Exception:
        raise ValueError(f"{what} must be YYYY-MM-DDTHH:MM:SS")
    if not isinstance(s, str) or len(s) != 19 or s[10] != "T" or str(d) != s:
        raise ValueError(f"{what} must be YYYY-MM-DDTHH:MM:SS")
    return d


_NAME_OK = set("abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ_0123456789")


def _name(n, what):
    if not isinstance(n, str) or not 1 <= len(n) <= LIMITS["maxNameLength"] or n[0].isdigit() or any(c not in _NAME_OK for c in n):
        raise ValueError(f"invalid {what} {n!r}")


def _text(v, what):
    if not isinstance(v, str) or not 1 <= len(v) <= LIMITS["maxEnumValueLength"] or any(ord(c) < 32 or ord(c) == 127 for c in v):
        raise ValueError(f"{what} invalid")
    return v


# ---- pattern grammar (never evaluates user input as code or regex) ---------------------------------
def parse_pattern(p):
    """'ORD-{n:6}-{A:3}{d:2-4}' -> list of ('lit', str) | ('rand', cls, lo, hi) | ('num', width). Raises ValueError."""
    L = LIMITS
    if not isinstance(p, str) or not 1 <= len(p) <= 300:
        raise ValueError("pattern must be 1 to 300 characters")
    if any(ord(c) < 32 or ord(c) == 127 for c in p):
        raise ValueError("pattern must not contain control characters")
    items, i, lit, lit_total = [], 0, "", 0
    while i < len(p):
        c = p[i]
        if c == "{":
            if p[i + 1:i + 2] == "{":
                lit += "{"; i += 2; continue
            j = p.find("}", i)
            if j < 0:
                raise ValueError("unclosed { in pattern")
            body = p[i + 1:j]
            if lit:
                items.append(("lit", lit)); lit_total += len(lit); lit = ""
            cls, _, rep = body.partition(":")
            if cls == "n":
                width = 0
                if rep:
                    if not rep.isdigit() or not 1 <= int(rep) <= 12:
                        raise ValueError("{n:W} width must be 1 to 12")
                    width = int(rep)
                items.append(("num", width))
            elif cls in CHARSETS:
                lo = hi = 1
                if rep:
                    a, dash, b = rep.partition("-")
                    if not a.isdigit() or (dash and not b.isdigit()):
                        raise ValueError("repeat must be N or A-B")
                    lo = int(a)
                    hi = int(b) if dash else lo
                if not 1 <= lo <= hi <= 32:
                    raise ValueError("repeat must be between 1 and 32")
                items.append(("rand", cls, lo, hi))
            else:
                raise ValueError(f"unknown pattern token {{{body}}}")
            i = j + 1
        elif c == "}":
            if p[i + 1:i + 2] == "}":
                lit += "}"; i += 2; continue
            raise ValueError("unmatched } in pattern")
        else:
            lit += c; i += 1
    if lit:
        items.append(("lit", lit)); lit_total += len(lit)
    toks = [x for x in items if x[0] != "lit"]
    if not toks:
        raise ValueError("pattern needs at least one {token}")
    if len(toks) > L["maxPatternTokens"] or lit_total > L["maxPatternLiteralChars"]:
        raise ValueError("pattern too long")
    rand_chars = sum(x[3] for x in items if x[0] == "rand")
    if rand_chars > L["maxPatternRandomChars"]:
        raise ValueError(f"pattern may generate at most {L['maxPatternRandomChars']} random characters")
    maxlen = lit_total + rand_chars + sum(12 if x[1] == 0 else max(x[1], 7) for x in items if x[0] == "num")
    if maxlen > L["maxPatternOutputLength"]:
        raise ValueError("pattern output could exceed the length limit")
    return items


def pattern_has_row_number(p):
    return any(x[0] == "num" for x in parse_pattern(p))


# ---- structural helpers ---------------------------------------------------------------------------
def _tables(spec):
    return {t["id"]: t for t in spec["tables"]}


def _fmap(t):
    return {f["id"]: f for f in t["fields"]}


def is_key_field(f):
    ty = f["type"]
    if ty in ("sequence", "uuid"):
        return True
    if ty in ("integer", "email", "username"):
        return bool(f.get("unique"))
    if ty == "pattern":
        return bool(f.get("unique")) and pattern_has_row_number(f["pattern"])
    return False


def base_type(spec, t, f, depth=0):
    """Underlying data type of a field, following lookups."""
    if f["type"] == "lookup":
        if depth > 12:
            raise ValueError("lookup chain too deep")
        ref = _fmap(t)[f["via"]]
        par = _tables(spec)[ref["table"]]
        return base_type(spec, par, _fmap(par)[f["field"]], depth + 1)
    return f["type"]


_ARROW = {"sequence": pa.int64(), "integer": pa.int64(), "float": pa.float64(), "boolean": pa.bool_(), "date": pa.date32(), "datetime": pa.timestamp("s")}


def arrow_type_of(spec, t, f):
    if f["type"] == "reference":
        par = _tables(spec)[f["table"]]
        return arrow_type_of(spec, par, _fmap(par)[f["field"]])
    return _ARROW.get(base_type(spec, t, f), pa.string())


FORBIDDEN_NAMES = {"__proto__", "constructor", "prototype"}
RESERVED_FILES = {"con", "prn", "aux", "nul"} | {f"{p}{i}" for p in ("com", "lpt") for i in range(10)}


# ---- validation (defence in depth; the UI validated already) --------------------------------------
def validate_spec(spec):
    L = LIMITS
    if not isinstance(spec, dict) or spec.get("version") != 2:
        raise ValueError("unsupported spec version")
    _int(spec.get("seed"), 0, L["maxSeed"], "seed")
    import tdg_formats as F
    if spec.get("format") not in F.FORMATS:
        raise ValueError("unsupported format")
    if spec.get("csv", {}).get("nullValue", "") not in ("", "NULL", "\\N"):
        raise ValueError("invalid csv nullValue")
    tables = spec.get("tables")
    if not isinstance(tables, list) or not 1 <= len(tables) <= L["maxTables"]:
        raise ValueError("table count out of range")
    ids, names = set(), set()
    for t in tables:
        _int(t.get("id"), 1, L["maxTableId"], "table id")
        if t["id"] in ids:
            raise ValueError("duplicate table id")
        ids.add(t["id"])
        _name(t.get("name"), "table name")
        if t["name"].lower() in FORBIDDEN_NAMES:
            raise ValueError("reserved table name")
        if t["name"].lower() in names:
            raise ValueError(f"duplicate table name {t['name']!r}")
        names.add(t["name"].lower())
    T = _tables(spec)
    for t in tables:
        _validate_table(spec, t, T)
    if spec["format"] == "sql":
        F.validate_sql_options(spec)
    if spec["format"] == "parquet":
        F.validate_parquet_options(spec)
    plan = Plan(spec)  # raises on cycles and when derived row counts break limits
    if sum(plan.rows.values()) > L["maxTotalRows"]:
        raise ValueError(f"total rows exceed {L['maxTotalRows']}")
    return spec


def _validate_table(spec, t, T):
    L = LIMITS
    fields = t.get("fields")
    if not isinstance(fields, list) or not 1 <= len(fields) <= L["maxFields"]:
        raise ValueError("fields count out of range")
    pp = t.get("perParent")
    if pp is None:
        _int(t.get("rows"), 1, L["maxRows"], "rows")
    else:
        if pp.get("parent") not in T or pp["parent"] == t["id"]:
            raise ValueError("perParent parent table invalid")
        _validate_count(pp.get("count"))
    seen_n, seen_i, pos = set(), set(), {}
    for idx, f in enumerate(fields):
        _name(f.get("name"), "field name")
        if f["name"].lower() in FORBIDDEN_NAMES:
            raise ValueError("reserved field name")
        if f["name"].lower() in seen_n:
            raise ValueError(f"duplicate field name {f['name']!r} in {t['name']}")
        seen_n.add(f["name"].lower())
        fid = _int(f.get("id"), 1, L["maxFieldId"], "field id")
        if fid in seen_i:
            raise ValueError("duplicate field id")
        seen_i.add(fid)
        pos[fid] = idx
    for f in fields:
        _validate_field(spec, t, f, T, pos)
    if pp is not None:
        via = next((f for f in fields if f["id"] == pp.get("via")), None)
        if via is None or via["type"] != "reference" or via["table"] != pp["parent"]:
            raise ValueError("perParent via must be a reference field pointing at the parent table")
    up = t.get("uniquePair")
    if up is not None:
        if not isinstance(up, list) or len(up) != 2 or up[0] == up[1]:
            raise ValueError("uniquePair needs two different field ids")
        fm = _fmap(t)
        if any(x not in fm or fm[x]["type"] != "reference" for x in up):
            raise ValueError("uniquePair fields must be reference fields")
        if pp is not None and pp.get("via") in up:
            raise ValueError("uniquePair cannot include the perParent field")


def _validate_count(c):
    if not isinstance(c, dict):
        raise ValueError("perParent count invalid")
    m, L = c.get("mode"), LIMITS
    if m == "fixed":
        _int(c.get("n"), 0, L["maxPerParent"], "count")
    elif m == "range":
        lo, hi = _int(c.get("min"), 0, L["maxPerParent"], "count min"), _int(c.get("max"), 0, L["maxPerParent"], "count max")
        if lo > hi:
            raise ValueError("count min > max")
    elif m == "weighted":
        v, w = c.get("values"), c.get("weights")
        if not isinstance(v, list) or not 1 <= len(v) <= 20 or not isinstance(w, list) or len(w) != len(v):
            raise ValueError("weighted count needs values and weights")
        for x in v:
            _int(x, 0, L["maxPerParent"], "count value")
        _weights(w)
    else:
        raise ValueError("unknown count mode")


def _weights(w):
    if not isinstance(w, list):
        raise ValueError("weights must be a list")
    tot = 0.0
    for x in w:
        tot += _num(x, 0, 1e9, "weight")
    if tot <= 0:
        raise ValueError("weights must sum to more than 0")


def _validate_rules(spec, t, f, pos):
    rules = f.get("rules", [])
    if not isinstance(rules, list) or len(rules) > LIMITS["maxRulesPerField"]:
        raise ValueError("too many rules")
    if rules and is_key_field(f):
        raise ValueError(f"rules are not allowed on key field {f['name']!r}")
    fm = _fmap(t)
    typ = arrow_type_of(spec, t, f)
    for r in rules:
        w, th = r.get("when", {}), r.get("then", {})
        src = fm.get(w.get("field"))
        if src is None or pos[src["id"]] >= pos[f["id"]]:
            raise ValueError("a rule may only look at fields listed before its own field")
        op = w.get("op")
        if op not in OPS:
            raise ValueError("unknown rule operator")
        st = arrow_type_of(spec, t, src)
        if op == "in":
            vals = w.get("value")
            if not isinstance(vals, list) or not 1 <= len(vals) <= LIMITS["maxRuleListValues"]:
                raise ValueError("rule list needs 1 to 50 values")
            for v in vals:
                _cast_scalar(v, st)
        elif op not in ("is_null", "not_null"):
            _cast_scalar(w.get("value"), st)
        act = th.get("action")
        if act == "set_null":
            continue
        if act != "set_value" or f["type"] == "reference":
            raise ValueError("rule action invalid for this field")
        _cast_scalar(th.get("value"), typ)


def _cast_scalar(v, typ):
    try:
        if v is None or isinstance(v, (list, dict)):
            raise ValueError
        if pa.types.is_string(typ):
            if not isinstance(v, str) or any(ord(c) < 32 for c in v) or len(v) > LIMITS["maxEnumValueLength"]:
                raise ValueError
            return pa.scalar(v, typ)
        if pa.types.is_boolean(typ):
            if not isinstance(v, bool):
                raise ValueError
            return pa.scalar(v, typ)
        if pa.types.is_integer(typ):
            if isinstance(v, bool) or not isinstance(v, int):
                raise ValueError
            return pa.scalar(v, typ)
        if pa.types.is_floating(typ):
            if isinstance(v, bool) or not isinstance(v, (int, float)):
                raise ValueError
            return pa.scalar(float(v), typ)
        if not isinstance(v, str):
            raise ValueError
        if pa.types.is_date(typ):
            _date(v, "date")
        else:
            _datetime(v, "datetime")
        return pa.array([v]).cast(typ)[0]
    except Exception:
        raise ValueError(f"value {v!r} does not fit type {typ}")


def _validate_field(spec, t, f, T, pos):
    L, A = LIMITS, LIMITS["maxAbsInteger"]
    ty = f.get("type")
    if ty not in TYPES:
        raise ValueError(f"unknown type {ty!r}")
    if f.get("nullable"):
        _num(f.get("nullProbability", 0), 0, 1, "nullProbability")
    rows_hint = t.get("rows") or 1
    if ty == "sequence":
        _int(f.get("start"), -A, A, "start")
        _int(f.get("step"), -A, A, "step")
    elif ty == "integer":
        lo, hi = _int(f.get("min"), -A, A, "min"), _int(f.get("max"), -A, A, "max")
        if lo > hi:
            raise ValueError("min > max")
        d = f.get("distribution", "uniform")
        if d not in DISTS:
            raise ValueError("unknown distribution")
        if d in ("skew_low", "skew_high"):
            _int(f.get("skew", 2), 2, 6, "skew")
        if f.get("unique"):
            if d != "uniform":
                raise ValueError("unique integers must use the uniform distribution")
            span = hi - lo + 1
            if span > L["maxUniqueIntegerSpan"] or (t.get("perParent") is None and span < rows_hint):
                raise ValueError("unique integer range invalid for this row count")
    elif ty == "float":
        lo, hi = _num(f.get("min"), -A, A, "min"), _num(f.get("max"), -A, A, "max")
        if lo > hi:
            raise ValueError("min > max")
        _int(f.get("decimals"), 0, 8, "decimals")
        d = f.get("distribution", "uniform")
        if d not in DISTS:
            raise ValueError("unknown distribution")
        if d in ("skew_low", "skew_high"):
            _int(f.get("skew", 2), 2, 6, "skew")
    elif ty == "boolean":
        _num(f.get("trueProbability"), 0, 1, "trueProbability")
    elif ty == "date":
        if _date(f.get("min"), "min") > _date(f.get("max"), "max"):
            raise ValueError("min date > max date")
        af = f.get("after")
        if af is not None:
            src = _fmap(t).get(af.get("field"))
            if src is None or pos[src["id"]] >= pos[f["id"]]:
                raise ValueError("'after' must point at a field listed before this one")
            if base_type(spec, t, src) != "date":
                raise ValueError("'after' must point at a date field")
            _int(af.get("maxGapDays"), 0, 36500, "maxGapDays")
    elif ty == "datetime":
        if _datetime(f.get("min"), "min") > _datetime(f.get("max"), "max"):
            raise ValueError("min datetime > max datetime")
    elif ty == "enum":
        vals = f.get("values")
        if not isinstance(vals, list) or not 1 <= len(vals) <= L["maxEnumValues"] or len(set(vals)) != len(vals):
            raise ValueError("enum values invalid")
        for v in vals:
            _text(v, "enum value")
        if f.get("weights") is not None:
            if len(f["weights"]) != len(vals):
                raise ValueError("weights must match values")
            _weights(f["weights"])
    elif ty == "phone":
        if f.get("phoneFormat") not in ("national", "international", "digits"):
            raise ValueError("bad phoneFormat")
    elif ty == "sentence":
        lo = _int(f.get("minWords"), 1, L["maxSentenceWords"], "minWords")
        hi = _int(f.get("maxWords"), 1, L["maxSentenceWords"], "maxWords")
        if lo > hi:
            raise ValueError("minWords > maxWords")
    elif ty == "pattern":
        items = parse_pattern(f.get("pattern"))
        if f.get("unique") and not any(x[0] == "num" for x in items):
            raise ValueError("a unique pattern must contain {n}")
    elif ty == "reference":
        par = T.get(f.get("table"))
        if par is None or par["id"] == t["id"]:
            raise ValueError("reference must point at another table")
        tgt = _fmap(par).get(f.get("field"))
        if tgt is None or not is_key_field(tgt) or tgt.get("nullable"):
            raise ValueError("a reference must point at a non-null key field (sequence, uuid or a unique field)")
        _int(f.get("skew", 1), 1, 6, "skew")
    elif ty == "lookup":
        via = _fmap(t).get(f.get("via"))
        if via is None or via["type"] != "reference" or pos[via["id"]] >= pos[f["id"]]:
            raise ValueError("lookup must go through a reference field listed before it")
        if f.get("field") not in _fmap(T[via["table"]]):
            raise ValueError("lookup target field not found")
    if ty in ("username", "email") and "unique" in f and not isinstance(f["unique"], bool):
        raise ValueError("unique must be boolean")
    if ty in ("username", "email") and f.get("nameFrom") is not None:
        nf, fm = f["nameFrom"], _fmap(t)

        def need(key, want):
            src = fm.get(nf.get(key))
            if src is None or pos[src["id"]] >= pos[f["id"]] or src["type"] != want:
                raise ValueError(f"nameFrom.{key} must point at a {want} field listed before this one")
        if not isinstance(nf, dict):
            raise ValueError("nameFrom must be an object")
        if set(nf) == {"full"}:
            need("full", "full_name")
        elif set(nf) == {"first", "last"}:
            need("first", "first_name")
            need("last", "last_name")
        else:
            raise ValueError("nameFrom needs either full, or first and last")
    _validate_rules(spec, t, f, pos)


# ---- plan: table order and exact row counts ----------------------------------------------------------
def order(spec):
    tables = spec["tables"]
    deps = {t["id"]: set() for t in tables}
    for t in tables:
        for f in t["fields"]:
            if f["type"] == "reference":
                deps[t["id"]].add(f["table"])
        if t.get("perParent"):
            deps[t["id"]].add(t["perParent"]["parent"])
    out, done = [], set()
    while len(out) < len(tables):
        ready = [t["id"] for t in tables if t["id"] not in done and deps[t["id"]] <= done]
        if not ready:
            raise ValueError("tables reference each other in a cycle")
        out.append(ready[0])
        done.add(ready[0])
    return out


def _cum(weights):
    c = np.cumsum(np.asarray(weights, dtype=np.float64))
    return c / c[-1]


def _count_values(spec, child, n_parent):
    pp, tid = child["perParent"], child["id"]
    c = pp["count"]
    if c["mode"] == "fixed":
        return np.full(n_parent, c["n"], dtype=np.int64)
    w = words_at(spec["seed"], tid, pp["via"], 3, np.arange(n_parent, dtype=np.int64), 1)[:, 0]
    if c["mode"] == "range":
        return c["min"] + rint(w, c["max"] - c["min"] + 1)
    cum = _cum(c["weights"])
    pos = np.minimum(np.searchsorted(cum, u01(w), side="right").astype(np.int64), len(cum) - 1)
    return np.asarray(c["values"], dtype=np.int64)[pos]


class Plan:
    def __init__(self, spec):
        self.spec, self.T = spec, _tables(spec)
        self.order = order(spec)
        self.rows, self.cum = {}, {}
        for tid in self.order:
            t = self.T[tid]
            pp = t.get("perParent")
            if pp is None:
                self.rows[tid] = t["rows"]
            else:
                cum = np.cumsum(_count_values(spec, t, self.rows[pp["parent"]])).astype(np.int64)
                total = int(cum[-1]) if len(cum) else 0
                if not 1 <= total <= LIMITS["maxRows"]:
                    raise ValueError(f"table {t['name']!r} would get {total} rows from its parent; allowed 1 to {LIMITS['maxRows']}")
                self.rows[tid], self.cum[tid] = total, cum
            up = t.get("uniquePair")
            if up:
                fm = _fmap(t)
                space = self.rows[fm[up[0]]["table"]] * self.rows[fm[up[1]]["table"]]
                if space > LIMITS["maxPairSpace"] or self.rows[tid] > space:
                    raise ValueError(f"table {t['name']!r}: unique pairs need rows <= {min(space, LIMITS['maxPairSpace'])}")


# ---- counter based RNG ---------------------------------------------------------------------------------
def _bitgen(seed, tid, fid, tag, block):
    key = np.random.SeedSequence([seed, tid, fid, tag]).generate_state(2, dtype=np.uint64)
    return np.random.Philox(key=key, counter=np.array([0, block, 0, 0], dtype=np.uint64))


def words_at(seed, tid, fid, tag, rows, k=1):
    """uint64 raw words, shape (len(rows), k), for arbitrary row indexes. Independent of chunking."""
    rows = np.asarray(rows, dtype=np.int64)
    n = len(rows)
    if n == 0:
        return np.empty((0, k), dtype=np.uint64)
    if n == 1 or bool(np.all(np.diff(rows) == 1)):
        start = int(rows[0])
        b0, b1 = start // BLOCK, (start + n - 1) // BLOCK
        parts = [_bitgen(seed, tid, fid, tag, b).random_raw(BLOCK * k).reshape(BLOCK, k) for b in range(b0, b1 + 1)]
        off = start - b0 * BLOCK
        return np.concatenate(parts)[off: off + n]
    blk = rows // BLOCK
    out = np.empty((n, k), dtype=np.uint64)
    for b in np.unique(blk):
        sel = np.nonzero(blk == b)[0]
        r = _bitgen(seed, tid, fid, tag, int(b)).random_raw(BLOCK * k).reshape(BLOCK, k)
        out[sel] = r[rows[sel] - int(b) * BLOCK]
    return out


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


def _shape(dist, skew, seed, tid, fid, rows):
    """Value in [0,1) shaped by a distribution, using only + - * / and comparisons."""
    if dist == "bell":
        w = words_at(seed, tid, fid, 4, rows, 12)
        s = np.zeros(len(rows), dtype=np.float64)
        for j in range(12):
            s = s + u01(w[:, j])
        return np.minimum(s / 12.0, 0.9999999999999999)
    u = u01(words_at(seed, tid, fid, 0, rows, 1)[:, 0])
    if dist == "skew_low":
        x = u
        for _ in range(skew - 1):
            x = x * u
        return x
    if dist == "skew_high":
        v = 1.0 - u
        x = v
        for _ in range(skew - 1):
            x = x * v
        return 1.0 - x
    return u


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


def _take(pool, idx):
    return _P[pool].take(pa.array(idx))


def _capitalize(s):
    return _join("", pc.utf8_upper(pc.utf8_slice_codeunits(s, 0, 1)), pc.utf8_slice_codeunits(s, 1))


_NO_STRING = pa.scalar(None, pa.string())


def _nonempty(s):
    return pc.if_else(pc.equal(pc.utf8_length(s), 0), _NO_STRING, s)


def _slug(a):
    """A name column as it appears in an email address: lower case letters and digits only. Empty becomes null."""
    return _nonempty(pc.replace_substring_regex(pc.utf8_lower(a), "[^a-z0-9]", ""))


def _slug_full(a):
    """A full name column as 'first.last'. Empty becomes null."""
    s = pc.replace_substring_regex(pc.utf8_lower(a), r"[^a-z0-9\s]", "")
    return _nonempty(pc.replace_substring_regex(pc.utf8_trim_whitespace(s), r"\s+", "."))


def _gen_pattern(f, seed, tid, rows):
    items = parse_pattern(f["pattern"])
    k = sum(x[3] for x in items if x[0] == "rand") + sum(1 for x in items if x[0] == "rand" and x[2] != x[3])
    w = words_at(seed, tid, f["id"], 0, rows, max(k, 1))
    col, pieces, n = 0, [], len(rows)
    for it in items:
        if it[0] == "lit":
            pieces.append(pa.scalar(it[1]))
        elif it[0] == "num":
            s = pc.cast(pa.array(rows + 1), pa.string())
            pieces.append(pc.utf8_lpad(s, it[1], "0") if it[1] else s)
        else:
            _, cls, lo, hi = it
            length = None
            if lo != hi:
                length = lo + rint(w[:, col], hi - lo + 1)
                col += 1
            cs = np.frombuffer(CHARSETS[cls], dtype=np.uint8)
            m = np.empty((n, hi), dtype=np.uint8)
            for j in range(hi):
                m[:, j] = cs[rint(w[:, col + j], len(cs))]
            col += hi
            if length is not None:
                m[np.arange(hi, dtype=np.int64)[None, :] >= length[:, None]] = 0
            pieces.append(pa.array(np.ascontiguousarray(m).view(f"S{hi}").ravel()).cast(pa.string()))
    return pc.binary_join_element_wise(*pieces, pa.scalar(""))


class Ctx:
    def __init__(self, spec, plan):
        self.spec, self.plan, self.T = spec, plan, _tables(spec)


class Chunk:
    """Rows `rows` of one table. Columns are computed lazily, so a lookup only pays for what it reads."""

    def __init__(self, ctx, t, rows):
        self.ctx, self.t, self.rows = ctx, t, np.asarray(rows, dtype=np.int64)
        self.fm, self.cache, self.refidx = _fmap(t), {}, {}

    def parent_index(self, f):
        if f["id"] in self.refidx:
            return self.refidx[f["id"]]
        seed, tid, plan = self.ctx.spec["seed"], self.t["id"], self.ctx.plan
        pp, up = self.t.get("perParent"), self.t.get("uniquePair")
        if pp and pp["via"] == f["id"]:
            idx = np.searchsorted(plan.cum[tid], self.rows, side="right").astype(np.int64)
        elif up and f["id"] in up:
            a, b = self.fm[up[0]], self.fm[up[1]]
            nb = plan.rows[b["table"]]
            key = int(words_at(seed, tid, a["id"], 2, np.zeros(1, dtype=np.int64), 1)[0, 0] & U64(0xFFFFFFFF))
            p = feistel(self.rows, plan.rows[a["table"]] * nb, key)
            self.refidx[a["id"]], self.refidx[b["id"]] = p // nb, p % nb
            return self.refidx[f["id"]]
        else:
            skew = f.get("skew", 1)
            x = _shape("uniform" if skew == 1 else "skew_low", skew, seed, tid, f["id"], self.rows)
            idx = np.minimum((x * plan.rows[f["table"]]).astype(np.int64), plan.rows[f["table"]] - 1)
        self.refidx[f["id"]] = idx
        return idx

    def col(self, fid):
        if fid in self.cache:
            return self.cache[fid]
        f = self.fm[fid]
        arr = self.raw(f)
        if f.get("nullable") and f.get("nullProbability", 0) > 0:
            mask = u01(words_at(self.ctx.spec["seed"], self.t["id"], fid, 1, self.rows, 1)[:, 0]) < f["nullProbability"]
            arr = pc.if_else(pa.array(mask), pa.scalar(None, arr.type), arr)
        for r in f.get("rules", []):
            arr = self.apply_rule(arr, r)
        self.cache[fid] = arr
        return arr

    def apply_rule(self, arr, r):
        w, th = r["when"], r["then"]
        src = self.col(w["field"])
        op = w["op"]
        if op == "is_null":
            m = pc.is_null(src)
        elif op == "not_null":
            m = pc.is_valid(src)
        elif op == "in":
            m = pc.is_in(src, value_set=pa.array([_cast_scalar(v, src.type).as_py() for v in w["value"]], type=src.type))
        else:
            m = getattr(pc, _CMP[op])(src, _cast_scalar(w["value"], src.type))
        m = pc.fill_null(m, False)
        repl = pa.scalar(None, arr.type) if th["action"] == "set_null" else _cast_scalar(th["value"], arr.type)
        return pc.if_else(m, repl, arr)

    def raw(self, f):
        ty, fid, rows, seed, tid = f["type"], f["id"], self.rows, self.ctx.spec["seed"], self.t["id"]

        def W(k=1, tag=0):
            return words_at(seed, tid, fid, tag, rows, k)

        if ty == "sequence":
            return pa.array(f["start"] + f["step"] * rows)
        if ty == "integer":
            lo, span = f["min"], f["max"] - f["min"] + 1
            if f.get("unique"):
                key = int(words_at(seed, tid, fid, 2, np.zeros(1, dtype=np.int64), 1)[0, 0] & U64(0xFFFFFFFF))
                return pa.array(lo + feistel(rows, span, key))
            d = f.get("distribution", "uniform")
            if d == "uniform":
                return pa.array(lo + rint(W()[:, 0], span))
            t = _shape(d, f.get("skew", 2), seed, tid, fid, rows)
            return pa.array(lo + np.minimum((t * span).astype(np.int64), span - 1))
        if ty == "float":
            d = f.get("distribution", "uniform")
            t = u01(W()[:, 0]) if d == "uniform" else _shape(d, f.get("skew", 2), seed, tid, fid, rows)
            return pa.array(np.round(f["min"] + t * (f["max"] - f["min"]), f["decimals"]))
        if ty == "boolean":
            return pa.array(u01(W()[:, 0]) < f["trueProbability"])
        if ty == "date":
            if f.get("after"):
                ref = self.col(f["after"]["field"])
                base = pc.fill_null(pc.cast(ref, pa.int32()), 0).to_numpy(zero_copy_only=False).astype(np.int64)
                gap = rint(W()[:, 0], f["after"]["maxGapDays"] + 1)
                out = pa.array((base + gap).astype("datetime64[D]"))
                return pc.if_else(pc.is_null(ref), pa.scalar(None, out.type), out)
            lo, hi = np.datetime64(f["min"], "D"), np.datetime64(f["max"], "D")
            days = rint(W()[:, 0], int((hi - lo).astype(np.int64)) + 1)
            return pa.array((lo + days.astype("timedelta64[D]")).astype("datetime64[D]"))
        if ty == "datetime":
            lo, hi = np.datetime64(f["min"], "s"), np.datetime64(f["max"], "s")
            secs = rint(W()[:, 0], int((hi - lo).astype(np.int64)) + 1)
            return pa.array((lo + secs.astype("timedelta64[s]")).astype("datetime64[s]"))
        if ty == "uuid":
            return _uuid_v4(W(2))
        if ty == "enum":
            vals = pa.array(f["values"])
            if f.get("weights") is not None:
                pos = np.minimum(np.searchsorted(_cum(f["weights"]), u01(W()[:, 0]), side="right").astype(np.int64), len(f["values"]) - 1)
                return vals.take(pa.array(pos))
            return vals.take(pa.array(rint(W()[:, 0], len(f["values"]))))
        if ty == "pattern":
            return _gen_pattern(f, seed, tid, rows)
        if ty == "sentence":
            w = W(1 + f["maxWords"])
            cnt = f["minWords"] + rint(w[:, 0], f["maxWords"] - f["minWords"] + 1)
            parts = [pc.if_else(pa.array(cnt > j), _take("word", rint(w[:, 1 + j], len(WORDS))), pa.scalar(None, pa.string())) for j in range(f["maxWords"])]
            return _capitalize(pc.binary_join_element_wise(*parts, pa.scalar(" "), null_handling="skip"))
        if ty == "reference":
            idx = self.parent_index(f)
            return Chunk(self.ctx, self.ctx.T[f["table"]], idx).col(f["field"])
        if ty == "lookup":
            via = self.fm[f["via"]]
            idx = self.parent_index(via)
            vals = Chunk(self.ctx, self.ctx.T[via["table"]], idx).col(f["field"])
            vcol = self.col(via["id"])
            if vcol.null_count:
                vals = pc.if_else(pc.is_null(vcol), pa.scalar(None, vals.type), vals)
            return vals
        w = W(4)
        fi, la = rint(w[:, 0], len(FIRST)), rint(w[:, 1], len(LAST))
        if ty == "first_name":
            return _take("first", fi)
        if ty == "last_name":
            return _take("last", la)
        if ty == "full_name":
            return _join(" ", _take("first", fi), _take("last", la))
        if ty in ("email", "username"):
            num = pc.cast(pa.array(rows + 1 if f.get("unique") else rint(w[:, 2], 10000)), pa.string())
            own_first, own_last = _take("first_l", fi), _take("last_l", la)
            nf = f.get("nameFrom")  # optional link to the name columns of the same row; without it the name is random
            if nf and "full" in nf:
                dotted = _slug_full(self.col(nf["full"]))
                if ty == "email":
                    name = pc.coalesce(dotted, _join(".", own_first, own_last))
                    return _join("@", _join(".", name, num), _take("domain", rint(w[:, 3], len(DOMAINS))))
                m = pc.extract_regex(dotted, r"^(?P<f>[^.]*)\.?(?P<l>.?)")
                first = pc.coalesce(_nonempty(pc.struct_field(m, [0])), own_first)
                last = pc.coalesce(_nonempty(pc.struct_field(m, [1])), own_last)
            elif nf:
                first = pc.coalesce(_slug(self.col(nf["first"])), own_first)
                last = pc.coalesce(_slug(self.col(nf["last"])), own_last)
            else:
                first, last = own_first, own_last
            if ty == "email":
                return _join("@", _join(".", first, last, num), _take("domain", rint(w[:, 3], len(DOMAINS))))
            return _join("", first, pc.utf8_slice_codeunits(last, 0, 1), num)
        if ty == "phone":
            area = _take("area", rint(w[:, 0], len(AREA)))
            line = _join("", pa.scalar("0"), pc.cast(pa.array(100 + rint(w[:, 1], 100)), pa.string()))
            fmt = f["phoneFormat"]
            if fmt == "national":
                return _join("", pa.scalar("("), area, pa.scalar(") 555-"), line)
            if fmt == "international":
                return _join("", pa.scalar("+1 "), area, pa.scalar(" 555 "), line)
            return _join("", area, pa.scalar("555"), line)
        if ty == "city":
            return _take("city", rint(w[:, 0], len(CITIES)))
        if ty == "country":
            return _take("country", rint(w[:, 0], len(COUNTRIES)))
        if ty == "postal_code":
            return pc.utf8_lpad(pc.cast(pa.array(rint(w[:, 0], 100000)), pa.string()), 5, "0")
        if ty == "street_address":
            num = pc.cast(pa.array(1 + rint(w[:, 0], 9999)), pa.string())
            return _join(" ", num, _join(" ", _take("street", rint(w[:, 1], len(STREETS))), _take("suffix", rint(w[:, 2], len(SUFFIX)))))
        if ty == "company":
            return _join(" ", _take("co_a", rint(w[:, 0], len(CO_A))), _take("co_b", rint(w[:, 1], len(CO_B))), _take("co_s", rint(w[:, 2], len(CO_SUFFIX))))
        if ty == "job_title":
            return _take("job", rint(w[:, 0], len(JOBS)))
        if ty == "url":
            host = _join("", pa.scalar("https://"), _take("domain_word", rint(w[:, 0], len(CO_A))), pa.scalar(".example.com/"))
            return _join("", host, _take("path", rint(w[:, 1], len(PATHS))), pa.scalar("/"), pc.cast(pa.array(1 + rint(w[:, 2], 9999)), pa.string()))
        if ty == "ipv4":
            return _join("", _take("subnet", rint(w[:, 0], len(SUBNETS))), pc.cast(pa.array(1 + rint(w[:, 1], 254)), pa.string()))
        raise ValueError("unreachable type " + ty)


def make_table(ctx, t, start, n):
    ch = Chunk(ctx, t, np.arange(start, start + n, dtype=np.int64))
    return pa.table([ch.col(f["id"]) for f in t["fields"]], names=[f["name"] for f in t["fields"]])


# ---- serialisers -------------------------------------------------------------------------------------
def _bytes_of(arr):
    arr = arr.combine_chunks() if isinstance(arr, pa.ChunkedArray) else arr
    if arr.null_count:
        raise ValueError("internal: null in serialised column")
    offs = np.frombuffer(arr.buffers()[1], dtype=np.int32)[arr.offset: arr.offset + len(arr) + 1]
    data = arr.buffers()[2]
    return b"" if data is None else data.to_pybytes()[int(offs[0]): int(offs[-1])]


def csv_chunk(table, spec, t, first, delimiter=","):
    opts = spec.get("csv", {})
    guard_all, null_value = opts.get("formulaGuard", True), opts.get("nullValue", "")
    fields = {f["name"]: f for f in t["fields"]}
    cols = []
    for name in table.schema.names:
        c = table[name].combine_chunks()
        f = fields[name]
        if pa.types.is_string(c.type) and guard_all and f.get("guard", "default") != "off":
            c = pc.if_else(pc.match_substring_regex(c, _FORMULA), _join("", pa.scalar("'"), c), c)
        if null_value != "" and c.null_count:
            c = pc.fill_null(pc.cast(c, pa.string()), null_value)
        cols.append(c)
    sink = pa.BufferOutputStream()
    pacsv.write_csv(pa.table(cols, names=table.schema.names), sink, pacsv.WriteOptions(include_header=first, delimiter=delimiter, quoting_style="needed"))
    return sink.getvalue().to_pybytes()


def _json_value(c):
    t = c.type
    if pa.types.is_string(t):
        s = _join("", pa.scalar('"'), pc.replace_substring(pc.replace_substring(c, "\\", "\\\\"), '"', '\\"'), pa.scalar('"'))
    elif pa.types.is_boolean(t):
        s = pc.if_else(c, "true", "false")
    elif pa.types.is_date(t):
        s = _join("", pa.scalar('"'), pc.cast(c, pa.string()), pa.scalar('"'))
    elif pa.types.is_timestamp(t):
        s = _join("", pa.scalar('"'), pc.strftime(c, "%Y-%m-%dT%H:%M:%S"), pa.scalar('"'))
    else:
        s = pc.cast(c, pa.string())
    return pc.fill_null(s, "null")


def json_chunk(table, first, last):
    frags = [_join("", pa.scalar(json.dumps(nm) + ":"), _json_value(table[nm].combine_chunks())) for nm in table.schema.names]
    body = _bytes_of(_join("", pa.scalar(",\n{"), _join(",", *frags), pa.scalar("}")))
    if first:
        body = b"[\n" + body[2:]
    if last:
        body += b"\n]\n"
    return body


class Run:
    """One export run over all files of the export, in dependency order. JS calls next(entry, start, n) in order.
    An entry is a table file, or a small static file (the SQL drop script) that has no rows."""

    def __init__(self, spec_json):
        import tdg_formats as F
        self.spec = validate_spec(json.loads(spec_json))
        self.plan = Plan(self.spec)
        if self.spec["format"] == "xlsx" and any(r > LIMITS["xlsxMaxRows"] for r in self.plan.rows.values()):
            raise ValueError("xlsx files are limited to " + str(LIMITS["xlsxMaxRows"]) + " rows per table")
        self.ctx = Ctx(self.spec, self.plan)
        self.order = self.plan.order
        fmt, multi = self.spec["format"], len(self.order) > 1
        names = [self.ctx.T[tid]["name"] for tid in self.order]
        self.entries = []
        if fmt == "sql" and multi and self.spec["sql"]["dropTables"]:
            self.entries.append({"static": True, "file": "00_drop_tables.sql", "name": "drop_tables", "rows": 0, "data": F.drop_script(self.spec, names)})
        for i, tid in enumerate(self.order):
            t = self.ctx.T[tid]
            pre = f"{i + 1:02d}_" if fmt == "sql" and multi else ""
            self.entries.append({"static": False, "tid": tid, "file": f"{pre}{t['name'] + ('-table' if not pre and t['name'].lower() in RESERVED_FILES else '')}.{F.EXT[fmt]}", "name": t["name"], "rows": self.plan.rows[tid], "w": F.make_writer(self.spec, t, self.plan)})
        n = len(self.entries)
        self.crc, self.bytes, self.done, self.cur = [0] * n, [0] * n, [0] * n, 0

    def table_info(self):
        return json.dumps([{"index": i, "name": e["name"], "rows": e["rows"], "file": e["file"], "static": e["static"]} for i, e in enumerate(self.entries)])

    def static_bytes(self, i):
        e = self.entries[i]
        b = e["data"]
        self.crc[i], self.bytes[i] = zlib.crc32(b), len(b)
        return b

    def stats(self):
        return json.dumps({"crc": self.crc, "bytes": self.bytes, "rows": self.done})

    def next(self, ti, start, n):
        e = self.entries[ti]
        total = e["rows"]
        if e["static"] or start != self.done[ti] or n < 1 or start + n > total or any(not x["static"] and self.done[j] < x["rows"] for j, x in enumerate(self.entries[:ti])):
            raise ValueError("chunks must be requested in order and stay inside the row count")
        tbl = make_table(self.ctx, self.ctx.T[e["tid"]], start, n)
        b = e["w"].chunk(tbl, start == 0, start + n == total)
        self.crc[ti] = zlib.crc32(b, self.crc[ti])
        self.bytes[ti] += len(b)
        self.done[ti] += n
        return b


def plan_info(spec_json):
    spec = validate_spec(json.loads(spec_json))
    plan = Plan(spec)
    T = _tables(spec)
    return json.dumps({"tables": [{"id": tid, "name": T[tid]["name"], "rows": plan.rows[tid]} for tid in plan.order], "totalRows": sum(plan.rows.values())})


def preview(spec_json, table_id, n):
    spec = validate_spec(json.loads(spec_json))
    plan = Plan(spec)
    ctx = Ctx(spec, plan)
    n = max(1, min(int(n), LIMITS["maxPreviewRows"], plan.rows[table_id]))
    tbl = make_table(ctx, ctx.T[table_id], 0, n)
    cols = {name: tbl[name].to_pylist() for name in tbl.schema.names}
    rows = [[cols[name][i] for name in tbl.schema.names] for i in range(n)]
    return json.dumps({"columns": tbl.schema.names, "rows": rows, "totalRows": plan.rows[table_id]}, default=str)
