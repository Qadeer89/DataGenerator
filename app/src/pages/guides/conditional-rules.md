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
- The value you set has to fit the field. A number field takes a number, a date field a real date, a boolean true or false.

## Rules and empty values

A condition that compares a value, such as "equals cancelled" or "greater than 100", is false for a row where the field it looks at is empty. The rule simply does not fire. Only the two conditions "is null" and "is not null" speak about emptiness. This matters when the field you test is itself nullable: if some orders have no total, none of them get the free shipping flag from the "at least 100" rule, and they also miss the "under 100" rule. Add a third rule with "is null" if you want them to land in a particular state.

## Order of rules

Because rules run top to bottom and the last matching one wins, you can write a general rule first and exceptions after it. For a discount field: first rule, when `customer_type` equals retail, set 0. Second rule, when `customer_type` equals business, set 10. Third rule, when `country` equals Germany, set 12, which overrides the business rate for German rows. Read the list from the bottom up to see which rule decides the final value.

## Several conditions at once

A rule has exactly one condition, there is no "and". You can still get one, because the last matching rule wins. To express "business customers in Germany", add a helper field `de_business`, a pick from list with the single value no. Rule 1: when `customer_type` equals business, set yes. Rule 2: when `country` does not equal Germany, set no. The field ends up as yes only when both hold, because rule 2 undoes rule 1 everywhere outside Germany. We ran this on 400 rows and every yes was a German business customer.

Other fields can then look at the helper, since a rule sees the final value of any earlier field. The helper is a normal column and shows up in the file. Keep chains like this short: three levels of rules are already hard to read a month later.

## Checking that rules did their job

Generate 50 rows and sort or filter the file by the field a rule looks at. Open it in a spreadsheet and confirm that every cancelled row has an empty ship date. Rules are deterministic, so one clean look at a small file is enough, and the seed keeps it that way for the large one.

## Negative data

Rules describe valid data. To test validation, make a second schema with the rule removed or inverted and check that your system refuses those rows. Keeping the two files side by side documents which combination you consider invalid, which is often clearer than a paragraph in a specification.

For dates that must follow each other, use the "after" setting on a date field instead of a rule; see [relations](/guides/relational-test-data/).
