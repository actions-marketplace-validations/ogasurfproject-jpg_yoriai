# The page for step 1

A reader of [addendum 2](../../ADDENDUM-2.md) may answer a sheet on a page instead of filling in the file. This folder holds the page's source. The page runs at `https://read.yoriai-ai.com` since 2026-12-13; this source is its version 0.1.2, which is deployed there before any sheet is given out (`/health` there gives the version and the SHA-256 of the two sheets it serves). The end of ADDENDUM-2.md says what the page is for and which readers count.

| File | What | SHA-256 |
|---|---|---|
| `worker/src/index.js` | the page, a Cloudflare Worker with a D1 database | `5954443346a24f3757aeb55b17fa06cca13354aaf88e81e3d75cd3bd5f8a90b3` |
| `worker/schema.sql` | the two tables it keeps | `7689ccc51b498ad8775b2e41d11f58f9abe8305fa6164febf217a6b3eedeb843` |
| `worker/test_readers.mjs` | its test, with SQLite in place of D1 | `34edc157b45179633c5b59b4e1bf06f7649c4e63fae5f0f0d79d1f96b742b9de` |
| `readers_tool.py` | the operator's side: the links, the configuration, `manifest`, which writes the public list of each sheet's links (`../readers.json`), and `returned`, which makes the returned sheets of the readers that count | `e93cd63667da071eb4230935579492e0751393c7fb90c2ed567f713d76af86f6` |
| `worker/src/private_config.js` | a placeholder for the file the operator makes at deploy time | |

`../readers.json` is not in this folder: it is the list of the links of each sheet and of the rules `returned` applies, written by `readers_tool.py manifest`, and it is committed beside [`../sheets.json`](../sheets.json) before any sheet is given out (ADDENDUM-2.md, the change of 2026-12-16). `addendum2.py status` reads it.

What the page shows a reader: one row at a time, in the sheet's order, with the row's question, its `context` when it has one, and the sheet's instruction. It is given the sheet and nothing else of REMORA's files, so it has no key and no vote to show.

What it keeps: for a reader, a random id, the sheet, which link was used, the times of starting and submitting, and the reader's answer to the question about ties; for an answered row, the answer, the time of the first and of the last answer, and how often it was changed. For a panel reader it keeps a keyed fingerprint (HMAC-SHA256) of the panel ID, to let the reader come back to saved answers and to match the panel's list of completed submissions afterwards. It keeps no panel ID, no address and no cookie, and its request log is switched off.

What is not here: the configuration it is deployed with. That file holds the two sheets, which are REMORA's questions and passages, the links that are given to readers, and the key of the fingerprint.

To run the test, from this folder, with REMORA's two files fetched by `../../addendum2.py download` and the sheets made from them by `../../addendum2.py sheets`:

```
python3 readers_tool.py init /tmp/readers/private.json
python3 readers_tool.py build /tmp/readers/private.json --sheets SHEETS_DIR --out /tmp/readers/private_config.js
cd worker && node test_readers.mjs /tmp/readers/private_config.js /tmp/readers/private.json /tmp/readers/out
```

It needs a Node.js with `node:sqlite`. `readers_tool.py build` stops unless the two sheets have the SHA-256 that [`sheets.json`](../sheets.json) gives.
