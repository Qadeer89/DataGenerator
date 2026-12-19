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

Add a repeat count with `{d:4}`, or a range with `{d:2-5}`. A repeat can be at most 32. To print a brace itself, write `{{` or `}}`.

## Examples

| Pattern | Sample |
|---|---|
| `SKU-{A:3}-{n:5}` | SKU-QDN-00001 |
| `INV-2024-{n:6}` | INV-2024-000042 |
| `{X:8}` | 3FA9C01B |

## Uniqueness

Tick **Unique values** and keep `{n}` in the pattern. Random characters alone can collide: `{d:2}` has only 100 possibilities, so 1,000 rows must repeat. The row number is what guarantees a different value on every row.

## Testing with patterns

Patterns are a good way to probe validation rules. Generate one file that matches your format exactly, then a second with a deliberate defect, such as `INV-2024-{n:3}` where six digits are required, and confirm that the import rejects it with a useful message. A width shorter than the row number does not cut digits off, so `{n:3}` on row 12,000 prints five digits. That matters when a column has a maximum length.

The pattern language is not a regular expression. There is no alternation or optional part. For a fixed set of prefixes, use a [pick from list field](/guides/nulls-weights-distributions/) in its own column.
