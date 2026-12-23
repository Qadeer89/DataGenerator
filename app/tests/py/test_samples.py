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


if __name__ == "__main__":
    unittest.main()
