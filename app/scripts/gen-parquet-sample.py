"""Writes public/samples/customers-sample.parquet, the download on the Parquet guide, produced by the real engine.
Run: python scripts/gen-parquet-sample.py   (tests/py/test_samples.py fails if the values are stale)."""
import importlib.util, json
from pathlib import Path

HERE = Path(__file__).resolve().parent
_spec = importlib.util.spec_from_file_location("gen_samples", HERE / "gen-samples.py")
samples = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(samples)  # puts the engine on sys.path and configures its limits
engine = samples.engine

OUT = HERE.parent / "public" / "samples" / "customers-sample.parquet"
ROWS, SEED = 1000, 4222


def build():
    customers = {**samples.TABLES[0], "rows": ROWS}
    spec = {"version": 2, "seed": SEED, "format": "parquet", "parquet": {"compression": "snappy"}, "tables": [customers]}
    return engine.Run(json.dumps(spec)).next(0, 0, ROWS)


if __name__ == "__main__":
    OUT.parent.mkdir(exist_ok=True)
    OUT.write_bytes(build())
    print(f"wrote {OUT} ({OUT.stat().st_size} bytes)")
