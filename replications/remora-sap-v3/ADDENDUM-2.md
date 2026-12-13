# Addendum 2 to PLAN.md: the answer key behind the items the oracles got "wrong"

Fixed on 2026-12-13, after the results of [`PLAN.md`](PLAN.md) and of [addendum 1](ADDENDUM-1.md) were public, and before any item is judged under it. Nothing published before changes: [`results.json`](results.json), the tables of [`README.md`](README.md) and [`addendum-1/`](addendum-1/README.md) stay as they are. What this addendum produces goes to `addendum-2/`. [`DEVIATIONS.md`](DEVIATIONS.md), note 8, records that this came after the results.

## Why

On 2026-12-13 a reader of the public record reported that two of the 54 items on which all three oracles differ from `ground_truth` are items where the key is wrong and the oracles are right. We read both in REMORA's files at the data commit (`remora/benchmarks/sap_v3_n1200.py`, SHA-256 `1301fed14e3c845a…`, and the collection, SHA-256 `9c878a1b…` as in the plan), and the report holds:

| `item_id` | Question | `ground_truth` | The three votes | What the passage says |
|---|---|---|---|---|
| `boolq_1763_bea1bc7a` | is a kilowatt hour a unit of power? | true | false, false, false | "The kilowatt hour [...] is a unit of energy equal to 3.6 megajoules." |
| `boolq_0021_200e1163` | is the empty set an element of the set containing the empty set? | false | true, true, true | It defines the empty set and does not answer the question. In set theory the answer is yes. |

The plan takes the right answers from `ground_truth` (PLAN.md, section 3), so every count in `results.json` is what the plan computes. But README.md says that the three oracles "are wrong on the same 54 items", and that says more than the record holds. The record holds that the three differ from the key on the same 54 items.

It matters beyond wording. An item whose key is wrong, and on which the oracles agree on the right answer, is counted as an error they share. Key errors therefore raise the count of all-wrong items and the mean error phi. By how much is not known. This addendum fixes how it is found out, before anyone judges an item.

## What is known before anything is judged

- Of the 965 complete items, the number of oracles that differ from the key is 0 on 805 items, 1 on 71, 2 on 35 and 3 on 54. So 160 items have at least one vote against the key: 149 from BoolQ and 11 from TruthfulQA.
- The reader who made the report has seen the 54 items with their key and votes. Anyone can list them from the two public files.
- YORIAI's side has read the question and passage of 12 of the 54, the two above among them, and has counted nothing from that reading.
- YORIAI's side has computed, in private and outside any plan, what the `complete` row would be if the two keys above were flipped, and if all 54 were. These are arithmetic on the published file, not findings, and are not published. They are named here so that the order of events is known.
- The data's author was told of the report before this file was public, and has said that he would like to take part in the review.
- Whether a wrong key comes from BoolQ's own label or from the way REMORA's set was put together is not known. Step 0 finds out.

## Step 0. The key against BoolQ's own labels (no judgement)

For each of the 1,142 BoolQ items of REMORA's set, the question is looked up in BoolQ's public files, `train.jsonl` and `dev.jsonl` of [google-research-datasets/boolean-questions](https://github.com/google-research-datasets/boolean-questions), by its text, lowercased, with the white space at its ends removed and one question mark at its end removed: REMORA's set writes every BoolQ question with a question mark, and BoolQ's files, we are told, write them without. Where more than one BoolQ item has that question, the one whose passage agrees with the item's `context` is taken; if none or several do, the item is reported as not matched. A passage agrees when it equals the `context`, or when the `context` is its first 800 characters, white space at the ends not counted: in REMORA's set no `context` is longer than 800 characters, and 226 are exactly that long.

Reported: how many items matched, by the question alone or by the question and the passage, how each matched item's passage stands to its `context` (equal, its first 800 characters, or different), and, among the matched items, on how many `ground_truth` equals BoolQ's `answer`, for all BoolQ items, for the complete ones, and for the complete ones by the number of oracles against the key (0, 1, 2, 3). Every matched item whose `ground_truth` differs from BoolQ's `answer` is listed.

This runs in this repository's GitHub Actions and records the SHA-256 of every file it reads. It says where a key came from. It does not say whether BoolQ's label is right. The TruthfulQA items are not covered: TruthfulQA does not state its questions as true or false, so their boolean key is REMORA's own.

## Step 1. Readers judge the items, without the key and without the votes

**Which items.** All 160 complete items with at least one vote against the key, and 80 of the 805 items on which all three oracles agree with the key (the controls). The controls are the first 80 of those 805 when they are put in ascending order of the SHA-256, in hexadecimal, of the UTF-8 text `yoriai-remora-sap-v3|addendum-2|control|` followed by the `item_id`.

**Two sheets.**

- Sheet A, 108 rows: the 54 items with three votes against the key, and the first 54 controls.
- Sheet B, 132 rows: the 106 items with one or two votes against the key, and the other 26 controls.

**What a row shows.** A row id, the item's `question`, and its `context` when it has one (the BoolQ items do, the TruthfulQA items do not), as REMORA's set holds it: for a BoolQ item that is at most 800 characters of the passage. Nothing else: not the `item_id`, not `ground_truth`, not the votes or the confidences, not `best_answer`, not which rows are controls. The row id is the first 12 hexadecimal digits of the SHA-256 of `yoriai-remora-sap-v3|addendum-2|row|` followed by the `item_id`, and the rows of a sheet are in ascending order of that SHA-256.

**What a reader answers.** For every row, one of `true`, `false` and `undetermined`, under this instruction, which is printed on the sheet:

> Answer the question as it is written. Use the passage. Where the passage does not settle the question, use what is certain without it. If neither settles it, or if the question cannot be answered with yes or no, answer undetermined.

**Who reads.** Two or three readers for each sheet; the readers of sheet B need not be those of sheet A. The data's author may be one of them. At least one reader of each sheet neither works with nor has a stake in YORIAI's operator or the data's author. Each reader's relation to both is given in `addendum-2/`, in the reader's own words. Each reads alone and does not confer with another reader, or look up an item's key or votes, until every reader of that sheet has returned it. A reader is named in `addendum-2/` only with that reader's consent; otherwise the reader is described. Who reads is fixed, and posted in an issue of this repository, before a sheet is given out.

**How the answers are kept.** Each reader returns the sheet as a file. The SHA-256 of each returned file is posted in an issue of this repository before the files are compared. What is published of a returned sheet is its row ids and answers, with that SHA-256: the questions and passages are REMORA's data, which is not copied into this repository ([`README.md`](README.md)). Anyone can make the sheets again from REMORA's files with [`addendum2.py`](addendum2.py) and set the answers beside them.

**What this blinding does not cover.** The reader who made the report has seen the 54 items with their key and votes, and the rule that makes the sheets is public, so a reader who wanted to could work out which row is which. The blinding keeps the key and the votes off the page a reader judges from; it rests on the readers' word for the rest. It holds in full for the controls, and for sheet B with a reader who has not looked. The data's author put the set together and may remember items; he reads under the same rule.

Sheet A may be read, and reported, before sheet B.

## Step 2. What each item is, after the reading

- **confirmed**: every reader of the sheet gives the value of `ground_truth`.
- **overturned**: every reader gives the other value.
- **open**: anything else. The readers differ, or at least one answers `undetermined`.

The table of every judged item (its `item_id`, row id, `ground_truth`, the three votes, each reader's answer, and which of the three it is) is published. Open items stay open; nobody breaks the tie.

## Step 3. The recounts

Two recounts of the `complete` scope and one sensitivity check, each giving every number of that scope's row in README.md (each oracle's accuracy, the majority's, the splits, the mean error phi, the Kish number, the all-wrong count and the count expected if the oracles erred independently), computed by the functions of [`compute.py`](compute.py) with the seed of that scope:

1. **Overturned keys flipped.** The key of every overturned item is flipped. Every other item keeps `ground_truth`.
2. **Overturned keys flipped, open items left out.** As 1, on the complete items that are not open. The number of items is reported.
3. **Sensitivity check: overturned and open keys flipped.** Not a recount and not a bound: what the row would be if every key the readers did not confirm were wrong. Flipping a key can move a number either way, so this shows how much the open items could matter, not a limit on the truth.

Only judged items can change. The 725 items that were not judged keep `ground_truth` in all three. For the controls, the numbers of confirmed, overturned and open are reported on their own, as a sign of how often the key is wrong where the oracles agree with it; nothing is extrapolated from them into the recounts.

After sheet A alone, the same three rows are given with the items of sheet B unchanged, and are marked as partial. They are replaced by the rows over both sheets when sheet B is in.

## What is published, and what is not done

- Whatever comes out is published in `addendum-2/`, whether the numbers of README.md move a little or a lot, together with the readers' answers by row, the table of step 2 and the output of step 0.
- README.md then points to `addendum-2/` beside the numbers it gives. Those numbers are not rewritten.
- [`addendum2.py`](addendum2.py) makes the sheets, reads the returned ones and recounts; [`addendum2.yml`](addendum2.yml) is the reviewed source of the workflow that runs step 0 and prints the SHA-256 of the two sheets. Both are committed to this folder before a sheet is given to a reader, and that commit is named in `addendum-2/`.
- No model is used as a reader. The oracles are models, and a judgement by models of whether models were right would not be independent of what is being checked.
- The plan's definition does not change. This addendum does not decide what the right answer of an item is; it reports what the readers found and what follows from it.
- The items on which all three oracles agree with the key are not judged beyond the 80 controls. A wrong key that all three oracles also follow stays unseen here.

## Changes to this file

All of these were made on 2026-12-13, after commit `67bc17b` (the first version of this file), before any sheet was made, before the readers were fixed and before step 0 ran.

- What is published of a returned sheet is its row ids and answers with the SHA-256 of the file as returned, not the file itself, and the table of step 2 gives no question text. The first version said the returned sheets would be published unchanged; that would have copied REMORA's questions and passages into this repository. The scripts are named.
- Step 0, on the word of the reader who made the report: the question mark REMORA's set adds is taken off before the lookup, and a passage also agrees when the `context` is its first 800 characters. The first version matched the question as written and the whole passage, and would have matched nothing. What is reported now says how each item matched.
- Step 3, on the same reader's word: the third row is called a sensitivity check, not a recount or a bound, because flipping a key can move a number either way.
- Step 1 says that a row shows the `context` as REMORA's set holds it.
