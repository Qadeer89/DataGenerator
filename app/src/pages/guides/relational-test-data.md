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

A worked example: 1,000 customers with a range of 0 to 9 orders each. Every count from 0 to 9 is equally likely, so the average is 4.5 and you get roughly 4,500 orders. The exact number depends on the seed, and the page shows an estimate before you generate. At most 1,000 children per parent are allowed.

## More than two levels

A child table can be the parent of another. Customers, then orders for each customer, then order items for each order is a normal shape, and it works the same way at each step. Tables are written parents first, whatever order you list them in. The totals still count against the limits below, so a small range at each level multiplies quickly.

## Copying parent values

A **Copy from referenced row** field takes a column from the parent the row points at, such as the customer email on each order. It is useful for denormalised exports and for checking that a join returns what the flat file says.

## Dates that make sense

A date field can be set to fall after another date, with a maximum gap in days. Copy the signup date onto the order first, then make the order date follow it. Orders will never predate their customer.

## Who gets the most children

With rows per parent the counts follow your fixed, range or weighted choice. A reference field in a table with its own row count works differently: each row picks a parent. The **Spread** setting on that field chooses how, from Even, through Some parents get more and Many parents get few, to Heavily skewed. Real shops have a few customers who order constantly and a long tail who ordered once. Skewed spread reproduces that shape, and it is the setting to reach for when you test reports, rankings or a query that behaves differently for a very busy parent.

## Rows that point at nothing

Tick **Allow empty values** on a reference field and some rows get a null key. That models a guest checkout or a record whose parent was deleted. Check that your screens and joins cope: an inner join silently drops such rows, which is often the surprise.

## Many to many

For an enrollment table, add two reference fields (student and course) and choose them as the unique pair. No student is enrolled twice in the same course.

## Checking the result yourself

Do not take it on trust, ask the database. After loading, this finds children without a parent and should return nothing:

```
SELECT o.id FROM orders o
LEFT JOIN customers c ON c.id = o.customer_id
WHERE c.id IS NULL AND o.customer_id IS NOT NULL;
```

And this shows the smallest and largest number of orders per customer, which should sit inside your range:

```
SELECT MIN(n), MAX(n) FROM (
  SELECT COUNT(o.id) AS n FROM customers c
  LEFT JOIN orders o ON o.customer_id = c.id GROUP BY c.id
) t;
```

## Loading order

Export several tables and you get a ZIP with one file per table. Load parents before children. SQL exports number the files (`01_customers.sql`, `02_orders.sql`) for that reason; see [SQL scripts](/guides/sql-insert-scripts/).

## Limits

A schema can have up to 10 tables, each up to 1,000,000 rows, 3,000,000 rows in total. Tables that reference each other in a circle are rejected, because no loading order exists for them.
