"""Run the Python checker of AMD SEV-SNP reports (python/yoriai_snp.py, WITNESS.md section 16) against vectors/snp-v1.json."""
import json, os, sys
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", "python"))
import yoriai_snp as S  # noqa: E402


def run():
    with open(os.path.join(HERE, "snp-v1.json"), encoding="utf-8") as f:
        v = json.load(f)
    bad = []
    for c in v["cases"]:
        snp = {k: v["blobs"][x[1:]] if x[:1] == "@" else x for k, x in c["snp"].items()}
        if S.verify_snp(snp, c["nonces"], v["specs"][c["spec"]], c["at"]) != c["want"]:
            bad.append(c["name"])
    return len(v["cases"]), bad


if __name__ == "__main__":
    n, b = run()
    for x in b:
        print("DIFFERENT " + x)
    print("python snp: %d of %d vectors match" % (n - len(b), n))
    sys.exit(1 if b else 0)
