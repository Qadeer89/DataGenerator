"""The home page sample file must be exactly what the current engine produces."""
import importlib.util, json, unittest
from pathlib import Path

APP = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location("gen_samples", APP / "scripts" / "gen-samples.py")
gen = importlib.util.module_from_spec(spec)
spec.loader.exec_module(gen)


class Samples(unittest.TestCase):
    def test_committed_file_matches_engine(self):
        self.assertEqual(gen.OUT.read_text(encoding="utf-8"), gen.build())

    def test_every_table_has_25_rows_and_references_resolve(self):
        for s in json.loads(gen.OUT.read_text(encoding="utf-8"))["seeds"]:
            customers, orders = (json.loads(s["tables"][n]["json"]) for n in ("customers", "orders"))
            self.assertEqual((len(customers), len(orders)), (25, 25))
            ids = {c["id"] for c in customers}
            self.assertTrue(all(o["customer_id"] in ids for o in orders))


class ParquetSample(unittest.TestCase):
    def test_committed_download_matches_engine(self):
        # values, not bytes: Parquet bytes differ between library versions
        import pyarrow as pa, pyarrow.parquet as pq
        ps = importlib.util.spec_from_file_location("gen_parquet_sample", APP / "scripts" / "gen-parquet-sample.py")
        mod = importlib.util.module_from_spec(ps)
        ps.loader.exec_module(mod)
        self.assertTrue(pq.read_table(mod.OUT).equals(pq.read_table(pa.BufferReader(mod.build()))))


if __name__ == "__main__":
    unittest.main()
