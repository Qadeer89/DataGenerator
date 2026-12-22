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

The seed is a whole number from 0 to 4,294,967,295. Any number works, there is no good or bad seed, and seeds 7 and 8 give different data.

For text formats such as CSV, JSON and SQL the files are identical byte for byte. Parquet and Excel files can differ in bytes between library versions while holding the same values, so compare their content, not their checksum.

The file also does not depend on how the work is split up. The page produces rows in chunks, and our tests generate the same table with chunks of very different sizes and compare the output. A fast machine and a slow one end up with the same file.

## What keeps values stable

- **Adding rows** keeps the earlier rows of a table as they were, for independent columns.
- **Adding a new field** does not reshuffle the other fields.
- **Changing the seed** changes the random values. Sequences still count the same way.

## What changes values

- Editing a field's range, list or distribution.
- Changing the row count of a parent table. A child row picks its parent among all parent rows, so more parents means different picks. See [relations](/guides/relational-test-data/).
- Linking or unlinking an email from a name field. The address is built from different parts afterwards.
- A new engine version. The saved schema records the version, and loading an older one shows a note.

## Record a run

Put these three things in the ticket or test fixture:

1. The saved schema file (it includes the seed).
2. The row count and format, if you changed them after saving.
3. The CRC32 shown after download, for text formats. A colleague can regenerate and compare.

The generator runs in the browser only. There is no command line version, so a build script cannot regenerate a file for you. For small fixtures, commit the generated file together with its schema. The schema is the record of how the file came to be, and the file is what the test reads.

## Shrinking a failing case

Because adding rows keeps the earlier rows unchanged, the row count is a handy lever. Suppose a 5,000 row import fails and you suspect one bad row. Generate 2,500 rows with the same schema and seed. If it still fails, the bad row is among the first 2,500, so halve again. If it passes, the problem is in the second half, so try 3,750. After a dozen tries you know that a file of exactly N rows fails and N minus 1 does not. Row N is the culprit, and it will have the same values in every file that contains it.

This works for tables that stand alone. With related tables the child rows depend on the parent count, so shrink the child side only, or accept that the rows move when the parent changes.

## A habit that pays off

Keep one fixed seed for regression fixtures, and change the seed on purpose in exploratory sessions to meet new values. When exploration finds a bug, write the seed down before you touch anything else. Then shrink the case: reduce the rows while the failure still happens, and save that schema as the regression test.

A seed is not a secret. Anyone with the schema can recreate the data, which is fine for test data and is exactly why it must never be used to make passwords or tokens.
