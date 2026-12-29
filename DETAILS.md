# yoriai-details-v1

What stands beside the one number.

`yoriai-measure-v2` ([`SPEC.md`](SPEC.md)) says how many independent judgements a panel holds. One number can hide who answered, which pair carries it, and how far it would move with other questions. This method reports those next to it: coverage per judge and per question, the same numbers on the questions every judge answered, the missing answers filled in both ways, every pair of judges, a range from drawing the questions again, a card per judge, and the rules that ran beside the judges. Nothing in `yoriai-measure-v2` changes.

Two reference implementations follow it: `python/yoriai_details.py` and `js/details.js`. The file `vectors/details-v1.json` holds 24 inputs with their expected outputs, 8 of them errors, 71 files of DeepEval, promptfoo and OpenTelemetry with what is read beside the votes, and 56 error texts with the reason read from them. An implementation conforms when it returns the same JSON values for all of them. `python3 vectors/make_details.py --check` writes the file again and compares.

Words: MUST is normative. "Sorted" always means sorted by Unicode code point. Numbers with decimals are strings with three decimals, as in SPEC.md section 7. Sums run strictly left to right.

## Why one number is not enough

Three judges share ten mistakes, all on the 20 hard cases of 60. Together they hold 1.199 independent judgements. Now the third one crashes on those 20 cases. The same panel reads 1.450, and with right answers the Kish number goes from 1.161 to 2.058. Nothing became more independent; a judge went missing.

Leaving out the cases that a judge missed does not settle it. On the 40 cases that all three answered the panel reads 1.316 and the Kish number 3.353, because the hard cases, where the judges err together, are the ones left out. Filled in as the other two answered, it reads 1.199 again; filled in against them, 1.930. The data cannot say which of these it was. It can say how far apart they are, and that is what a reader needs to see. These four panels are the first cases of the vectors.

## 1. Input

The input of `yoriai-measure-v2` (SPEC.md section 1), and three more keys, each of them optional:

```json
{
  "missing": { "<voter>": { "<question>": "<why there is no answer>" } },
  "judges": { "<voter>": { "provider": "...", "model": "...", "revision": "...", "<any other field>": "..." } },
  "rules": { "<rule>": { "<question>": "pass" } }
}
```

- `missing` names answers that were asked for and did not come, with a reason. A voter named here may be absent from `votes` (it never answered), and so may a question (nobody answered it). A cell that has a choice in `votes`, an abstention included, MUST NOT be named.
- `judges` holds a card per judge. A value is a text, a number, true or false, written as a label (CONVERT.md section 1); a `null` field is left out. `provider`, `model` and `revision` are read by section 7; every other field (the metric, the prompt's SHA-256, the temperature) is carried along.
- `rules` holds the verdicts of checks that no model made: `pass`, `fail` or `null`.

The checks run in this order, and the error texts are those of the reference implementations: the checks of `yoriai-measure-v2` on the whole input; `missing` (its shape; then, voters and questions sorted, a reason that is not a text or is empty, and an answer that is there); `judges` (its shape; voters in neither `votes` nor `missing`, sorted, the first five; a field that is no label); `rules`.

An **abstention** is an answer: the judge looked and did not decide. An answer is **missing** when the voter has no entry, or `null`, for a question. Abstentions and missing answers are counted apart everywhere below.

## 2. Coverage

The questions asked are those of `votes` together with those of `missing`.

- `voters`: for each voter of `votes` or `missing`, how many of the questions it `answered`, `abstained` on, and is `missing`; `share` = answered / asked; `reasons` counts the missing answers by their reason, `no record` where none was given.
- `answers_per_question`: for each number of voters of `votes` that answered, how many questions have that many.
- `incomplete`: the questions that some voter of `votes` did not answer, each with those voters. `complete_questions` is the number of the others.
- `never_answered`: the voters of `missing` that have no entry in `votes`. They are not voters of the panel.

## 3. The numbers, three ways

`all_questions` repeats effective voters, effective voters over answered questions and mean pairwise agreement from `yoriai-measure-v2`, and with `gold` its error phi, its Kish number and its joint errors.

`complete_questions` holds the same numbers over the questions of `votes` that every voter of `votes` answered, or null when there are fewer than two.

`missing_filled` is null when no voter of `votes` has a missing answer to a question of `votes`. Otherwise it holds the same numbers twice, with every missing answer filled in (abstentions stay): `as_the_others` with the label most of the voters gave on that question, `against_the_others` with the label fewest gave, the real labels being those of SPEC.md section 1. Ties go to the first label in sorted order, and a question with no answer at all stays empty. These two are not bounds in the strict sense. They show how much the missing answers can hide.

Here the vectors of SPEC.md section 2 are not built. With k real labels, n_i the number of questions voter i answered, b_ij the number both answered and s_ij the number both answered alike,

- effective voters: S_ij = (k s_ij - b_ij) / ((k - 1) √(n_i n_j)), over the voters with n_i above 0;
- effective voters over answered questions: S_ij = (k s_ij - b_ij) / ((k - 1) b_ij);

and S_ij = 0 when b_ij is 0. Both give n² / Σ S_ij², i outer and j inner. This is the value of SPEC.md sections 3 and 5b written with counts.

## 4. Pairs

For each pair of voters a < b in sorted order: the `questions` both answered, on how many of them they gave the `same` answer, and `agreement`, or null when they share none. With `gold`, over its usable questions that both answered: `both_wrong`, `only_first_wrong`, `only_second_wrong`, `both_right`, their sum `gold_questions`, and `error_phi` as in SPEC.md section 6a, or null when its denominator is 0. Agreement says that two judges move together; the error counts say whether they fail together.

## 5. Drawing the questions again

How far the numbers move with the choice of questions. Every draw takes whole questions, with all the answers to each, so what the judges share on a question stays together. With n questions in `votes`, sorted, and one stream of random words as in SPEC.md section 5 from the seed text of the measurement followed by `|questions`, one draw takes `below(n)` n times; a question taken twice counts twice. 1000 draws give `effective_voters`, `effective_voters_answered` and, with `gold`, `all_wrong_share` (over the questions taken on which two or more voters have an answer; a draw with none of them is left out). For each, `mean` is the left-to-right sum in the order of the draws divided by their number m, and after sorting `p2_5` is the value at index floor(25 m / 1000) and `p97_5` the one at floor(975 m / 1000) - 1; when m is below 40, the smallest and the largest.

The range covers the choice of questions only. It does not cover the judges' own variation from run to run, and it does not cover answers that are missing (section 3).

## 6. Rules

For each rule, sorted: `questions` = passes and fails together, `passed`, and `pass_rate`, or null when there is none. A rule such as an exact match or a schema check is not a judge: it does not vote, and it does not enter any number above. Its pass rate stands beside them as a check of another kind.

## 7. Cards

`judges` appears when it was given. `cards` repeats the cards with their values as labels. `same_model` lists the voters, two or more, whose cards have a `model` and the same `provider`, `model` and `revision` (an absent field equals only an absent one). `without_card` lists the voters of `votes` that have none, `without_revision` the voters whose card has a model and no revision. Different names on two cards do not show that two judges are independent: models share training data, and one model answers under several names. The numbers above are the ones that look at the answers.

## 8. From the file of an evaluation tool

`details_from_deepeval`, `details_from_promptfoo` and `details_from_otel` (`detailsFromDeepeval`, `detailsFromPromptfoo`, `detailsFromOtel`) return the votes of CONVERT.md, unchanged, and beside them `missing`, `judges` and `rules`. The names of the judges and the questions are those of CONVERT.md, also for a judge that never gave a vote.

**DeepEval.** A metric with an evaluation model that has a recorded error is missing with the reason that section 8.1 reads from the error, and one whose `success` is not a boolean with `no verdict`. A classifier is missing with the reason of its first error, `no label` or `more than one label`. A card holds `metric`, `model`, `threshold` and `strict_mode`; a field that changes from test case to test case is left out. The entries of `metricsData` that name no evaluation model are rules, `null` where they recorded an error.

**promptfoo.** A grader error is missing with the reason that section 8.1 reads from the assertion's `reason`, and a verdict that is not a boolean with `no verdict`. A card holds `type`, `metric` and `model`, the id of the grading provider; an id that is a program or an address (it holds `://`, or starts with `exec:` or `python:`) stands in `provider` instead, because it does not name a model. The assertions that no model graded are rules, named by their `metric`, else their type.

**OpenTelemetry.** A result with an `error.type` is missing with the reason that section 8.1 reads from it, and one with neither a label nor a score with `no verdict`; a judge that has a vote for that output is not missing there. A card holds `metric` (the evaluation's name), `evaluator`, `version`, `model` and `type`, as CONVERT.md section 7.4 reads them. The results of a `deterministic` evaluator are rules, named as a voter would be, `null` where they have an error or no verdict; a score that is not whole is one of those without `pass_at`.

A rule met a second time in one test case is `<rule> #2`, and so on. The files do not say the provider or the exact revision behind a model's name. Give what you know with `--judges CARDS.json`; its fields are added to the cards read from the file.

### 8.1 Why a verdict is missing

A judge that ran into a rate limit and a judge that refused are both missing, and a reader wants to know which it was: the first can be run again, the second will refuse again, and on the same kind of question. The tools keep only the text of the error, so the reason is read from its words.

The words of a text are its longest runs of the letters and digits of ASCII, in lowercase, up to `Traceback (most recent call last)` where that occurs. A new word also starts at a capital that follows a small letter or a digit, and at a capital between a capital and a small letter: `APITimeoutError` has the words `api timeout error`. The kinds are tried in the order of the table. The first one with a phrase whose words stand next to each other in the text is the reason. A text that is nothing but `429` is a `rate limit`, one that is nothing but `length` or `max_tokens` a `cut off`. In every other case, also when there is no text, the reason is `error`.

| Reason | What happened | Phrases |
|---|---|---|
| `error: rate limit` | the provider turned the call away: too many calls, a used-up quota, an overloaded service | `rate limit`, `rate limits`, `rate limited`, `ratelimit`, `ratelimited`, `too many requests`, `quota`, `throttle`, `throttled`, `throttling`, `overloaded`, `resource exhausted`, `code 429`, `status 429`, `error 429`, `http 429` |
| `error: timeout` | no answer in time | `timeout`, `timeouts`, `timed out`, `etimedout`, `deadline exceeded` |
| `error: cut off` | the answer ended at a length limit | `length limit`, `length finish`, `finish reason length`, `stop reason max tokens`, `truncated` |
| `error: refusal` | the model refused, or a filter blocked the call or the answer | `refusal`, `refused to answer`, `refused to respond`, `refused to evaluate`, `content filter`, `content filtered`, `content policy`, `content management policy`, `safety filter`, `safety filters`, `safety setting`, `safety settings`, `blocked by safety`, `finish reason safety`, `prohibited content` |
| `error: broken or empty JSON` | an answer came and could not be read, or there was none | `invalid json`, `json invalid`, `valid json`, `malformed json`, `json decode`, `extract json`, `parse json`, `json parse`, `expecting value`, `unexpected token`, `unexpected end of json`, `unterminated string`, `empty response`, `empty output`, `no output` |
| `error: schema` | the answer could be read and lacked what the tool asks for | `validation error`, `validation errors`, `field required`, `expected schema`, `schema validation`, `schema mismatch` |

This is a reading of messages that others write and change. It names the plain cases and says `error` for the rest. The text itself does not enter the output, because it can hold parts of a prompt. Whoever knows better gives the reason under `missing` (section 1).

Whatever the reason, a missing verdict is counted as missing in section 2. It is never an abstention and never an agreement.

## 9. On the command line

```sh
yoriai measure runs/test_run_<time>.json --from deepeval --gold gold.csv --details
yoriai measure votes.csv --details --judges cards.json
```

`--details` adds the output of this method to the answer under `details`. Without it, when an answer is missing, one line on the error stream says from which judges. A receipt of the public log (`--receipt`) covers the measurement, not the details; whoever has the input can compute them again.

## 10. Notes

`notes` says in sentences what a reader should not overlook, in this order: each voter with missing answers; the three readings of section 3; the voters that never answered; the judges with the same model; the cards without a revision.

## 11. Thanks

Priyabrata Biswal read the first version of the DeepEval reader and asked for most of what is here: coverage beside the number, the complete cases, drawing whole cases again, cards for the judges, and the rules apart from them. The first four cases of the vectors are the three panels he proposed, the third one before and after its judge fails. The kinds of section 8.1 are the ones he named as worth telling apart.
