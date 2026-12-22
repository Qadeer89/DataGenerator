---
layout: ../../layouts/Guide.astro
title: "What synthetic test data cannot test"
description: "The gaps random data leaves: boundaries, hostile input, realistic correlations and migrations, with ways to cover each."
category: "Data shape"
order: 17
---
Generated data is good for volume, layout and relations. It is weak in places that matter, and knowing them prevents false confidence.

## Boundaries

Random values seldom land on exactly 0, the maximum length, the last day of February or midnight. Write those rows deliberately. A practical method: one generated file for bulk, one small hand written file for edges.

A short list to start from: zero and negative numbers, the largest value a column can hold, a text exactly at the length limit and one character over, the first and last day of a month and of a year, 29 February, an empty string, and a single row in a table that normally has thousands. Each of those has broken a real import somewhere.

## Hostile input

The name lists are tidy. They contain no apostrophes in odd places, right to left text, emoji or 5,000 character strings. Put such values into a pick from list field (each up to 100 characters) to mix them into the data, and test longer ones by hand.

## Real correlations

Each column is independent unless you use a relation, a [rule](/guides/conditional-rules/) or a date ordering. City and country do not match, and postal codes are five random digits. Features that depend on such agreement, like address validation or tax calculation, need curated reference data.

One agreement the generator does keep is between a name and an email, when you link them. That is a convenience for readable rows, not a guarantee about real people.

## Real shapes

Your production data has its own skew: a few customers with most of the orders, dead records, ten years of format changes. You can imitate part of it with weights, but the generator does not learn from your data. Performance results from evenly spread data can be optimistic.

## History and migrations

A migration fails on rows created by old bugs. No generator knows them. Use a carefully anonymised extract, with approval, when that risk is what you are testing.

## Security testing

Generated values are not a security test suite. For injection and similar checks use a dedicated method and tools, on systems you are allowed to test.

## Other tools for the gaps

Some of these gaps have tools made for them. **Property based testing** libraries, such as Hypothesis for Python and fast-check for JavaScript, generate inputs on purpose around edges and then shrink a failure to the smallest example. They suit functions and validators better than whole screens. **Fuzzers** feed malformed input to parsers. **Load testing tools** replay realistic traffic against a deployed system. This generator sits next to those, filling a database or a file with plausible rows. It does not replace them.

## An example: an import screen

Say you are testing a feature that imports customers from a file. What each kind of data can cover:

- **Generated, large:** 100,000 rows to check time, memory and that the progress bar finishes.
- **Generated, small with high null rates:** every required column empty in some row, to see whether error messages name the row and column.
- **Generated, with duplicates:** a small pick from list on a column that must be unique.
- **By hand:** a name with an apostrophe and one in Arabic script, a postal code with a leading zero, a date on 29 February, a value one character over the limit.
- **By hand:** a file with the header in a different order, a missing column and an extra one.

The generated files take a few minutes to make and can be rebuilt from a saved schema. The hand written ones are few, small and worth keeping next to the test code.

## A simple plan

For each feature, ask what would break it: size, emptiness, order, duplicates, encoding, edges. Cover size and relations with generated data, and write the rest by hand. Keep both under version control, with the [seed](/guides/reproducible-data-with-seeds/) recorded.
