---
layout: ../../layouts/Guide.astro
title: "Nulls, weighted values and distributions"
description: "Make test data uneven on purpose: null rates, weighted choices, skewed numbers and why uniform data hides bugs."
category: "Data shape"
order: 5
---
Uniform, complete data is polite to software. Real data is lopsided and full of holes, and that is where defects show.

## Null values

Turn on the nullable option and set a probability, for example 0.05 for a middle name. Use a higher rate, even 0.5, when you are testing how a screen handles missing values: at 1% you may not see one on the first page. How a null is written depends on the format; see [CSV pitfalls](/guides/csv-pitfalls/).

## Weighted lists

A pick from list field accepts weights. For an order status you might use paid 8, shipped 4, refunded 1. Weights are relative, they do not need to add up to 100. Give a rare but important state enough weight that your sample contains it: at 1 in 1,000 and 200 rows you will probably get none.

Booleans have a probability of true, such as 0.1 for a VIP flag.

## Number distributions

Integers and decimals offer four shapes:

- **Even**: every value equally likely.
- **Bell curve**: most values near the middle of the range.
- **More small values**: typical of order totals or file sizes.
- **More large values**: the mirror image.

The strength setting (2 to 6) makes the skew sharper. Skewed data is useful for testing charts (does one huge bar hide the rest?), pagination by ranges and database query plans, which behave differently when most rows share a narrow range.

Unique integers must use the even shape, and the range must be at least as large as the row count.

## Boundaries are a separate job

Random values rarely hit the exact minimum or maximum in a small sample. For boundary tests, generate with min equal to max in a small file, or add the edge values by [rule](/guides/conditional-rules/) or by hand. More on this in [what synthetic data cannot test](/guides/what-synthetic-data-cannot-test/).
