---
layout: ../../layouts/Guide.astro
title: "Import files for MongoDB, Elasticsearch and other NoSQL stores"
description: "The shape of each NoSQL export, the usual load command and why these formats should be tried on a small sample first."
category: "Databases"
order: 14
---
Each store wants its own shape. The generator writes six. **All six are checked by parsing only. We have not loaded them into real servers**, so try ten rows before a million.

## Try a small sample first

Generate ten rows, import them into a throwaway database or index, then check three things: the number of documents matches the number of rows, a date field is stored with the type you expect, and a row with a null behaves correctly in your most important query. Delete the test collection afterwards. Only then generate the large file with the same schema and seed.

Load into a fresh, empty collection or index each time, and drop it between runs. Importing the same file twice into the same place can duplicate documents or fail on repeated keys, depending on the store, and either result muddies the test.

## MongoDB

One JSON object per line, dates written as `{"$date": "..."}` so they arrive as dates and not strings.

```
mongoimport --db test --collection customers --file customers.jsonl
```

Afterwards, `db.customers.countDocuments()` in `mongosh` should equal your row count, and `db.customers.findOne()` shows whether a date came in as a date.

## Elasticsearch and OpenSearch

The bulk format: an action line, then the document. The first key field becomes the `_id`.

```
curl -H "Content-Type: application/x-ndjson" -X POST "localhost:9200/_bulk" --data-binary "@customers.ndjson"
```

Large files should be split before posting, since servers limit request size. Create the index mapping first if field types matter. Without a mapping the store guesses each type from the first values it sees, and a date written as a string may be guessed as plain text. The bulk response lists an error for every document it refused, so read it rather than trusting the status line. Count what arrived with `curl "localhost:9200/customers/_count"`.

## CouchDB

A `{"docs": [...]}` body for `_bulk_docs`. CouchDB assigns the ids.

## DynamoDB

One `{"Item": {...}}` per line with type descriptors:

```
{"Item":{"id":{"N":"1"},"first_name":{"S":"Lucas"}}}
```

This is the layout used by import from S3. In the import dialog choose the DynamoDB JSON input format. Numbers are written as strings inside the descriptor, which is how DynamoDB itself writes them, so do not mistake `"N":"1"` for a bug.

## Firebase Realtime Database

A tree keyed by the key field. Importing replaces the data at the chosen location, so use an empty test path.

## Redis

A protocol stream with one `HSET` per row, for `redis-cli --pipe`. In PowerShell, which has no `<` redirection, run it through cmd:

```
cmd /c "redis-cli --pipe < customers.resp"
```

`redis-cli --pipe` prints how many replies it received and how many errors, which doubles as a row count. `DBSIZE` shows the number of keys in the selected database. Use a database number nobody else uses, since the keys are written in the open.

## Missing or null?

Some of these formats leave null fields out, because many queries treat "missing" and "null" differently. Test both cases in your application: a query for documents where a field is null, and one for documents where it does not exist, can return different sets, and the difference is a common source of bugs. See the [formats page](/formats/) for current status.
