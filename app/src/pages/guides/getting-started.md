---
layout: ../../layouts/Guide.astro
title: "Getting started: your first test data file"
description: "Build a customer file in a few minutes: choose field types, link the email to the name, preview, set a seed and download."
category: "Basics"
order: 1
---
This walkthrough builds a small customer file, the kind you might use to test an import screen. Plan on ten minutes, most of it spent waiting for the engine the first time.

## 1. Define the columns

Open the [generator](/generator/). The first visit downloads the Python runtime (about 26 MB), so wait until the page says the engine is ready. Later visits reuse your browser's cache and start much faster. Add or edit fields until you have these:

| Field | Type | Why |
|---|---|---|
| id | Sequence | a stable key you can quote in a bug report |
| first_name | First name | readable rows |
| last_name | Last name | needed so the email can follow the name |
| email | Email, unique | import screens usually reject duplicates |
| phone | Phone | tests formatting and validation |
| signup_date | Date, 2023-01-01 to 2024-12-31 | tests date parsing and filters |

Put the name fields above the email. An email field looks upward for names to copy from, so a name listed below it cannot be used. When you add an email below a first and last name, or below a full name, it links to them on its own. You can see and change that in the **Take the name from** list on the email field.

## 2. Preview before you generate

The preview shows the first ten rows and updates as you type. Problems, such as a minimum above a maximum, appear next to the field and disable the download button. Read the preview with a tester's eye: do the dates look plausible, is the phone format the one your screen expects, is anything always empty?

## 3. Choose rows, format and seed

Keep the format on CSV and start with a small number of rows, say 20. Opening a 20 row file in your importer takes seconds and shows most of the problems. Scale up once that works. The seed decides which values you get. Leave it as it is, or note it down: see [reproducible data with seeds](/guides/reproducible-data-with-seeds/).

## 4. Download

Three rows from such a setup look like this:

```
"id","first_name","last_name","email","phone","signup_date"
1,"Sidra","Anwar","sidra.anwar.1@example.net","(202) 555-0125",2024-10-24
2,"Nida","Nawaz","nida.nawaz.2@test.example","(617) 555-0165",2024-05-15
3,"Zeeshan","Khan","zeeshan.khan.3@example.org","(404) 555-0187",2024-04-07
```

The email is the first name, the last name and the row number, joined with dots, on one of the reserved example domains. The row number is what keeps it unique when two people share a name. Choose **A random name (not linked)** in the email field if you want an address that has nothing to do with the row, for example to test how your system copes when a name and an email disagree.

Other columns are still independent of each other. The phone number's area code has no connection to a city column, and the date does not care about the name. See [what synthetic data cannot test](/guides/what-synthetic-data-cannot-test/) for why that matters.

## 5. Save the schema

Press **Save schema** to keep the setup as a small JSON file. It holds your settings, not the data. Load it later, or commit it next to your tests.

## Where people get stuck first

- **The download button is disabled.** Look for a red message under one of the fields. The button wakes up as soon as every field is valid.
- **The engine takes long to start.** Only the first visit downloads the runtime. If it stalls, reload the page.
- **Emails look odd with numbers in them.** That is the unique option. Turn it off if you do not need unique values; the number is then random and repeats are possible.
- **A field is missing from the email's list of names.** It is probably listed below the email. Use the arrows on the field card to move it up.

## Where to go next

Add a second table in [relational test data](/guides/relational-test-data/), make codes like order numbers with [pattern fields](/guides/pattern-fields/), or make the data lopsided on purpose with [nulls and weights](/guides/nulls-weights-distributions/).
