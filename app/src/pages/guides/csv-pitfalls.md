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

## Null or empty?

CSV has no standard for null. Choose how nulls are written: empty, `NULL`, or `\N` (used by MySQL and by PostgreSQL text format). Match your loader. An importer that turns the text NULL into a four letter string is a classic defect.

## Formula injection

Spreadsheet programs may run a cell that starts with `=`, `+`, `-` or `@` as a formula. A value typed by one user and exported to CSV can then execute on another user's computer. The generator adds `'` in front of such text by default. This changes the data: international phone numbers begin with `+` and are affected. Turn the protection off only if you control how the file is opened.

Testing your own export feature? Put values like `=1+1` in a pick from list field, import them into your application, export, and inspect the file in a text editor.

## Encoding and delimiters

Files are UTF-8. Spreadsheet programs in some regions expect a semicolon or a different encoding, so use their import dialog instead of double clicking. If commas are a problem, export **TSV**, which uses tabs.

## Long numbers and leading zeros

Spreadsheets drop leading zeros and round very long numbers. A postal code such as 02139 is the usual victim. Import such columns as text, or use [Excel output](/guides/excel-test-files/).
