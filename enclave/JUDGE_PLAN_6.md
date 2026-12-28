# Plan of the other three judges under Intel's word

Written on 2026-12-29, before any boot under it. Unlike the earlier plans this file is not inside the image: the boots run the image of
[`JUDGE_PLAN_5.md`](JUDGE_PLAN_5.md) unchanged, whose digest is below, and this file is in the repository before they start.

## Why

[`JUDGE_PLAN_5.md`](JUDGE_PLAN_5.md) took one judge out of Google's word alone: Ministral 3 3B gave the same 180 answers, to the last bit, in
a boot whose token Intel Trust Authority signed. The number that [`records/chain-1/`](../records/chain-1/) follows is about four judges.
For the other three, Google's word still says which program ran, so 180 of the 240 votes behind that number rest on one company.

## What runs

| What | Value |
|---|---|
| Boots | three, one for each model below, each with a token of Intel Trust Authority |
| Image | `ghcr.io/ogasurfproject-jpg/yoriai-enclave-judge@sha256:be1c8a9677861514508c1ed2536de7e6a645c545fed19f4306394a3a49b4ca32`, the one of `JUDGE_PLAN_5.md`, built from commit `d0434528ef2e5be42e8374a40d1fa17b2e1f0aa1` |
| Models | Granite 4.2 3B (Q4_K_M), Qwen3 4B (Q4_K_M) and Gemma 4 E2B (QAT Q4_0), the files of [`JUDGE_PLAN_4.md`](JUDGE_PLAN_4.md), as the policy inside the image names them |
| Questions | all 180 of grounding 60, following 60 and scope 60, one call each, in order: `enclave/judge/jobs/people-180-en.json`, SHA-256 `a189720baa9207200748e010489aef0d49ff68658245bac55c9c71a17226d57d` |
| Generation | the setting of [`JUDGE_PLAN_3.md`](JUDGE_PLAN_3.md), unchanged |
| Machine | Google Cloud `c3-standard-8`, Intel TDX, the production Confidential Space image, in any of Google's regions that has one free |

No boot with Google's token is planned: the answers these are compared with were signed under it on 2026-12-25 and 26
([`records/attested-judge-3/`](../records/attested-judge-3/)), by an earlier image.

## What we have already seen

All 540 answers of these models, with their bits, from that earlier run and from its repeats on other machines. Nothing about the models can
come out of this run. What is not known is whether boots that Intel vouches for give them.

## What will be compared

The program that computes these is `records/attested-judge-5/compute.py`, put in the repository together with this plan.

1. **Each record by itself.** Do both checkers, `python/yoriai_attested_judge.py` and `js/attested_judge.js`, say VERIFIED for the bundle of each
   boot, against Intel's root, with the image digest above in its token?
2. **Each against the earlier boot of its model** under Google's token: for how many of the 180 questions are the request, the text, the
   tokens and the SHA-256 of all logits the same?
3. **The votes of the number.** With Ministral's boot of `records/attested-judge-4/`, how many of the 240 votes in
   `records/chain-1/request.json` are read again from answers signed under Intel's word alone, and what number do those give?

One difference is published as a difference.

## What will be published

Everything, whatever comes out: the three bundles, and any boot that starts and does not finish, with the reason it gave. A boot that fails
for a reason outside the program (the publisher, the network, the Bitcoin explorers, the machine, Intel's service) is started again and the
failed one is named. If two boots of one model reach their end, the one started first counts and the other is published beside it.

## What this will show, and what it will not

If all three hold and agree, every vote behind the number stands on either company's word, and a reader who asks for both is misled only if
both services sign something false, each under its own root.

It does not take these out: Intel's processor, which both services read; Google's data centers and its Confidential Space image, where all
these machines run; that a file is the model its maker describes; and that the answers are right, which no signature says.
