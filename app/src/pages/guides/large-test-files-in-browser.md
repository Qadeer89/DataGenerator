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

## Where the bytes go

The generator produces rows in chunks and avoids holding the whole file where it can:

1. In browsers with a save dialog (Chrome and Edge on desktop) chunks are written straight to the file you pick.
2. Otherwise they go to the browser's private storage, then download.
3. As a last resort they are held in memory, limited to 256 MB.

Private windows often have a small storage quota, so large exports can fail there.

## What affects speed

Wide tables, long text and Excel output are slower. Compression in Parquet costs time, gzip most of all. A phone or an old laptop is much slower than a new desktop. We have not yet tested phones or Safari.

## If a large export fails

- Read the message. It usually says whether space or memory ran out.
- Use a normal window, not a private one, and free disk space.
- Use CSV or NDJSON instead of Excel.
- Lower the rows and generate several files with different seeds. Sequences restart in each file, so change the start value if ids must not overlap.
- Keep the tab open. Closing it cancels the run.
- If the page says it is done but no file appeared, check whether your browser blocked the download, then reload the page and generate again.

## Do you need that many rows?

Functional tests rarely do. A thousand well chosen rows find more defects than a million uniform ones. Save large files for performance tests, pagination and import timeouts. See [distributions](/guides/nulls-weights-distributions/).
