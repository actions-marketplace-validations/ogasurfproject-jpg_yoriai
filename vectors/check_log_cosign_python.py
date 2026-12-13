"""Run python/yoriai_log_cosign.py (a witness that cosigns by hand, LOG.md section 11) against vectors/log-cosign-v1.json,
and check each line it gives with the "witnessed" check of python/yoriai_log.py. Test keys only."""
import json, os, sys, tempfile
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", "python"))
import afterai_core as ac  # noqa: E402
import yoriai_log as yl  # noqa: E402
import yoriai_log_cosign as lc  # noqa: E402


def run():
    with open(os.path.join(HERE, "log-cosign-v1.json"), encoding="utf-8") as f:
        doc = json.load(f)
    seed = bytes.fromhex(doc["witness"]["seed_hex"])
    wpub = yl.parse_vkey(doc["witness"]["vkey"])["pub"]
    total, bad = 0, []
    for c in doc["cases"]:
        total += 1
        with tempfile.TemporaryDirectory() as d:
            path = os.path.join(d, "state.json")
            if c["state"] is not None:
                with open(path, "w", encoding="utf-8") as f:
                    json.dump(c["state"], f)
            try:
                st = lc.read_state(path, c["first"], doc["log_vkey"])
                new, msg, _ = lc.prepare(st, c["request"], doc["log_vkey"], doc["witness"]["name"], c["time"])
                got = {"line": lc.line_of(doc["witness"]["name"], wpub, c["time"], ac.ed25519_sign(seed, msg)), "state": new}
            except lc.Stop as e:
                got = {"stop": str(e)}
        want = c["expect"]
        if "stop" in want:
            good = "stop" in got and want["stop"] in got["stop"]
        else:
            w = c["witnessed"]
            r = yl.check_witnessed(w["head"], {"checkpoint": w["checkpoint"], "consistency": w["consistency"]}, doc["log_vkey"], doc["pinned"])
            good = got == want and w["checkpoint"].endswith(got["line"]) and r["status"] == "witnessed" and [x["name"] for x in r["cosigners"]] == [doc["witness"]["name"]]
        if not good:
            bad.append(c["name"])
    return total, bad


if __name__ == "__main__":
    t, b = run()
    print("python log cosign: %d of %d vectors match%s" % (t - len(b), t, " (%s)" % ", ".join(b) if b else ""))
    sys.exit(1 if b else 0)
