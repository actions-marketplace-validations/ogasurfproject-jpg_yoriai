"""yoriai-convert-v1: the votes of a judge panel, read from the files that evaluation tools write (CONVERT.md).

    from_promptfoo(doc, question_var=None)   the results file of `promptfoo eval -o results.json`
    from_inspect(doc, scorers=None)           an Inspect AI eval log as JSON (--log-format json, or `inspect log dump`)
    from_deepeval(doc)                        a DeepEval test run as JSON (test_run_<time>.json in results_folder)
    from_otel(doc, question_attr, judge_attr, pass_at, scorers)
                                              the gen_ai.evaluation.result events of OpenTelemetry data (OTLP as JSON)

All return {"votes": {voter: {question: label}}}, the input of yoriai-measure-v2, and raise ValueError with the
texts of CONVERT.md. js/convert.js gives the same votes and the same errors on vectors/convert-v1.json. No dependencies.

    python3 python/yoriai_convert.py promptfoo results.json [--question-var NAME]   prints the votes as JSON
    python3 python/yoriai_convert.py inspect log.json [--scorers a,b]
    python3 python/yoriai_convert.py deepeval test_run.json
    python3 python/yoriai_convert.py otel telemetry.jsonl [--question-attr NAME] [--judge-attr NAME] [--pass-at 0.5] [--scorers a,b]
"""
import json
import re
import sys

CONVERT_V1 = "yoriai-convert-v1"
# promptfoo's model-graded assertions: each one is a judge. A "not-" prefix negates an assertion; its verdict is still a vote.
MODEL_GRADED = ("llm-rubric", "model-graded-closedqa", "model-graded-factuality", "factuality", "g-eval", "search-rubric",
                "agent-rubric", "answer-relevance", "context-faithfulness", "context-recall", "context-relevance",
                "conversation-relevance")
SAFE = 2 ** 53


def _obj(x):
    return isinstance(x, dict)


def label(v):
    """A score as a label: a string as it is; true and false; an integral number up to 2^53 as an integer; another number
    with three decimals, as yoriai-measure-v2 writes numbers. Anything else (null, NaN, a list, an object) is no vote."""
    if isinstance(v, bool):
        return "true" if v else "false"
    if isinstance(v, str):
        return v
    if isinstance(v, int):
        return str(v) if abs(v) <= SAFE else None
    if isinstance(v, float):
        if v != v or v in (float("inf"), float("-inf")) or abs(v) > SAFE:
            return None
        return str(int(v)) if v == int(v) else "%.3f" % v
    return None


def _whole(x):
    """A whole number (0, 1, 2.0, ...) up to 2^53 as an int; None for anything else, true and false included."""
    if isinstance(x, bool) or not isinstance(x, (int, float)):
        return None
    if isinstance(x, float) and (x != x or x in (float("inf"), float("-inf")) or not x.is_integer()):
        return None
    return int(x) if abs(x) <= SAFE else None


def _same(a, b):
    """JSON values compared as values, as js/convert.js compares them: key order does not matter, 1 and 1.0 are the same
    number, and true and false are not the numbers 1 and 0 (Python's == would say they are)."""
    if isinstance(a, bool) or isinstance(b, bool):
        return isinstance(a, bool) and isinstance(b, bool) and a == b
    if isinstance(a, (int, float)) and isinstance(b, (int, float)):
        return a == b
    if isinstance(a, dict) and isinstance(b, dict):
        return a.keys() == b.keys() and all(_same(a[k], b[k]) for k in a)
    if isinstance(a, list) and isinstance(b, list):
        return len(a) == len(b) and all(_same(x, y) for x, y in zip(a, b))
    return type(a) is type(b) and a == b


def _text(x):
    """A name: a string that is not empty, as it is."""
    return isinstance(x, str) and x != ""


def _number_names(sources, base):
    """Names for the voters: base[s] for each source, numbered "name #1", "name #2", ... in the order the sources were
    first met wherever two sources would get the same name."""
    count = {}
    for s in sources:
        count[base[s]] = count.get(base[s], 0) + 1
    seen, names = {}, {}
    for s in sources:
        b = base[s]
        if count[b] > 1:
            seen[b] = seen.get(b, 0) + 1
            names[s] = "%s #%d" % (b, seen[b])
        else:
            names[s] = b
    return names


# ---------------------------------------------------------------------------------------------------------------------
# promptfoo
# ---------------------------------------------------------------------------------------------------------------------
def _pf_results(doc):
    if _obj(doc) and _obj(doc.get("results")) and isinstance(doc["results"].get("results"), list):
        return doc["results"]["results"]
    if _obj(doc) and isinstance(doc.get("results"), list):
        return doc["results"]
    if isinstance(doc, list):
        return doc
    raise ValueError("not a promptfoo results file: no list of results (write one with promptfoo eval -o results.json)")


def _pf_type(a):
    t = a.get("type") if _obj(a) else None
    t = t if isinstance(t, str) else ""
    return t[4:] if t.startswith("not-") else t


def _pf_is_judge(c):
    return _obj(c) and _obj(c.get("assertion")) and _pf_type(c["assertion"]) in MODEL_GRADED


def _pf_judges(result):
    """The judge verdicts of one result, in the order of its component results: the model-graded ones, and, at the place of
    an assert-set, those inside it that the top level does not already repeat (promptfoo lists a set's members both inside
    it and at the top level)."""
    g = result.get("gradingResult")
    comps = g.get("componentResults") if _obj(g) and isinstance(g.get("componentResults"), list) else []
    top = [c for c in comps if _pf_is_judge(c)]
    found = []

    def walk(cs, depth):
        for c in cs:
            if not _obj(c):
                continue
            if _pf_is_judge(c):
                if depth == 0 or not any(_same(c, t) for t in top):
                    found.append(c)
            elif isinstance(c.get("componentResults"), list):
                walk(c["componentResults"], depth + 1)
    walk(comps, 0)
    return found


def _pf_name(a):
    if _text(a.get("metric")):
        return a["metric"]
    p = a.get("provider")
    if _text(p):
        return p
    if _obj(p):
        for k in ("label", "id"):
            if _text(p.get(k)):
                return p[k]
    return _pf_type(a)


def from_promptfoo(doc, question_var=None):
    """The votes of the model-graded assertions (llm-rubric and the like) of a promptfoo results file. A voter is one such
    assertion, named by its metric, else its grading provider's label or id, else its type; a question is one test (and
    prompt), "t<testIdx>" or the test variable question_var; the label is "pass" or "fail". A grader error (metadata.graderError
    true, as promptfoo marks it) is no vote."""
    rows = [(q, _pf_judges(r)) for q, r in _pf_questions(doc, question_var)]
    base, sources, cells = {}, [], []
    for q, judges in rows:
        occur = {}
        for c in judges:
            b = _pf_name(c["assertion"])
            occur[b] = occur.get(b, 0) + 1
            s = (b, occur[b])
            if s not in base:
                base[s] = b
                sources.append(s)
            meta = c.get("metadata")
            if (_obj(meta) and meta.get("graderError") is True) or not isinstance(c.get("pass"), bool):
                continue
            cells.append((s, q, "pass" if c["pass"] else "fail"))
    return _votes(sources, base, cells, "the results hold no model-graded assertion (llm-rubric and the like) with a verdict")


def _pf_questions(doc, question_var=None):
    """The results of the file, each with the name of its question (CONVERT.md 3.2)."""
    results = _pf_results(doc)
    multi = any(_obj(r) and r.get("promptIdx") is not None and _whole(r.get("promptIdx")) != 0 for r in results)
    rows, seen = [], {}
    for k, r in enumerate(results):
        if not _obj(r):
            raise ValueError("result %d is not an object" % k)
        t = _whole(r.get("testIdx"))
        if t is None:
            raise ValueError("result %d has no testIdx" % k)
        if question_var is not None:
            v = r.get("vars")
            v = v.get(question_var) if _obj(v) else None
            q = label(v)
            if q is None or q == "":
                raise ValueError("result %d has no test variable %s" % (k, question_var))
        else:
            q = "t%d" % t
        if multi:
            p = _whole(r.get("promptIdx")) if r.get("promptIdx") is not None else 0
            if p is None:
                raise ValueError("result %d has a promptIdx that is not a whole number" % k)
            q += ".p%d" % p
        seen[q] = seen.get(q, 0) + 1
        if seen[q] > 1:
            q = "%s#%d" % (q, seen[q])
        rows.append((q, r))
    return rows


# ---------------------------------------------------------------------------------------------------------------------
# Inspect AI
# ---------------------------------------------------------------------------------------------------------------------
def _ins_models(spec):
    opts = spec.get("options") if _obj(spec) else None
    m = opts.get("model") if _obj(opts) else None
    items = m if isinstance(m, list) else [m] if m is not None else []
    out = []
    for x in items:
        if _text(x):
            out.append(x)
        elif _obj(x) and _text(x.get("model")):
            out.append(x["model"])
        else:
            return []
    return out


def _ins_specs(doc):
    """The scorers of the log, by the key their scores carry: score_name, else the name made unique as Inspect does it
    (name, name1, name2, ... in the order of the scorers)."""
    ev = doc.get("eval")
    specs = ev.get("scorers") if _obj(ev) and isinstance(ev.get("scorers"), list) else []
    by_key, used = {}, []
    for s in specs:
        if not _obj(s):
            continue
        k = s.get("score_name") if isinstance(s.get("score_name"), str) and s.get("score_name") else None
        if k is None:
            base = s.get("name")
            if not isinstance(base, str) or not base:
                continue
            k, n = base, 1
            while k in used:
                k = "%s%d" % (base, n)
                n += 1
        used.append(k)
        by_key[k] = s
    return by_key


def from_inspect(doc, scorers=None):
    """The votes of an Inspect AI eval log (JSON). A voter is a scorer, or each grader of a scorer that reduced a panel
    (model_graded_qa or model_graded_fact with a list of models: the votes in its metadata "panel"); it is named by its
    model when the log names one model for it, else by the scorer's key ("key[i]" for the i-th grader). A question is a
    sample ("<id>", or "<id>#<epoch>" when the log has epochs after the first). scorers: the keys to read; all by default."""
    samples = doc.get("samples") if _obj(doc) else None
    if not isinstance(samples, list) or not samples:
        raise ValueError("not an Inspect AI eval log with samples (write it with --log-format json, or run inspect log dump LOG.eval)")
    if scorers is not None:
        keys = set()
        for s in samples:
            if _obj(s) and _obj(s.get("scores")):
                keys.update(s["scores"].keys())
        missing = [k for k in scorers if k not in keys]
        if missing:
            raise ValueError("no scores named %s in the log (it has %s)" % (", ".join(missing), ", ".join(sorted(keys)) or "none"))
    specs = _ins_specs(doc)
    multi = any(_obj(s) and s.get("epoch") is not None and _whole(s.get("epoch")) != 1 for s in samples)
    base, sources, cells, seen = {}, [], [], set()
    for n, s in enumerate(samples):
        if not _obj(s):
            raise ValueError("sample %d is not an object" % n)
        sid = s.get("id")
        q = sid if isinstance(sid, str) else str(_whole(sid)) if _whole(sid) is not None else None
        if q is None or q == "":
            raise ValueError("sample %d has no id" % n)
        if multi:
            e = _whole(s.get("epoch")) if s.get("epoch") is not None else 1
            if e is None:
                raise ValueError("sample %s has an epoch that is not a whole number" % q)
            q += "#%d" % e
        if q in seen:
            raise ValueError("sample %s appears twice" % q)
        seen.add(q)
        scores = s.get("scores") if _obj(s.get("scores")) else {}
        for k in sorted(scores):  # by code point, so that the order of the file does not matter
            sc = scores[k]
            if (scorers is not None and k not in scorers) or not _obj(sc):
                continue
            models = _ins_models(specs.get(k))
            meta = sc.get("metadata")
            panel = meta.get("panel") if _obj(meta) else None
            if _obj(panel) and isinstance(panel.get("votes"), list):
                size = len(panel["votes"])
                for i, v in enumerate(panel["votes"]):
                    src = (k, i)
                    if src not in base:
                        base[src] = models[i] if len(models) == size else "%s[%d]" % (k, i + 1)
                        sources.append(src)
                    lb = label(v)
                    if lb is not None:
                        cells.append((src, q, lb))
            else:
                src = (k, -1)
                if src not in base:
                    base[src] = models[0] if len(models) == 1 else k
                    sources.append(src)
                lb = label(sc.get("value"))
                if lb is not None:
                    cells.append((src, q, lb))
    return _votes(sources, base, cells, "the log holds no scores with a value")


# ---------------------------------------------------------------------------------------------------------------------
# DeepEval
# ---------------------------------------------------------------------------------------------------------------------
def _de_cases(doc):
    """The test cases of a DeepEval test run: those of testCases, then those of conversationalTestCases."""
    lists = [doc.get(k) for k in ("testCases", "conversationalTestCases")] if _obj(doc) else []
    if not any(isinstance(x, list) for x in lists):
        raise ValueError("not a DeepEval test run (save one with DisplayConfig(results_folder=...) or DEEPEVAL_RESULTS_FOLDER)")
    return [c for x in lists if isinstance(x, list) for c in x]


def _de_entries(case, key):
    """The judges among the entries of metricsData or classifications: objects whose name and evaluationModel are names."""
    xs = case.get(key)
    return [e for e in xs if _obj(e) and _text(e.get("name")) and _text(e.get("evaluationModel"))] if isinstance(xs, list) else []


def _de_groups(case):
    """The classifiers of a test case: the entries of classifications with the same name and evaluation model, together."""
    groups, order, last = {}, [], None
    xs = case.get("classifications")
    for e in xs if isinstance(xs, list) else []:
        if not (_obj(e) and _text(e.get("name"))):
            last = None
        elif _text(e.get("evaluationModel")):
            b = "%s (%s)" % (e["name"], e["evaluationModel"])
            if b not in groups:
                groups[b] = []
                order.append(b)
            groups[b].append(e)
            last = b
        elif last is not None and groups[last][0]["name"] == e["name"]:
            # A further label of the classifier just named: DeepEval writes the evaluation model on the first only.
            groups[last].append(e)
        else:
            last = None
    return [groups[b] for b in order]


def from_deepeval(doc):
    """The votes of a DeepEval test run (the test_run_<time>.json DeepEval writes to results_folder or DEEPEVAL_RESULTS_FOLDER,
    or .deepeval/.latest_run_full.json). A voter is a metric or a classifier that names its evaluation model, named
    "<name> (<evaluationModel>)"; a question is a test case, named by its name. A metric votes "pass" or "fail" from its
    success, and has no vote when it recorded an error (DeepEval writes success false there); a classifier votes its label,
    and has no vote when it gave no label, gave more than one, or recorded an error."""
    base, sources, cells, seen = {}, [], [], {}
    for k, case in enumerate(_de_cases(doc)):
        if not _obj(case):
            raise ValueError("test case %d is not an object" % k)
        if not _text(case.get("name")):
            raise ValueError("test case %d has no name" % k)
        q = case["name"]
        seen[q] = seen.get(q, 0) + 1
        if seen[q] > 1:
            q = "%s#%d" % (q, seen[q])
        occur = {}

        def source(e):
            b = "%s (%s)" % (e["name"], e["evaluationModel"])
            occur[b] = occur.get(b, 0) + 1
            s = (b, occur[b])
            if s not in base:
                base[s] = b
                sources.append(s)
            return s
        for e in _de_entries(case, "metricsData"):
            s = source(e)
            if isinstance(e.get("success"), bool) and not _text(e.get("error")):
                cells.append((s, q, "pass" if e["success"] else "fail"))
        for g in _de_groups(case):
            s = source(g[0])
            labelled = [e for e in g if _text(e.get("label"))]
            if len(labelled) == 1 and not any(_text(e.get("error")) for e in g):
                cells.append((s, q, labelled[0]["label"]))
    return _votes(sources, base, cells, "the test run holds no metric or classifier with an evaluation model and a verdict")


def _votes(sources, base, cells, empty):
    names = _number_names(sources, base)
    votes = {}
    for s in sources:
        votes.setdefault(names[s], {})
    for s, q, lb in cells:
        votes[names[s]][q] = lb
    votes = {v: row for v, row in votes.items() if row}
    if not votes:
        raise ValueError("no judges: " + empty)
    return {"votes": votes}


# ---------------------------------------------------------------------------------------------------------------------
# What stands beside the votes (DETAILS.md): the judges that ran and gave no vote, and why; a card per judge; the rules
# ---------------------------------------------------------------------------------------------------------------------
def _card(cards, name, fields):
    """Keeps the fields that say the same in every entry of a judge; one that changes from entry to entry is left out."""
    c = cards.setdefault(name, {})
    for f, x in fields.items():
        t = label(x)
        if f not in c:
            c[f] = t
        elif c[f] != t:
            c[f] = None


def _rule(rules, seen, name, q, x):
    seen[name] = seen.get(name, 0) + 1
    key = name if seen[name] == 1 else "%s #%d" % (name, seen[name])
    rules.setdefault(key, {}).setdefault(q, x)


def _beside(sources, base, votes, gone, cards, rules):
    names = _number_names(sources, base)
    missing = {}
    for s, q, why in gone:
        missing.setdefault(names[s], {})[q] = why
    return {"votes": votes["votes"], "missing": missing, "rules": rules,
            "judges": {names[s]: {f: t for f, t in cards[s].items() if t is not None} for s in sources}}


# DETAILS.md section 8.1: what an error's own words say about why the verdict is missing. The first phrase found decides, in this order.
_WHY = (
    ("rate limit", ("rate limit", "rate limits", "rate limited", "ratelimit", "ratelimited", "too many requests", "quota", "throttle", "throttled", "throttling", "overloaded", "resource exhausted", "code 429", "status 429", "error 429", "http 429")),
    ("timeout", ("timeout", "timeouts", "timed out", "etimedout", "deadline exceeded")),
    ("cut off", ("length limit", "length finish", "finish reason length", "stop reason max tokens", "truncated")),
    ("refusal", ("refusal", "refused to answer", "refused to respond", "refused to evaluate", "content filter", "content filtered", "content policy", "content management policy", "safety filter", "safety filters", "safety setting", "safety settings", "blocked by safety", "finish reason safety", "prohibited content")),
    ("broken or empty JSON", ("invalid json", "json invalid", "valid json", "malformed json", "json decode", "extract json", "parse json", "json parse", "expecting value", "unexpected token", "unexpected end of json", "unterminated string", "empty response", "empty output", "no output")),
    ("schema", ("validation error", "validation errors", "field required", "expected schema", "schema validation", "schema mismatch")),
)
_WHY_ALONE = {"429": "rate limit", "length": "cut off", "max tokens": "cut off"}


def _error_words(text):
    """The words of an error, lowercase, one space between them: letters and digits of ASCII, broken where a capital starts a word."""
    text = text.split("Traceback (most recent call last)")[0]
    out, n = [], len(text)
    up, low = lambda c: "A" <= c <= "Z", lambda c: "a" <= c <= "z"
    for i, c in enumerate(text):
        if not (up(c) or low(c) or "0" <= c <= "9"):
            out.append(" ")
            continue
        p = text[i - 1] if i else " "
        if up(c) and (low(p) or "0" <= p <= "9" or (up(p) and i + 1 < n and low(text[i + 1]))):
            out.append(" ")
        out.append(chr(ord(c) + 32) if up(c) else c)
    return " ".join(x for x in "".join(out).split(" ") if x)


def error_reason(text):
    """"error: <kind>" when the words of the error name one of the kinds of DETAILS.md section 8.1, else "error"."""
    words = _error_words(text) if isinstance(text, str) else ""
    if words in _WHY_ALONE:
        return "error: " + _WHY_ALONE[words]
    for kind, phrases in _WHY:
        if any(" %s " % p in " %s " % words for p in phrases):
            return "error: " + kind
    return "error"


def details_from_deepeval(doc):
    """from_deepeval's votes, and beside them: missing (a judge that ran on a test case and gave no vote, with the reason),
    judges (a card each: metric, model, threshold, strict_mode, as the file has them) and rules (the metrics that name no
    evaluation model: exact match, JSON checks and the like, pass or fail per test case)."""
    votes = from_deepeval(doc)
    base, sources, gone, cards, rules, seen = {}, [], [], {}, {}, {}
    for case in _de_cases(doc):
        q = case["name"]
        seen[q] = seen.get(q, 0) + 1
        if seen[q] > 1:
            q = "%s#%d" % (q, seen[q])
        occur, ran = {}, {}

        def source(e, fields):
            b = "%s (%s)" % (e["name"], e["evaluationModel"])
            occur[b] = occur.get(b, 0) + 1
            s = (b, occur[b])
            if s not in base:
                base[s] = b
                sources.append(s)
            _card(cards, s, {"metric": e["name"], "model": e["evaluationModel"], **{f: e.get(k) for f, k in fields}})
            return s
        xs = case.get("metricsData")
        for e in _de_entries(case, "metricsData"):
            s = source(e, (("threshold", "threshold"), ("strict_mode", "strictMode")))
            if _text(e.get("error")):
                gone.append((s, q, error_reason(e["error"])))
            elif not isinstance(e.get("success"), bool):
                gone.append((s, q, "no verdict"))
        for e in xs if isinstance(xs, list) else []:
            if _obj(e) and _text(e.get("name")) and not _text(e.get("evaluationModel")):
                ok = isinstance(e.get("success"), bool) and not _text(e.get("error"))
                _rule(rules, ran, e["name"], q, ("pass" if e["success"] else "fail") if ok else None)
        for g in _de_groups(case):
            s = source(g[0], ())
            n = sum(1 for e in g if _text(e.get("label")))
            if any(_text(e.get("error")) for e in g):
                gone.append((s, q, error_reason(next(e["error"] for e in g if _text(e.get("error"))))))
            elif n != 1:
                gone.append((s, q, "more than one label" if n else "no label"))
    return _beside(sources, base, votes, gone, cards, rules)


def details_from_promptfoo(doc, question_var=None):
    """from_promptfoo's votes, and beside them: missing (a grader that ran and gave no verdict, with the reason), judges (a card
    each: type, metric and model, the model being the grading provider's id) and rules (the assertions no model grades:
    contains, is-json and the like, pass or fail per test)."""
    votes = from_promptfoo(doc, question_var)
    base, sources, gone, cards, rules = {}, [], [], {}, {}
    for q, r in _pf_questions(doc, question_var):
        occur, ran = {}, {}
        for c in _pf_judges(r):
            a = c["assertion"]
            b = _pf_name(a)
            occur[b] = occur.get(b, 0) + 1
            s = (b, occur[b])
            if s not in base:
                base[s] = b
                sources.append(s)
            p = a.get("provider")
            p = p.get("id") if _obj(p) else p
            script = _text(p) and ("://" in p or p.startswith(("exec:", "python:")))       # a program or an address, not a model's name
            _card(cards, s, {"type": _pf_type(a), "metric": a.get("metric"), "provider" if script else "model": p if _text(p) else None})
            meta = c.get("metadata")
            if _obj(meta) and meta.get("graderError") is True:
                gone.append((s, q, error_reason(c.get("reason"))))
            elif not isinstance(c.get("pass"), bool):
                gone.append((s, q, "no verdict"))
        for c in _pf_rules(r):
            a = c["assertion"]
            _rule(rules, ran, a["metric"] if _text(a.get("metric")) else a["type"], q,
                  ("pass" if c["pass"] else "fail") if isinstance(c.get("pass"), bool) else None)
    return _beside(sources, base, votes, gone, cards, rules)


def _pf_rules(result):
    """The assertions of one result that no model graded, in the order and with the care for repeats of _pf_judges."""
    g = result.get("gradingResult")
    comps = g.get("componentResults") if _obj(g) and isinstance(g.get("componentResults"), list) else []
    rule = lambda c: (_obj(c) and _obj(c.get("assertion")) and _text(c["assertion"].get("type")) and not _pf_is_judge(c)  # noqa: E731
                      and not isinstance(c.get("componentResults"), list))
    top = [c for c in comps if rule(c)]
    found = []

    def walk(cs, depth):
        for c in cs:
            if rule(c):
                if depth == 0 or not any(_same(c, t) for t in top):
                    found.append(c)
            elif _obj(c) and not _pf_is_judge(c) and isinstance(c.get("componentResults"), list):
                walk(c["componentResults"], depth + 1)
    walk(comps, 0)
    return found


# ---------------------------------------------------------------------------------------------------------------------
# OpenTelemetry
# ---------------------------------------------------------------------------------------------------------------------
OTEL_EVENT = "gen_ai.evaluation.result"


def otel_lines(text):
    """The text of an OpenTelemetry file as from_otel reads it: one JSON value, or, when it is not one, the list of its
    lines (the file exporter of the OpenTelemetry Collector writes one JSON object per line)."""
    try:
        return _strict(text)
    except ValueError:
        return [_strict(line) for line in text.split("\n") if line.strip(" \t\r")]


def _strict(text):
    def refuse(c):
        raise ValueError("%s is not JSON" % c)                       # NaN and Infinity
    return json.loads(text, parse_constant=refuse)


def _ot_value(x):
    """An OTLP attribute value (an object with one of stringValue, boolValue, intValue, doubleValue) as a JSON scalar."""
    if not _obj(x):
        return None
    if isinstance(x.get("stringValue"), str):
        return x["stringValue"]
    if isinstance(x.get("boolValue"), bool):
        return x["boolValue"]
    i = x.get("intValue")
    if isinstance(i, str) and re.fullmatch(r"-?[0-9]{1,15}", i, re.ASCII):
        return _whole(int(i))
    if _whole(i) is not None:
        return _whole(i)
    d = x.get("doubleValue")
    return d if isinstance(d, (int, float)) and not isinstance(d, bool) else None


def _ot_attrs(x):
    """The attributes of a record as a dict; a key that comes twice has its last value."""
    xs = x.get("attributes")
    return {a["key"]: _ot_value(a.get("value")) for a in xs if _obj(a) and _text(a.get("key"))} if isinstance(xs, list) else {}


def _ot_list(x, *path):
    """The objects at the end of a path of lists: _ot_list(doc, "resourceLogs", "scopeLogs", "logRecords")."""
    here = [x]
    for k in path:
        here = [y for o in here if isinstance(o.get(k), list) for y in o[k] if _obj(y)]
    return here


def _ot_span(trace, span):
    """The span a record belongs to, "<traceId>/<spanId>" in lower case, or None when it names none."""
    ok = all(isinstance(x, str) and re.fullmatch(r"[0-9a-fA-F]{%d}" % n, x) and x.strip("0") for x, n in ((trace, 32), (span, 16)))
    return ("%s/%s" % (trace, span)).lower() if ok else None


def _ot_results(doc):
    """The evaluation results of the file, in its order, and the attributes of the spans in it by their name."""
    docs = doc if isinstance(doc, list) else [doc]
    if not any(_obj(d) and (isinstance(d.get("resourceLogs"), list) or isinstance(d.get("resourceSpans"), list)) for d in docs):
        raise ValueError("not OpenTelemetry data: no resourceLogs and no resourceSpans (write it with the file exporter of the OpenTelemetry Collector)")
    results, spans, logged = [], {}, set()
    for d in docs:
        if not _obj(d):
            continue
        for r in _ot_list(d, "resourceLogs", "scopeLogs", "logRecords"):
            at = _ot_attrs(r)
            if r.get("eventName") == OTEL_EVENT or (not _text(r.get("eventName")) and at.get("event.name") == OTEL_EVENT):
                when = [r.get(k) for k in ("timeUnixNano", "observedTimeUnixNano") if _text(r.get(k)) and r.get(k) != "0"]
                results.append((at, _ot_span(r.get("traceId"), r.get("spanId")), when[0] if when else None, False))
                logged.add(_ot_key(*results[-1][:2]))
        for s in _ot_list(d, "resourceSpans", "scopeSpans", "spans"):
            sp = _ot_span(s.get("traceId"), s.get("spanId"))
            if sp is not None:
                spans[sp] = _ot_attrs(s)
            for e in _ot_list(s, "events"):
                if e.get("name") == OTEL_EVENT:
                    when = e.get("timeUnixNano")
                    results.append((_ot_attrs(e), sp, when if _text(when) and when != "0" else None, True))
    # openlit writes a result on the span and as a log record: a span event that a log record of that span repeats is left out.
    return [r[:3] for r in results if not (r[3] and _ot_key(r[0], r[1]) in logged)], spans


def _ot_key(at, sp):
    """A result as it is compared with another: its span and its attributes, each value by its type and its label."""
    return sp, tuple(sorted((k, "b" if isinstance(v, bool) else "s" if isinstance(v, str) else "n", label(v) or "") for k, v in at.items()))


def _ot_json(x):
    """A JSON object kept in a string attribute, or an empty one."""
    if not isinstance(x, str):
        return {}
    try:
        v = _strict(x)
    except (ValueError, RecursionError):
        return {}
    return v if _obj(v) else {}


def _ot_judge(at):
    """Who gave a result, from the result itself: (evaluator, version, model), each a name or None (CONVERT.md 7.4)."""
    pick = lambda *xs: next((x for x in xs if _text(x)), None)  # noqa: E731
    bag = _ot_json(at.get("internal_properties"))                                       # azure-ai-evaluation
    spec = _ot_json(at.get("gen_ai.evaluation.evaluator.source")).get("arguments")      # pydantic-evals
    return (pick(at.get("gen_ai.evaluation.evaluator.id"), bag.get("gen_ai.evaluation.testing_criteria.name"),
                 bag.get("gen_ai.evaluator.id"), bag.get("gen_ai.evaluator.name")),
            pick(at.get("gen_ai.evaluation.evaluator.version"), bag.get("gen_ai.evaluator.version")),
            pick(spec.get("model")) if _obj(spec) else None)


def _ot_read(doc, question_attr=None, judge_attr=None, pass_at=None, scorers=None):
    if pass_at is not None and (isinstance(pass_at, bool) or not isinstance(pass_at, (int, float)) or pass_at != pass_at or pass_at in (float("inf"), float("-inf"))):
        raise ValueError("pass_at must be a number")
    results, spans = _ot_results(doc)
    if scorers is not None:
        have = {at["gen_ai.evaluation.name"] for at, _, _ in results if _text(at.get("gen_ai.evaluation.name"))}
        missing = [k for k in scorers if k not in have]
        if missing:
            raise ValueError("no evaluations named %s in the data (it has %s)" % (", ".join(missing), ", ".join(sorted(have)) or "none"))
    # The output a span produced: the response id on the span itself, else the one id that results on that span give.
    ids = {}
    for at, sp, _ in results:
        if sp is not None and _text(at.get("gen_ai.response.id")):
            ids.setdefault(sp, set()).add(at["gen_ai.response.id"])
    of_span = {sp: next(iter(x)) for sp, x in ids.items() if len(x) == 1}
    of_span.update({sp: at["gen_ai.response.id"] for sp, at in spans.items() if _text(at.get("gen_ai.response.id"))})
    base, sources, cells, gone, cards, rules, ran = {}, [], [], [], {}, {}, {}
    once, rows = set(), []
    for k, (at, sp, when) in enumerate(results):
        name = at.get("gen_ai.evaluation.name")
        if not _text(name):
            raise ValueError("result %d has no gen_ai.evaluation.name" % k)
        if scorers is not None and name not in scorers:
            continue
        if question_attr is not None:
            q = label(at.get(question_attr))
            if not q:
                q = label(spans[sp].get(question_attr)) if sp in spans else None
            if not q:
                raise ValueError("result %d has no attribute %s" % (k, question_attr))
        elif _text(at.get("gen_ai.response.id")):
            q = at["gen_ai.response.id"]
        elif sp is not None:
            q = of_span.get(sp, sp)
        else:
            raise ValueError("result %d names no output: it has no gen_ai.response.id and belongs to no span" % k)
        evaluator, version, model = _ot_judge(at)
        if judge_attr is not None:
            who = label(at.get(judge_attr))
            if not who:
                raise ValueError("result %d has no attribute %s" % (k, judge_attr))
        else:
            who = "@".join(x for x in (evaluator or model, version) if x) or None
        voter = "%s (%s)" % (name, who) if who else name
        lb, score = at.get("gen_ai.evaluation.score.label"), at.get("gen_ai.evaluation.score.value")
        score = None if isinstance(score, (str, bool)) or label(score) is None else score
        kind = at.get("gen_ai.evaluation.evaluator.type")
        why = error_reason(at["error.type"]) if _text(at.get("error.type")) else None
        if why is None and not _text(lb):
            if score is None:
                why = "no verdict"
            elif pass_at is not None:
                lb = "pass" if score >= pass_at else "fail"
            elif _whole(score) is not None:
                lb = label(score)
            elif kind == "deterministic":
                why = "no verdict"
            else:
                raise ValueError("result %d (%s) has a score and no label: say which score passes with pass_at" % (k, voter))
        s = (name, who)
        if when is not None:
            same = (q, s, when, why, None if why else lb)
            if same in once:
                continue                                             # one result, delivered twice
            once.add(same)
        if kind == "deterministic":
            _rule(rules, ran.setdefault(q, {}), voter, q, None if why else lb)
            continue
        rows.append((q, s, voter, None if why else lb, why))
        if s not in base:
            base[s] = voter
            sources.append(s)
        _card(cards, s, {"metric": name, "evaluator": evaluator, "version": version, "model": model, "type": kind})
    given = {}
    for q, s, _, lb, _ in rows:
        given.setdefault((q, s), []).append(lb)
    n = {}
    for q, s, voter, lb, why in rows:
        mine = given[(q, s)]
        voted = [x for x in mine if x is not None]
        if judge_attr is None and len(mine if s[1] is None else voted) > 1:
            raise ValueError("output %s has %d results of %s, and they do not tell whether one judge answered again or several judges did: give every judge "
                             "its own gen_ai.evaluation.evaluator.id or gen_ai.evaluation.evaluator.version, or name the attribute that tells the judges "
                             "apart with judge_attr" % (q, len(mine if s[1] is None else voted), voter))
        if lb is None:
            if not voted:                                            # a judge that failed and was asked again has its vote
                gone.append((s, q, why))
            continue
        n[(q, s)] = n.get((q, s), 0) + 1
        cells.append((s, q if n[(q, s)] == 1 else "%s#%d" % (q, n[(q, s)]), lb))
    votes = _votes(sources, base, cells, "the data hold no %s with a label or a score" % OTEL_EVENT)
    seen, shared = set(), len(votes["votes"]) < 2
    for row in votes["votes"].values():
        shared = shared or not seen.isdisjoint(row)
        seen.update(row)
    if not shared:
        raise ValueError("no output was judged by two judges: every result names another output (put the results on the span of the output they judge, "
                         "or set gen_ai.response.id, or name the attribute that holds the question with question_attr)")
    return sources, base, votes, gone, cards, rules


def from_otel(doc, question_attr=None, judge_attr=None, pass_at=None, scorers=None):
    """The votes of the gen_ai.evaluation.result events in OpenTelemetry data (OTLP as JSON, as the file exporter of the
    Collector writes it; otel_lines() reads the file). A voter is an evaluation by one judge, "<gen_ai.evaluation.name>
    (<judge>)"; a question is the output that was judged: its gen_ai.response.id, else the span the result belongs to, else
    the attribute question_attr. The label is the result's score label, or "pass" and "fail" by pass_at. A result with an
    error is no vote. judge_attr: the attribute that names the judge, where the results do not name it the usual way."""
    return _ot_read(doc, question_attr, judge_attr, pass_at, scorers)[2]


def details_from_otel(doc, question_attr=None, judge_attr=None, pass_at=None, scorers=None):
    """from_otel's votes, and beside them: missing (a result with an error or with no verdict), judges (a card each: metric,
    evaluator, version, model and type, as the results have them) and rules (the results of a deterministic evaluator)."""
    return _beside(*_ot_read(doc, question_attr, judge_attr, pass_at, scorers))


def main(argv):
    if len(argv) < 2 or argv[0] not in ("promptfoo", "inspect", "deepeval", "otel"):
        print(__doc__.strip())
        return 2
    with open(argv[1], encoding="utf-8-sig") as f:
        doc = otel_lines(f.read()) if argv[0] == "otel" else json.load(f)
    opts = dict(zip(argv[2::2], argv[3::2]))
    try:
        if argv[0] == "promptfoo":
            out = from_promptfoo(doc, opts.get("--question-var"))
        elif argv[0] == "deepeval":
            out = from_deepeval(doc)
        else:
            sc = opts.get("--scorers")
            sc = [x for x in sc.split(",") if x] if sc else None
            out = from_inspect(doc, sc) if argv[0] == "inspect" else from_otel(
                doc, opts.get("--question-attr"), opts.get("--judge-attr"), float(opts["--pass-at"]) if "--pass-at" in opts else None, sc)
    except ValueError as e:
        print("CONVERT_ERROR " + str(e))
        return 1
    print(json.dumps(out, ensure_ascii=False, indent=1))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
