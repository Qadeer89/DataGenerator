"""Phase 3, part 2 writers: NoSQL JSON variants, XLSX (own OOXML writer) and Avro (own container encoder).
Same contract as tdg_formats.py: a writer turns one chunk into bytes, and the bytes never depend on the chunk size."""
import json
import struct
import zlib

import numpy as np
import pyarrow as pa
import pyarrow.compute as pc

import tdg_engine as E

_join = lambda sep, *a: pc.binary_join_element_wise(*a, pa.scalar(sep))
JSON_NAME = {}


def _jname(nm):
    return json.dumps(nm)


def _frag(tbl, nm, conv):
    return _join("", pa.scalar(_jname(nm) + ":"), conv(tbl[nm].combine_chunks()))


def _obj(tbl, conv, skip_null=False):
    """One JSON object per row as a string array; conv(column) gives the JSON text of a value (null -> 'null')."""
    frags = []
    for nm in tbl.schema.names:
        c = tbl[nm].combine_chunks()
        f = _join("", pa.scalar(_jname(nm) + ":"), conv(c))
        frags.append(pc.if_else(pc.is_valid(c), f, "") if skip_null else f)
    if not skip_null:
        return _join("", pa.scalar("{"), _join(",", *frags), pa.scalar("}"))
    # drop empty fragments and their commas: join with a marker then clean up
    body = _join("\x1f", *frags)
    body = pc.replace_substring_regex(body, "\x1f+", ",")
    body = pc.replace_substring_regex(body, "^,|,$", "")
    return _join("", pa.scalar("{"), body, pa.scalar("}"))


def _plain(c):
    return E._json_value(c)


def _ext_json(c):
    """MongoDB Extended JSON (relaxed): dates become {"$date": ...}."""
    t = c.type
    if pa.types.is_date(t):
        s = _join("", pa.scalar('{"$date":"'), pc.cast(c, pa.string()), pa.scalar('T00:00:00Z"}'))
        return pc.fill_null(s, "null")
    if pa.types.is_timestamp(t):
        s = _join("", pa.scalar('{"$date":"'), pc.strftime(c, "%Y-%m-%dT%H:%M:%S"), pa.scalar('Z"}'))
        return pc.fill_null(s, "null")
    return E._json_value(c)


def _ddb(c):
    """DynamoDB typed JSON."""
    t = c.type
    if pa.types.is_boolean(t):
        v = _join("", pa.scalar('{"BOOL":'), pc.if_else(c, "true", "false"), pa.scalar("}"))
    elif pa.types.is_integer(t) or pa.types.is_floating(t):
        v = _join("", pa.scalar('{"N":"'), pc.cast(c, pa.string()), pa.scalar('"}'))
    else:
        if pa.types.is_date(t) or pa.types.is_timestamp(t):
            s = pc.cast(c, pa.string()) if pa.types.is_date(t) else pc.strftime(c, "%Y-%m-%dT%H:%M:%S")
        else:
            s = c
        s = pc.replace_substring(pc.replace_substring(s, "\\", "\\\\"), '"', '\\"')
        v = _join("", pa.scalar('{"S":"'), s, pa.scalar('"}'))
    return pc.fill_null(v, '{"NULL":true}')


class _Lines:
    def __init__(self, spec, t):
        self.t, self.n = t, 0
        self.key = next((f["name"] for f in t["fields"] if E.is_key_field(f) and not f.get("nullable")), None)

    def ids(self, tbl):
        if self.key:
            return pc.cast(tbl[self.key].combine_chunks(), pa.string())
        return pc.cast(pa.array(np.arange(self.n, self.n + tbl.num_rows, dtype=np.int64)), pa.string())


class MongoW(_Lines):
    def chunk(self, tbl, first, last):
        return E._bytes_of(_join("", _obj(tbl, _ext_json), pa.scalar("\n")))


class EsW(_Lines):
    """Elasticsearch / OpenSearch _bulk body: an action line, then the document, per row. Null fields are left out."""

    def chunk(self, tbl, first, last):
        ids = pc.replace_substring(pc.replace_substring(self.ids(tbl), "\\", "\\\\"), '"', '\\"')
        act = _join("", pa.scalar('{"index":{"_index":"' + self.t["name"] + '","_id":"'), ids, pa.scalar('"}}\n'))
        out = E._bytes_of(_join("", act, _obj(tbl, _plain, skip_null=True), pa.scalar("\n")))
        self.n += tbl.num_rows
        return out


class CouchW(_Lines):
    """CouchDB _bulk_docs body: {"docs":[...]}. CouchDB assigns the _id values."""

    def chunk(self, tbl, first, last):
        body = E._bytes_of(_join("", pa.scalar(",\n"), _obj(tbl, _plain, skip_null=True)))
        if first:
            body = b'{"docs":[\n' + body[2:]
        return body + (b"\n]}\n" if last else b"")


class DdbW(_Lines):
    """DynamoDB JSON lines as used by 'import from S3': {"Item": {"col": {"S": "x"}}}"""

    def chunk(self, tbl, first, last):
        return E._bytes_of(_join("", pa.scalar('{"Item":'), _obj(tbl, _ddb), pa.scalar("}\n")))


class FirebaseW(_Lines):
    """Realtime Database import: {"<table>": {"<key>": {...}}}. Keys are the key field value, or the row number."""

    def chunk(self, tbl, first, last):
        ids = self.ids(tbl)
        ids = pc.replace_substring_regex(ids, r'[.$#\[\]/"\\]', "_")
        body = E._bytes_of(_join("", pa.scalar(",\n"), _join("", pa.scalar('"'), ids, pa.scalar('":'), _obj(tbl, _plain, skip_null=True))))
        self.n += tbl.num_rows
        if first:
            body = ('{"' + self.t["name"] + '":{\n').encode() + body[2:]
        return body + (b"\n}}\n" if last else b"")


class RedisW(_Lines):
    """Redis protocol (RESP) stream for redis-cli --pipe: one HSET <table>:<key> field value ... per row. Null fields are skipped."""

    def chunk(self, tbl, first, last):
        pre = self.t["name"] + ":"
        key = _join("", pa.scalar(pre), self.ids(tbl))
        n = tbl.num_rows
        parts, cnt = [], np.full(n, 2, dtype=np.int64)
        for nm in tbl.schema.names:
            c = tbl[nm].combine_chunks()
            v = c if pa.types.is_string(c.type) else (pc.if_else(c, "true", "false") if pa.types.is_boolean(c.type) else (pc.strftime(c, "%Y-%m-%dT%H:%M:%S") if pa.types.is_timestamp(c.type) else pc.cast(c, pa.string())))
            valid = pc.is_valid(c)
            cnt += 2 * np.asarray(valid.to_numpy(zero_copy_only=False), dtype=np.int64)
            ln = pc.cast(pc.binary_length(v), pa.string())
            frag = _join("", pa.scalar(f"${len(nm.encode())}\r\n{nm}\r\n$"), ln, pa.scalar("\r\n"), v, pa.scalar("\r\n"))
            parts.append(pc.if_else(valid, frag, ""))
        klen = pc.cast(pc.binary_length(key), pa.string())
        head = _join("", pa.scalar("*"), pc.cast(pa.array(cnt), pa.string()), pa.scalar("\r\n$4\r\nHSET\r\n$"), klen, pa.scalar("\r\n"), key, pa.scalar("\r\n"))
        self.n += n
        return E._bytes_of(_join("", head, *parts))


# ---- streaming ZIP (for XLSX) -------------------------------------------------------------------------------------
class StreamZip:
    """Minimal streaming ZIP with deflate and data descriptors, fixed timestamp so output is reproducible."""
    DOS_TIME, DOS_DATE = 0, 0x21

    def __init__(self):
        self.pos, self.central, self.cur = 0, [], None

    def _local(self, name, flag, crc, csize, usize, method):
        nb = name.encode()
        return struct.pack("<IHHHHHIIIHH", 0x04034B50, 20, flag | 0x800, method, self.DOS_TIME, self.DOS_DATE, crc, csize, usize, len(nb), 0) + nb

    def whole(self, name, data):
        crc, off = zlib.crc32(data), self.pos
        z = zlib.compressobj(6, zlib.DEFLATED, -15)
        comp = z.compress(data) + z.flush()
        out = self._local(name, 0, crc, len(comp), len(data), 8) + comp
        self.central.append((name, crc, len(comp), len(data), off, 0, 8))
        self.pos += len(out)
        return out

    def begin(self, name):
        self.cur = dict(name=name, off=self.pos, crc=0, size=0, csize=0, buf=b"", z=zlib.compressobj(6, zlib.DEFLATED, -15))
        out = self._local(name, 8, 0, 0, 0, 8)
        self.pos += len(out)
        return out

    def write(self, data):
        c = self.cur
        c["crc"] = zlib.crc32(data, c["crc"])
        c["size"] += len(data)
        # compress in fixed 64 KiB blocks so the compressed bytes do not depend on how the caller split the data
        c["buf"] += data
        take = (len(c["buf"]) // 65536) * 65536
        comp = b"".join(c["z"].compress(c["buf"][i:i + 65536]) for i in range(0, take, 65536))
        c["buf"] = c["buf"][take:]
        c["csize"] += len(comp)
        self.pos += len(comp)
        return comp

    def end(self):
        c = self.cur
        tail = c["z"].compress(c["buf"]) + c["z"].flush()
        c["csize"] += len(tail)
        desc = struct.pack("<IIII", 0x08074B50, c["crc"], c["csize"], c["size"])
        self.central.append((c["name"], c["crc"], c["csize"], c["size"], c["off"], 8, 8))
        self.cur = None
        self.pos += len(tail) + len(desc)
        return tail + desc

    def finish(self):
        start, out = self.pos, b""
        for name, crc, cs, us, off, flag, method in self.central:
            nb = name.encode()
            out += struct.pack("<IHHHHHHIIIHHHHHII", 0x02014B50, 20, 20, flag | 0x800, method, self.DOS_TIME, self.DOS_DATE, crc, cs, us, len(nb), 0, 0, 0, 0, 0, off) + nb
        out += struct.pack("<IHHHHIIH", 0x06054B50, 0, 0, len(self.central), len(self.central), len(out), start, 0)
        return out


# ---- xlsx ---------------------------------------------------------------------------------------------------------
def _col(i):
    s = ""
    i += 1
    while i:
        i, r = divmod(i - 1, 26)
        s = chr(65 + r) + s
    return s


def _xesc(s):
    return pc.replace_substring(pc.replace_substring(pc.replace_substring(s, "&", "&amp;"), "<", "&lt;"), ">", "&gt;")


XLSX_STYLES = ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
               '<numFmts count="1"><numFmt numFmtId="164" formatCode="yyyy\\-mm\\-dd\\ hh:mm:ss"/></numFmts>'
               '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>'
               '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>'
               '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>'
               '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
               '<cellXfs count="4"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="14" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>'
               '<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs>'
               '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>')


class XlsxW:
    def __init__(self, spec, t):
        self.t, self.z, self.row = t, StreamZip(), 0
        self.names = [f["name"] for f in t["fields"]]

    def _begin(self):
        z = self.z
        sheet_name = self.t["name"][:31]
        out = z.whole("[Content_Types].xml", ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
            '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>'
            '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
            '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'
            '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>').encode())
        out += z.whole("_rels/.rels", ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>').encode())
        out += z.whole("xl/workbook.xml", ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" '
            'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="' + sheet_name + '" sheetId="1" r:id="rId1"/></sheets></workbook>').encode())
        out += z.whole("xl/_rels/workbook.xml.rels", ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>'
            '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>').encode())
        out += z.whole("xl/styles.xml", XLSX_STYLES.encode())
        out += z.begin("xl/worksheets/sheet1.xml")
        cells = "".join(f'<c r="{_col(i)}1" t="inlineStr" s="3"><is><t>{n}</t></is></c>' for i, n in enumerate(self.names))
        out += z.write(('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>'
                        f'<row r="1">{cells}</row>\n').encode())
        return out

    def chunk(self, tbl, first, last):
        out = self._begin() if first else b""
        n = tbl.num_rows
        rn = pc.cast(pa.array(np.arange(self.row + 2, self.row + 2 + n, dtype=np.int64)), pa.string())
        cells = []
        for i, nm in enumerate(self.names):
            c = tbl[nm].combine_chunks()
            t = c.type
            ref = _join("", pa.scalar(f'<c r="{_col(i)}'), rn, pa.scalar('"'))
            if pa.types.is_string(t):
                body = _join("", ref, pa.scalar(' t="inlineStr"><is><t xml:space="preserve">'), _xesc(c), pa.scalar("</t></is></c>"))
            elif pa.types.is_boolean(t):
                body = _join("", ref, pa.scalar(' t="b"><v>'), pc.if_else(c, "1", "0"), pa.scalar("</v></c>"))
            elif pa.types.is_date(t):
                serial = pc.cast(pc.add(pc.cast(c, pa.int32()).cast(pa.int64()), pa.scalar(25569, pa.int64())), pa.string())
                body = _join("", ref, pa.scalar(' s="1"><v>'), serial, pa.scalar("</v></c>"))
            elif pa.types.is_timestamp(t):
                secs = pc.cast(pc.cast(c, pa.timestamp("s")), pa.int64()).fill_null(0).to_numpy(zero_copy_only=False)
                serial = pc.cast(pa.array(secs / 86400.0 + 25569.0), pa.string())
                body = _join("", ref, pa.scalar(' s="2"><v>'), serial, pa.scalar("</v></c>"))
            else:
                body = _join("", ref, pa.scalar("><v>"), pc.cast(c, pa.string()), pa.scalar("</v></c>"))
            cells.append(pc.if_else(pc.is_valid(c), body, ""))
        rows = _join("", pa.scalar('<row r="'), rn, pa.scalar('">'), *cells, pa.scalar("</row>\n"))
        out += self.z.write(E._bytes_of(rows))
        self.row += n
        if last:
            out += self.z.write(b"</sheetData></worksheet>") + self.z.end() + self.z.finish()
        return out


# ---- avro ---------------------------------------------------------------------------------------------------------
def _varint(vals):
    """zigzag varint of an int64 array -> arrow binary array (one varint per element)."""
    v = np.asarray(vals, dtype=np.int64)
    z = ((v << 1) ^ (v >> 63)).astype(np.uint64)
    n = len(z)
    mat = np.zeros((n, 10), dtype=np.uint8)
    lens = np.ones(n, dtype=np.int64)
    cur = z.copy()
    for k in range(10):
        low = (cur & np.uint64(0x7F)).astype(np.uint8)
        cur = cur >> np.uint64(7)
        more = cur != 0
        mat[:, k] = low | (more.astype(np.uint8) << 7)
        lens = np.where(more, k + 2, lens) if k < 9 else lens
        if not more.any():
            break
    mask = np.arange(10)[None, :] < lens[:, None]
    flat = mat[mask]
    offs = np.zeros(n + 1, dtype=np.int32)
    np.cumsum(lens, out=offs[1:])
    return pa.Array.from_buffers(pa.binary(), n, [None, pa.py_buffer(offs), pa.py_buffer(flat.tobytes())])


def _bin(arr):
    return arr if pa.types.is_binary(arr.type) else pc.cast(arr, pa.binary())


def _avro_varint_bytes(n):
    z = (n << 1) ^ (n >> 63)
    out = b""
    while True:
        b = z & 0x7F
        z >>= 7
        if z:
            out += bytes([b | 0x80])
        else:
            return out + bytes([b])


AVRO_BLOCK_ROWS = 10000


class AvroW:
    def __init__(self, spec, t):
        self.t = t
        fields, self.types = [], []
        for f in t["fields"]:
            typ = E.arrow_type_of(spec, t, f)
            if pa.types.is_integer(typ):
                a = "long"
            elif pa.types.is_floating(typ):
                a = "double"
            elif pa.types.is_boolean(typ):
                a = "boolean"
            elif pa.types.is_date(typ):
                a = {"type": "int", "logicalType": "date"}
            elif pa.types.is_timestamp(typ):
                a = {"type": "long", "logicalType": "timestamp-millis"}
            else:
                a = "string"
            fields.append({"name": f["name"], "type": ["null", a]})
            self.types.append(a)
        self.schema = json.dumps({"type": "record", "name": t["name"], "namespace": "testdata", "doc": "Synthetic test data", "fields": fields}, separators=(",", ":"))
        # fixed sync marker so the same data always gives the same bytes (it only has to be 16 bytes)
        self.sync = bytes(range(16))
        self.data, self.offs = b"", np.zeros(1, dtype=np.int64)  # encoded rows waiting for a full block

    def _header(self):
        meta = [("avro.schema", self.schema.encode()), ("avro.codec", b"null")]
        out = b"Obj\x01" + _avro_varint_bytes(len(meta))
        for k, v in meta:
            out += _avro_varint_bytes(len(k)) + k.encode() + _avro_varint_bytes(len(v)) + v
        return out + _avro_varint_bytes(0) + self.sync

    def chunk(self, tbl, first, last):
        n = tbl.num_rows
        cols = []
        for nm, a in zip(tbl.schema.names, self.types):
            c = tbl[nm].combine_chunks()
            valid = pc.is_valid(c)
            if a == "long":
                enc = _varint(c.fill_null(0).to_numpy(zero_copy_only=False))
            elif a == "double":
                raw = np.asarray(c.fill_null(0.0).to_numpy(zero_copy_only=False), dtype="<f8").tobytes()
                enc = pa.Array.from_buffers(pa.binary(), n, [None, pa.py_buffer(np.arange(n + 1, dtype=np.int32) * 8), pa.py_buffer(raw)])
            elif a == "boolean":
                raw = np.asarray(c.fill_null(False).to_numpy(zero_copy_only=False), dtype=np.uint8).tobytes()
                enc = pa.Array.from_buffers(pa.binary(), n, [None, pa.py_buffer(np.arange(n + 1, dtype=np.int32)), pa.py_buffer(raw)])
            elif isinstance(a, dict) and a["logicalType"] == "date":
                enc = _varint(pc.cast(c, pa.int32()).fill_null(0).to_numpy(zero_copy_only=False).astype(np.int64))
            elif isinstance(a, dict):
                ms = pc.cast(pc.cast(c, pa.timestamp("ms")), pa.int64()).fill_null(0).to_numpy(zero_copy_only=False)
                enc = _varint(ms)
            else:
                s = pc.cast(c.fill_null(""), pa.binary())
                enc = pc.binary_join_element_wise(_varint(pc.binary_length(s).to_numpy(zero_copy_only=False).astype(np.int64)), s, b"")
            branch = pa.scalar(b"\x02")
            cols.append(pc.if_else(valid, pc.binary_join_element_wise(branch, enc, b""), pa.scalar(b"\x00")))
        rows = pc.binary_join_element_wise(*cols, b"")
        offs = np.frombuffer(rows.buffers()[1], dtype=np.int32)[rows.offset: rows.offset + n + 1].astype(np.int64)
        data = rows.buffers()[2].to_pybytes()[int(offs[0]): int(offs[-1])]
        self.offs = np.concatenate([self.offs, offs[1:] - offs[0] + len(self.data)])
        self.data += data
        out = self._header() if first else b""
        # blocks are cut on a fixed grid of AVRO_BLOCK_ROWS so the file does not depend on the chunk size
        while len(self.offs) - 1 >= AVRO_BLOCK_ROWS or (last and len(self.offs) > 1):
            k = min(AVRO_BLOCK_ROWS, len(self.offs) - 1)
            end = int(self.offs[k])
            out += _avro_varint_bytes(k) + _avro_varint_bytes(end) + self.data[:end] + self.sync
            self.data, self.offs = self.data[end:], self.offs[k:] - end
        return out
