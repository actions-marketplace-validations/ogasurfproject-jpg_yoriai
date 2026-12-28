"""Writes evaluation results as OpenTelemetry data with the released packages that emit them, without a model or an API key.

    pip install pydantic-evals==2.84.0 openlit==1.45.1 opentelemetry-exporter-otlp-proto-common
    python make_runs.py OUT_DIR pydantic openlit

    pip install azure-ai-evaluation==1.18.12 opentelemetry-sdk==1.39.1 opentelemetry-exporter-otlp-proto-common==1.39.1
    python make_runs.py OUT_DIR azure

    pip install "langchain-azure-ai[opentelemetry]==1.4.3" opentelemetry-exporter-otlp-proto-common==1.45.3
    python make_runs.py OUT_DIR langchain

Three environments, because the packages want different OpenTelemetry versions. Every run is the same panel: three judges on
six outputs, answering from the table below. Each file holds one OTLP JSON object per line, as the file exporter of the
OpenTelemetry Collector writes it.
"""
import asyncio
import base64
import json
import os
import sys

from google.protobuf.json_format import MessageToDict
from opentelemetry import _logs, trace
from opentelemetry.exporter.otlp.proto.common._log_encoder import encode_logs
from opentelemetry.exporter.otlp.proto.common.trace_encoder import encode_spans
from opentelemetry.sdk._logs import LoggerProvider
from opentelemetry.sdk._logs.export import InMemoryLogRecordExporter, SimpleLogRecordProcessor
from opentelemetry.sdk.trace import TracerProvider
from opentelemetry.sdk.trace.export import SimpleSpanProcessor
from opentelemetry.sdk.trace.export.in_memory_span_exporter import InMemorySpanExporter

# What each judge says about outputs 0 to 5: 1 is pass. The third judge fails to answer on output 4.
TABLE = {"judge-one": [1, 1, 0, 1, 0, 1], "judge-two": [1, 0, 0, 1, 0, 1], "judge-three": [1, 1, 1, 0, None, 1]}
N = 6

LOGS, SPANS = InMemoryLogRecordExporter(), InMemorySpanExporter()
logger_provider, tracer_provider = LoggerProvider(), TracerProvider()
logger_provider.add_log_record_processor(SimpleLogRecordProcessor(LOGS))
tracer_provider.add_span_processor(SimpleSpanProcessor(SPANS))
_logs.set_logger_provider(logger_provider)
trace.set_tracer_provider(tracer_provider)
tracer = trace.get_tracer("make_runs")


def otlp(message):
    """A protobuf message as OTLP JSON: as protobuf writes JSON, with the ids in hexadecimal (OTLP, "JSON Protobuf Encoding")."""
    def walk(x):
        if isinstance(x, dict):
            return {k: base64.b64decode(v).hex() if k in ("traceId", "spanId", "parentSpanId") else walk(v) for k, v in x.items()}
        return [walk(y) for y in x] if isinstance(x, list) else x
    return walk(MessageToDict(message, use_integers_for_enums=True))


def save(path, spans=True):
    logs, sp = LOGS.get_finished_logs(), SPANS.get_finished_spans()
    with open(path, "w", encoding="utf-8") as f:
        for rec in logs:
            f.write(json.dumps(otlp(encode_logs([rec])), separators=(",", ":")) + "\n")
        if spans:
            f.write(json.dumps(otlp(encode_spans(sp)), separators=(",", ":")) + "\n")
    LOGS.clear()
    SPANS.clear()
    print(path, len(logs), "log records,", len(sp), "spans")


async def pydantic_panel():
    """pydantic-evals, online evaluation: one LLMJudge per model, all with the same rubric and the default name."""
    from pydantic_ai.messages import ModelResponse, ToolCallPart
    from pydantic_ai.models.function import FunctionModel
    from pydantic_evals.evaluators import LLMJudge
    from pydantic_evals.online import OnlineEvaluator, evaluate, wait_for_evaluations

    def model(name):
        def reply(messages, info):
            said = "".join(str(getattr(p, "content", "")) for m in messages for p in m.parts)
            v = TABLE[name][int(said.split("item ")[1][0])]
            if v is None:
                raise RuntimeError("the grader is away")
            return ModelResponse(parts=[ToolCallPart(info.output_tools[0].name, {"reason": "from the table", "pass": bool(v), "score": float(v)})])
        return FunctionModel(reply, model_name=name)

    judges = [OnlineEvaluator(evaluator=LLMJudge(rubric="The answer is supported by the source.", model=model(n))) for n in TABLE]

    @evaluate(*judges)
    async def answer(i):
        return "item %d" % i
    for i in range(N):
        await answer(i)
        await wait_for_evaluations()


def openlit_panel(judge_in_metadata):
    """openlit: record_evaluation_score on the span of the output. The judge is in the metadata, or nowhere."""
    from openlit.score import record_evaluation_score
    for i in range(N):
        with tracer.start_as_current_span("chat") as span:
            span.set_attribute("gen_ai.response.id", "resp-%d" % i)
            for name, row in TABLE.items():
                if row[i] is not None:
                    record_evaluation_score("groundedness", bool(row[i]), span=span, metadata={"judge": name} if judge_in_metadata else None)


def azure_panel():
    """azure-ai-evaluation: the function that writes a run's results to Application Insights, given a logger of ours. The three
    criteria use one built-in evaluator, as a run with three model deployments does."""
    from azure.ai.evaluation._evaluate._evaluate import _log_events_to_app_insights
    from opentelemetry._events import get_event_logger
    from opentelemetry.sdk._events import EventLoggerProvider
    events = get_event_logger("azure.ai.evaluation", event_logger_provider=EventLoggerProvider(logger_provider))
    config = {name: {"_evaluator_name": "builtin.groundedness", "_evaluator_version": "3",
                     "_evaluator_id": "azureai://built-in/evaluators/groundedness"} for name in TABLE}
    for i in range(N):
        results = []
        for name, row in TABLE.items():
            r = {"metric": "groundedness", "name": name}
            if row[i] is None:
                r["sample"] = {"error": {"message": "the grader is away"}}
            else:
                r.update(score=float(row[i]), label="pass" if row[i] else "fail", passed=bool(row[i]), threshold=1)
            results.append(r)
        _log_events_to_app_insights(events, results, {}, {}, {"response_id": "resp-%d" % i}, config)


def langchain_panel():
    """langchain-azure-ai: emit_evaluation_event of its tracer, on the span of an agent run. It takes no name for the judge."""
    from uuid import uuid4

    from langchain_azure_ai.callbacks.tracers import AzureAIOpenTelemetryTracer
    tracer = AzureAIOpenTelemetryTracer(auto_configure_azure_monitor=False)
    for i in range(N):
        run = uuid4()
        tracer.on_chain_start({"name": "agent"}, {"messages": []}, run_id=run, name="agent", metadata={"otel_agent_span": True, "agent_name": "agent"})
        for row in TABLE.values():
            verdict = {"error_type": "timeout"} if row[i] is None else {"score_value": float(row[i]), "score_label": "pass" if row[i] else "fail"}
            tracer.emit_evaluation_event(evaluation_name="groundedness", run_id=run, **verdict)
        tracer.on_chain_end({"messages": []}, run_id=run)


RUNS = {"pydantic": [("pydantic_evals", lambda: asyncio.run(pydantic_panel()))],
        "openlit": [("openlit_named", lambda: openlit_panel(True)), ("openlit_unnamed", lambda: openlit_panel(False))],
        "azure": [("azure_ai_evaluation", azure_panel)], "langchain": [("langchain_azure_ai", langchain_panel)]}


def main(argv):
    if len(argv) < 2 or not set(argv[1:]) <= set(RUNS):
        print(__doc__.strip())
        return 2
    os.makedirs(argv[0], exist_ok=True)
    for which in argv[1:]:
        for name, run in RUNS[which]:
            run()
            save(os.path.join(argv[0], name + ".jsonl"))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
