"""YORIAI details (yoriai-details-v1, DETAILS.md): what stands beside the one number. Who answered how much, the same numbers on
the questions every judge answered, every pair of judges, a range from drawing the questions again, a card per judge, and the
rules that ran beside the judges.

  python3 yoriai_details.py INPUT.json      INPUT is the input of yoriai_measure.py, with "missing", "judges" and "rules" if known

Nothing in yoriai-measure-v2 changes. Standard library only. Python 3.9 or later. Apache-2.0, Yakumo Co., Ltd.
"""
import json
import math
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import afterai_core as ac  # noqa: E402
import yoriai_convert as cv  # noqa: E402
import yoriai_core as yc  # noqa: E402
import yoriai_measure as ym  # noqa: E402

DETAILS_V1 = "yoriai-details-v1"
DRAWS = 1000
NO_RECORD = "no record"


def _names(xs):
    return ", ".join(xs[:5])


def _bad_text(x):
    return not isinstance(x, str) or x == "" or "\t" in x or "\n" in x


def _check(args, votes, qids):
    """The checks of section 1 on missing, judges and rules, in this order. Returns (error, missing, cards, rules)."""
    missing = args.get("missing")
    if missing is None:
        missing = {}
    if not isinstance(missing, dict) or any(_bad_text(v) or not isinstance(m, dict) for v, m in missing.items()):
        return "missing must be an object of voter -> question -> reason", None, None, None
    for v in sorted(missing):
        for q in sorted(missing[v]):
            if _bad_text(q) or _bad_text(missing[v][q]):
                return "missing must be an object of voter -> question -> reason", None, None, None
            if (votes.get(v) or {}).get(q) is not None:
                return "missing names an answer that is there: %s, %s" % (v, q), None, None, None
    known = set(votes) | set(missing)
    cards = args.get("judges")
    if cards is not None:
        if not isinstance(cards, dict) or any(not isinstance(c, dict) for c in cards.values()):
            return "judges must be an object of voter -> card", None, None, None
        unknown = sorted(v for v in cards if v not in known)
        if unknown:
            return "judges names voters that have no votes: " + _names(unknown), None, None, None
        out = {}
        for v in sorted(cards):
            out[v] = {}
            for f in sorted(cards[v]):
                x = cards[v][f]
                if x is None:
                    continue
                t = cv.label(x)
                if t is None:
                    return "the card of %s: %s must be a text, a number, true or false" % (v, f), None, None, None
                out[v][f] = t
        cards = out
    rules = args.get("rules")
    if rules is not None:
        if not isinstance(rules, dict) or any(not isinstance(r, dict) or any(x not in ("pass", "fail", None) for x in r.values()) for r in rules.values()):
            return "rules must be an object of rule -> question -> pass, fail or null", None, None, None
    return None, missing, cards, rules


def _spread(cells, n, k, answered):
    """Section 3 (or 5b) of SPEC.md in closed form: cells(i, j) gives the questions both answered and those they answered alike."""
    own = [cells(i, i)[0] for i in range(n)]
    live = [i for i in range(n) if own[i] > 0]
    if not live:
        return 0.0
    tot = 0.0
    for i in live:
        for j in live:
            both, same = cells(i, j)
            den = float(both) if answered else math.sqrt(own[i] * own[j])
            s = (same * k - both) / ((k - 1) * den) if both else 0.0
            tot = tot + s * s
    return (len(live) * len(live)) / tot


def _numbers(rows, errs, qs, k):
    """The numbers of one set of questions: rows and errs hold, per voter, the choice (None when there is none) and the error."""
    n = len(rows)
    table = {}
    for i in range(n):
        for j in range(i, n):
            both = same = 0
            for q in qs:
                x, y = rows[i][q], rows[j][q]
                if x is not None and y is not None:
                    both += 1
                    same += x == y
            table[(i, j)] = table[(j, i)] = (both, same)
    cells = lambda i, j: table[(i, j)]  # noqa: E731
    rates = [table[(a, b)][1] / table[(a, b)][0] for a in range(n) for b in range(a + 1, n) if table[(a, b)][0]]
    out = {"questions": len(qs), "effective_voters": ac.fmt(_spread(cells, n, k, False)),
           "effective_voters_answered": ac.fmt(_spread(cells, n, k, True)),
           "mean_pairwise_agreement": ac.fmt(yc._lsum(rates) / len(rates) if rates else 0.0)}
    if errs is not None:
        G = [q for q in qs if q in errs]
        phis, wrong, two = [], 0, 0
        for a in range(n):
            for b in range(a + 1, n):
                p = _phi(errs, G, a, b)[1]
                if p is not None:
                    phis.append(p)
        for q in G:
            es = [e for e in errs[q] if e is not None]
            if len(es) >= 2:
                two += 1
                wrong += all(es)
        mphi = yc._lsum(phis) / len(phis) if phis else None
        kish = n / (1 + (n - 1) * mphi) if mphi is not None and 1 + (n - 1) * mphi > 0 else None
        out.update({"gold_questions": len(G), "mean_error_phi": ac.fmt(mphi) if mphi is not None else None,
                    "kish_effective_voters": ac.fmt(kish) if kish is not None else None,
                    "all_wrong": wrong, "all_wrong_share": ac.fmt(wrong / two) if two else None})
    return out


def _filled(rows, state, qs, labels, against):
    """The rows with every missing answer (not the abstentions) filled in: with the choice most of the others gave on that question,
    or, against them, with the one fewest gave. Ties go to the first label in sorted order. A question nobody answered stays empty."""
    out = [dict(r) for r in rows]
    for q in qs:
        n = {c: sum(1 for r in rows if r[q] == c) for c in labels}
        if not any(n.values()):
            continue
        want = min(n.values()) if against else max(n.values())
        c = [x for x in labels if n[x] == want][0]
        for r, s in zip(out, state):
            if s[q] == "missing":
                r[q] = c
    return out


def _phi(errs, G, a, b):
    n = [0, 0, 0, 0]                                     # both wrong, only a, only b, both right
    for q in G:
        x, y = errs[q][a], errs[q][b]
        if x is not None and y is not None:
            n[(0 if y else 1) if x else (2 if y else 3)] += 1
    n11, n10, n01, n00 = n
    den = (n11 + n10) * (n01 + n00) * (n11 + n01) * (n10 + n00)
    return n, ((n11 * n00 - n10 * n01) / math.sqrt(den) if den else None)


def _range(xs):
    if not xs:
        return None
    s = sorted(xs)
    lo, hi = ym._pct(s, len(s)) if len(s) >= 40 else (s[0], s[-1])
    return {"mean": ac.fmt(yc._lsum(xs) / len(xs)), "p2_5": ac.fmt(lo), "p97_5": ac.fmt(hi)}


def _bootstrap(rows, errs, qids, k, seed):
    n, nq = len(rows), len(qids)
    code = [[[(1 if rows[i][q] is not None and rows[j][q] is not None else 0),
              (1 if rows[i][q] is not None and rows[i][q] == rows[j][q] else 0)] for q in qids] for i in range(n) for j in range(n)]
    two, wrong = [0] * nq, [0] * nq
    if errs is not None:
        for m, q in enumerate(qids):
            es = [e for e in errs.get(q, []) if e is not None]
            two[m] = 1 if len(es) >= 2 else 0
            wrong[m] = 1 if len(es) >= 2 and all(es) else 0
    rng = yc.CtrRng(seed + "|questions")
    ev, ea, aw = [], [], []
    for _ in range(DRAWS):
        w = [0] * nq
        for _ in range(nq):
            w[rng.below(nq)] += 1
        picked = [m for m in range(nq) if w[m]]
        t = {}
        for i in range(n):
            for j in range(i, n):
                c = code[i * n + j]
                t[(i, j)] = t[(j, i)] = (sum(w[m] * c[m][0] for m in picked), sum(w[m] * c[m][1] for m in picked))
        cells = lambda i, j: t[(i, j)]  # noqa: E731
        ev.append(_spread(cells, n, k, False))
        ea.append(_spread(cells, n, k, True))
        if errs is not None:
            d = sum(w[m] * two[m] for m in picked)
            if d:
                aw.append(sum(w[m] * wrong[m] for m in picked) / d)
    out = {"draws": DRAWS, "effective_voters": _range(ev), "effective_voters_answered": _range(ea)}
    if errs is not None:
        out["all_wrong_share"] = _range(aw)
    return out


def _voters_answered(votes, qids, abst):
    """Per voter and question: the choice, or None when it abstained or has no vote; and which of the two it was."""
    rows, state = [], []
    for v in sorted(votes):
        r, s = {}, {}
        for q in qids:
            c = votes[v].get(q)
            gone = c is None
            r[q] = None if gone or ym.norm(c) in abst else c
            s[q] = "missing" if gone else "abstained" if r[q] is None else "answered"
        rows.append(r)
        state.append(s)
    return rows, state


def missing_note(args):
    """One line for people when a judge has no vote on a question that others answered, else None."""
    votes = args.get("votes") if isinstance(args, dict) else None
    if not isinstance(votes, dict) or not all(isinstance(v, dict) for v in votes.values()):
        return None
    missing = args.get("missing") if isinstance(args.get("missing"), dict) else {}
    qs = set(q for v in votes.values() for q in v) | set(q for m in missing.values() if isinstance(m, dict) for q in m)
    gone = [(v, sum(1 for q in qs if (votes.get(v) or {}).get(q) is None)) for v in sorted(set(votes) | set(missing))]
    gone = ["%s on %d of %d" % (v, n, len(qs)) for v, n in gone if n]
    if not gone:
        return None
    return ("no answer from: " + "; ".join(gone) + ". A judge that goes missing can make a panel look more independent than it is. "
            "--details shows the numbers on the questions every judge answered.")


def details(args):
    m = ym.measure(args)
    if "error" in m:
        return {"error": m["error"]}
    votes = args["votes"]
    voters = sorted(votes)
    abst = ym.abstain_set(args)
    qids = sorted(set(q for v in votes.values() for q in v))
    err, missing, cards, rules = _check(args, votes, qids)
    if err:
        return {"error": err}
    rows, state = _voters_answered(votes, qids, abst)
    labels = set(c for r in rows for c in r.values() if c is not None) | set(str(o) for o in (args.get("options") or []) if ym.norm(o) not in abst)
    k = max(2, len(labels))
    gold = args.get("gold")
    G = [q for q in qids if isinstance(gold.get(q), str) and ym.norm(gold[q]) not in abst] if gold is not None else []
    errors = lambda rs: None if gold is None else {q: [None if r[q] is None else 0 if r[q] == gold[q] else 1 for r in rs] for q in G}  # noqa: E731
    errs = errors(rows)
    asked = sorted(set(qids) | set(q for x in missing.values() for q in x))
    silent = sorted(v for v in missing if v not in votes)
    cov, per, incomplete, notes = {}, {}, {}, []
    for v in sorted(set(votes) | set(missing)):
        s = state[voters.index(v)] if v in votes else {}
        ans = sum(1 for q in asked if s.get(q) == "answered")
        ab = sum(1 for q in asked if s.get(q) == "abstained")
        why = {}
        for q in asked:
            if s.get(q, "missing") == "missing":
                r = missing.get(v, {}).get(q, NO_RECORD)
                why[r] = why.get(r, 0) + 1
        gone = len(asked) - ans - ab
        cov[v] = {"answered": ans, "abstained": ab, "missing": gone, "share": ac.fmt(ans / len(asked)),
                  "reasons": {r: why[r] for r in sorted(why)}}
        if gone:
            notes.append("%s has no answer on %d of %d questions (%s)." % (v, gone, len(asked), ", ".join("%s: %d" % (r, why[r]) for r in sorted(why))))
    for q in asked:
        no = [v for v, s in zip(voters, state) if s.get(q) != "answered"]
        n = len(voters) - len(no)
        per[str(n)] = per.get(str(n), 0) + 1
        if no:
            incomplete[q] = no
    full = [q for q in qids if q not in incomplete]
    everything = {"questions": len(qids), "effective_voters": m["effective_voters"], "effective_voters_answered": m["effective_voters_answered"],
                  "mean_pairwise_agreement": m["mean_pairwise_agreement"]}
    if errs is not None:
        g, j = m["gold"], m["joint_errors"]
        everything.update({"gold_questions": g["questions"], "mean_error_phi": g["mean_error_phi"], "kish_effective_voters": g["kish_effective_voters"],
                           "all_wrong": j["all_wrong"], "all_wrong_share": j["all_wrong_share"]})
    complete = _numbers(rows, errs, full, k) if len(full) >= 2 else None
    filled = None
    if any(x == "missing" for s in state for x in s.values()):
        real = sorted(labels) if len(labels) > 1 else ["(other)"] + sorted(labels)
        filled = {}
        for name, against in (("as_the_others", False), ("against_the_others", True)):
            f = _filled(rows, state, qids, real, against)
            filled[name] = _numbers(f, errors(f), qids, k)
        notes.append("On all %d questions the panel reads %s. A missing answer counts as no agreement, so a judge that goes missing can make "
                     "a panel look more independent than it is." % (len(qids), m["effective_voters"]))
        notes.append("On the %d questions every judge answered it reads %s. If the missing answers are the hard questions, that number has "
                     "lost them too." % (len(full), complete["effective_voters"]) if complete is not None else
                     "Fewer than two questions were answered by every judge, so there is no number for those alone.")
        notes.append("Had the missing answers been those most of the others gave, it would read %s; had they gone against the others, %s. The gap "
                     "is what the missing answers can hide." % (filled["as_the_others"]["effective_voters"], filled["against_the_others"]["effective_voters"]))
    if silent:
        notes.append("Never answered, and not counted as judges: %s." % ", ".join(silent))
    pairs = []
    for a in range(len(voters)):
        for b in range(a + 1, len(voters)):
            both = [q for q in qids if rows[a][q] is not None and rows[b][q] is not None]
            same = sum(1 for q in both if rows[a][q] == rows[b][q])
            p = {"voters": [voters[a], voters[b]], "questions": len(both), "same": same, "agreement": ac.fmt(same / len(both)) if both else None}
            if errs is not None:
                n, phi = _phi(errs, [q for q in qids if q in errs], a, b)
                p.update({"gold_questions": sum(n), "both_wrong": n[0], "only_first_wrong": n[1], "only_second_wrong": n[2], "both_right": n[3],
                          "error_phi": ac.fmt(phi) if phi is not None else None})
            pairs.append(p)
    out = {"voters": len(voters),
           "coverage": {"questions": len(asked), "complete_questions": len(full), "voters": cov, "answers_per_question": {n: per[n] for n in sorted(per, key=int)},
                        "incomplete": incomplete, "never_answered": silent},
           "all_questions": everything, "complete_questions": complete, "missing_filled": filled, "pairs": pairs,
           "question_bootstrap": _bootstrap(rows, errs, qids, k, m["seed"])}
    if cards is not None:
        groups = {}
        for v in sorted(cards):
            if "model" in cards[v]:
                groups.setdefault(json.dumps([cards[v].get(f) for f in ("provider", "model", "revision")]), []).append(v)
        same = [g for g in groups.values() if len(g) > 1]
        bare = [v for v in sorted(cards) if "model" in cards[v] and "revision" not in cards[v]]
        out["judges"] = {"cards": cards, "same_model": sorted(same), "without_card": [v for v in voters if v not in cards], "without_revision": bare}
        for g in sorted(same):
            notes.append("The same model by its card: %s." % ", ".join(g))
        if bare:
            notes.append("No revision on the card of: %s. The same name can be another model next month." % ", ".join(bare))
    if rules is not None:
        out["rules"] = {}
        for r in sorted(rules):
            ok, no = sum(1 for x in rules[r].values() if x == "pass"), sum(1 for x in rules[r].values() if x == "fail")
            out["rules"][r] = {"questions": ok + no, "passed": ok, "pass_rate": ac.fmt(ok / (ok + no)) if ok + no else None}
    out.update({"notes": notes, "seed": m["seed"], "details_method": DETAILS_V1})
    return out


if __name__ == "__main__":
    src = sys.argv[1] if len(sys.argv) > 1 else "-"
    data = json.load(sys.stdin if src == "-" else open(src, encoding="utf-8"))
    res = details(data)
    print(json.dumps(res, ensure_ascii=False, indent=2))
    sys.exit(1 if "error" in res else 0)
