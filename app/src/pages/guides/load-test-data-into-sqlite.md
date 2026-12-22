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

If you have the `sqlite3` command line tool, the same load is two commands: `sqlite3 test.db < 01_customers.sql` and then `sqlite3 test.db < 02_orders.sql`.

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

## Check that the data has the shape you asked for

A load that runs without errors proves little. These queries check the settings you chose. They use the column names of the customers and orders example.

Emails are unique, so this should return no rows:

```
SELECT email, COUNT(*) FROM customers
GROUP BY email HAVING COUNT(*) > 1;
```

The example makes every order date fall on or after the customer's signup date. This should be zero:

```
SELECT COUNT(*) FROM orders o
JOIN customers c ON c.id = o.customer_id
WHERE o.ordered_on < c.signup_date;
```

The order status uses weights 8, 4 and 1, so expect about 62% paid, 31% shipped and 8% refunded. The share of each is easy to read:

```
SELECT status, COUNT(*) * 100.0 / (SELECT COUNT(*) FROM orders) AS pct
FROM orders GROUP BY status;
```

Close to those figures is right. Exactly those figures would be suspicious, since the weights are probabilities per row. See [weights](/guides/nulls-weights-distributions/).

To see which types SQLite actually stored, ask it:

```
SELECT typeof(signup_date), typeof(is_vip), COUNT(*) FROM customers GROUP BY 1, 2;
```

SQLite stores booleans as 1 and 0 and dates as text, and this query shows exactly that. A query that passes here may need changes on a server database, so treat this as a data check, not a compatibility test.

## Start over

The database is one file. Delete `test.db`, change the seed or a setting in the generator and load again. Because the same seed gives the same rows, a failing query you found once can be reproduced on any machine with the schema file.
