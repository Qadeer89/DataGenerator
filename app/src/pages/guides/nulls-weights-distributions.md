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

The rate is a chance for each row, not a quota. With 1,000 rows and a rate of 0.05 you expect about 50 nulls, and any count from roughly 36 to 64 is normal. We ran it with five different seeds and got 40, 49, 50, 59 and 50. If a test needs exactly ten empty cells, do not use a rate: use a small file and [a rule](/guides/conditional-rules/), or edit the file.

Different columns need different rates. A column your application marks as required should still get some nulls in a test, because the interesting question is what the importer says when one turns up. An optional column gets a realistic rate, so that screens show the mix people will see.

## Weighted lists

A pick from list field accepts weights. For an order status you might use paid 8, shipped 4, refunded 1. Weights are relative, they do not need to add up to 100. Give a rare but important state enough weight that your sample contains it: at 1 in 1,000 and 200 rows you will probably get none.

The arithmetic is worth doing once. The chance of seeing at least one row with a state that has probability p in n rows is 1 minus (1 minus p) to the power n. For p = 0.001 and n = 200 that is about 18%. To be 95% sure of at least one such row you need around 3,000 rows. If a file must contain the rare case, raise its weight until the odds are comfortable, or use a separate small file for it.

Weights give proportions, not exact counts. With weights 8, 4 and 1 you expect 61.5%, 30.8% and 7.7%. One run of 1,000 rows gave 605 paid, 310 shipped and 85 refunded, which is close without being exact.

Booleans have a probability of true, such as 0.1 for a VIP flag.

## Number distributions

Integers and decimals offer four shapes:

- **Even**: every value equally likely.
- **Bell curve**: most values near the middle of the range.
- **More small values**: typical of order totals or file sizes.
- **More large values**: the mirror image.

The strength setting (2 to 6) makes the skew sharper. Skewed data is useful for testing charts (does one huge bar hide the rest?), pagination by ranges and database query plans, which behave differently when most rows share a narrow range.

Order totals are the classic case. Real shops have many small orders and a few very large ones. An even spread between 5 and 500 gives an average near 250 and a chart that looks tidy, while a skewed one gives an average far lower and a long tail, much like a real report. A dashboard that formats numbers well at 250 can break at 49,000, so test it with the tail.

Unique integers must use the even shape, and the range must be at least as large as the row count.

## Combining the three

The settings stack. A nullable, weighted status column next to a skewed amount column already looks much more like production than three tidy columns. Add [rules](/guides/conditional-rules/) so that a cancelled order has no amount and you have removed the combinations your application would never see.

## Boundaries are a separate job

Random values rarely hit the exact minimum or maximum in a small sample. For boundary tests, generate with min equal to max in a small file, or add the edge values by [rule](/guides/conditional-rules/) or by hand. More on this in [what synthetic data cannot test](/guides/what-synthetic-data-cannot-test/).
