# A council anybody can count again

`yoriai-council-v1`. You write a question, with the options and the matters to be decided. Four open judges from four makers (Mistral AI,
IBM, Alibaba, Google) answer it on your computer, each without seeing the others. Out comes a record with every answer, every
vote and every decision, and the record has a fingerprint, 64 digits long.

The record is a function of the question. Whoever puts the same question to the same judges, on whatever computer, gets the same
file, byte for byte, and so the same 64 digits. A decision made this way can be counted again by the people it is about. They
need not believe the person who asked, or us, or a company that runs a server, because there is no server.

```
npx yoriai council --new > question.json            a question to start from: twelve small disputes about house rules
npx yoriai council question.json                    ask the council; writes council-<fingerprint>.json
npx yoriai council question.json --expect 64DIGITS  count again: is it the record somebody else has?
npx yoriai council --check RECORD.json --draw 5     a record of somebody else: five of its answers, drawn here, asked again
```

The models are fetched once from their makers, about 10 GB together, and used only when their SHA-256 is the pinned one. It needs
Node.js 24 and about 5 GB of free memory. On a GitHub machine with four cores the four judges take about nine minutes for one item, one after the other. `--only ministral,granite` asks fewer judges, and that is another council with
another record.

Many items take long, and the work can be divided. `npx yoriai council part qwen3 question.json part-q2.json --share 2/6` asks one judge a sixth of
the items, and `npx yoriai council join question.json part-*.json` makes the record from all the parts. `npx yoriai council shares question.json` says
into how many shares of about 75 minutes the work of one judge goes. However it is divided, and whoever does it, the record is the same file. So the
people a question is about can count it together, each a share. Two parts that give different answers to the same request are not joined.

Without such a computer, [open an issue with the form "Ask the council"](https://github.com/ogasurfproject-jpg/yoriai/issues/new?template=council.yml). After one of us has looked at it, two kinds of GitHub's machines
ask the judges, and the decisions and the fingerprint come as a comment (`council-issue.yml`). The issue is public, and so is the record.

The first council is in [`records/council-1/`](records/council-1/): the same record on three kinds of machine, seven of twelve disputes decided, six of them rightly.

## 1. The question

A JSON file with `format` (`yoriai-council-question-v1`), `question`, `options` (2 to 8, each an id and its meaning) and `items` (1 to
200, each an id such as `Q01` and a text), and, if you like, a `title`, which the judges are not shown, and a `purpose` that says how to
judge. Any other part is refused. The fingerprint of a question is the SHA-256 of these parts in this order as JSON without
spaces, so the layout of the file does not matter and every character inside a text does.

Refused are also control characters, half characters, and marks that a model reads as a change of speaker, such as `<|im_start|>` or
`[/INST]`. Without that rule the text of an item could speak to the judges as somebody else.

## 2. What a judge is sent

One item at a time, with the question, the purpose and the options, and nothing about the other items or the other judges. The
judge gives its reason first and then its vote, as JSON whose form is enforced while it writes. The likeliest word is always taken;
nothing is drawn by chance.

Every item is asked twice, the second time with the options in the opposite order. **A judge whose answer turns with the order of
the options has no vote on that item.** A vote should come from the matter, not from which option was named first.

The bytes that are sent are fixed for good within v1. `portable/council_test.mjs` holds their hash.

## 3. What is decided

An option is decided when more than half of all judges voted for it, those without a vote included in the count. With four
judges that takes three. Everything else is `no decision`, and the record says so instead of picking a side.

## 4. The record

`question_sha256` and the question; the judges, each with the maker's address, the size and SHA-256 of its file and the SHA-256 of the
engine; the decisions with their counts; the votes; and all answers, each with the SHA-256 of the request, the text, the tokens, and
the SHA-256 of the bits of every number the tokens were chosen from. There is no time in it, no name and no machine, because those
differ between two people who count the same votes.

The engine is the portable judge ([`portable/README.md`](portable/README.md)): WebAssembly, whose arithmetic has one result on every
processor. `council.yml` lets machines that have nothing in common count the same question and compares the fingerprints.

`--check` works the votes and decisions out again from the answers in the record, so a changed vote shows at once. Then it draws
answers and asks them again. Someone who made up `m` of `n` answers is caught by `d` draws with the probability `1 - (1 - m/n)^d`, and by a full
count for certain.

## 5. What it does not show

- **That a decision is right.** It shows that these judges said it. They are small models and err, often together; four of them are
  not four independent judgements, and `yoriai measure` says how many they are. Do not leave a decision about a person to them.
- **That it was the only question.** Whoever asks can try several wordings and show one. Fix the question first: publish its
  fingerprint, or agree on the file, before anybody asks.
- **That nobody wrote to the judges.** The judges are told that an item is material and not an instruction. A text can still try to
  talk them round. The text is in the record, for everybody to read.
- **Anything about closed models.** Which model answers behind a company's service cannot be counted again by anyone else.

An item, with the question and the options, has to fit into 4,096 tokens together with the answer: about 2,000 English words.
