# Plan of the same answers under two vouchers

Written on 2026-12-28, before any boot under it. This file, the question file, the policy and the modules are inside the image
(`/app/JUDGE_PLAN_5.md`, `/app/jobs/`, `/app/policy.json`, `/app/portable/modules/`), so the image digest that either token names
fixes all four.

## Why

Every record of the attested judge so far rests on one company for one thing: which program ran. Google makes the machine
and Confidential Space, and Google's service signs the token that names the image. Whoever holds that service's key could sign
a token for a program that never ran, and no reader could tell.

Intel runs a service of its own, Intel Trust Authority, which looks at the same kind of evidence of an Intel TDX machine and
signs its own token under its own root. The Confidential Space launcher asks one verifier per boot, so one boot cannot carry both
tokens. Two boots can carry one each. The portable judge ([`portable/`](../portable/)) makes them comparable: its arithmetic has one
result on every processor, so the same image, file and questions have to give the same bits in both.

## What runs

| What | Value |
|---|---|
| Boots | two, of one image: one whose token is Google's, one whose token is Intel Trust Authority's |
| Model | Ministral 3 3B Instruct 2512, Q4_K_M, as in [`JUDGE_PLAN_4.md`](JUDGE_PLAN_4.md), on the module `mt32` with 7 threads |
| Questions | all 180 of grounding 60, following 60 and scope 60, one call each, in order: `enclave/judge/jobs/people-180-en.json`, SHA-256 `a189720baa9207200748e010489aef0d49ff68658245bac55c9c71a17226d57d` |
| Generation | the setting of [`JUDGE_PLAN_3.md`](JUDGE_PLAN_3.md), unchanged |
| Machine | Google Cloud `c3-standard-8`, Intel TDX, the production Confidential Space image, in any of Google's regions that has one free |

The model is this one because one of its answers, to question F20, is the one that visitors of https://pieces.yoriai-ai.com redo in
pieces, and because it is the first of the four in the list of the earlier plan.

What is new in the image is where the token comes from. The operator chooses `google` or `intel` (`TOKEN_FROM`), and starts the VM
with Intel's region and API key in its metadata for the second. The launcher reads the key; the program does not, and no record
holds it. The program fetches the certificates Intel publishes for the key that signed the token and puts them beside it.

## What we have already seen

All 180 answers of this model, with their bits: they were signed in one boot on 2026-12-25 and 26 under Google's token and repeated on
other machines ([`records/attested-judge-3/`](../records/attested-judge-3/)). So the answers are known, and nothing about the model can
come out of this run. What is not known is whether a boot that Intel vouches for gives them.

## What will be compared

The program that computes these is `records/attested-judge-4/compute.py`, put in the repository together with this plan.

1. **Each record by itself.** Do both checkers, `python/yoriai_attested_judge.py` and `js/attested_judge.js`, say VERIFIED for the bundle of
   each boot, Google's against Google's root and Intel's against Intel's root, with the same image digest in both tokens?
2. **The two boots.** For how many of the 180 questions are the request, the text, the tokens and the SHA-256 of all logits the same?
3. **Both against the earlier boot** of `records/attested-judge-3/`, which ran an earlier image: the same three comparisons.

One difference is published as a difference.

## What will be published

Everything, whatever comes out: both bundles, and any boot that starts and does not finish, with the reason it gave. A boot that fails
for a reason outside the program (the publisher, the network, the Bitcoin explorers, the machine, a verifier's service) is started again
and the failed one is named. If two boots with the same voucher reach their end, the one started first counts and the other is
published beside it.

## What this will show, and what it will not

If both hold and agree, a reader no longer needs Google's service in particular to believe that this program gave these answers.
Intel's record stands without it, and a reader who asks for both is misled only if both services sign something false, each under
its own root.

It does not take these out:

- **Intel's hardware.** Both services read measurements that the same kind of Intel processor signed.
- **Google's machine and its Confidential Space image.** The machines stand in Google's data centers, and the launcher that measures the
  container is Google's program.
- That an answer is right. The bits of a wrong answer repeat just as well.
- That the file is the model its maker describes.
