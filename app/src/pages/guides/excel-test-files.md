---
layout: ../../layouts/Guide.astro
title: "Excel test files for import features"
description: "Create .xlsx files with real date cells and text cells, what the row limit is and which import cases to try."
category: "Formats"
order: 13
---
Many business applications offer "upload a spreadsheet". Testing it with CSV renamed to `.xlsx` proves nothing: the parser is completely different.

## What the file contains

One sheet per table with a header row. Numbers are number cells, booleans are boolean cells, dates and date times are date formatted numbers, and text is stored as text. No cell is a formula, even if the text starts with `=`.

With several tables you get a ZIP with one workbook each.

## Limit

The generator writes at most 100,000 data rows per table to Excel, to keep files usable. Excel itself allows about a million rows per sheet. For bigger tests use CSV or Parquet.

Our tests read the files back with the openpyxl library. They have not been opened in desktop Excel by an automated test, so open one yourself before relying on it for a demo.

## Import cases worth trying

1. **A clean file** with the columns your importer expects.
2. **Renamed or reordered columns**: confirm the importer maps by name, or says clearly that it cannot.
3. **Extra column**: add a field the importer does not know.
4. **Empty cells**: raise the null probability on a required column. The error should name the row and column.
5. **Duplicates**: a small pick from list in a column that should be unique forces repeats.
6. **Dates**: check the imported date matches the cell, with no shift of one day.
7. **Size**: generate 100,000 rows and watch memory and timeouts on the server.

Keep the schema files for these cases together. Each is a small, readable description of one test, and regenerating is faster than maintaining binary files in version control.
