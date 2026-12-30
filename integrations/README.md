# A panel you already run in promptfoo, Inspect AI or DeepEval, or record with OpenTelemetry

If your judges already grade in promptfoo, Inspect AI or DeepEval, measure them from the file the run leaves; if their verdicts go out as OpenTelemetry data, from that. No label is retyped and no verdict is changed: [`CONVERT.md`](../CONVERT.md) (`yoriai-convert-v1`) fixes how the file becomes the `votes` of a measurement, and the Python and JavaScript packages, their command lines and the GitHub Action all read it the same way.

To see your judges against people, run them on [`grounding-60/`](grounding-60/): 60 answers that 50 people judged, with a ready promptfoo config and Inspect task, and a script that measures your judges against those people.

## promptfoo

Every model-graded assertion (`llm-rubric`, `g-eval`, `factuality` and the like) is a judge. Give each one a `metric`, so that its name in the answer says which judge it is:

```yaml
defaultTest:
  assert:
    - type: llm-rubric
      metric: judge_a
      value: The answer is supported by the source
      provider: openai:gpt-4.1
    - type: llm-rubric
      metric: judge_b
      value: The answer is supported by the source
      provider: anthropic:messages:claude-opus-5-5
```

```sh
npx promptfoo eval -o results.json
python -m yoriai measure results.json --from promptfoo          # pip install yoriai
npx yoriai measure results.json --from promptfoo                # or with npm
```

Each test (and prompt) is a question: `t0`, `t1`, ... With `--question-var id` the test variable `id` names it instead, so that the right answers can be given with `--gold gold.csv` (columns `question,label`, the labels `pass` or `fail`). A grader that errored has no vote. promptfoo's own `assert-set` threshold is not a judge; its members are.

## Inspect AI

Every scorer is a judge, and so is every grader of a panel: `model_graded_qa(model=[...])` keeps each grader's vote in the score's metadata, and each one is measured, not the majority.

```sh
inspect eval task.py --log-format json                          # or: inspect log dump LOG.eval > LOG.json
python -m yoriai measure logs/LOG.json --from inspect
python -m yoriai measure logs/LOG.json --from inspect --scorers model_graded_qa   # only the scorers named
```

Each sample is a question: its id, or `<id>#<epoch>` with several epochs. Only the votes are read; to see them before measuring, `python -m yoriai convert inspect logs/LOG.json`.

## DeepEval

Every metric and every classifier that names its evaluation model is a judge: several `GEval` metrics on different models, or one classification task given to several models. Save the test run with `results_folder`, then measure the file it writes (0.16.4 or later; 0.16.5 reads a classifier that gives several labels as no vote, as DeepEval writes it):

```python
from deepeval import evaluate
from deepeval.evaluate.configs import DisplayConfig

evaluate(test_cases=cases, metrics=[correctness_on_gpt, correctness_on_claude],
         display_config=DisplayConfig(results_folder="runs"))
```

```sh
python -m yoriai measure runs/test_run_<time>.json --from deepeval        # pip install yoriai
npx yoriai measure runs/test_run_<time>.json --from deepeval              # or with npm
```

A judge is named by its metric or classifier and its model, as `Correctness [GEval] (gpt-4.1)`. Each test case is a question, named by its `name`: give your test cases names to key `--gold` by. A metric votes `pass` or `fail`, and a classifier votes its label. A metric that failed to run (DeepEval writes `success: false` with the error) has no vote, and a metric that names no model, such as an exact match, is not a judge. DeepEval wants each classifier in a run to have its own name, so name the classifiers of a panel apart (`refusal by gpt`, `refusal by claude`).

With `--details` (0.16.16 or later) the answer also says what stands beside the number ([`DETAILS.md`](../DETAILS.md)): how many test cases each judge answered and how many it failed on, the same numbers on the cases every judge answered, what the failed ones can hide, every pair of judges, a 95% range from drawing the test cases again, each judge's metric, model and threshold, and the pass rate of the metrics that name no model:

```sh
python -m yoriai measure runs/test_run_<time>.json --from deepeval --gold gold.csv --details
```

A judge that fails on the hard cases makes a panel look more independent than it is, so a missing verdict is named on the error stream also without `--details`. DeepEval does not write the provider or the revision of a model: put what you know in a file and add `--judges cards.json` (`{"Correctness [GEval] (gpt-4.1)": {"provider": "openai", "revision": "2025-04-14", "temperature": 0}}`). `--details` works the same way with `--from promptfoo`, and with votes from anywhere else.

## OpenTelemetry

Any program that records evaluations as the standard event `gen_ai.evaluation.result` can be read, from the JSON Lines file that the OpenTelemetry Collector's file exporter writes (0.16.18 or later):

```sh
python -m yoriai measure telemetry.jsonl --from otel            # pip install yoriai
npx yoriai measure telemetry.jsonl --from otel                  # or with npm
```

[`otel/`](otel/) says how to write the file, which released packages emit the event, and what each of them says about its judges: two of the four name them, in private ways that this reader knows, one leaves it to the caller, and one cannot.

## In CI

`from:` takes `promptfoo`, `inspect`, `deepeval` or `otel`, as `--from` does:

```yaml
      - uses: ogasurfproject-jpg/yoriai@v0.16.6
        with:
          votes: results.json
          from: promptfoo
          min-effective-voters: "2"
```

## Where the conformance cases come from

`vectors/convert-v1.json` was built from real runs, without any model or API key, and the runs can be made again from this folder:

- `promptfoo/`: `npx promptfoo@0.127.0 eval -c promptfooconfig.yaml -o results.json`, and the same with `two.yaml` (two prompts, two providers, and a grader that breaks). The judges are `judge.js` and `judge_bad.js`, which answer as a grading model would, from a fixed table.
- `inspect/`: `python make_logs.py` with inspect-ai 0.3.295 writes the logs, with mock graders that give fixed grades: a panel of three graders inside one scorer, as JSON and as `.eval`, and three separate scorers. `inspect log dump` of the `.eval` log gives the same votes as the JSON one.
- `deepeval/`: `python make_runs.py` with deepeval 4.3.7 writes three test runs, with stand-in judges that answer from a fixed table: three `GEval` judges (two share a metric name on different models; one fails on a case), the same metric on the same model twice, and two classifiers (one fails on a case).
- `otel/`: `python make_runs.py` runs one panel through four packages that emit OpenTelemetry evaluation results.

The files were trimmed to the fields the method reads; the other cases are edits of them.

## Jobs between agents (ERC-8183)

[`erc-8183/`](erc-8183/) is about decisions, not about measuring: an evaluator contract for ERC-8183 jobs that ends a job only when both sides have worked out the same ruling of a clause ([`CLAUSE.md`](../CLAUSE.md)), each on its own computer. A working example with tests, not audited.
