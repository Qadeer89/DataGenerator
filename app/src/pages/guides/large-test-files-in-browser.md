---
layout: ../../layouts/Guide.astro
title: "Generating large files in the browser"
description: "The limits for big exports, how browsers write large files, what affects speed and how to avoid running out of memory."
category: "Performance"
order: 15
---
Creating a large file on your own machine is convenient, and it has physical limits.

## Limits

- 1,000,000 rows per table, 3,000,000 per export.
- 10 tables, 50 fields per table.
- About 1 GB of estimated output per export.
- Excel: 100,000 rows per table.

## Know the size before you start

The generator shows an estimated size next to the format. Treat it as a rough guess, since it cannot know your exact values. A better estimate comes from a small real file. A customers table with eight columns came to 93,525 bytes for 1,000 rows as CSV, about 94 bytes a row. A million rows of that table is therefore around 94 MB. Generate 1,000 rows, look at the file size, and multiply.

Text formats differ. JSON repeats every field name on every row, so it is larger than CSV for the same data, and SQL adds the statement text around each row. Parquet is compressed by column and is usually the smallest.

## Where the bytes go

The generator produces rows in chunks and avoids holding the whole file where it can:

1. In browsers with a save dialog (Chrome and Edge on desktop) chunks are written straight to the file you pick.
2. Otherwise they go to the browser's private storage, then download.
3. As a last resort they are held in memory, limited to 256 MB.

Private windows often have a small storage quota, so large exports can fail there.

The work runs in a background worker, so the page stays usable while a big file is made. The page also watches the worker. If it goes silent for 30 seconds the page replaces it with a fresh one and shows an error, instead of hanging forever. Generate again after that.

## What affects speed

Wide tables, long text and Excel output are slower. Compression in Parquet costs time, gzip most of all. A phone or an old laptop is much slower than a new desktop. We have not yet tested phones or Safari.

## Check the file you got

Count the lines. A CSV with a header and 1,000 rows has 1,001 lines, so `wc -l` should print one more than the rows you asked for (on Windows PowerShell, `(Get-Content file.csv | Measure-Object -Line).Lines`). For a text format the page also shows a CRC32. If you must prove two copies are the same file, compare that value.

Look at the end of the file as well as the start. A run that was cut short leaves a file that begins correctly and just stops, and the last lines show it at once.

## If a large export fails

- Read the message. It usually says whether space or memory ran out.
- Use a normal window, not a private one, and free disk space.
- Use CSV or NDJSON instead of Excel.
- Lower the rows and generate several files with different seeds. Sequences restart in each file, so change the start value if ids must not overlap.
- Keep the tab open. Closing it cancels the run.
- If the page says it is done but no file appeared, check whether your browser blocked the download, then reload the page and generate again.

## Splitting one big load into parts

Several smaller files are often easier to work with than one huge one: they load in parallel, and a failure costs less. To keep ids from colliding, give each part its own sequence start, for example 1 for the first file, 1,000,001 for the second and 2,000,001 for the third, and use a different seed for each so the other columns differ. Relations between tables only hold inside one export, so keep related tables together and split by running the whole schema several times.

## Do you need that many rows?

Functional tests rarely do. A thousand well chosen rows find more defects than a million uniform ones. Save large files for performance tests, pagination and import timeouts. See [distributions](/guides/nulls-weights-distributions/).
