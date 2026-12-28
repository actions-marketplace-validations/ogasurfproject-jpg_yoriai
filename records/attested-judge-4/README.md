# The same answers, vouched for by Google and by Intel

On 28 December 2026 one image ran twice. Google's service signed the token that says which program ran in one boot, Intel's service
the token of the other. Both programs fetched the same model file, asked it the same 180 questions, and signed every answer. All 180
answers are the same in both, in the text, in the tokens, and in every bit of the numbers the words were chosen from. They are also
the answers of an earlier image's boot, public since 26 December ([`attested-judge-3`](../attested-judge-3/)).

Until now, whoever read a record of the attested judge had to take Google's word for which program ran. For these answers Intel's word is
enough, and a reader who asks for both is misled only if both services sign something false, each under its own root.

The plan, [`enclave/JUDGE_PLAN_5.md`](../../enclave/JUDGE_PLAN_5.md), and the program that computes the numbers were in the repository before the
two boots, and the plan is inside the image.

| Token from | Hardware, in the token's words | Boot | Token signed | Zone | Bitcoin blocks |
|---|---|---|---|---|---|
| Google | GCP_INTEL_TDX | `4306ebb3efe1a382…` | 2026-12-28 01:32 UTC | asia-northeast1-b | 981917 to 981935 |
| Intel Trust Authority | INTEL_TDX | `095d67b4a6f5e741…` | 2026-12-28 01:33 UTC | us-central1-a | 981917 to 981935 |

Both tokens name the image `ghcr.io/ogasurfproject-jpg/yoriai-enclave-judge@sha256:be1c8a9677861514508c1ed2536de7e6a645c545fed19f4306394a3a49b4ca32`, built twice with the same bytes from
commit `d0434528ef2e5be42e8374a40d1fa17b2e1f0aa1` (workflow run 52201275330). Both checkers, `python/yoriai_attested_judge.py` and
`js/attested_judge.js`, say VERIFIED for each bundle.

## How many of the 180 are the same

| | request | text | tokens | every bit of the logits |
|---|---|---|---|---|
| the boot with Google's token and the boot with Intel's | 180 | 180 | 180 | 180 |
| the boot with Google's token and the earlier one | 180 | 180 | 180 | 180 |
| the boot with Intel's token and the earlier one | 180 | 180 | 180 | 180 |

One of them is the answer to question F20, the one that visitors of https://pieces.yoriai-ai.com do again piece by piece.

No other boot was started.

## Check it

With one command and nothing to prepare, on any computer with Node.js 20 or later:

```
npx yoriai vouchers
```

In a clone of this repository, without the network:

```
python3 python/yoriai_attested_judge.py check records/attested-judge-4/bundle_intel.json records/attested-judge-4/check_policy.json
python3 records/attested-judge-4/compute.py --check
```

The first reads Intel's token under Intel's root certificate, pinned in `witness/intel_trust_authority_root.crt`; the certificates
Intel publishes for the key that signed it stand beside the token in the bundle. The second checks both bundles and compares them.
`node portable/vouchers.mjs` is the program of the one command. To ask the model again on your own computer, use `portable/replay.mjs` with either bundle.

## What still has to be trusted

- **Intel's processor.** Both services read measurements that the same kind of Intel hardware signed. A flaw there would reach both.
- **Google's machine and its Confidential Space image.** The machines stand in Google's data centers, and the launcher that measures the
  container is Google's program.
- **One of the two services**, Google's or Intel's, but no longer Google's in particular.
- **The publisher**, for what went into the model's file.

No raw TDX evidence came with these boots, so the check `evidence` is a skip. A boot gets one of the two tokens, never both: the launcher
asks one verifier. That the two boots ran the same program rests on the image digest that each token names, and on the answers.
Nothing here says that an answer is right. The bits of a wrong answer repeat just as well.
