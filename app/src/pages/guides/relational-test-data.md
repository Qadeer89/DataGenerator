---
layout: ../../layouts/Guide.astro
title: "Relational test data with valid foreign keys"
description: "Create customers and orders whose keys always match: rows per parent, copied columns, date ordering and many to many pairs."
category: "Relations"
order: 3
---
Test databases break down quickly when an order points at a customer that does not exist. Generating each table on its own and hoping the numbers line up is the usual reason.

## Parent and child

Give the parent table a key: a sequence, a UUID, or another field marked unique. In the child table, choose **Rows for each row of customers** under "How many rows". A reference field is added for you, and every value in it exists in the parent.

You decide how many children each parent gets:

- **Fixed**, for example exactly 3 orders each.
- **Range**, for example 0 to 9. Include 0 to test customers without orders, a case many screens get wrong.
- **Weighted**, for example 0, 1 or 2 orders with weights 1, 2 and 1.

The child table's row count is the sum, so it is known only after the parents are decided. The load example button shows a ready made customers and orders pair.

## Copying parent values

A **Copy from referenced row** field takes a column from the parent the row points at, such as the customer email on each order. It is useful for denormalised exports and for checking that a join returns what the flat file says.

## Dates that make sense

A date field can be set to fall after another date, with a maximum gap in days. Copy the signup date onto the order first, then make the order date follow it. Orders will never predate their customer.

## Many to many

For an enrollment table, add two reference fields (student and course) and choose them as the unique pair. No student is enrolled twice in the same course.

## Loading order

Export several tables and you get a ZIP with one file per table. Load parents before children. SQL exports number the files (`01_customers.sql`, `02_orders.sql`) for that reason; see [SQL scripts](/guides/sql-insert-scripts/).

## Limits

A schema can have up to 10 tables, each up to 1,000,000 rows, 3,000,000 rows in total. Tables that reference each other in a circle are rejected, because no loading order exists for them.
