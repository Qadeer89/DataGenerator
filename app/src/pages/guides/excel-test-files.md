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

## What your importer should see

A date in an `.xlsx` file is not a string. It is a number, counting days from a start date, with a cell format that makes it look like a date. A library reads that format and hands your code a date or a datetime. This is the first thing to confirm: if your importer receives numbers like 45201 where it expected 2023-10-09, it is reading the raw value and ignoring the format.

A date and time has no time zone, in the file or in Excel, so the value you import is a wall clock reading. If your application stores timestamps in UTC, decide what it should assume and test that it does so on purpose.

Text stays text. A postal code such as 02139 is written as a text cell, so the leading zero survives. That is a difference from CSV opened by double click, and a useful one: compare what your importer does with the same data in both formats.

Numbers are stored as numbers. How they look on screen depends on the user's regional settings, for example 588,94 with a decimal comma, but the stored value is the same. A good importer reads the stored value. One that reads the displayed text will break for users in other countries.

## Import cases worth trying

1. **A clean file** with the columns your importer expects.
2. **Renamed or reordered columns**: confirm the importer maps by name, or says clearly that it cannot.
3. **Extra column**: add a field the importer does not know.
4. **Empty cells**: raise the null probability on a required column. The error should name the row and column.
5. **Duplicates**: a small pick from list in a column that should be unique forces repeats.
6. **Dates**: check the imported date matches the cell, with no shift of one day.
7. **Size**: generate 100,000 rows and watch memory and timeouts on the server.
8. **Wrong kind of file**: upload the same data as CSV, or rename a text file to `.xlsx`. The upload should be refused politely and not crash.

## What the generator does not make

The files are plain `.xlsx` workbooks. There are no macros, no password protection, no merged cells, no formulas and no several sheets per table. Real customer spreadsheets often have all of those, plus title rows above the header. If your importer must survive them, edit a generated file by hand and keep it as a fixture.

Keep the schema files for these cases together. Each is a small, readable description of one test, and regenerating is faster than maintaining binary files in version control.
