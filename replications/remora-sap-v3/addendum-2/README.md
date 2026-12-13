# Addendum 2: what has run so far

[`ADDENDUM-2.md`](../ADDENDUM-2.md) fixes how the answer key is checked. This folder holds what its steps write, unchanged, as each step is done. So far only step 0 has run. No sheet has gone to a reader, no reader is fixed, and no item has been judged.

## Step 0, the key against BoolQ's own labels

GitHub Actions ran it on 2026-12-13 at 14:38 JST, in [run 49072620072](https://github.com/ogasurfproject-jpg/yoriai/actions/runs/49072620072), at commit `79cdf05d864ec5699cf09eef2ea80b779977af71` of this repository, with REMORA's files at the data commit `45bcceaa48d3c35cd7c632588a7bfa17baccae5f`.

| File | What | SHA-256 |
|---|---|---|
| `step0.json` | the counts below, the rule, the files read, and the two lists (both empty) | `7000b69bc1a67d4ece1e696505d83b28d484a3fa1dc7e3b10981090f14b20fe0` |
| `sheets.json` | the rows, the words and the SHA-256 of the two sheets of step 1 | `235320077c657089493c51a1382bfb21212c50529c08644c7705abed0ae6481e` |

Both are the run's artifact `remora-sap-v3-addendum-2`, unchanged.

BoolQ was read from [google/boolq](https://huggingface.co/datasets/google/boolq) on Hugging Face at revision `35b264d03638db9f4ce671b711558bf7ff0f80d5`:

| File | Rows | Bytes | SHA-256 |
|---|---|---|---|
| `data/validation-00000-of-00001.parquet` | 3,270 | 1,257,630 | `52355d11524b4b874a9b9dcc278feb10f672d52c4f4eff9872e695ede59820f8` |
| `data/train-00000-of-00001.parquet` | 9,427 | 3,685,146 | `4f028e992c0bd4df30b9f056f4946b64f5c23028034ff0ed5ea467d8538cc623` |

An item is matched when exactly one row of the validation split, written as REMORA's build script writes it (`question.rstrip("?") + "?"` and `passage[:800]`), has the item's question and the item's `context`, both compared as they are.

| BoolQ items of REMORA's set | Items | Matched | Several rows | Context differs | No such question | Key equals BoolQ's answer | Key differs |
|---|---|---|---|---|---|---|---|
| all | 1,142 | 1,142 | 0 | 0 | 0 | 1,142 | 0 |
| complete | 919 | 919 | 0 | 0 | 0 | 919 | 0 |
| complete, no oracle against the key | 770 | 770 | 0 | 0 | 0 | 770 | 0 |
| complete, one oracle against the key | 66 | 66 | 0 | 0 | 0 | 66 | 0 |
| complete, two oracles against the key | 31 | 31 | 0 | 0 | 0 | 31 | 0 |
| complete, all three against the key | 52 | 52 | 0 | 0 | 0 | 52 | 0 |

In every case the question alone picked the row, and the `context` agreed with it.

**What this says.** Every BoolQ item of REMORA's set is one row of BoolQ's validation split, taken over as the build script says, and every `ground_truth` of a BoolQ item is BoolQ's own `answer`. REMORA's set changed no BoolQ label. So where the key of a BoolQ item is wrong, as it is for the two items ADDENDUM-2.md names, the error is in BoolQ's label as published, and not in how REMORA's set was put together.

**What this does not say.** It does not say whether any BoolQ label is right; steps 1 and 2 are for that. It does not cover the 89 TruthfulQA items, 11 of which are among the 160 complete items with a vote against the key: TruthfulQA does not state its questions as true or false, so their boolean key is REMORA's own. And it compares with one copy of BoolQ, the one on Hugging Face. The bucket the BoolQ repository links answers HTTP 403 without a Google sign-in, so a public run cannot read it; the row counts of the copy, 3,270 and 9,427, are the ones the BoolQ repository states.

**Two runs before this one.** Runs [49069099732](https://github.com/ogasurfproject-jpg/yoriai/actions/runs/49069099732) and [49069202753](https://github.com/ogasurfproject-jpg/yoriai/actions/runs/49069202753) stopped at that bucket before step 0 began and wrote nothing. The end of ADDENDUM-2.md and note 8 of [`DEVIATIONS.md`](../DEVIATIONS.md) say what was changed after them, and that the changed script was run on the two files on YORIAI's side before the change was public. That private run wrote the same bytes as `step0.json` here.

## The sheets of step 1

`sheets.json` gives, for the sheets as `addendum2.py sheets` makes them from REMORA's files: sheet A, 108 rows, 9,867 words, SHA-256 `cdd426a27df917a8a3c0583f42492a2b0649dbecc4689b591739e8f892a9847f`; sheet B, 132 rows, 11,743 words, SHA-256 `aa358dfef2eb4821381512c4e8e110a658fad3089fba1fa4d50df178446c6c77`. A reader can check the file that arrives against these. The sheets themselves hold REMORA's questions and passages and are not in this repository.

## The page for step 1

A reader may answer a sheet on a page instead of filling in the file. Its source, its test and the script that makes the returned sheets of the readers that count are in [`page/`](page/README.md). The page has been deployed, and no link to it has been given to anyone yet.

## To run step 0 again

```
python3 -m pip install pyarrow==26.0.1
python3 addendum2.py download remora-A
python3 addendum2.py boolq boolq
python3 addendum2.py step0 --data remora-A --boolq boolq --out step0.json
```

from this folder's parent, `replications/remora-sap-v3/`. The file it writes has the SHA-256 above.
