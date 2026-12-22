---
layout: ../../layouts/Guide.astro
title: "JSON or NDJSON for test data?"
description: "When to use a JSON array and when one object per line, with loading examples in Python and notes on nulls and dates."
category: "Formats"
order: 9
---
Both formats carry the same rows. They differ in how a program has to read them.

## A JSON array

```
[
{"id":1,"first_name":"Lucas"},
{"id":2,"first_name":"Logan"}
]
```

It is what most API mocks and fixtures expect. Many libraries read the whole array into memory before giving you the first item, which hurts with large files. A truncated file is invalid as a whole. The generator writes one row per line inside the array, so `head -n 5` still shows you the first rows without a JSON viewer.

## NDJSON

```
{"id":1,"first_name":"Lucas"}
{"id":2,"first_name":"Logan"}
```

One object per line, no surrounding brackets. You can process it line by line, count rows with a line counter and split it with ordinary tools. Log pipelines, data warehouses and bulk loaders like it.

```
import json
with open("customers.ndjson", encoding="utf-8") as f:
    for line in f:
        row = json.loads(line)
```

## Values

Missing values are `null`, booleans are `true` and `false`, dates are strings such as `"2023-10-09"` and date times are `"2023-10-09T14:05:00"` without a time zone. JSON has no date type, so your loader decides how to interpret them. Test that it does not shift dates by a day when it assumes a local time zone.

Numbers are plain JSON numbers. A decimal field is written as 127.4, not 127.40, because JSON has no way to say how many digits were meant. Integers stay below one trillion, far under the 9,007,199,254,740,991 that JavaScript can hold exactly, so ids survive a round trip through a browser or Node without losing digits. If your own ids can be bigger, test that case separately: it is a well known way for ids to change silently.

Keys appear in the field order of your schema. Do not write tests that depend on key order, since JSON does not promise it.

## Everyday commands

Count the rows of an NDJSON file with `wc -l customers.ndjson`. For a JSON array the count is the line count minus two, one for each bracket line. To turn the array into NDJSON, if you have `jq` installed:

```
jq -c '.[]' customers.json > customers.ndjson
```

and the other way round:

```
jq -s '.' customers.ndjson > customers.json
```

Both files compress well, since the same key names repeat on every row. If an upload limit is the point of your test, gzip the file and test with the compressed size as well as the raw one.

## Checking a download

The two formats fail differently, which helps when you test an importer. Cut a JSON array in half and the parser rejects the whole file, so your application should show one clear error. Cut an NDJSON file and every complete line still loads, with only the last one broken. Decide which behaviour you want: stop at the first bad line, or skip it and report its number. Then write a test for that choice by deleting the closing brace of one row in a small generated file.

## A practical rule

Under a few thousand rows that a test loads at once: JSON. Anything streamed, appended or large: NDJSON. For database specific variants of line based JSON, see [NoSQL import files](/guides/nosql-import-files/).
