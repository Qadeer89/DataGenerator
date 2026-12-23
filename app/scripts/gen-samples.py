"""Writes src/data/samples.json: the 25 row samples on the home page, produced by the real engine.
Run: python scripts/gen-samples.py   (tests/py/test_samples.py fails if the file is stale)."""
import json, sys
from pathlib import Path

APP = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(APP / "public" / "py"))
import tdg_engine as engine  # noqa: E402

engine.configure((APP / "src" / "lib" / "limits.json").read_text(encoding="utf-8"))
OUT = APP / "src" / "data" / "samples.json"
ROWS = 25
SEEDS = [4222, 20240601, 7]


def field(i, name, kind, **extra):
    return {"id": i, "name": name, "type": kind, "nullable": False, "nullProbability": 0, "guard": "default", **extra}


TABLES = [
    {"id": 1, "name": "customers", "rows": ROWS, "fields": [
        field(1, "id", "sequence", start=1, step=1),
        field(2, "name", "full_name"),
        field(3, "email", "email", unique=True, nameFrom={"full": 2}),
        field(4, "country", "country"),
        field(5, "signup_date", "date", min="2025-01-01", max="2025-12-31"),
        field(6, "status", "enum", values=["Active", "Inactive"], weights=[4, 1]),
    ]},
    {"id": 2, "name": "orders", "rows": ROWS, "fields": [
        field(11, "order_id", "pattern", pattern="ORD-{n:5}", unique=True),
        field(12, "customer_id", "reference", table=1, field=1, skew=1),
        field(13, "customer_email", "lookup", via=12, field=3),
        field(14, "ordered_on", "date", min="2025-01-01", max="2025-12-31"),
        field(15, "total", "float", min=5, max=500, decimals=2, distribution="skew_low", skew=2),
        field(16, "status", "enum", values=["paid", "shipped", "refunded"], weights=[8, 4, 1]),
    ]},
]


def export(seed, fmt):
    spec = {"version": 2, "seed": seed, "format": fmt, "sql": {"dialect": "sqlite", "batchSize": 500, "dropTables": False},
            "csv": {"nullValue": "", "formulaGuard": True}, "tables": TABLES}
    run = engine.Run(json.dumps(spec))
    out = {}
    for i, entry in enumerate(run.entries):
        if entry["static"]:
            continue
        name = json.loads(run.table_info())[i]["name"]
        out[name] = run.next(i, 0, entry["rows"]).decode("utf-8")
    return out


def build():
    data = {"rows": ROWS, "seeds": []}
    for seed in SEEDS:
        text = {fmt: export(seed, fmt) for fmt in ("json", "csv", "sql")}
        data["seeds"].append({"seed": seed, "tables": {t["name"]: {fmt: text[fmt][t["name"]] for fmt in text} for t in TABLES}})
    return json.dumps(data, ensure_ascii=False, separators=(",", ":")) + "\n"


if __name__ == "__main__":
    OUT.parent.mkdir(exist_ok=True)
    OUT.write_text(build(), encoding="utf-8", newline="\n")
    print(f"wrote {OUT} ({OUT.stat().st_size} bytes)")
