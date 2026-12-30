# yoriai

When several AI judges agree, is that several opinions or one? `yoriai` measures how many independent judgements a panel of AI judges holds (yoriai-measure-v2), offline, with the same digits as the Python package and the live service.

```
npm install yoriai
```

```js
import { measure } from "yoriai";

const answer = measure({ votes: {
  "judge-a": { q1: "supported", q2: "contradicted", q3: "supported" },
  "judge-b": { q1: "supported", q2: "contradicted", q3: "not_supported" },
  "judge-c": { q1: "supported", q2: "supported", q3: "supported" },
} });
console.log(answer.effective_voters, answer.reading);
```

With the right answers (`gold`), the answer also gives each judge's accuracy, the majority's, the error correlation between judges, Kish's effective number of judges, and the questions every judge got wrong together. With how people answered the same questions (`reference`), it says how many independent people the judges are worth. [SPEC.md](https://github.com/ogasurfproject-jpg/yoriai/blob/main/SPEC.md) fixes every number.

From the command line, with one judgement per row (`voter,question,label`):

```
npx yoriai measure judgements.csv --gold gold.csv
```

## From the file your tools already write

```
npx yoriai measure results.json --from promptfoo      # promptfoo eval -o results.json
npx yoriai measure log.json --from inspect            # an Inspect AI eval log as JSON
npx yoriai measure test_run.json --from deepeval      # a DeepEval test run
npx yoriai measure telemetry.jsonl --from otel        # any program that records its evaluations with OpenTelemetry
```

No label is retyped and no verdict is changed. The last one reads the standard event `gen_ai.evaluation.result`, whichever library wrote it. How each file is read is fixed in [`CONVERT.md`](https://github.com/ogasurfproject-jpg/yoriai/blob/main/CONVERT.md), and [`integrations/`](https://github.com/ogasurfproject-jpg/yoriai/tree/main/integrations) shows how to write them.

## What one number can hide

```
npx yoriai measure judgements.csv --gold gold.csv --details
```

Three judges share ten mistakes on the hard cases: 1.199 independent judgements. The third one crashes on those cases, and the same panel reads 1.450. Nothing became more independent; a judge went missing. `--details` (`details(...)`) reports who answered how much, the same numbers on the questions every judge answered, the missing answers filled in both ways (1.199 and 1.930 here), every pair of judges with the errors they share, and a 95% range from drawing the questions again. From a DeepEval or promptfoo run (`--from deepeval`, `--from promptfoo`) it also reads the failures, each judge's model and settings, and the pass rates of the checks no model made. When an answer is missing, `measure` says so on the error stream also without `--details`. The method is fixed in [`DETAILS.md`](https://github.com/ogasurfproject-jpg/yoriai/blob/main/DETAILS.md).

## Ask a signed answer again

Four small open models (Ministral 3 3B, Granite 4.2 3B, Qwen3 4B, Gemma 4 E2B) answered 180 questions each inside a locked machine at Google, and the machine signed every answer. If an answer is real, your computer gives the same one, to the last bit of every number the words were chosen from:

```
npx yoriai replay                  # which models and questions there are
npx yoriai replay ministral F20    # check the signatures, fetch the model once (2.1 GB), ask again, compare
```

It ends with `PORTABLE_REPLAY_SAME 1 of 1` or says what differs. Every file it fetches has its SHA-256 in the package, and nothing is sent. It takes a few minutes and about 4 GB of free memory; Gemma 4 E2B needs Node 24. The same in a browser, with nothing to install: [replay.yoriai-ai.com](https://replay.yoriai-ai.com).

## You do not have to take Google's word alone

Who says which program ran in that machine? Google does, with a signature. So the same program ran again, and that time Intel's service looked at the machine and signed. One command checks both records, each against the root certificate of the company that signed it, and compares all 180 answers:

```
npx yoriai vouchers        # under 3 MB to fetch, no model
npx yoriai vouchers F20    # and shows this answer under both
```

It ends with `TWO_VOUCHERS_SAME 180 of 180` or says which answers differ. What is left to trust is in [`records/attested-judge-4/`](https://github.com/ogasurfproject-jpg/yoriai/tree/main/records/attested-judge-4): Intel's processor, Google's data center and its image of the locked machine, and one of the two services.

## Check a small piece of one

One of those answers is also cut into 13,153 pieces: the numbers between the steps of its calculation are written down, and every piece can be done again on its own, without the model.

```
npx yoriai pieces        # five pieces drawn at random on your computer, 1 to 5 MB each
npx yoriai pieces 50 --end --tell
npx yoriai pieces 20 --marks    # twenty marks that others left on the map, done again
npx yoriai pieces --mark 18     # this one of them
npx yoriai pieces 10 --any      # ten pieces from any of the 240 answers behind the number of the next section
npx yoriai pieces 5 --of granite/F07    # of one of them; --ends 1 also compares its last numbers with the signed fingerprint
```

It checks the signed record, fetches the numbers a piece starts from and its own part of the model's weights, does the piece again and compares the result to the last bit. It ends with `PIECES_SAME 5 of 5`, or says which piece differs. For a record of your own that nobody signed the last word is `PIECES_SAME_UNSIGNED`. `--end` also compares the last numbers with the fingerprint that was signed (20 MB). Nothing is sent unless you say `--tell`, which leaves a mark for each piece on the map everybody sees. A mark carries the result of the piece for numbers whose signs your computer drew by lot, so it cannot be copied from the record, and anybody can do it again with `--marks`. With `--any` your computer draws from all 3,519,349 pieces of all 240 answers. Their lists are in this package as fingerprints; the lists themselves and the numbers come from public files at GitHub, and everything that arrives is compared with its fingerprint first. On a phone: [pieces.yoriai-ai.com](https://pieces.yoriai-ai.com), and [/all](https://pieces.yoriai-ai.com/all) for the 240.

## Follow one number to the bits

The parts above are also one line. Four small open judges hold 2.067 independent votes on 60 questions. This command starts at that number and ends in single steps of a calculation:

```
npx yoriai chain        # about 60 MB to fetch, no model, nothing is sent
npx yoriai chain 50     # with 50 pieces instead of 3
```

It computes the number from the 240 votes, checks that an entry of the public log committed to these votes and this number, follows the log's head into a Bitcoin block as two block explorers show it, reads every vote again from the answers that locked machines signed, compares all of them with the answers the same judges gave in machines that Intel vouches for instead of Google, and in Microsoft's cloud on AMD's processors, does pieces of any of those answers again, and does again the marks of people outside our company. It ends with `CHAIN_WHOLE`, or names the link that does not hold. What it does not show: [`records/chain-1/`](https://github.com/ogasurfproject-jpg/yoriai/tree/main/records/chain-1).

## Ask a council of your own

Everything above is about answers we chose. This is about yours: a question you write, with its options and the matters to be decided, put to four open judges from four makers on your computer.

```
npx yoriai council --new > question.json     # a question to start from: twelve small disputes about house rules
npx yoriai council question.json             # ask; writes council-<fingerprint>.json
npx yoriai council question.json --expect 64DIGITS   # count again: the record somebody else has?
npx yoriai council question.json --judges larger     # four larger models: 26 GB, 16 GB of memory, half an hour an item
npx yoriai council --check RECORD.json --draw 5      # five answers of somebody else's record, drawn here, asked again
npx yoriai council part qwen3 question.json q2.json --share 2/6   # many items: one judge's second share of six; council join makes the record
```

The record is a function of the question. Whoever puts the same question to the same judges, on whatever computer, gets the same file, byte for byte. Each judge is asked every item twice, the second time with the options turned, and has no vote where its answer turns with them; an option is decided when more than half of all judges voted for it, and otherwise the record says `no decision`. [`COUNCIL.md`](https://github.com/ogasurfproject-jpg/yoriai/blob/main/COUNCIL.md) has the form, and [`records/council-1/`](https://github.com/ogasurfproject-jpg/yoriai/tree/main/records/council-1) the first one: the same record on three kinds of machine, seven of twelve disputes decided, six of them rightly.

It needs Node.js 24, about 10 GB of disk for the models, and patience: on a machine with four cores the four judges take about nine minutes for one item. They are small models and err. Do not leave a decision about a person to them.

## Agree beforehand how a dispute is decided

```
npx yoriai clause --new > clause.json                      # what was agreed, the question, what follows from each answer, and the judges
npx yoriai clause read clause.json                         # its fingerprint, for the contract
npx yoriai clause clause.json statements.json              # in a dispute: each side runs this, and both get the same ruling.json, byte for byte
```

The judges read what the two sides say and nothing else, they are small and err, and it is not a court. [`CLAUSE.md`](https://github.com/ogasurfproject-jpg/yoriai/blob/main/CLAUSE.md) says how it works and what it does not do.

## Nothing leaves your machine unless you ask

`measure()` runs the reference implementation in the package, the very file that serves yoriai-ai.com. `measureWithReceipt()` and `yoriai measure ... --receipt` send the input to https://yoriai-ai.com, which records salted hashes of the input and the answer in a public append-only log (yoriai-log-v1, its heads timestamped in Bitcoin) and returns a signed receipt; the package checks the receipt itself, the answer computed again included, and with witness records the service's report on them, computed again with the attestors and enclaves the package pins (WITNESS.md section 13). `npx yoriai verify-receipt answer.json` checks one later.

## Check the package, not us

```
npx yoriai provenance   # the commit the files come from; every SHA-256 checked
npx yoriai selftest     # the repository's own conformance checkers: 123 measurement, 455 log, 234 witness, 56 select, 84 conversion and 95 details vectors, and more
```

The files under `ref/` are the repository's own, byte for byte. The package adds only `index.js` and `cli.js`. No dependencies, Node 20 or later. Apache-2.0. By YORIAI (Yakumo Co., Ltd.). The Python twin is `pip install yoriai`.
