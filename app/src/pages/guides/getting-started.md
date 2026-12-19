---
layout: ../../layouts/Guide.astro
title: "Getting started: your first test data file"
description: "Build a five column customer file in a few minutes: choose field types, preview, set a seed and download."
category: "Basics"
order: 1
---
This walkthrough builds a small customer file, the kind you might use to test an import screen.

## 1. Define the columns

Open the [generator](/generator/). The first visit downloads the Python runtime (about 26 MB), so wait until the page says the engine is ready. Add or edit fields until you have these:

| Field | Type | Why |
|---|---|---|
| id | Sequence | a stable key you can quote in a bug report |
| first_name | First name | readable rows |
| email | Email, unique | import screens usually reject duplicates |
| phone | Phone | tests formatting and validation |
| signup_date | Date, 2023-01-01 to 2024-12-31 | tests date parsing and filters |

## 2. Preview before you generate

The preview shows the first ten rows and updates as you type. Problems, such as a minimum above a maximum, appear next to the field and disable the download button.

## 3. Choose rows, format and seed

Keep the format on CSV and set the number of rows. The seed decides which values you get. Leave it as it is, or note it down: see [reproducible data with seeds](/guides/reproducible-data-with-seeds/).

## 4. Download

Three rows from such a setup look like this:

```
"id","first_name","email","phone","signup_date"
1,"Lucas","amna.mitchell.1@test.example","(310) 555-0161",2023-10-09
2,"Logan","zainab.khan.2@test.example","(206) 555-0140",2023-12-23
3,"Noor","nida.clark.3@example.com","(312) 555-0111",2024-10-06
```

Notice that the email does not spell the first name of the same row. Each column is generated on its own. If your test needs matching name and email, this tool cannot do that today.

## 5. Save the schema

Press **Save schema** to keep the setup as a small JSON file. It holds your settings, not the data. Load it later, or commit it next to your tests.

## Where to go next

Add a second table in [relational test data](/guides/relational-test-data/), or make codes like order numbers with [pattern fields](/guides/pattern-fields/).
