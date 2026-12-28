# The other three judges under Intel's word

On 28 December 2026 (UTC) Granite 4.2 3B, Qwen3 4B and Gemma 4 E2B answered the 180 questions again, each in a machine whose token Intel Trust
Authority signed. All 540 answers are the ones they had given on 25 December under Google's token ([`attested-judge-3`](../attested-judge-3/)):
the same text, the same tokens, and the same bits in every number the words were chosen from.

With Ministral's boot of [`attested-judge-4`](../attested-judge-4/), all four judges behind the number of [`chain-1`](../chain-1/) have now
answered under either company's word. Read from the answers under Intel's alone, all 240 votes are the published ones, and they give the published
number, 2.067.

The plan, [`enclave/JUDGE_PLAN_6.md`](../../enclave/JUDGE_PLAN_6.md), and the program that computes the numbers were in the repository before the
boots (commit `a9811fd`). They are not inside the image, which is the one of `JUDGE_PLAN_5.md`, unchanged.

| Model | Hardware, in the token's words | Boot | Token signed | Zone | Bitcoin blocks |
|---|---|---|---|---|---|
| Granite 4.2 3B | INTEL_TDX | `54c8298e0239311e…` | 2026-12-28 15:29 UTC | asia-northeast1-b | 982022 to 982043 |
| Qwen3 4B | INTEL_TDX | `18712bbb4311244c…` | 2026-12-28 15:29 UTC | us-central1-a | 982022 to 982046 |
| Gemma 4 E2B | INTEL_TDX | `cb91f563e28bb051…` | 2026-12-28 15:33 UTC | us-west1-a | 982022 to 982028 |

Every token names the image `ghcr.io/ogasurfproject-jpg/yoriai-enclave-judge@sha256:be1c8a9677861514508c1ed2536de7e6a645c545fed19f4306394a3a49b4ca32`.
Both checkers, `python/yoriai_attested_judge.py` and `js/attested_judge.js`, say VERIFIED for each bundle.

## How many of the 180 are the same as under Google's token

| | request | text | tokens | every bit of the logits |
|---|---|---|---|---|
| Granite 4.2 3B | 180 | 180 | 180 | 180 |
| Qwen3 4B | 180 | 180 | 180 | 180 |
| Gemma 4 E2B | 180 | 180 | 180 | 180 |

No other boot was started.

## Check it

```
npx yoriai chain                                        # link 5 of the chain reads these bundles
python3 records/attested-judge-5/compute.py --check     # in a clone of this repository, without the network
```

## What still has to be trusted

- **One of the two companies**, Google or Intel, but neither in particular.
- **Intel's processor.** Both services read measurements that the same kind of Intel hardware signed. A flaw there would reach both.
- **Google's machine and its Confidential Space image**, where all these boots ran.
- **The publishers**, for what went into the models' files.

Nothing here says that an answer is right. The bits of a wrong answer repeat just as well.
