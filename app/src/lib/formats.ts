export const FORMAT_IDS = ['csv', 'tsv', 'json', 'ndjson', 'xml', 'sql', 'parquet', 'mongodb', 'elasticsearch', 'couchdb', 'dynamodb', 'firebase', 'redis', 'xlsx', 'avro'] as const;
export type TFormatId = (typeof FORMAT_IDS)[number];

export const DIALECTS = ['postgresql', 'mysql', 'mariadb', 'sqlite', 'sqlserver', 'oracle', 'snowflake', 'redshift', 'bigquery'] as const;
export type TDialect = (typeof DIALECTS)[number];
export const PARQUET_CODECS = ['none', 'snappy', 'gzip', 'zstd'] as const;
export type TParquetCodec = (typeof PARQUET_CODECS)[number];

/** L1 = the output was loaded back by an independent reader or a real engine in our automated tests. L2 = syntax parsed only. */
export type TLevel = 'L1' | 'L2';

export interface IFormatInfo {
  label: string;
  ext: string;
  mime: string;
  level: TLevel;
  /** Shown to the user. Says exactly what was and was not checked. */
  verified: string;
  note?: string;
}

export const FORMATS: Record<TFormatId, IFormatInfo> = {
  csv: { label: 'CSV', ext: 'csv', mime: 'text/csv', level: 'L1', verified: 'Read back with an independent CSV parser.' },
  tsv: { label: 'TSV (tab separated)', ext: 'tsv', mime: 'text/tab-separated-values', level: 'L1', verified: 'Read back with an independent CSV parser using a tab delimiter.' },
  json: { label: 'JSON (array of objects)', ext: 'json', mime: 'application/json', level: 'L1', verified: 'Parsed with a standard JSON parser.', note: 'Some tools load the whole array into memory. For large data prefer NDJSON.' },
  ndjson: { label: 'NDJSON (one object per line)', ext: 'ndjson', mime: 'application/x-ndjson', level: 'L1', verified: 'Every line parsed as JSON and compared with the JSON export.', note: 'Best choice for large data and streaming loaders.' },
  xml: { label: 'XML', ext: 'xml', mime: 'application/xml', level: 'L1', verified: 'Parsed with a standard XML parser and compared with the JSON export.', note: 'An empty value is written as <field nil="true"/>.' },
  sql: { label: 'SQL INSERT script', ext: 'sql', mime: 'application/sql', level: 'L1', verified: 'SQLite: the script was executed and the rows checked. Other dialects: syntax parsed only, not run on a real server.', note: 'For millions of rows a bulk loader (COPY, LOAD DATA, bq load) is much faster than INSERT scripts.' },
  parquet: { label: 'Parquet', ext: 'parquet', mime: 'application/vnd.apache.parquet', level: 'L1', verified: 'Read back with the native pyarrow and DuckDB readers; schema, row groups and values compared.' },
  mongodb: { label: 'MongoDB (mongoimport JSON lines)', ext: 'jsonl', mime: 'application/x-ndjson', level: 'L2', verified: 'Every line parsed as JSON; dates written as Extended JSON {"$date": ...}. Not imported into a real MongoDB server.', note: 'Use mongoimport --file name.jsonl.' },
  elasticsearch: { label: 'Elasticsearch / OpenSearch bulk', ext: 'ndjson', mime: 'application/x-ndjson', level: 'L2', verified: 'Action and document lines parsed as JSON and compared with the JSON export. Not loaded into a real cluster.', note: 'POST it to _bulk with Content-Type application/x-ndjson. Null fields are left out.' },
  couchdb: { label: 'CouchDB _bulk_docs', ext: 'json', mime: 'application/json', level: 'L2', verified: 'Parsed as JSON and compared with the JSON export. Not loaded into a real CouchDB.', note: 'POST it to /db/_bulk_docs. CouchDB assigns the _id values. Null fields are left out.' },
  dynamodb: { label: 'DynamoDB JSON lines', ext: 'json', mime: 'application/json', level: 'L2', verified: 'Every line parsed and the type descriptors (S, N, BOOL, NULL) checked against the JSON export. Not imported into real DynamoDB.', note: 'Format used by import from S3. Numbers are strings, as DynamoDB requires.' },
  firebase: { label: 'Firebase Realtime Database JSON', ext: 'json', mime: 'application/json', level: 'L2', verified: 'Parsed as JSON and compared with the JSON export. Not imported into a real Firebase project.', note: 'Keys are the key field value, or the row number. Null fields are left out.' },
  redis: { label: 'Redis (RESP, one HSET per row)', ext: 'resp', mime: 'application/octet-stream', level: 'L2', verified: 'Parsed with an independent RESP reader and compared with the JSON export. Not piped into a real Redis server.', note: 'Load it with redis-cli --pipe < file.resp. Null fields are skipped.' },
  xlsx: { label: 'Excel (.xlsx)', ext: 'xlsx', mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', level: 'L1', verified: 'Read back with openpyxl; values, dates and the header row compared. Not opened in desktop Excel.', note: 'Limited to 100,000 rows per table so the file opens quickly. Excel itself allows 1,048,575 data rows.' },
  avro: { label: 'Apache Avro', ext: 'avro', mime: 'application/avro', level: 'L1', verified: 'Read back with the fastavro reader; every value compared with the JSON export.', note: 'Every column is nullable. Dates use the Avro date logical type, datetimes timestamp-millis.' },
};

export const DIALECT_INFO: Record<TDialect, { label: string; level: TLevel; verified: string; maxIdent: number }> = {
  postgresql: { label: 'PostgreSQL', level: 'L2', verified: 'Syntax parsed. Not executed on a real PostgreSQL server.', maxIdent: 63 },
  mysql: { label: 'MySQL', level: 'L2', verified: 'Syntax parsed. Not executed on a real MySQL server.', maxIdent: 64 },
  mariadb: { label: 'MariaDB', level: 'L2', verified: 'Syntax parsed. Not executed on a real MariaDB server.', maxIdent: 64 },
  sqlite: { label: 'SQLite', level: 'L1', verified: 'Executed in SQLite; row counts, values, keys and foreign keys checked.', maxIdent: 63 },
  sqlserver: { label: 'SQL Server', level: 'L2', verified: 'Syntax parsed. Not executed on a real SQL Server.', maxIdent: 128 },
  oracle: { label: 'Oracle', level: 'L2', verified: 'Syntax parsed. Not executed on a real Oracle database. Uses INSERT ALL (at most 999 values per statement).', maxIdent: 30 },
  snowflake: { label: 'Snowflake', level: 'L2', verified: 'Syntax parsed only.', maxIdent: 255 },
  redshift: { label: 'Amazon Redshift', level: 'L2', verified: 'Syntax parsed only.', maxIdent: 127 },
  bigquery: { label: 'Google BigQuery', level: 'L2', verified: 'Syntax parsed only. Table names need a dataset prefix when you run it.', maxIdent: 300 },
};

export const isTabular = (f: TFormatId) => f === 'csv' || f === 'tsv';
