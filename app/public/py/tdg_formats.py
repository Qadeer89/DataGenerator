"""Output writers for the Test Data Generator engine (Phase 3).

Each writer turns one chunk of a table (a pyarrow Table) into bytes. A writer's output must not depend on the
chunk size: the same rows always give the same bytes (SQL batches and Parquet row groups are re-cut on a fixed grid).
Loaded next to tdg_engine.py, in CPython and in Pyodide.
"""
import json

import numpy as np
import pyarrow as pa
import pyarrow.compute as pc
import pyarrow.csv as pacsv
import pyarrow.parquet as pq

import tdg_engine as E

FORMATS = ("csv", "tsv", "json", "ndjson", "xml", "sql", "parquet", "mongodb", "elasticsearch", "couchdb", "dynamodb", "firebase", "redis", "xlsx", "avro")
EXT = {"csv": "csv", "tsv": "tsv", "json": "json", "ndjson": "ndjson", "xml": "xml", "sql": "sql", "parquet": "parquet", "mongodb": "jsonl", "elasticsearch": "ndjson", "couchdb": "json", "dynamodb": "json", "firebase": "json", "redis": "resp", "xlsx": "xlsx", "avro": "avro"}
DIALECTS = ("postgresql", "mysql", "mariadb", "sqlite", "sqlserver", "oracle", "snowflake", "redshift", "bigquery")
PARQUET_CODECS = ("none", "snappy", "gzip", "zstd")
PARQUET_ROW_GROUP = 50_000  # fixed grid: row groups do not depend on the chunk size


def _join(sep, *arrs):
    return pc.binary_join_element_wise(*arrs, pa.scalar(sep))


# ---- sql dialect table ----------------------------------------------------------------------------------
# q: identifier quote pair, esc_bs: backslash is an escape character inside '...' literals,
# types: logical -> column type, max_ident: identifier length limit that we enforce.
_D = {
    "postgresql": dict(q=('"', '"'), esc_bs=False, nprefix="", max_ident=63, int="BIGINT", float="DOUBLE PRECISION", bool="BOOLEAN", date="DATE", ts="TIMESTAMP", str="VARCHAR(255)", text="TEXT"),
    "mysql": dict(q=("`", "`"), esc_bs=True, nprefix="", max_ident=64, int="BIGINT", float="DOUBLE", bool="BOOLEAN", date="DATE", ts="DATETIME", str="VARCHAR(255)", text="TEXT", tail=" DEFAULT CHARSET=utf8mb4"),
    "mariadb": dict(q=("`", "`"), esc_bs=True, nprefix="", max_ident=64, int="BIGINT", float="DOUBLE", bool="BOOLEAN", date="DATE", ts="DATETIME", str="VARCHAR(255)", text="TEXT", tail=" DEFAULT CHARSET=utf8mb4"),
    "sqlite": dict(q=('"', '"'), esc_bs=False, nprefix="", max_ident=63, int="INTEGER", float="REAL", bool="INTEGER", date="TEXT", ts="TEXT", str="TEXT", text="TEXT"),
    "sqlserver": dict(q=("[", "]"), esc_bs=False, nprefix="N", max_ident=128, int="BIGINT", float="FLOAT(53)", bool="BIT", date="DATE", ts="DATETIME2(0)", str="NVARCHAR(255)", text="NVARCHAR(MAX)"),
    "oracle": dict(q=('"', '"'), esc_bs=False, nprefix="", max_ident=30, int="NUMBER(19)", float="BINARY_DOUBLE", bool="NUMBER(1)", date="DATE", ts="TIMESTAMP(0)", str="VARCHAR2(255 CHAR)", text="VARCHAR2(4000 CHAR)"),
    "snowflake": dict(q=('"', '"'), esc_bs=True, nprefix="", max_ident=255, int="BIGINT", float="FLOAT", bool="BOOLEAN", date="DATE", ts="TIMESTAMP_NTZ(0)", str="VARCHAR(255)", text="VARCHAR(16777216)"),
    "redshift": dict(q=('"', '"'), esc_bs=True, nprefix="", max_ident=127, int="BIGINT", float="DOUBLE PRECISION", bool="BOOLEAN", date="DATE", ts="TIMESTAMP", str="VARCHAR(255)", text="VARCHAR(65535)"),
    "bigquery": dict(q=("`", "`"), esc_bs=True, nprefix="", max_ident=300, int="INT64", float="FLOAT64", bool="BOOL", date="DATE", ts="DATETIME", str="STRING", text="STRING"),
}
SQL_BOOL_NUM = {"sqlserver", "sqlite", "oracle"}  # booleans written as 1 / 0


def validate_sql_options(spec):
    o = spec.get("sql", {})
    if o.get("dialect") not in DIALECTS:
        raise ValueError("unknown SQL dialect")
    E._int(o.get("batchSize"), 1, 1000, "batchSize")
    if not isinstance(o.get("dropTables"), bool):
        raise ValueError("dropTables must be boolean")
    lim = _D[o["dialect"]]["max_ident"]
    for t in spec["tables"]:
        for nm in [t["name"]] + [f["name"] for f in t["fields"]]:
            if len(nm) > lim:
                raise ValueError(f"{o['dialect']} allows identifiers up to {lim} characters; {nm!r} is longer")


def validate_parquet_options(spec):
    if spec.get("parquet", {}).get("compression") not in PARQUET_CODECS:
        raise ValueError("unknown parquet compression")
    if spec["parquet"]["compression"] != "none" and not pa.Codec.is_available(spec["parquet"]["compression"]):
        raise ValueError("this parquet codec is not available in this runtime")


# ---- text writers -----------------------------------------------------------------------------------------
class CsvW:
    def __init__(self, spec, t, delimiter=","):
        self.spec, self.t, self.delim = spec, t, delimiter

    def chunk(self, tbl, first, last):
        return E.csv_chunk(tbl, self.spec, self.t, first, self.delim)


class JsonW:
    def __init__(self, spec, t):
        pass

    def chunk(self, tbl, first, last):
        return E.json_chunk(tbl, first, last)


class NdjsonW:
    def __init__(self, spec, t):
        pass

    def chunk(self, tbl, first, last):
        frags = [_join("", pa.scalar(json.dumps(nm) + ":"), E._json_value(tbl[nm].combine_chunks())) for nm in tbl.schema.names]
        return E._bytes_of(_join("", pa.scalar("{"), _join(",", *frags), pa.scalar("}\n")))


def _xml_text(c):
    s = c if pa.types.is_string(c.type) else pc.cast(c, pa.string())
    return pc.replace_substring(pc.replace_substring(pc.replace_substring(s, "&", "&amp;"), "<", "&lt;"), ">", "&gt;")


class XmlW:
    """<rows><row><field>text</field>...</row></rows>; an empty value is <field nil="true"/>. Names are already valid XML names."""

    def __init__(self, spec, t):
        self.t = t

    def chunk(self, tbl, first, last):
        parts = []
        for nm in tbl.schema.names:
            c = tbl[nm].combine_chunks()
            if pa.types.is_boolean(c.type):
                c = pc.if_else(c, "true", "false")
            elif pa.types.is_timestamp(c.type):
                c = pc.strftime(c, "%Y-%m-%dT%H:%M:%S")
            el = _join("", pa.scalar(f"<{nm}>"), _xml_text(c), pa.scalar(f"</{nm}>"))
            parts.append(pc.fill_null(el, f'<{nm} nil="true"/>'))
        body = E._bytes_of(_join("", pa.scalar("  <row>"), *parts, pa.scalar("</row>\n")))
        head = b'<?xml version="1.0" encoding="UTF-8"?>\n<rows table="' + self.t["name"].encode() + b'">\n' if first else b""
        return head + body + (b"</rows>\n" if last else b"")


# ---- sql ----------------------------------------------------------------------------------------------------
def _long_text(spec, t, f, depth=0):
    if f["type"] == "sentence":
        return True
    if depth > 12:
        return False
    T = E._tables(spec)
    if f["type"] == "reference":
        par = T[f["table"]]
        return _long_text(spec, par, E._fmap(par)[f["field"]], depth + 1)
    if f["type"] == "lookup":
        via = E._fmap(t)[f["via"]]
        par = T[via["table"]]
        return _long_text(spec, par, E._fmap(par)[f["field"]], depth + 1)
    return False


def _can_be_null(f):
    return bool(f.get("nullable")) or any(r["then"]["action"] == "set_null" for r in f.get("rules", [])) or f["type"] in ("lookup",) or (f["type"] == "date" and f.get("after") is not None)


class SqlW:
    def __init__(self, spec, t, plan):
        self.spec, self.t, self.plan = spec, t, plan
        o = spec["sql"]
        self.dialect = o["dialect"]
        self.d = _D[self.dialect]
        self.batch = o["batchSize"]
        self.cols = [f["name"] for f in t["fields"]]
        if self.dialect == "oracle":  # INSERT ALL allows at most 999 values in total
            self.batch = max(1, min(self.batch, 999 // len(self.cols)))
        self.pending = []
        self.drop_inline = o["dropTables"] and len(spec["tables"]) == 1

    def ident(self, name):
        a, b = self.d["q"]
        return f"{a}{name}{b}"

    def col_type(self, f):
        d = self.d
        typ = E.arrow_type_of(self.spec, self.t, f)
        if pa.types.is_integer(typ):
            return d["int"]
        if pa.types.is_floating(typ):
            return d["float"]
        if pa.types.is_boolean(typ):
            return d["bool"]
        if pa.types.is_date(typ):
            return d["date"]
        if pa.types.is_timestamp(typ):
            return d["ts"]
        return d["text"] if _long_text(self.spec, self.t, f) else d["str"]

    def header(self):
        T = E._tables(self.spec)
        fm = E._fmap(self.t)
        lines = [f"-- Synthetic test data for table {self.t['name']}. Generated locally by Test Data Generator; not real data.",
                 f"-- Dialect: {self.dialect}. Run the files of an export in file name order (parents before children)."]
        out = "\n".join(lines) + "\n"
        if self.drop_inline:
            out += drop_statement(self.dialect, self.ident(self.t["name"]), self.d) + "\n"
        defs = []
        for f in self.t["fields"]:
            pk = self.pk_cols() == [f["id"]]
            nn = " NOT NULL" if (pk or (self.pk_cols() and f["id"] in self.pk_cols())) else ""
            defs.append(f"  {self.ident(f['name'])} {self.col_type(f)}{nn}")
        pkc = self.pk_cols()
        if pkc:
            ne = " NOT ENFORCED" if self.dialect == "bigquery" else ""
            defs.append(f"  PRIMARY KEY ({', '.join(self.ident(fm[i]['name']) for i in pkc)}){ne}")
        for f in self.t["fields"]:
            if E.is_key_field(f) and not f.get("nullable") and [f["id"]] != pkc and self.dialect != "bigquery":
                defs.append(f"  UNIQUE ({self.ident(f['name'])})")
        up = self.t.get("uniquePair")
        if up and self.dialect != "bigquery" and not any(_can_be_null(fm[i]) for i in up) and sorted(up) != sorted(pkc or []):
            defs.append(f"  UNIQUE ({', '.join(self.ident(fm[i]['name']) for i in up)})")
        for f in self.t["fields"]:
            if f["type"] == "reference":
                par = T[f["table"]]
                ne = " NOT ENFORCED" if self.dialect == "bigquery" else ""
                defs.append(f"  FOREIGN KEY ({self.ident(f['name'])}) REFERENCES {self.ident(par['name'])} ({self.ident(E._fmap(par)[f['field']]['name'])}){ne}")
        return out + f"CREATE TABLE {self.ident(self.t['name'])} (\n" + ",\n".join(defs) + f"\n){self.d.get('tail', '')};\n\n"

    def pk_cols(self):
        fm = E._fmap(self.t)
        for f in self.t["fields"]:
            if E.is_key_field(f) and not _can_be_null(f):
                return [f["id"]]
        up = self.t.get("uniquePair")
        if up and not any(_can_be_null(fm[i]) for i in up):
            return list(up)
        return []

    def lit_cols(self, tbl):
        d, dia = self.d, self.dialect
        out = []
        for nm in tbl.schema.names:
            c = tbl[nm].combine_chunks()
            t = c.type
            if pa.types.is_string(t):
                s = c
                if d["esc_bs"]:
                    s = pc.replace_substring(s, "\\", "\\\\")
                s = pc.replace_substring(s, "'", "\\'" if dia == "bigquery" else "''")
                lit = _join("", pa.scalar(d["nprefix"] + "'"), s, pa.scalar("'"))
            elif pa.types.is_boolean(t):
                lit = pc.if_else(c, "1", "0") if dia in SQL_BOOL_NUM else pc.if_else(c, "TRUE", "FALSE")
            elif pa.types.is_date(t):
                lit = _join("", pa.scalar("DATE '" if dia in ("oracle", "bigquery") else "'"), pc.cast(c, pa.string()), pa.scalar("'"))
            elif pa.types.is_timestamp(t):
                pre = {"oracle": "TIMESTAMP '", "bigquery": "DATETIME '"}.get(dia, "'")
                lit = _join("", pa.scalar(pre), pc.strftime(c, "%Y-%m-%d %H:%M:%S"), pa.scalar("'"))
            else:
                lit = pc.cast(c, pa.string())
            out.append(pc.fill_null(lit, "NULL"))
        return out

    def chunk(self, tbl, first, last):
        out = self.header() if first else ""
        lits = self.lit_cols(tbl)
        rows = _join(", ", *lits) if lits else pa.array([""] * tbl.num_rows)
        cols_sql = ", ".join(self.ident(c) for c in self.cols)
        tname = self.ident(self.t["name"])
        if self.dialect == "oracle":
            rows = _join("", pa.scalar(f"  INTO {tname} ({cols_sql}) VALUES ("), rows, pa.scalar(")"))
        else:
            rows = _join("", pa.scalar("("), rows, pa.scalar(")"))
        self.pending.extend(rows.to_pylist())
        b = self.batch
        take = len(self.pending) if last else (len(self.pending) // b) * b
        stmts = []
        for i in range(0, take, b):
            part = self.pending[i:i + b]
            if self.dialect == "oracle":
                stmts.append("INSERT ALL\n" + "\n".join(part) + "\nSELECT 1 FROM DUAL;\n")
            else:
                stmts.append(f"INSERT INTO {tname} ({cols_sql}) VALUES\n" + ",\n".join(part) + ";\n")
        self.pending = self.pending[take:]
        return (out + "".join(stmts)).encode("utf-8")


def drop_statement(dialect, qname, d):
    if dialect == "oracle":
        return f"BEGIN EXECUTE IMMEDIATE 'DROP TABLE {qname} CASCADE CONSTRAINTS'; EXCEPTION WHEN OTHERS THEN IF SQLCODE != -942 THEN RAISE; END IF; END;\n/"
    if dialect == "postgresql" or dialect == "redshift":
        return f"DROP TABLE IF EXISTS {qname} CASCADE;"
    return f"DROP TABLE IF EXISTS {qname};"


def drop_script(spec, order_names):
    dialect = spec["sql"]["dialect"]
    d = _D[dialect]
    a, b = d["q"]
    lines = ["-- Removes the tables of this export, children first. Synthetic test data only."]
    if dialect in ("mysql", "mariadb"):
        lines.append("SET FOREIGN_KEY_CHECKS = 0;")
    for nm in reversed(order_names):
        lines.append(drop_statement(dialect, f"{a}{nm}{b}", d))
    if dialect in ("mysql", "mariadb"):
        lines.append("SET FOREIGN_KEY_CHECKS = 1;")
    return ("\n".join(lines) + "\n").encode("utf-8")


# ---- parquet --------------------------------------------------------------------------------------------------
class _Collect:
    """File-like sink that keeps what pyarrow writes until we drain it; tell() is the absolute position."""

    def __init__(self):
        self.parts, self.pos, self.closed = [], 0, False

    def write(self, b):
        b = bytes(b)
        self.parts.append(b)
        self.pos += len(b)
        return len(b)

    def tell(self):
        return self.pos

    def flush(self):
        pass

    def close(self):
        self.closed = True

    def writable(self):
        return True

    def seekable(self):
        return False

    def readable(self):
        return False

    def drain(self):
        out = b"".join(self.parts)
        self.parts = []
        return out


class ParquetW:
    def __init__(self, spec, t):
        self.codec = spec["parquet"]["compression"]
        self.schema = pa.schema([(f["name"], E.arrow_type_of(spec, t, f)) for f in t["fields"]])
        self.sink, self.writer, self.pending = _Collect(), None, []
        self.pending_rows = 0

    def _flush(self, rows):
        if not self.pending:
            return
        tbl = pa.concat_tables(self.pending).cast(self.schema)
        self.pending, self.pending_rows = [], 0
        for s in range(0, tbl.num_rows, PARQUET_ROW_GROUP):
            self.writer.write_table(tbl.slice(s, PARQUET_ROW_GROUP).combine_chunks(), row_group_size=PARQUET_ROW_GROUP)

    def chunk(self, tbl, first, last):
        if self.writer is None:
            self.writer = pq.ParquetWriter(pa.PythonFile(self.sink, mode="w"), self.schema, compression=self.codec, use_dictionary=True, version="2.6", write_statistics=True)
        self.pending.append(tbl)
        self.pending_rows += tbl.num_rows
        # keep the row group grid fixed: write only whole groups until the last chunk
        if last:
            self._flush(self.pending_rows)
            self.writer.close()
        elif self.pending_rows >= PARQUET_ROW_GROUP:
            whole = (self.pending_rows // PARQUET_ROW_GROUP) * PARQUET_ROW_GROUP
            allt = pa.concat_tables(self.pending)
            self.writer.write_table(allt.slice(0, whole).cast(self.schema).combine_chunks(), row_group_size=PARQUET_ROW_GROUP)
            rest = allt.slice(whole)
            self.pending, self.pending_rows = ([rest] if rest.num_rows else []), rest.num_rows
        return self.sink.drain()


def make_writer(spec, t, plan):
    f = spec["format"]
    if f == "csv":
        return CsvW(spec, t)
    if f == "tsv":
        return CsvW(spec, t, "\t")
    if f == "json":
        return JsonW(spec, t)
    if f == "ndjson":
        return NdjsonW(spec, t)
    if f == "xml":
        return XmlW(spec, t)
    if f == "sql":
        return SqlW(spec, t, plan)
    if f == "parquet":
        return ParquetW(spec, t)
    import tdg_formats2 as G
    cls = {"mongodb": G.MongoW, "elasticsearch": G.EsW, "couchdb": G.CouchW, "dynamodb": G.DdbW, "firebase": G.FirebaseW, "redis": G.RedisW, "xlsx": G.XlsxW, "avro": G.AvroW}.get(f)
    if cls:
        return cls(spec, t)
    raise ValueError("unsupported format")
