---
layout: ../../layouts/Guide.astro
title: "Order numbers, SKUs and codes with patterns"
description: "Write patterns such as INV-{n:6} or {A:3}-{d:4} to produce realistic identifiers, with the full token list and pitfalls."
category: "Basics"
order: 4
---
Real systems are full of codes: invoice numbers, SKUs, ticket keys, licence-like strings. The **Pattern** field type builds them from literal text and tokens in braces.

## Tokens

| Token | Produces |
|---|---|
| `{d}` | a digit |
| `{a}` / `{A}` | a lowercase / uppercase letter |
| `{x}` / `{X}` | a hex character, lowercase / uppercase |
| `{w}` / `{W}` | a letter or digit, lowercase / uppercase |
| `{n}` / `{n:6}` | the row number, optionally padded with zeros to a width |

Add a repeat count with `{d:4}`, or a range with `{d:2-5}`. A repeat can be at most 32. To print a brace itself, write `{{` or `}}`. Case matters in the token itself: `{a}` gives lowercase and `{A}` gives uppercase.

## Examples

These are real output from the generator, the first three rows of each:

| Pattern | Sample |
|---|---|
| `SKU-{A:3}-{n:5}` | SKU-HCO-00001, SKU-HEF-00002, SKU-SFV-00003 |
| `INV-2024-{n:6}` | INV-2024-000001, INV-2024-000002, INV-2024-000003 |
| `TKT-{A:2}{d:4}` | TKT-NV2661, TKT-NX4653, TKT-JE3006 |
| `{A:2}{d:2}-{W:4}` | NE63-IJ6P, UR26-ITUX, FC57-BYHC |
| `{X:8}` | 2CF92E29, 300B3031, 20B0F2E5 |
| `{w:10}` | 8em6lw7qoq, l0ywx9d60j, so1oscswha |
| `PROJ-{n}` | PROJ-1, PROJ-2, PROJ-3 |

## Uniqueness

Tick **Unique values** and keep `{n}` in the pattern. Random characters alone can collide: `{d:2}` has only 100 possibilities, so 1,000 rows must repeat. The row number is what guarantees a different value on every row.

## Counting or random?

A pattern with `{n}` is predictable: the next code after `INV-2024-000042` is `INV-2024-000043`. That is how most invoice and ticket numbers work, and it is what you want when you test sorting, paging or "find the latest". It is the wrong choice when you want to test that nobody can guess a neighbouring record, for example a download link. For that, make the identifier from random characters (`{x:16}` or a UUID field) and check that the application does not rely on the order.

A mixed form is common in real systems and easy to build: a random part for the look and the row number for uniqueness, as in `SKU-{A:3}-{n:5}`. Many SKU schemes work exactly like that.

## Prefixes that vary

A pattern has one shape. If your codes carry a category prefix such as `BK-`, `CL-` and `EL-`, put the prefix in its own column with a pick from list field and let the pattern make the rest. Plenty of systems store the category and the serial number in separate columns anyway.

## Testing with patterns

Patterns are a good way to probe validation rules. Generate one file that matches your format exactly, then a second with a deliberate defect, such as `INV-2024-{n:3}` where six digits are required, and confirm that the import rejects it with a useful message. A width shorter than the row number does not cut digits off, so `{n:3}` on row 12,000 prints five digits. That matters when a column has a maximum length.

Other defects that are quick to produce: lowercase where uppercase is required (`{a:3}` instead of `{A:3}`), a missing separator, or a code that is one character too long. One schema with a small file for each defect makes a tidy set of negative tests.

## Limits

A pattern can hold up to 30 tokens, 100 literal characters, and produce at most 200 characters in total, of which at most 64 may be random. These limits keep one field from making a single row enormous.

The pattern language is not a regular expression. There is no alternation or optional part. For a fixed set of prefixes, use a [pick from list field](/guides/nulls-weights-distributions/) in its own column.
