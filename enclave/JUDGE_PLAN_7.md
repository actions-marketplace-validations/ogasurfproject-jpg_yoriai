# Plan of the four judges on another company's processor, in another company's cloud

Written on 2026-12-29, before any boot under it. Like the first five plans this file is inside the image it is about, so the image's digest fixes it.

## Why

The number of [`records/chain-1/`](../records/chain-1/) rests on 240 answers of four open models. Google's word and Intel's word
each say which program gave them ([`JUDGE_PLAN_6.md`](JUDGE_PLAN_6.md)), but both services read the same kind of machine: a processor of Intel in a data center of Google.
If that processor, or that data center, were not what they are taken for, both words would fall at once.

This plan takes that away. The same program with the same models gives the same answers in confidential containers of Microsoft Azure, on processors of AMD
(SEV-SNP). No service of any company signs a token there. The processor itself signs a report, and a reader checks it against AMD's own root
([`WITNESS.md`](../WITNESS.md) section 16).

## What runs

| What | Value |
|---|---|
| Containers | four, one for each model below, each in a container group of its own |
| Image | built from the commit that adds this file, by `.github/workflows/enclave-image.yml`, twice with the same bytes. Its digest is in the record |
| Rules | computed from that image by `.github/workflows/aci-rules.yml` with Microsoft's own tool: this image's layers, one command, three settings, and nothing else that may run. Their SHA-256 is what the processor reports |
| Models | Ministral 3 3B, Granite 4.2 3B and Qwen3 4B (Q4_K_M), Gemma 4 E2B (QAT Q4_0): the files of [`JUDGE_PLAN_4.md`](JUDGE_PLAN_4.md) |
| Questions | all 180 of grounding 60, following 60 and scope 60, one call each, in order: `enclave/judge/jobs/people-180-en.json`, SHA-256 `a189720baa9207200748e010489aef0d49ff68658245bac55c9c71a17226d57d` |
| Generation | the setting of [`JUDGE_PLAN_3.md`](JUDGE_PLAN_3.md), unchanged |
| Machine | Azure Container Instances, the confidential kind, 8 processors and 16 GB, or 4 and 16 where 8 are not free, in any region that has them. The judge uses one thread fewer than there are processors (all of them when there are 4); the bits do not depend on it |

There are two sets of rules for each model. The strict one allows the judge and the empty container of the platform. If no region starts a container under it, the other
is used, which also allows what Microsoft signs separately as part of its platform. The record says which it was.

## What we have already seen

All 720 answers with their bits, twice from locked machines (under Google's word and under Intel's) and many times from others, servers with AMD's processors among them. Nothing about
the models can come out of this run. What is not known is whether a locked machine of AMD's in Microsoft's cloud gives them, and whether its report holds.

## What will be compared

The program that computes these is `records/attested-judge-6/compute.py`, put in the repository together with this plan.

1. **Each record by itself.** Do both checkers, `python/yoriai_attested_judge.py` and `js/attested_judge.js`, say VERIFIED for each bundle against AMD's root, with the rules pinned?
2. **Each against the earlier boots of its model** under Google's token and under Intel's: for how many of the 180 questions are the request, the text, the tokens
   and the SHA-256 of all logits the same?
3. **The votes of the number.** How many of the 240 votes in `records/chain-1/request.json` are read again from answers under AMD's word alone, and what number do those give?

One difference is published as a difference.

## What will be published

Everything, whatever comes out: the four bundles, and any container that starts and does not finish, with the reason it gave. A container that stops for a reason outside the
program (the publisher, the network, the Bitcoin explorers, the machine, Azure) is started again and the failed one is named. If two of one model reach their end, the
one started first counts and the other is published beside it.

## What this will show, and what it will not

If all four hold and agree, the votes behind the number stand on two kinds of machine that share neither the maker of the processor nor the owner of the data center. Someone who
wanted to forge them would need a key of Google's or of Intel's, and one of AMD's.

It rests on AMD's processor and its firmware, and, for what is inside the small virtual machine that enforces the rules, on a statement signed by Microsoft. It does not show that a
file is the model its maker describes, nor that the answers are right. And no locked machine of any maker is needed to see that these answers follow from the models' files: they can be
computed again on any computer ([`portable/`](../portable/)), whole or in pieces ([`pieces/`](../pieces/)).
