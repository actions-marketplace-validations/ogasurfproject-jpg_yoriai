# A panel read from OpenTelemetry data

OpenTelemetry has a standard event for the verdict of a judge, [`gen_ai.evaluation.result`](https://github.com/open-telemetry/semantic-conventions-genai/blob/main/docs/gen-ai/registry/events/gen_ai.evaluation.result.md). Any program that records its evaluations that way can be measured from its telemetry, whatever tool it uses ([`CONVERT.md`](../../CONVERT.md), section 7; YORIAI 0.16.18 or later):

```sh
python -m yoriai measure telemetry.jsonl --from otel            # pip install yoriai
npx yoriai measure telemetry.jsonl --from otel                  # or with npm
```

The file is what the [file exporter](https://github.com/open-telemetry/opentelemetry-collector-contrib/tree/main/exporter/fileexporter) of the OpenTelemetry Collector writes, one JSON object per line. Next to the exporters you have:

```yaml
exporters:
  file:
    path: telemetry.jsonl
service:
  pipelines:
    logs:   {receivers: [otlp], exporters: [file]}
    traces: {receivers: [otlp], exporters: [file]}
```

The file holds whatever your telemetry holds, prompts and answers included. The measurement is made on your computer and sends nothing.

- `--scorers Groundedness` reads one evaluation, when several are recorded.
- `--pass-at 0.5` turns scores without a label into `pass` and `fail`.
- `--judge-attr NAME` says which attribute names the judge, where the results do not name it.
- `--question-attr NAME` says which attribute names the case, for instance to key `--gold` by it.
- `--details` adds what stands beside the number: the judges that failed, every pair, a 95% range ([`DETAILS.md`](../../DETAILS.md)).

## What the results say about the judge

To count judges, a reader has to know which one gave each result, and that two results are about the same output. The standard event has an attribute for neither the judge nor its model (checked on 2026-12-28 at commit 56cac97 of the conventions). So the same panel, three judges on six outputs with one failure, was run through the four packages we found that emit the event, out of 20 Python packages for evaluation and tracing that we looked through. No model was called: the judges answer from a table ([`make_runs.py`](make_runs.py)).

| Package | What names the judge | Read as it is |
|---|---|---|
| pydantic-evals 2.84.0 | `gen_ai.evaluation.evaluator.source`, a JSON string with the model inside, and `gen_ai.evaluation.evaluator.version` when one is set | yes |
| azure-ai-evaluation 1.18.12 | the criterion's name and `gen_ai.evaluator.id`, `.name` and `.version`, inside one JSON string, `internal_properties` | yes |
| openlit 1.45.1 | nothing of its own; the caller can add an attribute | with `--judge-attr` |
| langchain-azure-ai 1.4.3 | nothing; `emit_evaluation_event` takes no name for it | no |

"Yes" means that this reader knows the package's private names, not that the standard says them. A fifth package, strands-agents-evals 1.14.0, writes records with these attribute names to CloudWatch itself, not through OpenTelemetry, and was not run.

Where nothing names the judge, three results for one output look like this: `groundedness: pass`, `groundedness: pass`, `groundedness: fail`. They could be three judges or one judge asked three times, and the order they arrived in says nothing about the next output. The reader stops there and says so, because any number it gave would be a guess.

If you write such results yourself, three things make them readable by anyone:

1. Put each result on the span of the output it judges, or set `gen_ai.response.id`.
2. Give each judge its own `gen_ai.evaluation.evaluator.id`. The attribute is proposed for the conventions ([pull request 359](https://github.com/open-telemetry/semantic-conventions-genai/pull/359)) and not part of them yet. One rubric on three models is one definition there, so also set `gen_ai.evaluation.evaluator.version`, and change it with the model.
3. When a judge fails, write the result with `error.type`. A judge that goes missing without a trace makes a panel look more independent than it is.

## The runs

`make_runs.py` makes them again; its first lines say what to install. The cases of [`vectors/convert-v1.json`](../../vectors/convert-v1.json) that name a package are these runs, trimmed to the fields the method reads. The ids are drawn anew in every run, so the votes are the same and the names of the outputs are not.
