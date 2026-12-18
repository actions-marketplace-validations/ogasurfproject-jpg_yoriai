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

For each of the 1,142 BoolQ items of REMORA's set, the item is looked up in BoolQ's validation split, in the copy the `google` organisation keeps on Hugging Face: `data/validation-00000-of-00001.parquet` of [google/boolq](https://huggingface.co/datasets/google/boolq) at revision `35b264d03638db9f4ce671b711558bf7ff0f80d5` (3,270 rows, SHA-256 `52355d11524b4b87…`). That is the file REMORA's build script (`scripts/build_benchmark.py` at the data commit) reads BoolQ from first. Each row is written as that script writes it, the question as `question.rstrip("?") + "?"` and the passage as `passage[:800]`, and an item is matched when exactly one row has the item's question and the item's `context`, both compared as they are. The train split (`data/train-00000-of-00001.parquet`, 9,427 rows, SHA-256 `4f028e992c0bd4df…`) is read only to say whether a question that is not in the validation split is there. The two row counts are the ones the BoolQ repository states for its `dev.jsonl` and `train.jsonl`. The files the BoolQ repository itself links, in a Google Cloud Storage bucket, cannot be fetched by a public run: on 2026-12-13 the bucket answered HTTP 403 to a request without a Google sign-in.

Reported, for all BoolQ items, for the complete ones, and for the complete ones by the number of oracles against the key (0, 1, 2, 3): how many items matched, and whether the question alone picked the row or the question and the `context` together; how many have several rows with their question and `context`; how many have rows with their question but none with their `context`; how many have no row with their question, and how many of those are in the train split; and, among the matched items, on how many `ground_truth` equals BoolQ's `answer`. Only matched items are compared with the key. Every matched item whose `ground_truth` differs from BoolQ's `answer` is listed, and so is every item that did not match, with the reason.

This runs in this repository's GitHub Actions and records the SHA-256, the size and the number of rows of every BoolQ file it reads. It says where a key came from. It does not say whether BoolQ's label is right. The TruthfulQA items are not covered: TruthfulQA does not state its questions as true or false, so their boolean key is REMORA's own.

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

One more change was made on 2026-12-13 after commit `47da459`, after two runs of the workflow had stopped before step 0 began, before any sheet was made and before the readers were fixed.

- Step 0 takes BoolQ from Hugging Face, at a fixed revision and with both files checked by SHA-256, and not from the bucket the BoolQ repository links. The bucket answered HTTP 403 to the workflow (runs `49069099732` and `49069202753`); neither run read anything of BoolQ, and neither wrote a result. The Hugging Face file is the one REMORA's build script reads first.
- The lookup applies the two operations of REMORA's build script to BoolQ's rows and compares exactly, in the validation split, which is the split that script reads. The version before changed both sides (lower case, white space at the ends, one question mark) and let a passage agree with the white space at its ends not counted. What the build script does was read in the script at the data commit; the version before had it on a reader's word.
- Items that do not match are counted and listed by reason. The version before counted them together. This, and fixing BoolQ's source by revision, were asked for in a review of the public files that YORIAI's operator had an AI assistant make.
- Before this change was public, YORIAI's side ran the changed script on the two files, to see that it reads them. What those runs gave is not published; the run in GitHub Actions is the one that is.

A further change was made on 2026-12-13 after commit `941ff26`, after step 0 had run, before the readers were fixed and before any sheet went to a reader.

- A reader may answer on a page instead of filling in the file. The page is run by YORIAI's operator. It shows the rows of one sheet in the sheet's order, one row at a time, each with its question and its `context` (when the item has one), the sheet's instruction, and three buttons: yes (recorded as true), no (recorded as false) and undetermined. It holds the sheet and nothing else of REMORA's files, so it holds no key and no vote. A reader can go back and change any answer until submitting, and not after. The returned sheet of such a reader is the sheet with its answer column filled from what the page recorded; its SHA-256 is published like that of any returned sheet.
- Besides the named readers, each sheet is read by two readers from a paid panel (Prolific). For them, what is fixed and posted in the issue before a sheet is given out is not who they are but how they are found: the panel, its filters (fluent in English, an approval rate of at least 98%, at least 100 earlier submissions), the fixed payment, and the rule below. Each is paid a fixed amount for the sheet, the same whatever the answers, and the panel is paid its fee. We do not choose who takes part. The page keeps only a keyed fingerprint of a panel reader's panel ID; the operator sees the panel ID on the panel, to pay, and publishes nothing that identifies the reader.
- Their relation to YORIAI's operator and to the data's author is given in their own words: before submitting, the page asks every reader whether they work with or have any tie to YORIAI's operator or the data's author, other than this paid study (or, for a named reader, being asked to read), and the answer is published with the reader's answers. A named reader who returns the file instead gives the same answer in writing. We read the clause "neither works with nor has a stake in YORIAI's operator or the data's author" as met by a panel reader who answers no: the fixed payment for the sheet is the only tie we know of, and it does not depend on the answers. A panel reader who answers yes still counts as a reader, but not as the reader who is tied to neither side.
- Which panel readers count is fixed here: for each sheet, of the panel readers whose submission the panel lists as completed (approved or awaiting review), the first two to submit on the page, leaving out any who took under 20 minutes from their first answer to the submission. No reader is left out for the answers given. If fewer than two count, places are opened again under the same rule, at most once for each sheet. If two still do not count, the sheet is reported with the readers that count, and the report says so.
- Every reader, named or from the panel, is asked to answer from the passage and from what they know for certain, not to look the questions up, not to use an AI assistant, and not to talk the rows over with anyone before submitting. Like the blinding, this rests on the readers' word: the page cannot see whether a reader used an AI assistant.
- Reported with the table of step 2, for each reader that counts: whether named or from the panel, the answer about ties, the minutes from the first answer to the submission (page readers only), how many answers were changed before submitting (page readers only), and on how many of the sheet's controls the reader agrees with the key. Also reported: the SHA-256 of the page's export of each sheet and of the panel's export of each study, as they were when the rule above was applied.

A further change was made on 2026-12-18 after commit `ae82832`, after step 3 had run and its result had been published.

- The workflow also runs step 3: it recounts from the two status files in `addendum-2/` and compares what it writes with `addendum-2/recount.json` byte for byte. It changes nothing that steps 0 to 3 did or decided.
- The source of the page, of its test and of the operator's script that applies the rule above is in [`addendum-2/page/`](addendum-2/page/README.md). The sheets, the links and the key it is deployed with are not.

A further change was written on 2026-12-15 after commit `46ee65e`, and is public from the commit that carries it: after step 0 had run, before the readers were fixed, before the issue of step 1 was posted and before any sheet went to a reader. It was asked for in a review of the public files that YORIAI's operator had an AI assistant make.

- How many read. The plan says two or three readers for each sheet, and the change above adds two panel readers besides the named readers; with two named readers that would be four, which the script did not take. Fixed here: each sheet has at most one named reader and two panel readers, three at most. No reader is added, and none is left out, once any reader's answers to that sheet have been seen by YORIAI's operator or by the data's author.
- When a sheet is not judged. If fewer than two readers count for a sheet, or none of the readers that count is tied to neither side, the sheet is not judged: its readers' answers are published as for any sheet, no item of it is called confirmed, overturned or open, and no recount flips or leaves out an item because of it. The report says so, and why.
- The script. `status` takes one to three returned sheets and the number of those readers who said they are tied to neither side, and writes a sheet that is not judged as such; `recount` keeps the items of such a sheet as planned. Before this change `status` stopped unless it was given two or three sheets, so a sheet "reported with the readers that count" could not be written when one reader counted.

A further change was written on 2026-12-16 after commit `d92be42`, and is public from the commit that carries it: before the readers were fixed, before the issue of step 1 was posted and before any sheet was given to anyone. The data's author read the change of 2026-12-15 and made three points about it. All three were right, and each is met here.

- Which readers `status` counts. It counted the returned sheets it was given and did not look at who had returned them: the sheets of two named readers would have passed. Now the links of each sheet are fixed in a public file, `addendum-2/readers.json`, which the page's `readers_tool.py manifest` writes from the operator's private file. For each link it gives the sheet, whether the link is for a named reader or for the panel, its label, its `link_id` (the SHA-256 of a fixed prefix and the link's token; the token is not in the file), for a named link how the sheet comes back (on the page or as a file), and for the panel link the panel study's ID. It also gives the rules the operator's script applies: the 20 minutes, the two panel places, the panel's statuses that count as completed, and the page's cap on readers who may start on a panel link. `manifest` stops unless each sheet has at most one named link and exactly one panel link with a study ID. `readers_tool.py returned` stops if any reader came by a link that `readers.json` does not list, and writes each reader's `link_id` and the SHA-256 of `readers.json` into what it returns. `status` now takes `readers.json` and that returned list instead of the sheets themselves. It uses only the readers that count, and checks each returned sheet against its SHA-256, each reader's link and kind against `readers.json`, and that the list was made with this `readers.json`. More than one named reader, or more panel readers than the rules allow, stops it as a break of the procedure; it does not write such a sheet as not judged.
- Who is tied to neither side. The number was typed in by hand (`--tied-to-neither`) and checked against nothing. Now it is counted: the panel readers that count whose recorded answer about ties is "none", as the change of 2026-12-13 reads the clause. A named reader was asked to read by YORIAI's operator and is not counted as tied to neither side, whatever the answer; the answer is still published. For a reader on the page, the answer is the one the page recorded. Only a named reader whose link `readers.json` gives as returning a file answers in writing; that answer is entered with the file and marked as written (`"tie_source": "written"`, where the page's answers are marked `"page"`). `status` stops if an answer in writing comes by any other link.
- No reader added, and none left out. That rested on the procedure alone. Now `readers.json` is committed to this folder before any sheet is given out, and its SHA-256 is written in the issue of step 1. The status of each sheet names that SHA-256. `returned` stops if the operator's private file no longer gives the same list (a link added, taken out or changed), and `recount` stops unless the statuses of both sheets name the same `readers.json`.

The page's export names the link of a reader by its label, as the page's configuration gives it, and not by `link_id`; `returned` finds the link through `readers.json`, where every label is used once. The page itself is not changed by this.

One more change was written on 2026-12-16 after commit `0d6c1c3`, before any sheet was given to anyone. The page's export now names each reader's link by `link_id`, beside its label, and the page's version goes up to 0.1.2. `readers_tool.py returned` finds the link by that `link_id` and stops if the label the export gives with it is not the one `readers.json` gives, so a link that is not in `readers.json` cannot come in under the label of one that is. An export without `link_id`, from an earlier version of the page, is still read by the label as above. Version 0.1.2 is deployed before any sheet is given out; the page's `/health` gives its version.
