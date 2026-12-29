# The first council anybody can count again: the plan

Written and pushed before any of the four judges was asked in this form. The form is [`COUNCIL.md`](../../COUNCIL.md), `yoriai-council-v1`; the judges are
the four of `portable/models.json`. The machines are GitHub's: Linux on x86-64 and on ARM, Windows, and for the first question also macOS on
Apple silicon (`council.yml`).

## Two questions

1. **Twelve small disputes** (`portable/council_example.json`): a house rule and something that happened, new texts written for this
   run. By the letter of the rules the right answers are, fixed here before the run: kept for Q01, Q03, Q06, Q09, Q11 and Q12; broken for Q02, Q04, Q05,
   Q07, Q08 and Q10.
2. **following 60** (`following60.json`): the 60 published questions of [`datasets/following-60-en`](../../datasets/following-60-en/), whose right
   answers a program computes. The same four judges answered them before in another form, the vote first and the reason after it, asked once
   ([`chain-1`](../chain-1/), [`attested-judge-3`](../attested-judge-3/)). Three or more of them agreed on 52 of the 60 and were right on
   32 of those; the other 8 were two against two.

## What is counted

- Is the record the same file, byte for byte, on every kind of machine? If not, the claim of `COUNCIL.md` has failed, and that is what will be written.
- How many items are decided, how many of the decisions are right, and how many are not decided. All three are given together, because a council that
  decides little can look right.
- How many votes were lost because the answer turned with the order of the options, for each judge.
- For following 60, the independent votes of the four (`yoriai-measure-v2`) beside the 2.067 of the earlier form.

Both questions are run once for the record. If a machine breaks down, its part is run again; an answer that is there is not asked a second time
to get a better one. The results go into this folder as they are.
