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

- **Rows per INSERT**, 1 to 1,000, default 500. Larger batches load faster; smaller ones make a failing row easier to find.
- **Include DROP TABLE**, off by default. With it on, running the script deletes existing tables with those names. Never point such a script at a shared database without reading it first.

## Dialects

PostgreSQL, MySQL, MariaDB, SQLite, SQL Server, Oracle, Snowflake, Redshift and BigQuery are offered. They differ in identifier quoting, boolean and timestamp literals and string escaping. Oracle names are limited to 30 characters.

**Only SQLite scripts are executed in our tests.** The other dialects are checked by a SQL parser, not run on a server. Run a small export against your database before a large one.

## Check the script before running it

Open the file in an editor and read the `CREATE TABLE` part. Confirm the table names, the column types and whether a `DROP TABLE` line is present. After loading, compare `SELECT COUNT(*)` with the row count you asked for.

## Several tables

Files are numbered in dependency order. Run them in that order. For very large loads, a bulk loader with CSV (`COPY`, `LOAD DATA`) is much faster than inserts.
