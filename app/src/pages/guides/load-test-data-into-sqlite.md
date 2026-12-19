---
layout: ../../layouts/Guide.astro
title: "Load generated data into SQLite and check it"
description: "Run a numbered SQL export in SQLite, turn on foreign key checks and verify counts and relations with a few queries."
category: "Databases"
order: 11
---
SQLite is a good place to check a data set before it goes anywhere else: no server, one file, and it is the dialect our tests execute.

## Export

In the generator, load the customers and orders example, choose the SQL format and the SQLite dialect. Unzip the download. You get `01_customers.sql` and `02_orders.sql`.

## Load with Python

Python ships with SQLite, so no extra install is needed. Run this in the unzipped folder:

```
import sqlite3, glob
con = sqlite3.connect("test.db")
con.execute("PRAGMA foreign_keys = ON")
for name in sorted(glob.glob("*.sql")):
    with open(name, encoding="utf-8") as f:
        con.executescript(f.read())
con.commit()
```

SQLite ignores foreign keys unless you switch them on, which is why the second line matters. Sorting the file names runs parents first.

## Check the relations

```
PRAGMA foreign_key_check;
```

No rows returned means every reference is valid. Then compare counts:

```
SELECT COUNT(*) FROM customers;
SELECT customer_id, COUNT(*) FROM orders
GROUP BY customer_id ORDER BY 2 DESC LIMIT 5;
```

The second query shows the busiest customers, which should respect the maximum you set in [rows per parent](/guides/relational-test-data/).

## Find customers without orders

```
SELECT c.id FROM customers c
LEFT JOIN orders o ON o.customer_id = c.id
WHERE o.customer_id IS NULL;
```

If your range started at 1, this returns nothing. Set the minimum to 0 to produce such customers and test the empty state of your application.

SQLite stores booleans as 1 and 0 and dates as text. A query that passes here may need changes on a server database, so treat this as a data check, not a compatibility test.
