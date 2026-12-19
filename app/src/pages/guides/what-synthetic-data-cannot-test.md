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

## Hostile input

The name lists are tidy. They contain no apostrophes in odd places, right to left text, emoji or 5,000 character strings. Put such values into a pick from list field (each up to 100 characters) to mix them into the data, and test longer ones by hand.

## Real correlations

Each column is independent unless you use a relation, a [rule](/guides/conditional-rules/) or a date ordering. City and country do not match, and postal codes are five random digits. Features that depend on such agreement, like address validation or tax calculation, need curated reference data.

## Real shapes

Your production data has its own skew: a few customers with most of the orders, dead records, ten years of format changes. You can imitate part of it with weights, but the generator does not learn from your data. Performance results from evenly spread data can be optimistic.

## History and migrations

A migration fails on rows created by old bugs. No generator knows them. Use a carefully anonymised extract, with approval, when that risk is what you are testing.

## Security testing

Generated values are not a security test suite. For injection and similar checks use a dedicated method and tools, on systems you are allowed to test.

## A simple plan

For each feature, ask what would break it: size, emptiness, order, duplicates, encoding, edges. Cover size and relations with generated data, and write the rest by hand. Keep both under version control, with the [seed](/guides/reproducible-data-with-seeds/) recorded.
