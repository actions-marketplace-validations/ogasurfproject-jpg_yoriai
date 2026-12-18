# Addendum 2: what has run so far

[`ADDENDUM-2.md`](../ADDENDUM-2.md) fixes how the answer key is checked. This folder holds what its steps write, unchanged, as each step is done. All steps have now run: step 0 on 2026-12-13, step 1 (who reads) on 2026-12-18 in [issue #8](https://github.com/ogasurfproject-jpg/yoriai/issues/8), and steps 2 and 3 on 2026-12-18. The results are in the last three sections below.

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

## Step 1, who read

Neither sheet had a named reader. Each sheet was read by two readers from Prolific, found by the panel rule that [issue #8](https://github.com/ogasurfproject-jpg/yoriai/issues/8) fixed before any sheet went out. Both studies opened on 2026-12-18, sheet A at 09:05 UTC and sheet B at 09:06 UTC, with two places each. All four readers submitted, all four count, and all four answered "none" to the question about ties. So both sheets have two counted readers tied to neither side, and both are judged.

| Sheet | Reader | Answered | Minutes | Changed | Returned sheet SHA-256 |
|---|---|---|---|---|---|
| A | 1 | 108 of 108 | 48.5 | 3 | `81a5c622846eb8079449a3215bb542ffed6cf4687857cff1d97874997150ad5f` |
| A | 2 | 108 of 108 | 67.1 | 2 | `5e09374343a873d0401b9f4e19cf62fe7e42a31153155b9ba82a3c3a86f01f5d` |
| B | 1 | 132 of 132 | 86.2 | 1 | `eb8d3613f34ea977ef47d597948b0851984c28d3250a1639b9099f8672722bc6` |
| B | 2 | 132 of 132 | 94.1 | 2 | `54976c1b4e2dfd1463638fb753ce232a5c3edd6030499a8bd67f327f50837b6d` |

These SHA-256 were posted in [issue #8](https://github.com/ogasurfproject-jpg/yoriai/issues/8#issuecomment-7838982760) at 11:26 UTC, before the sheets were compared with the key.

On the controls of their sheet, where all three oracles agree with the key, reader 1 of sheet A agrees with the key on 41 of 54 (9 undetermined) and reader 2 on 40 of 54 (7 undetermined). On sheet B, reader 1 agrees on 19 of 26 (5 undetermined) and reader 2 on 22 of 26 (none undetermined).

The exports the rule was applied to, as they were then:

| Export | Sheet A | Sheet B |
|---|---|---|
| the page's export of the sheet | `b838ab306ec301743be24ea713f95d939f3c3fb87aaad1d14c240fc19b2ed6eb` | `9fd349db5fe8b151ff11d7aa9d6e0314cd3f786785b7a666deea1a264a584f46` |
| the panel's export of the study | `8ced71d8497a39780cd03d78d6a2af5c417e9f5264b6b0fb12fd81f9545b5731` | `886c05d87f84a6251bcf3543e5b032ea4fa9208e3f350e9a1592d14e735c6066` |

The exports themselves are not published: they hold the readers' panel IDs.

## Step 2, the key against the readers

| Items | Confirmed | Overturned | Open |
|---|---|---|---|
| all three oracles against the key (sheet A) | 14 | 8 | 32 |
| two oracles against the key (sheet B) | 11 | 4 | 20 |
| one oracle against the key (sheet B) | 37 | 5 | 29 |
| controls, no oracle against the key (sheets A and B) | 51 | 3 | 26 |

Of the 54 items on which all three oracles differ from `ground_truth`, the two readers both kept the key on 14 and both went against it on 8. On the other 32 they differ, or at least one answered `undetermined`, so those stay open. On the controls, where all three oracles agree with the key, both readers went against it on 3 of 80.

## Step 3, the recounts

The `complete` scope, 965 items. Accuracy is given for Llama, Qwen and Mistral in that order.

| Row | Items | Accuracy | Majority | Mean error phi | Effective voters | All wrong | Expected if independent |
|---|---|---|---|---|---|---|---|
| as planned (README.md) | 965 | 0.903, 0.894, 0.889 | 0.908 | 0.610 | 1.221 | 54 | 1.102 |
| recount 1: overturned keys flipped | 965 | 0.907, 0.898, 0.895 | 0.912 | 0.593 | 1.221 | 49 | 0.957 |
| recount 2: overturned flipped, open left out | 858 | 0.953, 0.951, 0.951 | 0.962 | 0.517 | 1.127 | 17 | 0.096 |
| sensitivity: overturned and open flipped | 965 | 0.899, 0.904, 0.907 | 0.909 | 0.581 | 1.221 | 43 | 0.872 |

The all-wrong count of recount 1 is 54 less the 8 overturned, plus the 3 overturned controls, on which all three oracles now differ from the key. Recount 2 leaves out the 107 open items. Every other number of each row is in `recount.json`.

**What this says.** Some of the 54 were wrong keys: the readers overturned 8 of them. But fixing the keys they overturned moves the all-wrong count from 54 to 49 against about 1 expected, and the mean error phi from 0.610 to 0.593. Even with every open item left out, 17 items remain on which all three oracles go against the answer both readers gave, against about 0.1 expected. Bad keys explain only a small part of the shared failures.

**What this does not say.** Two readers per sheet is a small panel, and an open item is not a wrong key. The sensitivity row is not a bound: flipping a key can move a number either way.

| File | What | SHA-256 |
|---|---|---|
| `answers_A_1.json`, `answers_A_2.json`, `answers_B_1.json`, `answers_B_2.json` | each counted reader's answers by row, with the SHA-256 of the sheet as returned | `f9826233545f16fbb8e56d4902b707965521005dd9b278e85db367c995ef64c3`, `cec02758c8bac10c1ba0ab523f4f0df2aa19db43694864103b0a352071b42fce`, `649301e6f9052cad4da0ef07f91055e8efe1d080d0f0f13e2aae91a82968250d`, `3d4c367df13acf53567493ad5111eacb1f9bc9f4f79511f645a627cacd3dc7c1` |
| `status_A.json`, `status_B.json` | the table of step 2: every judged item with its key, the three votes, both readers' answers and its status | `d468f016351f0ad20a42c3d0146262fdcda1fd02578c34584d022d87f66ab139`, `7b36621e9b9147040278f27713510c942e1ac67d27075f7e67e31d2f841818fe` |
| `recount.json` | the four rows above, in full | `cf078a52e4506e38140bbbaa6cb4f925f92b972367b03ede9e9e5e31f1628e24` |

To recount from the two status files, from the parent folder:

```
python3 addendum2.py download remora-A
python3 addendum2.py recount --data remora-A --status addendum-2/status_A.json addendum-2/status_B.json --out recount.json
```

It writes a file with the SHA-256 above. The workflow [`addendum2.yml`](../addendum2.yml) does the same recount in this repository's GitHub Actions and stops unless the file it writes is this one, byte for byte.
