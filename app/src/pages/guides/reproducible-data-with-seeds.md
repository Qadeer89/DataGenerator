---
layout: ../../layouts/Guide.astro
title: "Reproducible test data with seeds"
description: "How a seed makes test data repeatable, which changes keep existing values and which do not, and how to record a run."
category: "Basics"
order: 2
---
A test that fails once and never again is expensive. Random data is a common cause: the input that broke the code is gone. A seed solves that.

## What the seed does

The generator does not draw values from a running random stream. Each value is calculated from the seed, the table, the field and the row number. Run the same settings with the same seed and you get the same data, in another browser or on another computer.

For text formats such as CSV, JSON and SQL the files are identical byte for byte. Parquet and Excel files can differ in bytes between library versions while holding the same values, so compare their content, not their checksum.

## What keeps values stable

- **Adding rows** keeps the earlier rows of a table as they were, for independent columns.
- **Adding a new field** does not reshuffle the other fields.
- **Changing the seed** changes the random values. Sequences still count the same way.

## What changes values

- Editing a field's range, list or distribution.
- Changing the row count of a parent table. A child row picks its parent among all parent rows, so more parents means different picks. See [relations](/guides/relational-test-data/).
- A new engine version. The saved schema records the version, and loading an older one shows a note.

## Record a run

Put these three things in the ticket or test fixture:

1. The saved schema file (it includes the seed).
2. The row count and format, if you changed them after saving.
3. The CRC32 shown after download, for text formats. A colleague can regenerate and compare.

## A habit that pays off

Keep one fixed seed for regression fixtures, and change the seed on purpose in exploratory sessions to meet new values. When exploration finds a bug, write the seed down before you touch anything else. Then shrink the case: reduce the rows while the failure still happens, and save that schema as the regression test.

A seed is not a secret. Anyone with the schema can recreate the data, which is fine for test data and is exactly why it must never be used to make passwords or tokens.
