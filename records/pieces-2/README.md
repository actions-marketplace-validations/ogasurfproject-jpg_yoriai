# The 240 answers behind one number, all in pieces

[`chain-1`](../chain-1/) follows the number 2.067 to 240 votes, and each vote to an answer that a locked machine signed
([`attested-judge-3`](../attested-judge-3/)): sixty questions, four small judges of four makers. [`pieces-1`](../pieces-1/) cut one of these answers into pieces.
Here are all 240, in 3,519,349 pieces.

| Judge | Answers | Pieces | In one answer | Multiplications | The numbers |
|---|---|---|---|---|---|
| Gemma 4 E2B | 60 | 279,462 | 4,207 to 6,229 | 21 trillion | 38 GB |
| Granite 4.2 3B | 60 | 1,130,924 | 16,661 to 19,005 | 89 trillion | 84 GB |
| Ministral 3 3B | 60 | 857,323 | 13,153 to 15,308 | 84 trillion | 69 GB |
| Qwen3 4B | 60 | 1,251,640 | 19,078 to 21,752 | 102 trillion | 95 GB |
| all four | 240 | 3,519,349 | | 296 trillion | 286 GB |

| File | What |
|---|---|
| `council.json` | for each answer: the question, the record that was signed, how many pieces, and the SHA-256 of its list of steps, of its list of pieces, and of its numbers, whole and in the parts they are kept in. For each judge: the maker's file |
| `machines.json` | which machines did it, and how long it took them |

## Who did it

Four kinds of machine at GitHub, on 29 December 2026 (UTC), each from the makers' files alone: three judges in [one run](https://github.com/ogasurfproject-jpg/yoriai/actions/runs/52413521889)
at commit `1c414dc`, Gemma in [another](https://github.com/ogasurfproject-jpg/yoriai/actions/runs/52500531445) at commit `1859aae`, because the way it is cut was made better after the first run. Linux on both processors and Windows gave all 240 answers once more, the same as they were signed
down to the fingerprint of the logits, wrote the numbers between the steps down, and did every piece again. macOS did so for 225. For the other 15, all of them Gemma's, GitHub had no Mac free for us; they are
to be added here when it has one. Whatever two machines both did, they wrote down the same.

| Machine | Answers | Pieces with the recorded bits | Giving the answers | Doing the pieces |
|---|---|---|---|---|
| macOS, arm64 | 225 | 3,450,726 | 13.0 h | 6.3 h |
| Linux, arm64 | 240 | 3,519,349 | 18.2 h | 10.5 h |
| Linux, x64 | 240 | 3,519,349 | 15.4 h | 13.7 h |
| Windows, x64 | 240 | 3,519,349 | 14.8 h | 13.9 h |

The hours are added up over all machines of a kind, one or two answers at a time.

## Do it again

```
node pieces/council.mjs --check                                             the list against the signed answers (in a clone, a second)
node pieces/council.mjs granite-4.2-3b-q4_k_m 7/60 work report.json         one answer, every piece, from the maker's file (minutes, 6 GB of disk)
```

`report.json` then holds the fingerprints of that answer as your computer wrote them, to compare with the line of `council.json`.

## What this does not show

- That the answers are right. The majority of the four was right on 53% of these questions.
- That the list of steps leaves nothing out is not signed by anybody. The judge's program writes it, and whoever has the maker's file can write it again.
- The machines were GitHub's, started by us. What other people found is in [`VERIFIED.md`](../../VERIFIED.md#pieces-done-on-other-peoples-devices).
