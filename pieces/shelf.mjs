// SPDX-License-Identifier: Apache-2.0
// Where the lists and the numbers of the 240 answers are, for readers, the page's server and whoever puts them there. records/pieces-2/council.json
// names each answer with its fingerprints; the files themselves, some 260 GB, are those of four public releases, one for each judge.
export const AT = 'https://github.com/ogasurfproject-jpg/yoriai-numbers/releases/download/', MOST = 1.9e9          // a release takes a thousand files, each below 2 GiB

// The files of one answer. The numbers are one file, or more where they are longer than a release takes; no table is cut in two.
export function files (x) {
  const name = `${x.model}.${x.item}`, numbers = []; let at = 0
  for (const [bytes] of x.numbers.parts) { if (!numbers.length || numbers.at(-1).bytes + bytes > MOST) numbers.push({ name: `${name}.numbers.${numbers.length}`, at, bytes: 0 }); numbers.at(-1).bytes += bytes; at += bytes }
  return { release: `following-60-en-${judgeOf(x)}`, plan: `${name}.plan.json`, leaves: `${name}.leaves.bin`, words: `${name}.words.json`, numbers }
}

// An answer of council.json in the form of records/pieces-1/answer.json, with its parts named n0, n1
export function answerOf (c, x) {
  const { bundle, url, size, sha256 } = c.models[x.model]
  return { format: 'yoriai-pieces-answer-v1', answer: { bundle, seq: x.seq, item: x.item, model: x.model }, model: { url, size, sha256 }, pieces: x.pieces, multiplications: x.multiplications, plan_sha256: x.plan_sha256, leaves_sha256: x.leaves_sha256,
    numbers: { bytes: x.numbers.bytes, sha256: x.numbers.sha256, parts: files(x).numbers.map((n, i) => ({ name: `n${i}`, at: n.at, bytes: n.bytes })) } }
}
// how an answer is called in an address: granite/F07
export const judgeOf = (x) => x.model.split('-')[0]

// The text of the tokens and of the question, for people: nothing is checked against it. e: the exchange of the signed record
export function wordsOf (words, e) {
  const q = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(e.request_b64), (c) => c.charCodeAt(0)))).messages.at(-1).content, i = q.indexOf('\nItems:\n'), j = q.lastIndexOf('\n\nReply with JSON')
  return JSON.stringify({ words, question: i < 0 || j < 0 ? q : q.slice(i + 8, j) }) + '\n'
}
