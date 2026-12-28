---
layout: ../../layouts/Guide.astro
title: "Parquet test files for data pipelines"
description: "Generate Parquet with typed columns, pick a compression codec, inspect the schema with Python or DuckDB and test a pipeline."
category: "Formats"
order: 12
---
Parquet stores data by column with types, which is why pipelines prefer it to CSV: no guessing whether 007 is a number.

## Download a sample file

<a href="/samples/customers-sample.parquet" download>customers-sample.parquet</a> (30 KB, 1,000 rows, Snappy, one row group) was made with this generator. Every record is invented, and the email addresses use the reserved example domains. Its schema:

```
id: int64
name: string
email: string
country: string
signup_date: date32[day]
status: string
```

For your own columns, row count or codec, use the [generator](/generator/).

## Types written

| Field type | Parquet column |
|---|---|
| sequence, integer | 64 bit integer |
| decimal number | double |
| boolean | boolean |
| date | date |
| date and time | timestamp without time zone |
| text based types | string |

Decimal numbers are doubles, not the Parquet decimal type. If your pipeline moves money as decimals, cast explicitly and test the rounding. Reference and copy fields take the type of the column they point at.

A double cannot hold every decimal exactly: 0.1 has no exact binary form, and sums of such values drift in the last digits. That is normal floating point, and it is the reason finance code uses decimal types. A test that adds up a column of doubles and compares it to a stored total with exact equality will fail for a reason that has nothing to do with your pipeline, so compare with a small tolerance, or do the arithmetic on integers.

## Compression

Choose none, Snappy, gzip or Zstandard. Snappy is the common default. Zstandard usually gives smaller files; gzip is slow to write in the browser. Make sure your reader supports the codec you pick.

Rows are stored in row groups of 50,000, so a 120,000 row file has three. That is enough to test code that reads one row group at a time.

## Inspect the file

```
import pyarrow.parquet as pq
f = pq.ParquetFile("customers.parquet")
print(f.schema_arrow)
print(f.metadata.num_rows, f.metadata.num_row_groups)
```

Or with DuckDB:

```
SELECT * FROM 'customers.parquet' LIMIT 5;
```

With pandas, `pd.read_parquet("customers.parquet")` gives a data frame. Be aware that pandas may show date columns as Python objects rather than as its own date type, which is a pandas habit and not a property of the file. The schema printed above is the reliable view of what the file contains.

## What to check in your own loader

Types are where pipelines differ most. Load the file into your warehouse or lake and look at the column types it chose, not just the rows:

- The date column should become a date, and the timestamp column a timestamp. Loaders vary in how they treat a timestamp without a time zone, so read the result rather than assuming it.
- The 64 bit integers should stay 64 bit. A target column of 32 bits fails once a value passes about two billion, which a sequence rarely reaches in a test but a large integer range can.
- Strings should keep their exact text, including accents and quotes.

## Ideas for pipeline tests

- Generate two files with different seeds and load both, to check appends.
- Add a field to the schema and generate again: does your job handle a new column?
- Use a high null rate on one column and check aggregations.
- Export customers and orders and confirm the join in your warehouse matches the source counts.
- Make a file with 120,000 rows to cross a row group boundary and confirm nothing is dropped or counted twice at the seam.

Parquet bytes can differ between library versions for the same data, so compare values, not checksums. See [seeds](/guides/reproducible-data-with-seeds/).
