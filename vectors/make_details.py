"""Write vectors/details-v1.json from scratch, or compare it with --check: python3 vectors/make_details.py [--check]

The three panels of 60 cases are the ones Priyabrata Biswal proposed in the DeepEval discussion (DETAILS.md section 11): three judges that
answer alike, one strong judge beside two weaker ones that err together, and one judge that fails on part of the cases. Their answers are made up, drawn from
fixed texts with SHA-256, so anybody gets the same ones.
"""
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", "python"))
import yoriai_convert as cv  # noqa: E402
import yoriai_core as yc  # noqa: E402
import yoriai_details as yd  # noqa: E402

FLIP = {"pass": "fail", "fail": "pass"}


def pick(tag, xs, n):
    """n of xs, drawn without replacement with the words of SPEC.md section 5."""
    rng, xs = yc.CtrRng("yoriai-details-vectors|" + tag), list(xs)
    for i in range(len(xs) - 1, 0, -1):
        j = rng.below(i + 1)
        xs[i], xs[j] = xs[j], xs[i]
    return set(xs[:n])


def panels():
    qs = ["case-%02d" % i for i in range(1, 61)]
    right = pick("gold", qs, 36)
    gold = {q: "pass" if q in right else "fail" for q in qs}
    judge = lambda wrong: {q: FLIP[gold[q]] if q in wrong else gold[q] for q in qs}  # noqa: E731
    easy, hard = qs[:40], qs[40:]
    alike = pick("alike", qs, 12)
    a = {"judge-1": judge(alike), "judge-2": judge(alike), "judge-3": judge(alike)}
    weak = pick("weak", qs, 14)
    b = {"strong": judge(pick("strong", qs, 4)), "weak-1": judge(weak | pick("weak-1", [q for q in qs if q not in weak], 2)),
         "weak-2": judge(weak | pick("weak-2", [q for q in qs if q not in weak], 2))}
    shared = pick("shared", hard, 10)
    c = {"judge-%d" % i: judge(shared | pick("own-%d" % i, easy, 2)) for i in (1, 2, 3)}
    crashed = dict(c)
    crashed["judge-3"] = {q: x for q, x in c["judge-3"].items() if q not in hard}
    base = {"options": ["pass", "fail"], "gold": gold}
    return [("three judges that answer alike", {"votes": a, **base}),
            ("one strong judge and two weaker ones that err together", {"votes": b, **base}),
            ("three judges that share ten mistakes on the hard cases, all of them answering", {"votes": c, **base}),
            ("the same three, the third failing on the twenty hard cases", {"votes": crashed, **base, "missing": {"judge-3": {q: "error" for q in hard}}})]


def small():
    v = {"a": {"q1": "yes", "q2": "no", "q3": "yes", "q4": "no"}, "b": {"q1": "yes", "q2": "yes", "q3": "yes", "q4": None},
         "c": {"q1": "no", "q2": "no", "q3": "abstain"}}
    three = {"x": {"1": "red", "2": "blue", "3": "red", "4": "green"}, "y": {"1": "red", "2": "green", "4": "green"}, "z": {"1": "blue", "2": "red", "3": "red"}}
    issue = json.load(open(os.path.join(HERE, "..", "records", "issue-1", "result.json"), encoding="utf-8")) if os.path.exists(
        os.path.join(HERE, "..", "records", "issue-1", "result.json")) else None
    out = [
        ("an abstention, a null and an absent vote are told apart, without right answers", {"votes": v}),
        ("the same with right answers for some questions", {"votes": v, "gold": {"q1": "yes", "q2": "no", "q4": None}}),
        ("a seed, and reasons for some of the missing answers", {"votes": v, "seed": "details", "missing": {"b": {"q4": "rate limit"}}}),
        ("a judge that never answered, and a question nobody answered", {"votes": v, "missing": {"d": {"q1": "error", "q5": "error"}, "a": {"q5": "error"}}}),
        ("fewer than two questions that every judge answered", {"votes": {"a": {"1": "x", "2": "y"}, "b": {"1": "x", "3": "y"}}}),
        ("no question in common", {"votes": {"a": {"1": "x", "2": "y"}, "b": {"3": "x", "4": "y"}}, "gold": {"1": "x", "3": "y"}}),
        ("three labels, a tie filled with the first label in sorted order", {"votes": three, "gold": {"1": "red", "2": "blue", "3": "red", "4": "green"}}),
        ("one label only, so (other) is the second", {"votes": {"a": {"1": "x", "2": "x"}, "b": {"1": "x"}, "c": {"2": "x"}}}),
        ("a judge that abstained everywhere", {"votes": {"a": {"1": "x", "2": "y"}, "b": {"1": "x", "2": "x"}, "c": {"1": "abstain", "2": "unknown"}}, "gold": {"1": "x", "2": "y"}}),
        ("cards: two names for one model, one card without a revision, one judge without a card",
         {"votes": {n: {"1": "x", "2": "y"} for n in "abcd"},
          "judges": {"a": {"provider": "p", "model": "m-1", "revision": "2026-10-01", "temperature": 0, "prompt_sha256": "00ff"},
                     "b": {"provider": "p", "model": "m-1", "revision": "2026-10-01", "temperature": 0.7, "strict": True}, "c": {"model": "m-1", "note": None}}}),
        ("rules beside the judges", {"votes": {"a": {"1": "pass", "2": "fail"}, "b": {"1": "pass", "2": "pass"}},
                                     "rules": {"Exact Match": {"1": "pass", "2": "fail", "3": "pass"}, "JSON": {"1": None}, "Empty": {}}}),
        ("names in code point order, and names that are properties of every object",
         {"votes": {"\U0001F600": {"__proto__": "x", "constructor": "y"}, "\uff5e": {"__proto__": "x", "constructor": "x"}, "toString": {"__proto__": "y"}},
          "missing": {"toString": {"constructor": "error"}}, "rules": {"__proto__": {"__proto__": "pass"}}}),
        ("error: measure refuses the votes first", {"votes": {"a": {"1": "x"}}, "missing": 3}),
        ("error: missing is not an object", {"votes": v, "missing": ["a"]}),
        ("error: a reason that is empty", {"votes": v, "missing": {"b": {"q4": ""}}}),
        ("error: a missing answer that is there", {"votes": v, "missing": {"a": {"q1": "error"}}}),
        ("error: an abstention is an answer that is there", {"votes": v, "missing": {"c": {"q3": "error"}}}),
        ("error: a card for a judge without votes", {"votes": v, "judges": {"e": {}, "a": {}}}),
        ("error: a card field that is a list", {"votes": v, "judges": {"a": {"model": ["m"]}}}),
        ("error: a rule with another verdict", {"votes": v, "rules": {"r": {"q1": "true"}}}),
    ]
    if issue:
        mv = issue["payload"]["majority_votes"] if "payload" in issue else issue.get("majority_votes")
        if mv:
            out.append(("a real panel: the majority votes of Issue 1", {"votes": mv, "seed": "issue-1"}))
    return out


DEEPEVAL = {"testCases": [
    {"name": "order-%d" % i, "metricsData": [
        {"name": "Correctness [GEval]", "evaluationModel": "gpt-x", "threshold": 0.5, "strictMode": False, "success": i % 3 != 0},
        {"name": "Correctness [GEval]", "evaluationModel": "claude-x", "threshold": 0.5, "strictMode": False, "success": i % 2 == 0,
         **({"error": "RateLimitError: 429"} if i in (1, 4) else {})},
        {"name": "Correctness [GEval]", "evaluationModel": "gemini-x", "threshold": 0.5 if i < 3 else 0.7, "success": False, "error": "Timeout"},
        {"name": "Exact Match", "success": i != 2}, {"name": "Json Correctness", "success": False, **({"error": "bad schema"} if i == 5 else {})},
        {"name": "Exact Match", "success": True}]} for i in range(6)]}


# What the tools and the providers' clients write when a judge gives no verdict, and what DETAILS.md section 8.1 makes of it. The first ones are
# in the words of deepeval 4.3.7, openai 3.76.1, litellm 1.115.1, promptfoo 0.128.0, pydantic and some providers, with made-up fillings; then come
# names that an error.type may hold; then near misses.
ERRORS = [
    "RateLimitError: Error code: 429 - {'error': {'message': 'Rate limit reached for gpt-x on tokens per min (TPM): Limit 30000. Please try again in 1.2s.', 'type': 'tokens', 'code': 'rate_limit_exceeded'}}",
    "RateLimitError: Error code: 429 - {'error': {'message': 'You exceeded your current quota', 'code': 'insufficient_quota'}}",
    "litellm.RateLimitError: AnthropicException - Overloaded", "InternalServerError: Error code: 529 - {'type': 'error', 'error': {'type': 'overloaded_error', 'message': 'Overloaded'}}",
    "API error: 429 Too Many Requests\n{\"error\":\"slow down\"}", "ThrottlingException: An error occurred (ThrottlingException) when calling the Converse operation",
    "ResourceExhausted: 429 RESOURCE_EXHAUSTED. Resource has been exhausted (e.g. check quota).",
    "APITimeoutError: Request timed out.", "Timed out after 180.00s while evaluating metric. Increase DEEPEVAL_PER_TASK_TIMEOUT_SECONDS_OVERRIDE or set DEEPEVAL_LOG_STACK_TRACES=1 for full traceback.",
    "Skipped due to case timeout.", "Request timed out after 300000 ms", "litellm.Timeout: APITimeoutError - Request timed out.", "DeadlineExceeded: 504 Deadline Exceeded",
    "LengthFinishReasonError: Could not parse response content as the length limit was reached - CompletionUsage(completion_tokens=16)", "ValueError: the reply was truncated",
    "ContentFilterFinishReasonError: Could not parse response content as the request was rejected by the content filter",
    "litellm.ContentPolicyViolationError: AzureException - The response was filtered due to the prompt triggering Azure OpenAI's content management policy.",
    "Refusal: I'm sorry, I can't help with that.", "ValueError: no candidates, finish_reason: SAFETY",
    "ValueError: Evaluation LLM outputted an invalid JSON. Please use a better evaluation model.", "Evaluation LLM outputted an invalid JSON. Please use a better evaluation model.",
    "ValidationError: 1 validation error for Verdict\n  Invalid JSON: EOF while parsing a value at line 1 column 0 [type=json_invalid, input_value='', input_type=str]",
    "Could not extract JSON from llm-rubric response", "SyntaxError: Unexpected token 'S', \"Sure! Here\"... is not valid JSON", "SyntaxError: Unexpected end of JSON input",
    "JSONDecodeError: Expecting value: line 1 column 1 (char 0)", "No output",
    "ValidationError: 1 validation error for Verdict\nverdict\n  Field required [type=missing, input_value={'score': 1}, input_type=dict]",
    "APIResponseValidationError: Data returned by API invalid for expected schema.",
    "429", "rate_limit_exceeded", "openai.RateLimitError", "timeout", "TIMEOUT", "java.net.SocketTimeoutException", "content_filter", "max_tokens", "length", "json_decode_error", "ETIMEDOUT",
    "error", "", "_OTHER", "AttributeError: 'NoneType' object has no attribute 'find'", "APIConnectionError: Connection error.", "Error: connect ECONNREFUSED 127.0.0.1:11434", "ConnectError: connection refused",
    "BadRequestError: Error code: 400 - Unsupported parameter: 'max_tokens' is not supported with this model. Use 'max_completion_tokens' instead.",
    "AuthenticationError: Error code: 401 - Incorrect API key provided", "MemoryError: runtime out of memory after 1429 tokens", "separate limits", "KeyError: 'x'\nTraceback (most recent call last):\n  run_sync_with_timeout(_run_case)",
    "\u30bf\u30a4\u30e0\u30a2\u30a6\u30c8 timeout\u3002", "\U0001F600RateLimit\U0001F600", None, 429,
]


def build():
    cases = [{"name": n, "input": i, "expected": yd.details(i), "note": yd.missing_note(i)} for n, i in panels() + small()]
    doc = json.load(open(os.path.join(HERE, "convert-v1.json"), encoding="utf-8"))
    readers = [{"name": "a DeepEval run with a judge that fails twice, one that always fails, and rules", "format": "deepeval", "options": {}, "input": DEEPEVAL}]
    readers += [{"name": "convert-v1 case %d" % k, "format": c["format"], "options": c.get("options") or {}, "convert_case": k}
                for k, c in enumerate(doc["cases"]) if c["format"] != "inspect"]
    for r in readers:
        x = r["input"] if "input" in r else doc["cases"][r["convert_case"]]["input"]
        try:
            r["expected"] = (cv.details_from_deepeval(x) if r["format"] == "deepeval" else cv.details_from_otel(x, **r["options"]) if r["format"] == "otel"
                             else cv.details_from_promptfoo(x, r["options"].get("question_var")))
        except ValueError as e:
            r["error"] = str(e)
    return {"name": "yoriai-details-v1 vectors", "method": yd.DETAILS_V1, "generated_by": "vectors/make_details.py",
            "compare": "details(input) equals expected and the note equals note, as JSON values; for a reader, what stands beside the votes of the file "
                       "equals expected, or the error text equals error; for an error, its reason equals reason. convert_case is the index of a case of vectors/convert-v1.json",
            "count": len(cases), "readers_count": len(readers), "errors_count": len(ERRORS), "cases": cases, "readers": readers,
            "errors": [{"error": x, "reason": cv.error_reason(x)} for x in ERRORS]}


if __name__ == "__main__":
    path, text = os.path.join(HERE, "details-v1.json"), json.dumps(build(), ensure_ascii=False, separators=(",", ":")) + "\n"
    if "--check" in sys.argv:
        ok = open(path, encoding="utf-8").read() == text
        print("DETAILS_VECTORS_SAME" if ok else "DETAILS_VECTORS_DIFFER")
        sys.exit(0 if ok else 1)
    open(path, "w", encoding="utf-8").write(text)
    d = json.loads(text)
    print("%d cases, %d readers and %d errors, %d bytes" % (d["count"], d["readers_count"], d["errors_count"], len(text.encode())))
