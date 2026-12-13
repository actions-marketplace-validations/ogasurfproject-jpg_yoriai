#!/usr/bin/env python3
# SPDX-License-Identifier: Apache-2.0
"""A witness for YORIAI's measurement log that cosigns by hand (LOG.md section 11): one run reads the witness's state,
a new checkpoint and a consistency proof, checks them as a witness must, and prints one cosignature line. Standard
library only, with this directory's yoriai_log.py and afterai_core.py. The key is never read by this program.

    python3 yoriai_log_cosign.py vkey NAME PUBLIC_KEY_FILE
        the witness's verifier key (type 0x04) from its public key: a PEM public key (openssl pkey -pubout), an OpenSSH
        "ssh-ed25519" line, or the 32 bytes in base64

    python3 yoriai_log_cosign.py cosign --state STATE.json --name NAME --witness-vkey VKEY --request REQUEST
                                        (--openssl-key KEY.pem | --prepare PREPARED.json) [--first] [--out LINE.txt]
    python3 yoriai_log_cosign.py finish --prepared PREPARED.json --signature SIGNATURE [--out LINE.txt]

REQUEST is a file or an https URL holding what the log sends a witness (c2sp.org/tlog-witness, add-checkpoint): the
line "old <size>", the consistency proof (one base64 hash a line), a blank line, and the checkpoint note. The witness
cosigns only when:
  - the note is a checkpoint of origin yoriai-ai.com/log, signed under the log's key (LOG.md section 11), with every
    base64 in its canonical form;
  - when the checkpoint's size is the size in STATE (the size this witness last cosigned), its root is the root in
    STATE; it is then cosigned again whatever "old" and the proof say (a run that stopped after writing STATE is
    done again with the same request); a witness never cosigns two roots for one size;
  - otherwise "old" is the size in STATE, the new size is above it, and the proof shows that the tree of that size
    and root extends to the new one (RFC 9162, section 2.1.4.2).
--log-vkey replaces the log's pinned verifier key for tests only (the vectors' test log); the state names the key it
was made with, and a run under another key stops. STATE holds {"format": "yoriai-log-witness-state-v1", "origin",
"log_vkey", "size", "root"}. Its first use needs
--first and no file; a missing or unreadable state otherwise stops the run, since a witness that lost its state could
be led to cosign a second root for a size it already cosigned.

Order: the new state is written (to a new file, then renamed over the old one) before anything is signed, and the line
is printed only after its signature verifies under the witness's key. If the run stops between the two, the state is
ahead of the lines given out; the same checkpoint can then be cosigned again (same size, same root), so nothing is
lost: the same request, run again, gives the line. The other order could give out a line while the state still holds the older size, and a later run could then be
led to cosign another root of the size of that line.

Two ways to sign, neither of which reads the key here:
  --openssl-key KEY.pem   openssl signs (openssl pkeyutl -sign -rawin; OpenSSL 3 or later, Ed25519 private key)
  --prepare FILE          writes FILE (and FILE.msg, the exact bytes to sign); sign FILE.msg with any Ed25519 tool,
                          then run "finish" with the 64-byte signature (raw, base64 or hex)
The line is the c2sp.org/tlog-cosignature@v1.1.0 cosignature: "<U+2014> <name> <base64(key id, 8-byte time, signature)>",
the signature over "cosignature/v1", "time <seconds>" and the checkpoint text. Prints COSIGNED on stderr, the line on
stdout, or STOP and why (exit 1)."""

import base64
import json
import os
import re
import subprocess
import sys
import tempfile
import time as _time
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import afterai_core as ac  # noqa: E402
import yoriai_log as yl  # noqa: E402

STATE_FORMAT = "yoriai-log-witness-state-v1"
PREPARED_FORMAT = "yoriai-log-witness-prepared-v1"
LOG_VKEY = "yoriai-ai.com/log+8a8e0406+AexB7KzxgOTGxWx8yf/16o634s6Ose/kDsv6H32w757X"


class Stop(Exception):
    pass


def witness_vkey(name, pub):
    return yl.vkey_of(name, pub, 0x04)


def public_key_of(text):
    """32 bytes of an Ed25519 public key from a PEM public key, an OpenSSH line or base64 of the 32 bytes."""
    t = text.strip()
    if t.startswith("-----BEGIN PUBLIC KEY-----"):
        body = "".join(x for x in t.splitlines() if not x.startswith("-----"))
        der = base64.b64decode(body)
        prefix = bytes.fromhex("302a300506032b6570032100")  # SubjectPublicKeyInfo of an Ed25519 key (RFC 8410)
        if len(der) != 44 or der[:12] != prefix:
            raise Stop("the PEM public key is not an Ed25519 key")
        return der[12:]
    m = re.fullmatch(r"ssh-ed25519[ \t]+([A-Za-z0-9+/]+={0,2})(?:[ \t]+.*)?", t)
    if m:
        b = yl._unb64_strict(m.group(1))
        if len(b) != 51 or b[:4] != (11).to_bytes(4, "big") or b[4:15] != b"ssh-ed25519" or b[15:19] != (32).to_bytes(4, "big"):
            raise Stop("the OpenSSH line is not an Ed25519 key")
        return b[19:]
    try:
        b = yl._unb64_strict(t)
    except ValueError:
        raise Stop("not a PEM public key, an OpenSSH line or base64")
    if len(b) != 32:
        raise Stop("base64 of a public key holds 32 bytes")
    return b


def parse_request(body):
    """-> (old size, proof [bytes], note) from an add-checkpoint body."""
    if not isinstance(body, str):
        raise Stop("the request is not text")
    i = body.find("\n\n")
    if i < 0:
        raise Stop("the request has no blank line before the checkpoint")
    head, note = body[:i].split("\n"), body[i + 2:]
    m = re.fullmatch(r"old (0|[1-9][0-9]{0,15})", head[0])
    if not m:
        raise Stop("the request does not start with \"old <size>\"")
    proof = []
    for line in head[1:]:
        try:
            h = yl._unb64_strict(line)
        except ValueError:
            raise Stop("a proof line is not base64 in its canonical form")
        if len(h) != 32:
            raise Stop("a proof line is not a 32-byte hash")
        proof.append(h)
    if len(proof) > 63:
        raise Stop("the proof is longer than any tree of this size needs")
    return int(m.group(1)), proof, note


def read_state(path, first, log_vkey):
    if first:
        if os.path.exists(path):
            raise Stop("--first, but %s exists: this witness has cosigned before" % path)
        return {"format": STATE_FORMAT, "origin": yl.ORIGIN, "log_vkey": log_vkey, "size": 0, "root": None}
    try:
        with open(path, encoding="utf-8") as f:
            st = json.load(f)
    except FileNotFoundError:
        raise Stop("no state at %s: a witness that lost its state must not go on (use --first only the first time)" % path)
    except (OSError, ValueError) as e:
        raise Stop("the state %s cannot be read (%s)" % (path, str(e)[:80]))
    if not isinstance(st, dict) or sorted(st) != ["format", "log_vkey", "origin", "root", "size"] or st["format"] != STATE_FORMAT:
        raise Stop("the state %s is not a %s object" % (path, STATE_FORMAT))
    if st["origin"] != yl.ORIGIN or st["log_vkey"] != log_vkey:
        raise Stop("the state is of another log (%s)" % st["origin"])
    if not isinstance(st["size"], int) or isinstance(st["size"], bool) or st["size"] < 0:
        raise Stop("the state's size is not a whole number")
    if st["size"] == 0:
        if st["root"] is not None:
            raise Stop("the state of size 0 has a root")
    else:
        try:
            if len(yl._unb64_strict(st["root"])) != 32:
                raise ValueError
        except (ValueError, TypeError):
            raise Stop("the state's root is not base64 of 32 bytes")
    return st


def write_state(path, st):
    d = os.path.dirname(os.path.abspath(path))
    fd, tmp = tempfile.mkstemp(dir=d, prefix=".state.")
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            json.dump(st, f, indent=1, sort_keys=True)
            f.write("\n")
            f.flush()
            os.fsync(f.fileno())
        os.replace(tmp, path)
    except OSError as e:
        try:
            os.unlink(tmp)
        except OSError:
            pass
        raise Stop("the new state cannot be written (%s); nothing was signed" % str(e)[:80])


def check(st, body, log_vkey):
    """The witness's checks. -> (size, root bytes, checkpoint text)."""
    old, proof, note = parse_request(body)
    cp = yl.check_checkpoint(note, log_vkey)
    if not cp["ok"]:
        raise Stop("the checkpoint: " + cp["why"])
    n, root, text = cp["size"], cp["root"], cp["text"]
    old_root = base64.b64decode(st["root"]) if st["root"] else None
    if n == st["size"] and st["size"] > 0:
        if root != old_root:
            raise Stop("a second root for size %d: this witness cosigned another root of that size, and never cosigns two" % n)
        return n, root, text  # the size and root of the state: cosigned again, whatever "old" and the proof say
    if old != st["size"]:
        raise Stop("the request is from size %d, but this witness last cosigned size %d: ask for a proof from %d" % (old, st["size"], st["size"]))
    if n < st["size"]:
        raise Stop("the checkpoint's size %d is below %d, the size this witness last cosigned" % (n, st["size"]))
    if not yl.verify_consistency(st["size"], n, old_root, root, proof):
        raise Stop("the consistency proof from size %d to %d does not verify" % (st["size"], n))
    return n, root, text


def line_of(name, pub, time_, sig):
    return "%s %s %s\n" % (yl.NOTE_DASH, name, base64.b64encode(yl.note_key_id(name, 0x04, pub) + time_.to_bytes(8, "big") + sig).decode("ascii"))


def prepare(st, body, log_vkey, name, time_):
    """The checks of a run and what follows from them (the tests and the vectors call it): -> (new state, the exact
    bytes to sign, the checkpoint text); raises Stop. The caller writes the new state before it signs."""
    n, root, text = check(st, body, log_vkey)
    if not yl._name_ok(name):
        raise Stop("the witness name is not a signed-note key name")
    new = {"format": STATE_FORMAT, "origin": yl.ORIGIN, "log_vkey": log_vkey, "size": n, "root": base64.b64encode(root).decode("ascii")}
    msg = yl.cosigned_message(time_, text)
    return new, msg, text


def _fetch(src):
    if src.startswith("https://"):
        with urllib.request.urlopen(urllib.request.Request(src, headers={"accept": "text/plain"}), timeout=30) as r:
            return r.read(1 << 20).decode("utf-8")
    if "://" in src:
        raise Stop("only https URLs or files")
    with open(src, encoding="utf-8") as f:
        return f.read()


def _opts(argv, names, flags=()):
    out, i = {}, 0
    while i < len(argv):
        a = argv[i]
        if a in flags:
            out[a] = True
            i += 1
        elif a in names and i + 1 < len(argv):
            out[a] = argv[i + 1]
            i += 2
        else:
            raise Stop("unknown or incomplete argument %s" % a)
    return out


def _sig_of(text):
    t = text.strip()
    for dec in (lambda x: bytes.fromhex(x), lambda x: yl._unb64_strict(x)):
        try:
            b = dec(t)
            if len(b) == 64:
                return b
        except ValueError:
            pass
    raise Stop("the signature is not 64 bytes (raw, hex or base64)")


def _emit(line, out):
    if out:
        with open(out, "w", encoding="utf-8") as f:
            f.write(line)
    sys.stdout.write(line)
    sys.stdout.flush()


def main(argv):
    try:
        if len(argv) >= 2 and argv[1] == "vkey" and len(argv) == 4:
            with open(argv[3], encoding="utf-8") as f:
                print(witness_vkey(argv[2], public_key_of(f.read())))
            return 0
        if len(argv) >= 2 and argv[1] == "cosign":
            o = _opts(argv[2:], ("--state", "--name", "--witness-vkey", "--request", "--openssl-key", "--prepare", "--out", "--log-vkey", "--time"), ("--first",))
            for k in ("--state", "--name", "--witness-vkey", "--request"):
                if k not in o:
                    raise Stop("%s is needed" % k)
            if ("--openssl-key" in o) == ("--prepare" in o):
                raise Stop("give one of --openssl-key and --prepare")
            log_vkey = o.get("--log-vkey", LOG_VKEY)
            wk = yl.parse_vkey(o["--witness-vkey"])
            if wk["type"] != 0x04 or wk["name"] != o["--name"]:
                raise Stop("--witness-vkey is not a witness key (type 0x04) of the name %s" % o["--name"])
            st = read_state(o["--state"], o.get("--first", False), log_vkey)
            time_ = int(o["--time"]) if "--time" in o else int(_time.time())
            new, msg, text = prepare(st, _fetch(o["--request"]), log_vkey, o["--name"], time_)
            write_state(o["--state"], new)
            if "--prepare" in o:
                p = o["--prepare"]
                with open(p + ".msg", "wb") as f:
                    f.write(msg)
                with open(p, "w", encoding="utf-8") as f:
                    json.dump({"format": PREPARED_FORMAT, "name": o["--name"], "witness_vkey": o["--witness-vkey"], "time": time_,
                               "size": new["size"], "root": new["root"], "checkpoint_text": text, "message_file": os.path.basename(p) + ".msg"}, f, indent=1)
                sys.stderr.write("PREPARED size %d: sign the %d bytes of %s with the witness's Ed25519 key, then run finish\n" % (new["size"], len(msg), p + ".msg"))
                return 0
            with tempfile.TemporaryDirectory() as d:
                mf, sf = os.path.join(d, "msg"), os.path.join(d, "sig")
                with open(mf, "wb") as f:
                    f.write(msg)
                r = subprocess.run(["openssl", "pkeyutl", "-sign", "-rawin", "-inkey", o["--openssl-key"], "-in", mf, "-out", sf],
                                   capture_output=True, timeout=60)
                if r.returncode != 0 or not os.path.exists(sf):
                    raise Stop("openssl did not sign (%s); the state is written, so the same checkpoint can be cosigned again" % r.stderr.decode("utf-8", "replace").strip()[:120])
                with open(sf, "rb") as f:
                    sig = f.read()
            if len(sig) != 64 or not ac.ed25519_verify(wk["pub"], msg, sig):
                raise Stop("the signature does not verify under --witness-vkey (another key?); no line was given")
            _emit(line_of(o["--name"], wk["pub"], time_, sig), o.get("--out"))
            sys.stderr.write("COSIGNED size %d at time %d\n" % (new["size"], time_))
            return 0
        if len(argv) >= 2 and argv[1] == "finish":
            o = _opts(argv[2:], ("--prepared", "--signature", "--out"))
            if "--prepared" not in o or "--signature" not in o:
                raise Stop("--prepared and --signature are needed")
            with open(o["--prepared"], encoding="utf-8") as f:
                p = json.load(f)
            if p.get("format") != PREPARED_FORMAT:
                raise Stop("not a prepared file")
            wk = yl.parse_vkey(p["witness_vkey"])
            msg = yl.cosigned_message(p["time"], p["checkpoint_text"])
            with open(os.path.join(os.path.dirname(os.path.abspath(o["--prepared"])), p["message_file"]), "rb") as f:
                if f.read() != msg:
                    raise Stop("the message file is not the prepared message")
            sv = o["--signature"]
            raw = open(sv, "rb").read() if os.path.exists(sv) else sv.encode("ascii")
            sig = raw if len(raw) == 64 else _sig_of(raw.decode("ascii", "replace"))
            if not ac.ed25519_verify(wk["pub"], msg, sig):
                raise Stop("the signature does not verify under the witness key; no line was given")
            _emit(line_of(p["name"], wk["pub"], p["time"], sig), o.get("--out"))
            sys.stderr.write("COSIGNED size %d at time %d\n" % (p["size"], p["time"]))
            return 0
        print(__doc__)
        return 2
    except Stop as e:
        sys.stderr.write("STOP: %s\n" % e)
        return 1
    except ValueError as e:
        sys.stderr.write("STOP: %s\n" % e)
        return 1


if __name__ == "__main__":
    sys.exit(main(sys.argv))
