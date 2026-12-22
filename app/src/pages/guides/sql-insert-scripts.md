---
layout: ../../layouts/Guide.astro
title: "SQL INSERT scripts from generated data"
description: "What the SQL export contains, batch sizes, DROP TABLE safety, dialect differences and how far each dialect is verified."
category: "Databases"
order: 10
---
The SQL export writes a `CREATE TABLE` statement and `INSERT` statements for each table.

## A sample

```
CREATE TABLE "customers" (
  "id" BIGINT NOT NULL,
  "country" VARCHAR(255),
  PRIMARY KEY ("id")
);

INSERT INTO "customers" ("id", "country") VALUES
(1, 'Singapore'),
(2, 'Australia');
```

Child tables declare `FOREIGN KEY` constraints. Only primary key columns are `NOT NULL`, so add stricter constraints yourself if your test needs them. The column types are generic choices, not a copy of your schema. To fill your own tables, delete the `CREATE TABLE` part and keep the inserts.

## Options

- **Rows per INSERT**, 1 to 1,000, default 500. Larger batches load faster; smaller ones make a failing row easier to find. SQL Server accepts at most 1,000 rows in one `VALUES` list, so every batch size the page allows is inside that limit.
- **Include DROP TABLE**, off by default. With it on, running the script deletes existing tables with those names. Never point such a script at a shared database without reading it first.

## Dialects

PostgreSQL, MySQL, MariaDB, SQLite, SQL Server, Oracle, Snowflake, Redshift and BigQuery are offered. They differ in identifier quoting, boolean and timestamp literals and string escaping. Oracle names are limited to 30 characters.

**Only SQLite scripts are executed in our tests.** The other dialects are checked by a SQL parser, not run on a server. Run a small export against your database before a large one.

## Running a script

The usual command line clients read a file directly:

```
sqlite3 test.db < 01_customers.sql
psql -d test -f 01_customers.sql
mysql test < 01_customers.sql
```

Run the numbered files in order. If your tool has its own import dialog, pick the files one at a time in the same order.

## Try it without keeping it

With PostgreSQL you can rehearse a load and throw it away. Wrap the script in a transaction and finish with a rollback instead of a commit:

```
BEGIN;
\i 01_customers.sql
\i 02_orders.sql
SELECT COUNT(*) FROM customers;
ROLLBACK;
```

You see the counts and any error, and nothing stays in the database. The same idea works in other servers, though the syntax for starting a transaction differs.

## Names and quoting

Table and column names are written in quotes, in the form your dialect expects. In PostgreSQL that matters: an unquoted name is folded to lower case, a quoted one keeps its case. If you choose a field name like `CustomerId`, the table has a column with exactly that spelling, and a later query has to quote it too. Lower case names with underscores avoid the problem and look the same in every dialect.

Text values are written as string literals with quotes inside them escaped for the chosen dialect, and empty values become `NULL`. Our tests load values containing apostrophes and backslashes into SQLite and read them back unchanged.

## Check the script before running it

Open the file in an editor and read the `CREATE TABLE` part. Confirm the table names, the column types and whether a `DROP TABLE` line is present. After loading, compare `SELECT COUNT(*)` with the row count you asked for.

## Several tables

Files are numbered in dependency order. Run them in that order. For very large loads, a bulk loader with CSV (`COPY`, `LOAD DATA`) is much faster than inserts.
