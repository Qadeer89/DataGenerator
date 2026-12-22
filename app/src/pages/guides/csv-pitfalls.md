---
layout: ../../layouts/Guide.astro
title: "CSV pitfalls: quoting, nulls and formula injection"
description: "The CSV problems that break imports and spreadsheets, how to test for each and how the generator writes CSV and TSV."
category: "Formats"
order: 8
---
CSV looks trivial and causes a remarkable share of import bugs.

## Quoting

A comma, a quote or a line break inside a value must be quoted, and a quote is doubled. In the generator's output the header and text values are quoted, numbers and dates are not:

```
"id","first_name","signup_date"
1,"Lucas",2023-10-09
```

Test your importer with a list field containing values such as `a,b` and `say "hi"`. If columns shift, the importer is splitting on commas by hand.

## How each type is written

It helps to know exactly what lands in the file, because that is what your importer has to read. This is real output with a decimal number, a boolean, a city, a postal code and a date and time:

```
"id","x","b","city","pc","dt"
1,588.94,true,"Melbourne","38583",2020-05-07 18:47:57
2,717.37,false,"Peshawar","69475",2020-10-29 15:08:16
3,127.4,true,"Faisalabad","91809",2020-04-19 02:31:06
```

- Decimals use a point and no thousands separator. The last row shows that trailing zeros are dropped: 127.4, not 127.40. A setting of two decimals means at most two, so if your test needs a fixed number of digits, check what your importer does with 127.4.
- Booleans are `true` and `false`, in lower case. Some importers want 1 and 0, or `TRUE`.
- A date and time has a space between the date and the time in CSV, where [JSON](/guides/json-vs-ndjson/) uses a `T`. There is no time zone.
- A postal code is text and is quoted, since it is not a number.
- Lines end with a line feed only, not a carriage return and line feed, and the file has no byte order mark. Importers written for Windows tools sometimes expect either. If yours does, a one line test with these files shows it quickly.

## Null or empty?

CSV has no standard for null. Choose how nulls are written: empty, `NULL`, or `\N` (used by MySQL and by PostgreSQL text format). Match your loader. An importer that turns the text NULL into a four letter string is a classic defect.

A related trap is the empty string. An empty cell and a cell holding two quotes with nothing between them mean the same thing to many parsers and different things to others. If your system distinguishes "no value" from "empty text", test both and read the loader's documentation, not just its behaviour on a good day.

## Formula injection

Spreadsheet programs may run a cell that starts with `=`, `+`, `-` or `@` as a formula. A value typed by one user and exported to CSV can then execute on another user's computer. The generator adds `'` in front of such text by default. This changes the data: international phone numbers begin with `+` and are affected. Turn the protection off only if you control how the file is opened.

Testing your own export feature? Put values like `=1+1` in a pick from list field, import them into your application, export, and inspect the file in a text editor.

## Encoding and delimiters

Files are UTF-8. Spreadsheet programs in some regions expect a semicolon or a different encoding, so use their import dialog instead of double clicking. If commas are a problem, export **TSV**, which uses tabs.

In countries that write a decimal comma, a spreadsheet may read 588.94 as text or as a date. The file is not wrong, the program's locale expects another convention. Importing through the dialog and choosing the column type avoids the guesswork.

## Long numbers and leading zeros

Spreadsheets drop leading zeros and round very long numbers. A postal code such as 02139 is the usual victim. Opening a CSV by double click makes the spreadsheet decide each column's type, and quotes do not stop it from turning "02139" into the number 2139. Import such columns as text, or use [Excel output](/guides/excel-test-files/), where text cells stay text.

## A short checklist

1. A value with a comma, a quote and a line break in one cell.
2. An empty value in a required column, and in an optional one.
3. A date in the first and the last days of a month.
4. A value starting with `=`, `+`, `-` or `@`.
5. A column with leading zeros.
6. A file with 100,000 rows, to see the importer's memory and timeout behaviour.

Each of these takes one small schema, and keeping them as saved schemas gives you a repeatable set to run before every release of the import feature.
