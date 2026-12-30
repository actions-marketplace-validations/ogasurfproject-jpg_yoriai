# Two more questions for the council: the plan

Written and pushed before the council was asked either of them. The form is [`COUNCIL.md`](../../COUNCIL.md), `yoriai-council-v1`; the judges are the four of
`portable/models.json`. The machines are GitHub's: Linux on x86-64 and on ARM, and Windows (`council.yml`). Not macOS this time: GitHub seldom has such a machine free.

## Why

In the first two records ([`council-1`](../council-1/)) a decision needed three of the four votes, and 34 of 46 decisions were right. Counted afterwards, the decisions of all four judges
were right 24 times of 28, and those of exactly three judges 10 times of 18. That was seen in the results and not said before them, so it shows nothing yet. Here it is said before.

## The questions

1. **scope 60** (`scope60.json`): the 60 published pairs of [`datasets/scope-60-en`](../../datasets/scope-60-en/). Does the source support the answer? Two options.
2. **grounding 60** (`grounding60.json`): the 60 published pairs of [`datasets/grounding-60-en`](../../datasets/grounding-60-en/). The same question with three options.

The right answer of an item is the label that most of the people chose, public since 9 December 2026 for scope 60 and since 5 December for grounding 60 (`people_counts.json` of each set). On G45 the people are tied, so it has
no right answer and is left out of every rate: 119 items count. The same four judges answered both sets before in another form, the vote first and the reason after it, asked once
([`attested-judge-4`](../attested-judge-4/), [`attested-judge-5`](../attested-judge-5/)). There, three or more agreed on 55 items of scope 60 and were right on 34, and on 53 of
the 59 of grounding 60 and were right on 33. All four agreed on 36 and 37, and were right on 28 and 25.

## What is said before the run

**Decisions of all four judges are right more often than decisions of exactly three.** Both kinds are counted over the 119 items, and compared with Fisher's exact test, one-sided. If p is
below 0.05, this folder says that it held. If not, it says that it did not show, whatever the two rates look like.

## What is counted

- Is each record the same file, byte for byte, on the three kinds of machine? If not, that is what will be written.
- For each question: how many items are decided, how many decisions are right, how many wrong, and how many items are not decided, for all decisions, for those of four votes and for those of three.
- The same for the answers asked once, as listed and turned.
- For each judge: right, wrong, and the votes lost because the answer turned with the options.
- The independent votes of the four on each question (`yoriai-measure-v2`).

Each question is run once for the record. If a machine breaks down, its part is run again; an answer that is there is not asked a second time to get a better one. The results go into this
folder as they are.
