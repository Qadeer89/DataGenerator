---
layout: ../../layouts/Guide.astro
title: "Parquet test files for data pipelines"
description: "Generate Parquet with typed columns, pick a compression codec, inspect the schema with Python or DuckDB and test a pipeline."
category: "Formats"
order: 12
---
Parquet stores data by column with types, which is why pipelines prefer it to CSV: no guessing whether 007 is a number.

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

## Ideas for pipeline tests

- Generate two files with different seeds and load both, to check appends.
- Add a field to the schema and generate again: does your job handle a new column?
- Use a high null rate on one column and check aggregations.
- Export customers and orders and confirm the join in your warehouse matches the source counts.

Parquet bytes can differ between library versions for the same data, so compare values, not checksums. See [seeds](/guides/reproducible-data-with-seeds/).
