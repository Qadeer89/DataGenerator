---
layout: ../../layouts/Guide.astro
title: "Conditional rules: keeping columns consistent"
description: "Use when/then rules so that cancelled orders have no ship date and currencies follow countries, with the limits of rules."
category: "Data shape"
order: 6
---
Independent random columns produce nonsense such as a cancelled order with a delivery date. Rules fix the combinations your application treats as impossible.

## The form of a rule

A rule belongs to the field it changes: **when** another field meets a condition, **then** set this field to a value or to null.

Conditions available: equals, not equals, greater than, greater or equal, less than, less or equal, is one of a list, is null, is not null.

## Examples

**No ship date for cancelled orders.** Fields: `status` (list), then `shipped_on` (date). On `shipped_on`: when status equals cancelled, set null.

**Currency follows country.** Fields: `country` (list of Pakistan, Germany), then `currency` (list). On `currency`: when country equals Pakistan, set PKR. Add a second rule for Germany and EUR.

**Free shipping flag.** Fields: `total`, then `free_shipping` (boolean). On `free_shipping`: when total is greater or equal to 100, set true. Add a second rule: when total is less than 100, set false.

## Things to know

- A rule may only look at fields **listed above** its own field. Move the fields if the one you need is missing from the drop down.
- Rules run in order, so a later rule can overwrite an earlier one.
- Key fields cannot have rules, because a rule could create duplicate keys.
- A field can have up to 5 rules.

## Negative data

Rules describe valid data. To test validation, make a second schema with the rule removed or inverted and check that your system refuses those rows. Keeping the two files side by side documents which combination you consider invalid, which is often clearer than a paragraph in a specification.

For dates that must follow each other, use the "after" setting on a date field instead of a rule; see [relations](/guides/relational-test-data/).
