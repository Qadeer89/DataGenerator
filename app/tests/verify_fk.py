"""Independent integrity check of a customers + orders export (ZIP of CSV or JSON files).
Uses only the standard library (csv, json, zipfile, sets), never the generator code.
python -I tests/verify_fk.py export.zip   -> prints a JSON report; exit code 1 when any check fails."""
import csv, io, json, sys, zipfile

path = sys.argv[1]
z = zipfile.ZipFile(path)
bad = z.testzip()
names = sorted(z.namelist())


def load(name):
    raw = z.read(name).decode('utf-8')
    if name.endswith('.json'):
        return json.loads(raw)
    return list(csv.DictReader(io.StringIO(raw)))


def get(prefix):
    n = next(x for x in names if x.startswith(prefix))
    return load(n)


customers, orders = get('customers.'), get('orders.')
cid = {str(c['id']): c for c in customers}
report = {"zip_ok": bad is None, "files": names, "customers": len(customers), "orders": len(orders)}
report["customer_ids_unique"] = len(cid) == len(customers)
fk_missing = lookup_bad = date_bad = 0
per = {}
oids = set()
for o in orders:
    k = str(o['customer_id'])
    per[k] = per.get(k, 0) + 1
    c = cid.get(k)
    if c is None:
        fk_missing += 1
        continue
    if str(o['customer_email']) != str(c['email']) or str(o['customer_signup']) != str(c['signup_date']):
        lookup_bad += 1
    if str(o['ordered_on']) < str(c['signup_date']):
        date_bad += 1
    oids.add(o['order_id'])
report.update({"fk_missing": fk_missing, "lookup_mismatch": lookup_bad, "date_before_signup": date_bad,
               "order_ids_unique": len(oids) == len(orders), "parents_with_orders": len(per),
               "min_per_parent": min(per.values()) if per else 0, "max_per_parent": max(per.values()) if per else 0})
report["ok"] = report["zip_ok"] and report["customer_ids_unique"] and fk_missing == 0 and lookup_bad == 0 and date_bad == 0 and report["order_ids_unique"]
print(json.dumps(report))
sys.exit(0 if report["ok"] else 1)
