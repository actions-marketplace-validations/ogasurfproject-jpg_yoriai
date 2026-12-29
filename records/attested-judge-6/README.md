# The four judges on AMD's processors, in Microsoft's cloud

On 29 December 2026 (UTC) the four judges behind the number of [`chain-1`](../chain-1/) answered the 180 questions once more, each in a confidential
container of Microsoft Azure on a processor of AMD's (SEV-SNP). All 720 answers are the ones they had given under Google's token
([`attested-judge-3`](../attested-judge-3/)) and under Intel's ([`attested-judge-4`](../attested-judge-4/), [`attested-judge-5`](../attested-judge-5/)): the same text, the same
tokens, and the same bits in every number the words were chosen from.

No company signed a token here. The processor signed its own report over the keys of the boot, the hash of the model's file and a Bitcoin block, and the checkers follow
it to AMD's root certificate ([`WITNESS.md`](../../WITNESS.md), section 16). Read from the answers under AMD's word alone, all 240 votes are the published ones, and they give the
published number, 2.067.

The plan, [`enclave/JUDGE_PLAN_7.md`](../../enclave/JUDGE_PLAN_7.md), is inside the image, and the program that computes the numbers was in the repository
before the runs (commit `1c414dc`).

| Model | Processor | Its chip | Boot | Started | Azure region | Bitcoin blocks |
|---|---|---|---|---|---|---|
| Ministral 3 3B | Genoa | `62dcab09015ed7ae…` | `e4ef591e27306a93…` | 2026-12-29 01:34 UTC | eastus2, 8 vCPU | 982087 to 982101 |
| Granite 4.2 3B | Genoa | `885089ff9562897c…` | `45c0899180e32f4e…` | 2026-12-29 01:44 UTC | northeurope, 8 vCPU | 982087 to 982102 |
| Qwen3 4B | Genoa | `48ffd938c318f5d2…` | `086e6e9cba33f072…` | 2026-12-29 01:56 UTC | eastus, 4 vCPU | 982087 to 982124 |
| Gemma 4 E2B | Genoa | `fbd888d9c727eec4…` | `3d0b416fcc3e5eb0…` | 2026-12-29 01:59 UTC | eastus, 4 vCPU | 982087 to 982100 |

The four ran on 4 different processors. The image is `ghcr.io/ogasurfproject-jpg/yoriai-enclave-judge@sha256:3a3946debae435884eabf3ff9d27094fe0c97fcd9ab7d21f5241ea6675cb1420`, built twice with the same bytes
([run](https://github.com/ogasurfproject-jpg/yoriai/actions/runs/52413739565)). The rules are the second set of the plan. They allow the judge, the empty container of the platform, and what Microsoft signs separately as part of its platform. The plan says to use them if no region starts a container under the strict set. We asked two, East US and West US 2. Both refused with the same words: the platform mounts a disk of its own (dm-verity hash `285cb680a55d09f5…`) that the strict set does not know and that is no layer of our image. Under the second set the containers started, so we did not ask the other regions.
Microsoft's tool computed them from the image ([run](https://github.com/ogasurfproject-jpg/yoriai/actions/runs/52415297550)), their text is in each bundle, and their SHA-256 is in the processor's report:

- Ministral 3 3B: `ef708c3539fdf92e3b7cbac9bd2d8b2c821891df3c37f1a0a0116a402a380225`
- Granite 4.2 3B: `48c097956d8eff7e756cb61d8e26a660c2dc95874c58eb7ad88bbfe9d6d1c515`
- Qwen3 4B: `af898b0794bad82e13fae275a3f6f194e17dc99dff61dcc7bd39a1732a193b9d`
- Gemma 4 E2B: `b4610dc049cae7385b120e30946894d72d19bfc3fc9c587974ce77c11ca78151`

Both checkers, `python/yoriai_attested_judge.py` and `js/attested_judge.js`, say VERIFIED for each bundle.

## How many of the 180 are the same as under Google's token, and as under Intel's

| | request | text | tokens | every bit of the logits |
|---|---|---|---|---|
| Ministral 3 3B | 180 and 180 | 180 and 180 | 180 and 180 | 180 and 180 |
| Granite 4.2 3B | 180 and 180 | 180 and 180 | 180 and 180 | 180 and 180 |
| Qwen3 4B | 180 and 180 | 180 and 180 | 180 and 180 | 180 and 180 |
| Gemma 4 E2B | 180 and 180 | 180 and 180 | 180 and 180 | 180 and 180 |

The judge's program ran in these four containers only. The two under the strict set were refused before it began.

## Check it

```
npx yoriai chain                                                      # link 5 of the chain reads these bundles
python3 records/attested-judge-6/compute.py --check                   # in a clone of this repository, without the network
python3 enclave/judge/aci/read_rules.py records/attested-judge-6/bundle_qwen3-4b-q4_k_m.json      # what the rules allow
```

## What still has to be trusted

For the answers in this folder alone: AMD's processor and its firmware, Microsoft's statement about the small virtual machine that enforces the rules, what Microsoft
signs as part of its platform and the second set of rules lets into that machine, and the publishers, for what went into the models' files. The checkers do not look at the dates of Microsoft's certificates, nor at the time stamp that stands outside the signature of its
statement: whoever changes that stamp changes nothing that is read here.

For the number, with all three records: that not all of them fail at once. Google's and Intel's word rest on Intel's processors in Google's data centers, this one on AMD's
in Microsoft's. The two kinds of machine share neither the maker of the processor nor the owner of the data center.

Nothing here says that an answer is right. The bits of a wrong answer repeat just as well.
