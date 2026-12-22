// Natural language processing (chapter 23): language models over words and
// characters, segmentation, information retrieval, ciphers, HITS, grammars and parsing.

import { readFileSync, readdirSync } from 'node:fs';
import { PriorityQueue } from './utils.js';
import { CountingProbDist } from './learning.js';

// ______________________________________________________________________________
// Language models (section 23.1)

/** The words of a text: lowercase runs of letters and digits. */
export function words(text) { return text.toLowerCase().match(/[a-z0-9]+/g) ?? []; }

/** The words of a text in any alphabet: lowercase runs of letters, accented ones included. */
export function unicodeWords(text) { return text.toLowerCase().match(/\p{L}+/gu) ?? []; }

/** A canonical text: the words separated by single blanks. */
export function canonicalize(text) { return words(text).join(' '); }

/** A distribution over words (a CountingProbDist); samples(n) gives a random text of n words. */
export class UnigramWordModel extends CountingProbDist {
  samples(n, rng = Math.random) { return Array.from({ length: n }, () => this.sample(rng)).join(' '); }
}

/**
 * [Section 23.1.2] A distribution over the n-grams of a word sequence (arrays of n words),
 * with the conditional distributions P(w_n | w_1 ... w_n-1) in condProb.
 */
export class NgramWordModel extends CountingProbDist {
  constructor(n, observationSequence = [], defaultCount = 0) {
    super([], defaultCount);
    this.n = n;
    this.condProb = new Map();
    this.addSequence(observationSequence);
  }

  /** Count the last element of the n-gram given the others. */
  addCondProb(ngram) {
    const k = JSON.stringify(ngram.slice(0, -1));
    if (!this.condProb.has(k)) this.condProb.set(k, new CountingProbDist());
    this.condProb.get(k).add(ngram[ngram.length - 1]);
  }

  /** The conditional distribution of the next element given the n-1 previous ones (or undefined). */
  cond(context) { return this.condProb.get(JSON.stringify([...context])); }

  /** Add every n-gram of the sequence, with a sliding window. */
  addSequence(ws) {
    ws = [...ws];
    for (let i = 0; i + this.n <= ws.length; i++) {
      const t = ws.slice(i, i + this.n);
      this.add(t);
      this.addCondProb(t);
    }
  }

  /** A random text of nwords words: a random n-gram, then each word drawn given the n-1 before it. */
  samples(nwords, rng = Math.random) {
    const output = [...this.sample(rng)];
    while (output.length < nwords) {
      const dist = this.cond(output.slice(output.length - this.n + 1));
      if (!dist) break;
      output.push(dist.sample(rng));
    }
    return output.join(' ');
  }
}

/** [Section 23.1.3] An n-gram model over the characters of each word, a blank marking the start of a word. */
export class NgramCharModel extends NgramWordModel {
  addSequence(ws) {
    for (const w of ws) super.addSequence(' ' + w);
  }
}

/** The distribution of single characters over the words. */
export class UnigramCharModel extends NgramCharModel {
  constructor(observationSequence = [], defaultCount = 0) { super(1, observationSequence, defaultCount); }
  addSequence(ws) { for (const w of ws) for (const c of w) this.add(c); }
}

/**
 * [Section 23.1] Viterbi segmentation of a string without blanks into the most probable
 * sequence of words of the unigram model P; returns [words, probability].
 */
export function viterbiSegment(text, P) {
  const n = text.length, ws = ['', ...text], best = [1, ...new Array(n).fill(0)];
  for (let i = 0; i <= n; i++) {
    for (let j = 0; j < i; j++) {
      const w = text.slice(j, i), score = P.get(w) * best[i - w.length];
      if (score >= best[i]) { best[i] = score; ws[i] = w; }
    }
  }
  const sequence = [];
  for (let i = ws.length - 1; i > 0; i -= ws[i].length) sequence.unshift(ws[i]);
  return [sequence, best[n]];
}

// ______________________________________________________________________________
// Information retrieval (section 22.3 of the 3rd edition)

/**
 * [Section 22.3 of the 3rd edition] A simple information retrieval system: indexDocument(text, url) indexes a
 * document (its first line is the title), query(text, n) returns the n best [score, docid]
 * pairs, the score of a word being log(1 + count) / log(1 + document length).
 */
export class IRSystem {
  constructor(stopwords = 'the a of') {
    this.index = new Map();
    this.stopwords = new Set(words(stopwords));
    this.documents = [];
  }

  /** Index the text of a document. */
  indexDocument(text, url) {
    const title = text.slice(0, text.indexOf('\n')).trim(), docwords = words(text), docid = this.documents.length;
    this.documents.push({ title, url, nwords: docwords.length });
    for (const w of docwords) {
      if (this.stopwords.has(w)) continue;
      if (!this.index.has(w)) this.index.set(w, new Map());
      const m = this.index.get(w);
      m.set(docid, (m.get(docid) ?? 0) + 1);
    }
  }

  /** The n best [score, docid] pairs among the documents having the rarest query word. */
  query(text, n = 10) {
    const qwords = words(text).filter((w) => !this.stopwords.has(w));
    if (qwords.length === 0) return [];
    const size = (w) => this.index.get(w)?.size ?? 0;
    const shortest = qwords.reduce((a, b) => (size(b) < size(a) ? b : a));
    const docids = [...(this.index.get(shortest)?.keys() ?? [])];
    return docids.map((d) => [this.totalScore(qwords, d), d])
      .sort((a, b) => b[0] - a[0] || b[1] - a[1]).slice(0, n);
  }

  /** The score of a word in a document. */
  score(word, docid) {
    return Math.log(1 + (this.index.get(word)?.get(docid) ?? 0)) / Math.log(1 + this.documents[docid].nwords);
  }

  /** The sum of the scores of the words in a document. */
  totalScore(ws, docid) { return ws.reduce((s, w) => s + this.score(w, docid), 0); }
}

/** An IR system over the Unix manual pages of aima-data/MAN. */
export class UnixConsultant extends IRSystem {
  constructor() {
    super('how do i the a of');
    const dir = new URL('../aima-data/MAN/', import.meta.url);
    for (const f of readdirSync(dir).filter((f) => f.endsWith('.txt'))) {
      this.indexDocument(readFileSync(new URL(f, dir), 'utf8'), 'aima-data/MAN/' + f);
    }
  }
}

// ______________________________________________________________________________
// Ciphers

const alphabet = 'abcdefghijklmnopqrstuvwxyz';

/** Encode text with the code, a permutation of the alphabet (case is kept). */
export function encode(plaintext, code) {
  const from = alphabet + alphabet.toUpperCase(), to = code + code.toUpperCase();
  return [...plaintext].map((c) => { const i = from.indexOf(c); return i < 0 ? c : to[i]; }).join('');
}

/** Encode text with a shift cipher that moves each letter up by n. */
export function shiftEncode(plaintext, n) { return encode(plaintext, alphabet.slice(n) + alphabet.slice(0, n)); }

/** The rot13 cipher. */
export function rot13(plaintext) { return shiftEncode(plaintext, 13); }

/** The consecutive pairs of a string or of an array. */
export function bigrams(text) {
  const out = [];
  for (let i = 0; i + 1 < text.length; i++) out.push(text.slice(i, i + 2));
  return out;
}

/** Decode a shift cipher by trying the 26 shifts and keeping the one of most probable letter pairs. */
export class ShiftDecoder {
  constructor(trainingText) { this.P2 = new CountingProbDist(bigrams(canonicalize(trainingText)), 1); }

  score(plaintext) {
    return bigrams(plaintext).reduce((s, b) => s + Math.log(this.P2.get(b)), 0);
  }

  decode(ciphertext) {
    let best = null, bestScore = -Infinity;
    for (let i = 0; i < 26; i++) {
      const candidate = shiftEncode(ciphertext, i), s = this.score(candidate);
      if (s > bestScore) { bestScore = s; best = candidate; }
    }
    return best;
  }
}

/**
 * Decode a permutation (substitution) cipher by best-first search over partial maps from
 * cipher letters to plain letters, scored by word, letter and letter-pair probabilities.
 */
export class PermutationDecoder {
  constructor(trainingText) {
    const text = canonicalize(trainingText);
    this.Pwords = new UnigramWordModel(words(text));
    this.P1 = new UnigramWordModel(text);
    this.P2 = new CountingProbDist(bigrams(text));
  }

  /** The log probability of the text obtained with the partial code (unmapped letters kept). */
  score(code) {
    const text = [...this.ciphertext].map((c) => code.get(c) ?? c).join('');
    return words(text).reduce((s, w) => s + Math.log(this.Pwords.get(w) + 1e-20), 0) +
      [...text].reduce((s, c) => s + Math.log(this.P1.get(c) + 1e-5), 0) +
      bigrams(text).reduce((s, b) => s + Math.log(this.P2.get(b) + 1e-10), 0);
  }

  decode(ciphertext) {
    this.ciphertext = canonicalize(ciphertext);
    const domain = [...new Set(this.ciphertext.replace(/ /g, ''))];
    // the cipher letters are assigned by decreasing frequency
    domain.sort((a, b) => this.P1.count(b) - this.P1.count(a));
    const frontier = new PriorityQueue((node) => -node.score);
    frontier.push({ code: new Map(), score: this.score(new Map()) });
    while (frontier.length) {
      const { code } = frontier.pop();
      if (code.size >= domain.length) return [...this.ciphertext].map((c) => code.get(c) ?? c).join('');
      const cipherChar = domain[code.size], used = new Set(code.values());
      for (const plain of alphabet) {
        if (used.has(plain)) continue;
        const next = new Map(code).set(cipherChar, plain);
        frontier.push({ code: next, score: this.score(next) });
      }
    }
    return null;
  }
}

// ______________________________________________________________________________
// HITS (figure 22.1 of the 3rd edition)

/** A web page for HITS: its address, the addresses linking to it and from it, its hub and authority scores. */
export class Page {
  constructor(address, inlinks = [], outlinks = [], hub = 0, authority = 0) {
    Object.assign(this, { address, inlinks, outlinks, hub, authority });
  }
}

/** The pages of the index whose content contains every query word (ignoring case). */
export function relevantPages(query, pagesIndex, pagesContent) {
  const qs = query.toLowerCase().split(/\s+/).filter(Boolean);
  return new Map([...pagesIndex].filter(([addr]) => qs.every((q) => pagesContent.get(addr).toLowerCase().includes(q))));
}

/** The pages plus every page linking to them or linked from them. */
export function expandPages(pages, pagesIndex) {
  const expanded = new Map(pages);
  for (const page of pages.values()) {
    for (const addr of [...page.inlinks, ...page.outlinks]) if (!expanded.has(addr)) expanded.set(addr, pagesIndex.get(addr));
  }
  return expanded;
}

/** Divide the hub and the authority scores by their Euclidean norms over the pages; scores
 * that are all 0 (e.g., pages without links among them) are left at 0. */
export function normalizePages(pages) {
  const hub = Math.sqrt([...pages.values()].reduce((s, p) => s + p.hub ** 2, 0));
  const auth = Math.sqrt([...pages.values()].reduce((s, p) => s + p.authority ** 2, 0));
  for (const p of pages.values()) {
    if (hub > 0) p.hub /= hub;
    if (auth > 0) p.authority /= auth;
  }
}

/** Detects when the mean change of the hub and authority scores of the pages falls below 0.01. */
export class ConvergenceDetector {
  constructor() { this.previous = null; }

  detect(pages) {
    const current = [...pages.values()].map((p) => [p.hub, p.authority]);
    const prev = this.previous;
    this.previous = current;
    if (!prev || prev.length !== current.length) return false;
    const dh = current.reduce((s, [h], i) => s + Math.abs(h - prev[i][0]), 0) / current.length;
    const da = current.reduce((s, [, a], i) => s + Math.abs(a - prev[i][1]), 0) / current.length;
    return dh < 0.01 && da < 0.01;
  }
}

/**
 * [Figure 22.1 of the 3rd edition] HITS: hubs and authorities for a query: on the relevant pages and their
 * neighbours, alternately set each authority to the sum of the hubs linking to it and
 * each hub to the sum of the authorities it links to, normalizing, until convergence.
 * pagesIndex maps addresses to Page objects, pagesContent addresses to their text. When no
 * page is relevant the loop has nothing to update and the empty set of pages is returned.
 */
export function HITS(query, pagesIndex, pagesContent) {
  const pages = expandPages(relevantPages(query, pagesIndex, pagesContent), pagesIndex);
  if (!pages.size) return pages;
  for (const p of pages.values()) { p.authority = 1; p.hub = 1; }
  const convergence = new ConvergenceDetector();
  while (!convergence.detect(pages)) {
    const authority = new Map([...pages].map(([a, p]) => [a, p.authority]));
    const hub = new Map([...pages].map(([a, p]) => [a, p.hub]));
    for (const p of pages.values()) {
      p.authority = p.inlinks.filter((x) => hub.has(x)).reduce((s, x) => s + hub.get(x), 0);
      p.hub = p.outlinks.filter((x) => authority.has(x)).reduce((s, x) => s + authority.get(x), 0);
    }
    normalizePages(pages);
  }
  return pages;
}

// ______________________________________________________________________________
// Grammars (section 23.2)

/** Rules from strings such as {A: 'B C | D E'} to {A: [['B', 'C'], ['D', 'E']]}; an empty alternative is the empty string. */
export function Rules(rules) {
  return Object.fromEntries(Object.entries(rules).map(([lhs, rhs]) => [lhs, rhs.split('|').map((alt) => alt.trim().split(/\s+/).filter(Boolean))]));
}

/** A lexicon from strings such as {Article: 'the | a'} to {Article: ['the', 'a']}. */
export function Lexicon(rules) {
  return Object.fromEntries(Object.entries(rules).map(([lhs, rhs]) => [lhs, rhs.split('|').map((w) => w.trim())]));
}

/** [Section 23.2] A context-free grammar: rewrite rules and a lexicon. */
export class Grammar {
  constructor(name, rules, lexicon) {
    Object.assign(this, { name, rules, lexicon });
    this.categories = new Map();
    for (const [lhs, ws] of Object.entries(lexicon)) {
      for (const w of ws) this.categories.set(w, [...(this.categories.get(w) ?? []), lhs]);
    }
  }

  /** The right-hand sides that the category can be rewritten as. */
  rewritesFor(cat) { return this.rules[cat] ?? []; }

  /** Is the word of the category? */
  isa(word, cat) { return (this.categories.get(word) ?? []).includes(cat); }

  /** The rules X -> Y Z as [X, Y, Z] triples. */
  cnfRules() { return Object.entries(this.rules).flatMap(([X, rhss]) => rhss.map(([Y, Z]) => [X, Y, Z])); }

  /** A random sentence generated from the symbols in S. */
  generateRandom(S = 'S', rng = Math.random) {
    const pick = (xs) => xs[Math.floor(rng() * xs.length)];
    const rewrite = (tokens, into) => {
      for (const t of tokens) {
        if (t in this.rules) rewrite(pick(this.rules[t]), into);
        else if (t in this.lexicon) into.push(pick(this.lexicon[t]));
        else into.push(t);
      }
      return into;
    };
    return rewrite(S.split(/\s+/), []).join(' ');
  }
}

const parseProb = (alt) => {
  const parts = alt.trim().split(/\s+/);
  return [parts.slice(0, -1), Number(parts[parts.length - 1].slice(1, -1))];
};

/** Probabilistic rules from strings such as {A: 'B C [0.3] | D E [0.7]'}. */
export function ProbRules(rules) {
  return Object.fromEntries(Object.entries(rules).map(([lhs, rhs]) => [lhs, rhs.split('|').map(parseProb)]));
}

/** A probabilistic lexicon from strings such as {Article: 'the [0.5] | a [0.5]'}. */
export function ProbLexicon(rules) {
  return Object.fromEntries(Object.entries(rules).map(([lhs, rhs]) => [lhs, rhs.split('|').map((alt) => {
    const [ws, p] = parseProb(alt);
    return [ws[0], p];
  })]));
}

/** [Section 23.2] A probabilistic context-free grammar: every rule and word has a probability. */
export class ProbGrammar {
  constructor(name, rules, lexicon) {
    Object.assign(this, { name, rules, lexicon });
    this.categories = new Map();
    for (const [lhs, ws] of Object.entries(lexicon)) {
      for (const [w, p] of ws) this.categories.set(w, [...(this.categories.get(w) ?? []), [lhs, p]]);
    }
  }

  rewritesFor(cat) { return this.rules[cat] ?? []; }

  isa(word, cat) { return (this.categories.get(word) ?? []).some(([c]) => c === cat); }

  /** The rules X -> Y Z [p] as [X, Y, Z, p]. */
  cnfRules() { return Object.entries(this.rules).flatMap(([X, rhss]) => rhss.map(([[Y, Z], p]) => [X, Y, Z, p])); }

  /** A random sentence from S and its probability, as [sentence, probability]. */
  generateRandom(S = 'S', rng = Math.random) {
    const choose = (choices) => {
      let r = rng() * choices.reduce((s, [, w]) => s + w, 0);
      for (const c of choices) { r -= c[1]; if (r <= 0) return c; }
      return choices[choices.length - 1];
    };
    const into = [[], 1];
    const rewrite = (tokens) => {
      for (const t of tokens) {
        if (t in this.rules) { const [rhs, p] = choose(this.rules[t]); into[1] *= p; rewrite(rhs); }
        else if (t in this.lexicon) { const [w, p] = choose(this.lexicon[t]); into[0].push(w); into[1] *= p; }
        else into[0].push(t);
      }
    };
    rewrite(S.split(/\s+/));
    return [into[0].join(' '), into[1]];
  }
}

/** [Section 23.2] The grammar and the lexicon of the language E0. */
export const E0 = new Grammar('E0',
  Rules({
    S: 'NP VP | S Conjunction S',
    NP: 'Pronoun | Name | Noun | Article Noun | Digit Digit | NP PP | NP RelClause',
    VP: 'Verb | VP NP | VP Adjective | VP PP | VP Adverb',
    PP: 'Preposition NP',
    RelClause: 'That VP',
  }),
  Lexicon({
    Noun: 'stench | breeze | glitter | nothing | wumpus | pit | pits | gold | east',
    Verb: 'is | see | smell | shoot | fell | stinks | go | grab | carry | kill | turn | feel',
    Adjective: 'right | left | east | south | back | smelly',
    Adverb: 'here | there | nearby | ahead | right | left | east | south | back',
    Pronoun: 'me | you | I | it',
    Name: 'John | Mary | Boston | Aristotle',
    Article: 'the | a | an',
    Preposition: 'to | in | on | near',
    Conjunction: 'and | or | but',
    Digit: '0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9',
    That: 'that',
  }));

/** A small grammar for testing. */
export const E_ = new Grammar('E_',
  Rules({ S: 'NP VP', NP: 'Art N | Pronoun', VP: 'V NP' }),
  Lexicon({ Art: 'the | a', N: 'man | woman | table | shoelace | saw', Pronoun: 'I | you | it', V: 'saw | liked | feel' }));

/** The probabilistic version of E0 (not in Chomsky normal form). */
export const E_Prob = new ProbGrammar('E_Prob',
  ProbRules({
    S: 'NP VP [0.6] | S Conjunction S [0.4]',
    NP: 'Pronoun [0.2] | Name [0.05] | Noun [0.2] | Article Noun [0.15] | Article Adjs Noun [0.1] | Digit [0.05] '
      + '| NP PP [0.15] | NP RelClause [0.1]',
    VP: 'Verb [0.3] | VP NP [0.2] | VP Adjective [0.25] | VP PP [0.15] | VP Adverb [0.1]',
    Adjs: 'Adjective [0.5] | Adjective Adjs [0.5]',
    PP: 'Preposition NP [1]',
    RelClause: 'RelPro VP [1]',
  }),
  ProbLexicon({
    Verb: 'is [0.5] | say [0.3] | are [0.2]',
    Noun: 'robot [0.4] | sheep [0.4] | fence [0.2]',
    Adjective: 'good [0.5] | new [0.2] | sad [0.3]',
    Adverb: 'here [0.6] | lightly [0.1] | now [0.3]',
    Pronoun: 'me [0.3] | you [0.4] | he [0.3]',
    RelPro: 'that [0.5] | who [0.3] | which [0.2]',
    Name: 'john [0.4] | mary [0.4] | peter [0.2]',
    Article: 'the [0.5] | a [0.25] | an [0.25]',
    Preposition: 'to [0.4] | in [0.3] | at [0.3]',
    Conjunction: 'and [0.5] | or [0.2] | but [0.3]',
    Digit: '0 [0.35] | 1 [0.35] | 2 [0.3]',
  }));

/** A probabilistic grammar in Chomsky normal form. */
export const E_Prob_Chomsky = new ProbGrammar('E_Prob_Chomsky',
  ProbRules({ S: 'NP VP [1]', NP: 'Article Noun [0.6] | Adjective Noun [0.4]', VP: 'Verb NP [0.5] | Verb Adjective [0.5]' }),
  ProbLexicon({
    Article: 'the [0.5] | a [0.25] | an [0.25]',
    Noun: 'robot [0.4] | sheep [0.4] | fence [0.2]',
    Adjective: 'good [0.5] | new [0.2] | sad [0.3]',
    Verb: 'is [0.5] | say [0.3] | are [0.2]',
  }));

/** A probabilistic grammar in Chomsky normal form with an ambiguous prepositional attachment. */
export const E_Prob_Chomsky_ = new ProbGrammar('E_Prob_Chomsky_',
  ProbRules({ S: 'NP VP [1]', NP: 'NP PP [0.4] | Noun Verb [0.6]', PP: 'Preposition NP [1]', VP: 'Verb NP [0.7] | VP PP [0.3]' }),
  ProbLexicon({ Noun: 'astronomers [0.18] | eyes [0.32] | stars [0.32] | telescopes [0.18]', Verb: "saw [0.5] | '' [0.5]", Preposition: 'with [1]' }));

/**
 * [Exercise 23.10] A Grammar or a ProbGrammar in Chomsky normal form, where every rule is
 * X -> Y Z or X -> word and the start symbol never occurs on a right-hand side, in the five
 * steps of the exercise: (a) a new start symbol S' takes the place of S and S -> S' is added;
 * (b) empty right-hand sides are not supported; (c) a word inside a longer right-hand side
 * becomes a symbol W_word -> word; (d) each unit rule X -> Y is replaced by X -> rhs for every
 * Y -> rhs, multiplying the probabilities (a cycle of unit rules is skipped in a Grammar and
 * rejected in a ProbGrammar); (e) X -> Y Z ... is split into X -> Y Z' and Z' -> Z ..., the new
 * symbol named after the symbols it stands for. Symbols the start no longer reaches are dropped.
 */
export function toCnfGrammar(grammar, start = 'S') {
  const probabilistic = grammar instanceof ProbGrammar;
  let rules = Object.entries(grammar.rules).flatMap(([lhs, alts]) => alts.map((alt) => (probabilistic ? [lhs, alt[0], alt[1]] : [lhs, alt, 1])));
  const lexicon = Object.entries(grammar.lexicon).flatMap(([cat, ws]) => ws.map((w) => (probabilistic ? [cat, w[0], w[1]] : [cat, w, 1])));
  const names = new Set([...Object.keys(grammar.rules), ...Object.keys(grammar.lexicon)]);
  const fresh = (name) => { while (names.has(name)) name += "'"; names.add(name); return name; };
  // (a) a new start symbol, which then occurs only on the left-hand side of S -> S'
  const newStart = fresh(`${start}'`), rename = (x) => (x === start ? newStart : x);
  rules = rules.map(([lhs, rhs, p]) => [rename(lhs), rhs.map(rename), p]);
  lexicon.forEach((entry) => { entry[0] = rename(entry[0]); });
  rules.push([start, [newStart], 1]);
  // (b) no empty right-hand sides
  if (rules.some(([, rhs]) => !rhs.length)) throw new Error('rules with an empty right-hand side are not supported');
  // (c) words only in rules of the form X -> word
  const categories = new Set([...rules.map(([lhs]) => lhs), ...lexicon.map(([cat]) => cat)]), wordSymbols = new Map();
  rules = rules.flatMap(([lhs, rhs, p]) => {
    if (rhs.length === 1 && !categories.has(rhs[0])) { lexicon.push([lhs, rhs[0], p]); return []; }
    for (const x of rhs) {
      if (!categories.has(x) && !wordSymbols.has(x)) { wordSymbols.set(x, fresh(`W_${x}`)); lexicon.push([wordSymbols.get(x), x, 1]); }
    }
    return [[lhs, rhs.map((x) => wordSymbols.get(x) ?? x), p]];
  });
  // (d) no unit rules X -> Y: X takes the rules and the words of every Y it reaches
  const units = new Map();
  for (const [lhs, rhs, p] of rules) if (rhs.length === 1) units.set(lhs, [...(units.get(lhs) ?? []), [rhs[0], p]]);
  const reach = (X, p, chain, out) => {
    for (const [Y, q] of units.get(X) ?? []) {
      if (chain.has(Y)) {
        if (probabilistic) throw new Error(`a cycle of unit rules through ${Y}`);
        continue;
      }
      out.push([Y, p * q]);
      reach(Y, p * q, new Set([...chain, Y]), out);
    }
    return out;
  };
  const add = (m, k, v) => m.set(k, (m.get(k) ?? 0) + v);
  const merged = new Map(), words = new Map();
  for (const X of new Set([...rules.map(([lhs]) => lhs), ...lexicon.map(([cat]) => cat)])) {
    for (const [Y, q] of [[X, 1], ...reach(X, 1, new Set([X]), [])]) {
      for (const [lhs, rhs, p] of rules) if (lhs === Y && rhs.length > 1) add(merged, JSON.stringify([X, rhs]), q * p);
      for (const [cat, word, p] of lexicon) if (cat === Y) add(words, JSON.stringify([X, word]), q * p);
    }
  }
  // (e) binary right-hand sides, sharing the new symbol of a common tail
  const tails = new Map(), binary = new Map();
  const tailSymbol = (tail) => {
    const k = JSON.stringify(tail);
    if (!tails.has(k)) {
      tails.set(k, fresh(tail.join('_')));
      add(binary, JSON.stringify([tails.get(k), [tail[0], tail.length === 2 ? tail[1] : tailSymbol(tail.slice(1))]]), 1);
    }
    return tails.get(k);
  };
  for (const [k, p] of merged) {
    const [lhs, rhs] = JSON.parse(k);
    add(binary, JSON.stringify([lhs, rhs.length === 2 ? rhs : [rhs[0], tailSymbol(rhs.slice(1))]]), p);
  }
  // keep only what the start symbol reaches
  const entries = [...binary].map(([k, p]) => [...JSON.parse(k), p]), reachable = new Set([start]), frontier = [start];
  while (frontier.length) {
    const X = frontier.pop();
    for (const [lhs, rhs] of entries) if (lhs === X) for (const x of rhs) if (!reachable.has(x)) { reachable.add(x); frontier.push(x); }
  }
  const newRules = {}, newLexicon = {};
  for (const [lhs, rhs, p] of entries) if (reachable.has(lhs)) (newRules[lhs] ??= []).push(probabilistic ? [rhs, p] : rhs);
  for (const [k, p] of words) {
    const [cat, word] = JSON.parse(k);
    if (reachable.has(cat)) (newLexicon[cat] ??= []).push(probabilistic ? [word, p] : word);
  }
  return probabilistic ? new ProbGrammar(`${grammar.name} (CNF)`, newRules, newLexicon) : new Grammar(`${grammar.name} (CNF)`, newRules, newLexicon);
}

// ______________________________________________________________________________
// Parsing (section 23.3)

/**
 * [Section 23.3] A chart parser (Earley style): parses(words) returns the edges
 * [0, n, S, found, []] spanning the whole input. Edges are [start, end, lhs, found, expects].
 */
export class Chart {
  constructor(grammar) { this.grammar = grammar; }

  parses(ws, S = 'S') {
    if (typeof ws === 'string') ws = ws.split(/\s+/);
    this.parse(ws, S);
    return this.chart[ws.length].filter(([i, , lhs, , expects]) => i === 0 && lhs === S && expects.length === 0)
      .map(([i, j, , found]) => [i, j, S, found, []]);
  }

  parse(ws, S = 'S') {
    this.chart = Array.from({ length: ws.length + 1 }, () => []);
    this.seen = Array.from({ length: ws.length + 1 }, () => new Set());
    this.addEdge([0, 0, 'S_', [], [S]]);
    ws.forEach((w, i) => this.scanner(i, w));
    return this.chart;
  }

  addEdge(edge) {
    const [, end, , , expects] = edge, k = JSON.stringify(edge);
    if (this.seen[end].has(k)) return;
    this.seen[end].add(k);
    this.chart[end].push(edge);
    if (expects.length === 0) this.extender(edge); else this.predictor(edge);
  }

  scanner(j, word) {
    for (const [i, , A, alpha, Bb] of [...this.chart[j]]) {
      if (Bb.length && this.grammar.isa(word, Bb[0])) this.addEdge([i, j + 1, A, [...alpha, [Bb[0], word]], Bb.slice(1)]);
    }
  }

  predictor([i, j, A, alpha, Bb]) {
    const B = Bb[0];
    if (B in this.grammar.rules) for (const rhs of this.grammar.rewritesFor(B)) this.addEdge([j, j, B, [], rhs]);
    // B already derived the empty string at j: move over it
    for (const edge of [...this.chart[j]]) {
      if (edge[0] === j && edge[2] === B && edge[4].length === 0) this.addEdge([i, j, A, [...alpha, edge], Bb.slice(1)]);
    }
  }

  extender(edge) {
    const [j, k, B] = edge;
    for (const [i, , A, alpha, B1b] of [...this.chart[j]]) {
      if (B1b.length && B === B1b[0]) this.addEdge([i, k, A, [...alpha, edge], B1b.slice(1)]);
    }
  }
}

/**
 * [Figure 23.5] CYK parsing for a probabilistic grammar in Chomsky normal form: returns a
 * Map from `${X},${start},${length}` to the probability of the best parse of the span as X.
 */
export function CYKParse(ws, grammar) {
  const N = ws.length, P = new Map(), get = (X, s, l) => P.get(`${X},${s},${l}`) ?? 0;
  ws.forEach((w, i) => { for (const [X, p] of grammar.categories.get(w) ?? []) P.set(`${X},${i},1`, p); });
  for (let length = 2; length <= N; length++) {
    for (let start = 0; start + length <= N; start++) {
      for (let len1 = 1; len1 < length; len1++) {
        const len2 = length - len1;
        for (const [X, Y, Z, p] of grammar.cnfRules()) {
          const v = get(Y, start, len1) * get(Z, start + len1, len2) * p;
          if (v > get(X, start, length)) P.set(`${X},${start},${length}`, v);
        }
      }
    }
  }
  return P;
}

/**
 * [Section 23.3] The probability P(ws) that the ProbGrammar assigns to the sentence ws, summed
 * over all its parse trees with root S, by the inside algorithm: the dynamic program of CYKParse
 * with a sum in place of the max, so that P(X, start, length) is the probability that X derives
 * the length words from start on. A grammar that is not in Chomsky normal form is first converted
 * with toCnfGrammar, which keeps the probability of every sentence.
 */
export function insideProbability(ws, grammar, S = 'S') {
  const isCnf = Object.values(grammar.rules).every((alts) => alts.every(([rhs]) => rhs.length === 2
    && rhs.every((x) => x in grammar.rules || x in grammar.lexicon)));
  if (!isCnf) grammar = toCnfGrammar(grammar, S);
  const N = ws.length, P = new Map(), get = (X, s, l) => P.get(`${X},${s},${l}`) ?? 0;
  const add = (X, s, l, p) => P.set(`${X},${s},${l}`, get(X, s, l) + p);
  ws.forEach((w, i) => { for (const [X, p] of grammar.categories.get(w) ?? []) add(X, i, 1, p); });
  const rules = grammar.cnfRules();
  for (let length = 2; length <= N; length++) {
    for (let start = 0; start + length <= N; start++) {
      for (let len1 = 1; len1 < length; len1++) {
        const len2 = length - len1;
        for (const [X, Y, Z, p] of rules) add(X, start, length, get(Y, start, len1) * get(Z, start + len1, len2) * p);
      }
    }
  }
  return get(S, 0, N);
}

/** All the [i, j, k] with i <= j < k covering the spans of 2 to N words (1-based). */
export function* subspan(N) {
  for (let length = 2; length <= N; length++) {
    for (let i = 1; i <= N + 1 - length; i++) {
      const k = i + length - 1;
      for (let j = i; j < k; j++) yield [i, j, k];
    }
  }
}

/** A parse tree: a root label and leaves that are words or subtrees. */
export class Tree {
  constructor(root, ...leaves) { this.root = root; this.leaves = leaves; }
}

/** Read a tree in the bracketed notation of the Penn Treebank, such as '(S (NP I) (VP saw (NP it)))'. */
export function parseTreebank(text) {
  const tokens = text.replace(/\(/g, ' ( ').replace(/\)/g, ' ) ').trim().split(/\s+/);
  const read = (i) => {
    if (tokens[i] !== '(') throw new Error('a tree starts with (');
    const root = tokens[i + 1], children = [];
    i += 2;
    while (tokens[i] !== ')') {
      if (tokens[i] === '(') { const [child, next] = read(i); children.push(child); i = next; }
      else children.push(tokens[i++]);
    }
    return [new Tree(root, ...children), i + 1];
  };
  const [tree, end] = read(0);
  if (end !== tokens.length) throw new Error('text after the end of the tree');
  return tree;
}

/** The words of a tree, left to right, without the traces such as *-1. */
export function treeWords(tree) {
  return tree.leaves.flatMap((leaf) => (leaf instanceof Tree ? treeWords(leaf) : leaf.startsWith('*') ? [] : [leaf]));
}

/** Map the index n of every trace *-n to the words of the constituent labelled -n. */
export function treeTraces(tree) {
  const labelled = {}, traces = new Set();
  const visit = (t) => {
    const m = /^(.+)-(\d+)$/.exec(t.root);
    if (m) labelled[m[2]] = treeWords(t);
    for (const leaf of t.leaves) {
      if (leaf instanceof Tree) visit(leaf);
      else if (leaf.startsWith('*-')) traces.add(leaf.slice(2));
    }
  };
  visit(tree);
  return Object.fromEntries([...traces].sort().filter((n) => n in labelled).map((n) => [n, labelled[n]]));
}

/**
 * [Figure 23.8] The annotated Penn Treebank tree of "Her eyes were glazed as if she didn't
 * hear or even see him.", the traces *-2 and *-1 standing for [NP-2 Her eyes] and [NP-1 him].
 */
export const sentenceTree = parseTreebank(`
(S (NP-2 Her eyes)
   (VP were
       (VP glazed
           (NP *-2)
           (SBAR-ADV as if
               (S (NP she)
                  (VP did n't
                      (VP (VP hear (NP *-1))
                          or
                          (VP (ADVP even) see (NP *-1))
                          (NP-1 him)))))))
   .)`);

/**
 * [Section 23.3] Parsing as search: states are sequences of words and categories; the actions
 * first replace each word by one of its categories, then a span matching the right-hand side
 * of a rule by its left-hand side; the goal is [goal].
 */
export class TextParsingProblem {
  constructor(initial, grammar, goal = 'S') {
    Object.assign(this, { initial, grammar, goal });
    this.combinations = new Map();
    for (const [lhs, rhss] of Object.entries(grammar.rules)) {
      for (const rhs of rhss) {
        const k = rhs.join(' ');
        this.combinations.set(k, [...(this.combinations.get(k) ?? []), lhs]);
      }
    }
  }

  actions(state) {
    const actions = [], categories = this.grammar.categories;
    state.forEach((word, i) => {
      for (const X of categories.get(word) ?? []) actions.push(state.map((w, j) => (j === i ? (Array.isArray(X) ? X[0] : X) : w)));
    });
    if (actions.length === 0) {
      for (let start = 0; start < state.length; start++) {
        for (let end = start; end <= state.length; end++) {
          for (const c of this.combinations.get(state.slice(start, end).join(' ')) ?? []) {
            actions.push([...state.slice(0, start), c, ...state.slice(end)]);
          }
        }
      }
    }
    return actions;
  }

  result(state, action) { return action; }

  goalTest(state) { return state.length === 1 && state[0] === this.goal; }

  h(state) { return state.length; }
}

/** Bottom-up parsing by A* search: the goal symbol if the words form a sentence, else false. */
export function astarSearchParsing(ws, grammar) {
  const problem = new TextParsingProblem(ws, grammar, 'S');
  const frontier = new PriorityQueue(([cost]) => cost), explored = new Set();
  frontier.push([ws.length + problem.h(ws), ws]);
  while (frontier.length) {
    const [, state] = frontier.pop();
    for (const action of problem.actions(state)) {
      const next = problem.result(state, action);
      if (problem.goalTest(next)) return problem.goal;
      const k = next.join(' ');
      if (!explored.has(k)) { explored.add(k); frontier.push([next.length + problem.h(next), next]); }
    }
  }
  return false;
}

/** Bottom-up parsing by beam search keeping the b shortest states: the goal symbol, or false. */
export function beamSearchParsing(ws, grammar, b = 3) {
  const problem = new TextParsingProblem(ws, grammar, 'S');
  let frontier = [ws];
  while (frontier.length) {
    if (frontier.some((s) => problem.goalTest(s))) return problem.goal;
    const next = new Map();
    for (const state of frontier) {
      for (const action of problem.actions(state)) {
        const s = problem.result(state, action);
        if (s.join(' ') !== state.join(' ')) next.set(s.join(' '), s);
      }
    }
    frontier = [...next.values()].sort((x, y) => x.length - y.length || (x.join(' ') < y.join(' ') ? -1 : 1)).slice(0, b);
  }
  return false;
}
