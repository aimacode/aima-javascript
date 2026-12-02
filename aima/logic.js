// Propositional and first-order logic (Chapters 7-9): expressions, knowledge bases, entailment
// by truth tables, resolution, chaining, DPLL, CDCL and WalkSAT, the hybrid wumpus agent,
// SATPlan, unification and first-order inference.

import { argmax, PriorityQueue } from './utils.js';
import { parseNeighbors } from './csp.js';

const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

/** A seeded pseudo-random generator of numbers in [0, 1) (mulberry32), for reproducible runs. */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ______________________________________________________________________________
// Expressions

const strCache = new WeakMap();
const IDENT = /^[A-Za-z_][A-Za-z0-9_]*$/;

/** A logical or mathematical expression: an operator op (a string) applied to 0 or more args
 * (expressions or numbers); a symbol is an Expr with no args. */
export class Expr {
  constructor(op, ...args) { this.op = String(op); this.args = args; }
  /** f.call(x, y) is the term f(x, y), for a symbol f. */
  call(...args) {
    if (this.args.length) throw new Error('Can only do a call for a Symbol, not an Expr');
    return new Expr(this.op, ...args);
  }
  and(rhs) { return new Expr('&', this, rhs); }
  or(rhs) { return new Expr('|', this, rhs); }
  not() { return new Expr('~', this); }
  implies(rhs) { return new Expr('==>', this, rhs); }
  equiv(rhs) { return new Expr('<=>', this, rhs); }
  toString() {
    let s = strCache.get(this);
    if (s === undefined) {
      const args = this.args.map(String);
      if (IDENT.test(this.op)) s = args.length ? `${this.op}(${args.join(', ')})` : this.op;
      else if (args.length === 1) s = this.op + args[0];
      else s = '(' + args.join(` ${this.op} `) + ')';
      strCache.set(this, s);
    }
    return s;
  }
}

/** A symbol: an Expr with no args. */
export function symbol(name) { return new Expr(name); }

/** The symbols of a comma or space separated string of names. */
export function symbols(names) { return names.replace(/,/g, ' ').split(/\s+/).filter(Boolean).map(symbol); }

/** A string that is the same for equal expressions (used to key sets, models and substitutions). */
export function key(x) { return x instanceof Expr ? x.toString() : `#${typeof x}:${x}`; }

/** Structural equality of expressions (and of arrays of them). */
export function equal(a, b) {
  if (a === b) return true;
  if (a instanceof Expr && b instanceof Expr) {
    return a.op === b.op && a.args.length === b.args.length && a.args.every((x, i) => equal(x, b.args[i]));
  }
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((x, i) => equal(x, b[i]));
  return false;
}

/** The distinct expressions of xs, in order of first appearance. */
export function unique(xs) {
  const m = new Map();
  for (const x of xs) if (!m.has(key(x))) m.set(key(x), x);
  return [...m.values()];
}

const removeAll = (x, xs) => xs.filter((y) => !equal(x, y));

/** x and all its subexpressions, depth first. */
export function* subexpressions(x) {
  yield x;
  if (x instanceof Expr) for (const a of x.args) yield* subexpressions(a);
}

const TOKEN = /\s*(==>|<==|<=>|\*\*|\/\/|<<|>>|[A-Za-z_][A-Za-z0-9_]*|\d+\.?\d*(?:[eE][-+]?\d+)?|\.\d+|[()&|~^+\-*/%@,])/y;

/** Parse a string into an Expr with the precedence of aima-python, where ==>, <== and <=> bind
 * like | (so 'A ==> B | C' is '((A ==> B) | C)'); identifiers become symbols, 'F(x, y)' a term,
 * and a top-level comma list an array. An Expr or a number is returned unchanged. */
export function expr(x) {
  if (typeof x !== 'string') return x;
  const toks = [];
  TOKEN.lastIndex = 0;
  let m, pos = 0;
  while (pos < x.length && (m = TOKEN.exec(x))) { toks.push(m[1]); pos = TOKEN.lastIndex; }
  if (x.slice(pos).trim()) throw new SyntaxError(`Cannot parse ${x}`);
  let i = 0;
  const peek = () => toks[i];
  const expect = (t) => { if (toks[i] !== t) throw new SyntaxError(`Expected ${t} in ${x}`); i++; };
  const binary = (ops, next) => () => {
    let left = next();
    while (ops.includes(peek())) { const op = toks[i++]; left = new Expr(op, left, next()); }
    return left;
  };
  const list = () => {
    const items = [orExpr()];
    while (peek() === ',') { i++; items.push(orExpr()); }
    return items.length === 1 ? items[0] : items;
  };
  const primary = () => {
    const t = toks[i++];
    if (t === undefined) throw new SyntaxError(`Unexpected end of ${x}`);
    if (t === '(') { const e = list(); expect(')'); return e; }
    if (/^[\d.]/.test(t)) return Number(t);
    if (IDENT.test(t)) {
      if (peek() === '(') {
        i++;
        const args = [];
        if (peek() !== ')') { args.push(orExpr()); while (peek() === ',') { i++; args.push(orExpr()); } }
        expect(')');
        return new Expr(t, ...args);
      }
      return new Expr(t);
    }
    throw new SyntaxError(`Unexpected ${t} in ${x}`);
  };
  const power = () => {
    const base = primary();
    if (peek() === '**') { i++; return new Expr('**', base, unary()); }
    return base;
  };
  const unary = () => {
    if (['-', '+', '~'].includes(peek())) { const op = toks[i++]; return new Expr(op, unary()); }
    return power();
  };
  const mul = binary(['*', '/', '//', '%', '@'], unary);
  const add = binary(['+', '-'], mul);
  const shift = binary(['<<', '>>'], add);
  const andExpr = binary(['&'], shift);
  const xorExpr = binary(['^'], andExpr);
  const orExpr = binary(['|', '==>', '<==', '<=>'], xorExpr);
  const e = list();
  if (i !== toks.length) throw new SyntaxError(`Unexpected ${toks[i]} in ${x}`);
  return e;
}

// ______________________________________________________________________________
// Knowledge bases

/** [Section 7.1] A knowledge base: subclasses give tell, askGenerator (yielding the substitutions
 * that make a query true) and retract; ask returns the first of them, or false. */
export class KB {
  constructor(sentence = null) { if (sentence) this.tell(sentence); }
  /** Add the sentence to the KB. */
  tell(sentence) { throw new Error('not implemented'); }
  /** The first substitution that makes query true, or false. */
  ask(query) {
    for (const s of this.askGenerator(query)) return s;
    return false;
  }
  /** Yield the substitutions that make query true. */
  * askGenerator(query) { throw new Error('not implemented'); }
  /** Remove the sentence from the KB. */
  retract(sentence) { throw new Error('not implemented'); }
}

/** A propositional KB: the clauses of the CNF of what it was told, asked by truth tables. */
export class PropKB extends KB {
  constructor(sentence = null) {
    super();
    this.clauses = [];
    if (sentence) this.tell(sentence);
  }
  tell(sentence) { this.clauses.push(...conjuncts(toCnf(sentence))); }
  * askGenerator(query) {
    if (ttEntails(new Expr('&', ...this.clauses), expr(query))) yield {};
  }
  /** Whether the KB entails query. */
  askIfTrue(query) {
    for (const _ of this.askGenerator(query)) return true;
    return false;
  }
  retract(sentence) {
    for (const c of conjuncts(toCnf(sentence))) {
      const i = this.clauses.findIndex((d) => equal(c, d));
      if (i >= 0) this.clauses.splice(i, 1);
    }
  }
}

/** [Figure 7.1] A generic knowledge-based agent: tell the percept, ask for an action, tell the
 * action taken; the program returns the action (the binding of the variable action). */
export function KBAgentProgram(kb) {
  let t = 0;
  return function program(percept) {
    const now = t++;
    kb.tell(new Expr('Percept', percept, now));
    const theta = kb.ask(expr(`ShouldDo(action, ${now})`));
    const action = theta ? theta.action : null;
    kb.tell(new Expr('Did', action, now));
    return action;
  };
}

/** A symbol name starts with a letter. */
export function isSymbol(s) { return typeof s === 'string' && /^[A-Za-z]/.test(s); }

/** A logic variable name starts with a lowercase letter. */
export function isVarSymbol(s) { return isSymbol(s) && s[0] === s[0].toLowerCase(); }

/** A proposition (or constant, predicate) name starts with an uppercase letter. */
export function isPropSymbol(s) { return isSymbol(s) && s[0] === s[0].toUpperCase(); }

let gensymCounter = -1;

/** A fresh symbol, s_0, s_1, ... (or with another prefix). */
export function gensym(prefix = 's_') { gensymCounter += 1; return new Expr(prefix + gensymCounter); }

/** A variable is a symbol with a lowercase name. */
export function isVariable(x) {
  return x instanceof Expr && !x.args.length && x.op[0] !== x.op[0].toUpperCase();
}

/** The distinct variables of s. */
export function variables(s) { return unique([...subexpressions(s)].filter(isVariable)); }

/** Whether s is a definite clause: an atom, or a conjunction of atoms ==> an atom. */
export function isDefiniteClause(s) {
  if (isSymbol(s.op)) return true;
  if (s.op === '==>') {
    const [antecedent, consequent] = s.args;
    return isSymbol(consequent.op) && conjuncts(antecedent).every((a) => isSymbol(a.op));
  }
  return false;
}

/** The antecedents and the consequent of a definite clause. */
export function parseDefiniteClause(s) {
  if (!isDefiniteClause(s)) throw new Error(`Not a definite clause: ${s}`);
  if (isSymbol(s.op)) return [[], s];
  return [conjuncts(s.args[0]), s.args[1]];
}

// ______________________________________________________________________________
// Truth tables

/** [Figure 7.10] Whether kb entails alpha, by enumerating the models (propositional only). */
export function ttEntails(kb, alpha) {
  if (variables(alpha).length) throw new Error('tt_entails needs a propositional sentence');
  return ttCheckAll(kb, alpha, unique([...propSymbols(kb), ...propSymbols(alpha)]), {});
}

/** [Figure 7.10] Whether alpha is true in every model of kb extending model on symbols. */
export function ttCheckAll(kb, alpha, syms, model) {
  if (!syms.length) return plTrue(kb, model) ? plTrue(alpha, model) : true;
  const [P, ...rest] = syms;
  return ttCheckAll(kb, alpha, rest, { ...model, [key(P)]: true }) &&
    ttCheckAll(kb, alpha, rest, { ...model, [key(P)]: false });
}

// The sentences True and False, which are not proposition symbols
const isTruthConstant = (x) => x instanceof Expr && !x.args.length && (x.op === 'True' || x.op === 'False');

/** The distinct proposition symbols (atoms) of x. */
export function propSymbols(x) {
  if (!(x instanceof Expr)) return [];
  if (isPropSymbol(x.op)) return isTruthConstant(x) ? [] : [x];
  return unique(x.args.flatMap(propSymbols));
}

/** The distinct constant symbols of x. */
export function constantSymbols(x) {
  if (!(x instanceof Expr)) return [];
  if (isPropSymbol(x.op) && !x.args.length) return [x];
  return unique(x.args.flatMap(constantSymbols));
}

/** The distinct [name, arity] of the predicate and function symbols of x. */
export function predicateSymbols(x) {
  if (!(x instanceof Expr) || !x.args.length) return [];
  const out = isPropSymbol(x.op) ? [[x.op, x.args.length]] : [];
  for (const a of x.args) out.push(...predicateSymbols(a));
  return [...new Map(out.map((p) => [p.join('/'), p])).values()];
}

/** Whether the propositional sentence s is a tautology. */
export function ttTrue(s) { return ttEntails(true, expr(s)); }

/** The truth value of a propositional sentence in model ({symbol: boolean}), or null when the
 * model does not decide it. */
export function plTrue(exp, model = {}) {
  if (exp === true || exp === false) return exp;
  if (isTruthConstant(exp)) return exp.op === 'True';
  const { op, args } = exp;
  if (isPropSymbol(op)) { const v = model[key(exp)]; return v === undefined ? null : v; }
  if (op === '~') { const p = plTrue(args[0], model); return p === null ? null : !p; }
  if (op === '|' || op === '&') {
    const stop = op === '|';
    let result = !stop;
    for (const a of args) {
      const p = plTrue(a, model);
      if (p === stop) return stop;
      if (p === null) result = null;
    }
    return result;
  }
  const [p, q] = args;
  if (op === '==>') return plTrue(new Expr('|', new Expr('~', p), q), model);
  if (op === '<==') return plTrue(new Expr('|', p, new Expr('~', q)), model);
  const pt = plTrue(p, model);
  if (pt === null) return null;
  const qt = plTrue(q, model);
  if (qt === null) return null;
  if (op === '<=>') return pt === qt;
  if (op === '^') return pt !== qt;
  throw new Error(`Illegal operator in logic expression ${exp}`);
}

// ______________________________________________________________________________
// Conjunctive normal form

/** [Section 7.5.2] Convert a propositional sentence to conjunctive normal form. */
export function toCnf(s) {
  return distributeAndOverOr(moveNotInwards(eliminateImplications(expr(s))));
}

/** Rewrite ==>, <==, <=> and ^ with &, | and ~. */
export function eliminateImplications(s) {
  s = expr(s);
  if (!(s instanceof Expr) || !s.args.length || isSymbol(s.op)) return s;
  const args = s.args.map(eliminateImplications);
  const a = args[0], b = args[args.length - 1];
  const not = (x) => new Expr('~', x);
  switch (s.op) {
    case '==>': return new Expr('|', b, not(a));
    case '<==': return new Expr('|', a, not(b));
    case '<=>': return new Expr('&', new Expr('|', a, not(b)), new Expr('|', b, not(a)));
    case '^': return new Expr('|', new Expr('&', a, not(b)), new Expr('&', not(a), b));
    default:
      if (!['&', '|', '~'].includes(s.op)) throw new Error(`Unexpected operator ${s.op}`);
      return new Expr(s.op, ...args);
  }
}

/** Move the negations inwards, down to the atoms. */
export function moveNotInwards(s) {
  s = expr(s);
  if (!(s instanceof Expr)) return s;
  if (s.op === '~') {
    const NOT = (b) => moveNotInwards(new Expr('~', b));
    const a = s.args[0];
    if (a.op === '~') return moveNotInwards(a.args[0]);
    if (a.op === '&') return associate('|', a.args.map(NOT));
    if (a.op === '|') return associate('&', a.args.map(NOT));
    return s;
  }
  if (isSymbol(s.op) || !s.args.length) return s;
  return new Expr(s.op, ...s.args.map(moveNotInwards));
}

/** Distribute & over | in a sentence of conjunctions and disjunctions of literals. */
export function distributeAndOverOr(s) {
  s = expr(s);
  if (!(s instanceof Expr)) return s;
  if (s.op === '|') {
    s = associate('|', s.args);
    if (!(s instanceof Expr) || s.op !== '|') return distributeAndOverOr(s);
    const i = s.args.findIndex((a) => a instanceof Expr && a.op === '&');
    if (i < 0) return s;
    const rest = associate('|', s.args.filter((_, j) => j !== i));
    return associate('&', s.args[i].args.map((c) => distributeAndOverOr(new Expr('|', c, rest))));
  }
  if (s.op === '&') return associate('&', s.args.map(distributeAndOverOr));
  return s;
}

const OP_IDENTITY = { '&': true, '|': false, '+': 0, '*': 1 };

/** Expr(op, ...args) flattened: nested instances of the associative op are promoted. */
export function associate(op, args) {
  args = dissociate(op, args);
  if (args.length === 0) return OP_IDENTITY[op];
  if (args.length === 1) return args[0];
  return new Expr(op, ...args);
}

/** The flattened arguments of the associative op over args. */
export function dissociate(op, args) {
  const result = [];
  const collect = (subargs) => {
    for (const a of subargs) if (a instanceof Expr && a.op === op) collect(a.args); else result.push(a);
  };
  collect(args);
  return result;
}

/** The conjuncts of s. */
export function conjuncts(s) { return dissociate('&', [s]); }

/** The disjuncts of s. */
export function disjuncts(s) { return dissociate('|', [s]); }

// ______________________________________________________________________________
// Resolution and forward chaining

/** [Figure 7.12] Propositional resolution: whether kb entails alpha. With options.trace, an
 * array, push to it every clause as {clause, from, parents}: from is 'kb' or 'query' (a clause
 * of ~alpha) with parents null, or 'resolution' with parents the indices in trace of the two
 * clauses resolved; a refutation ends with the empty clause, false. */
export function plResolution(kb, alpha, { trace = null } = {}) {
  // drop the clauses made true by a True literal and the False literals of the others
  const clauses = [], query = conjuncts(toCnf(new Expr('~', expr(alpha))));
  const base = trace ? trace.length : 0;
  for (const [i, c] of [...kb.clauses, ...query].entries()) {
    const lits = disjuncts(c), value = (l) => plTrue(l, {});
    if (lits.some((l) => value(l) === true)) continue;
    const rest = lits.filter((l) => value(l) !== false);
    if (trace) trace.push({ clause: associate('|', rest), from: i < kb.clauses.length ? 'kb' : 'query', parents: null });
    if (!rest.length) return true;
    clauses.push(associate('|', rest));
  }
  const keys = new Set(clauses.map(key));
  const fresh = new Map(), parents = new Map();
  let done = 0; // the pairs of the first done clauses were resolved in an earlier round
  for (;;) {
    const n = clauses.length;
    for (let j = done; j < n; j++) {
      for (let i = 0; i < j; i++) {
        for (const r of plResolve(clauses[i], clauses[j])) {
          if (r === false) {
            if (trace) trace.push({ clause: false, from: 'resolution', parents: [base + i, base + j] });
            return true;
          }
          // a resolvent with complementary literals is valid and cannot help the refutation
          const lits = new Set(disjuncts(r).map(key));
          if (disjuncts(r).some((l) => l instanceof Expr && l.op === '~' && lits.has(key(l.args[0])))) continue;
          if (trace && !fresh.has(key(r))) parents.set(key(r), [base + i, base + j]);
          fresh.set(key(r), r);
        }
      }
    }
    if ([...fresh.keys()].every((k) => keys.has(k))) return false;
    done = n;
    for (const [k, c] of fresh) {
      if (keys.has(k)) continue;
      keys.add(k); clauses.push(c);
      if (trace) trace.push({ clause: c, from: 'resolution', parents: parents.get(k) });
    }
  }
}

/** All the clauses obtained by resolving ci and cj. */
export function plResolve(ci, cj) {
  const out = [], dci = disjuncts(ci), dcj = disjuncts(cj);
  const kj = new Set(dcj.map(key));
  for (const di of dci) {
    const neg = key(di instanceof Expr && di.op === '~' ? di.args[0] : new Expr('~', di));
    if (kj.has(neg)) {
      const dj = dcj.find((d) => key(d) === neg);
      out.push(associate('|', unique([...removeAll(di, dci), ...removeAll(dj, dcj)])));
    }
  }
  return out;
}

/** A KB of propositional definite clauses, asked by forward chaining. */
export class PropDefiniteKB extends PropKB {
  tell(sentence) {
    sentence = expr(sentence);
    if (!isDefiniteClause(sentence)) throw new Error('Must be definite clause');
    this.clauses.push(sentence);
  }
  * askGenerator(query) { if (plFcEntails(this, expr(query))) yield {}; }
  retract(sentence) { this.clauses.splice(this.clauses.findIndex((c) => equal(c, sentence)), 1); }
  /** The clauses with p in their premise. */
  clausesWithPremise(p) {
    return this.clauses.filter((c) => c.op === '==>' && conjuncts(c.args[0]).some((a) => equal(a, p)));
  }
}

/** [Figure 7.15] Forward chaining: whether the PropDefiniteKB kb entails the symbol q. */
export function plFcEntails(kb, q) {
  const count = new Map();
  for (const c of kb.clauses) if (c.op === '==>') count.set(key(c), conjuncts(c.args[0]).length);
  const inferred = new Set();
  const agenda = kb.clauses.filter((s) => isPropSymbol(s.op));
  while (agenda.length) {
    const p = agenda.pop();
    if (equal(p, q)) return true;
    if (!inferred.has(key(p))) {
      inferred.add(key(p));
      for (const c of kb.clausesWithPremise(p)) {
        count.set(key(c), count.get(key(c)) - 1);
        if (count.get(key(c)) === 0) agenda.push(c.args[1]);
      }
    }
  }
  return false;
}

/** [Figure 7.13] The sentence B11 <=> (P12 | P21) and ~B11. */
export const wumpusWorldInference = () => expr('(B11 <=> (P12 | P21))  &  ~B11');

/** [Figure 7.16] The definite clauses of the forward-chaining example. */
export function hornClausesKB() {
  const kb = new PropDefiniteKB();
  for (const c of ['P ==> Q', '(L & M) ==> P', '(B & L) ==> M', '(A & P) ==> L', '(A & B) ==> L', 'A', 'B']) kb.tell(c);
  return kb;
}

/** Another KB of definite clauses. */
export function definiteClausesKB() {
  const kb = new PropDefiniteKB();
  for (const c of ['(B & F) ==> E', '(A & E & F) ==> G', '(B & C) ==> F', '(A & B) ==> D', '(E & F) ==> H',
    '(H & I) ==> J', 'A', 'B', 'C']) kb.tell(c);
  return kb;
}

/** [Section 7.4.3] The wumpus KB of Figure 7.4: no pit in [1,1], the breezes of [1,1] and [2,1]. */
export function wumpusKb() {
  const kb = new PropKB();
  kb.tell(expr('~P11'));
  kb.tell(expr('B11 <=> (P12 | P21)'));
  kb.tell(expr('B21 <=> (P11 | P22 | P31)'));
  kb.tell(expr('~B11'));
  kb.tell(expr('B21'));
  return kb;
}

// ______________________________________________________________________________
// DPLL and its branching heuristics

const counter = () => {
  const m = new Map();
  return { add(x, w = 1) { m.set(key(x), (m.get(key(x)) || 0) + w); }, get(x) { return m.get(key(x)) || 0; } };
};
const NOT = (x) => new Expr('~', x);

/** The default branching rule: the first symbol, true first. */
export function noBranchingHeuristic(syms, clauses) { return [syms[0], true]; }

/** The clauses of minimum size (a unit clause counting as size 2). */
export function minClauses(clauses) {
  const len = (c) => (c instanceof Expr ? c.args.length : 0);
  const minLen = clauses.length ? Math.min(...clauses.map(len)) : 2;
  return clauses.filter((c) => len(c) === (minLen > 1 ? minLen : 2));
}

/** MOMS: the symbol with the most occurrences in the clauses of minimum size. */
export function moms(syms, clauses) {
  const sc = counter();
  for (const c of minClauses(clauses)) for (const l of propSymbols(c)) sc.add(l);
  return [argmax(syms, (s) => sc.get(s)), true];
}

/** MOMS variant: maximize (f(x) + f(~x)) 2^k + f(x) f(~x) over the clauses of minimum size. */
export function momsf(syms, clauses, k = 0) {
  const sc = counter();
  for (const c of minClauses(clauses)) for (const l of disjuncts(c)) sc.add(l);
  const P = argmax(syms, (s) => (sc.get(s) + sc.get(NOT(s))) * 2 ** k + sc.get(s) * sc.get(NOT(s)));
  return [P, sc.get(P) >= sc.get(NOT(P))];
}

/** Freeman's POSIT: maximize f(x) + f(~x) over the clauses of minimum size. */
export function posit(syms, clauses) {
  const sc = counter();
  for (const c of minClauses(clauses)) for (const l of disjuncts(c)) sc.add(l);
  const P = argmax(syms, (s) => sc.get(s) + sc.get(NOT(s)));
  return [P, sc.get(P) >= sc.get(NOT(P))];
}

/** Zabih and McAllester: maximize the negative occurrences in the clauses of minimum size. */
export function zm(syms, clauses) {
  const sc = counter();
  for (const c of minClauses(clauses)) for (const l of disjuncts(c)) if (l.op === '~') sc.add(l);
  return [argmax(syms, (s) => sc.get(NOT(s))), true];
}

/** DLIS: the literal that satisfies the most clauses. */
export function dlis(syms, clauses) {
  const sc = counter();
  for (const c of clauses) for (const l of disjuncts(c)) sc.add(l);
  const P = argmax(syms, (s) => sc.get(s));
  return [P, sc.get(P) >= sc.get(NOT(P))];
}

/** DLCS: the symbol with the most occurrences, positive plus negative. */
export function dlcs(syms, clauses) {
  const sc = counter();
  for (const c of clauses) for (const l of disjuncts(c)) sc.add(l);
  const P = argmax(syms, (s) => sc.get(s) + sc.get(NOT(s)));
  return [P, sc.get(P) >= sc.get(NOT(P))];
}

const clauseLen = (c) => (c instanceof Expr ? c.args.length : 0);

/** Jeroslow-Wang: maximize the sum of 2^-|c| over the clauses c of the symbol. */
export function jw(syms, clauses) {
  const sc = counter();
  for (const c of clauses) for (const l of propSymbols(c)) sc.add(l, 2 ** -clauseLen(c));
  return [argmax(syms, (s) => sc.get(s)), true];
}

/** Two-sided Jeroslow-Wang: maximize J(x) + J(~x), true if J(x) >= J(~x). */
export function jw2(syms, clauses) {
  const sc = counter();
  for (const c of clauses) for (const l of disjuncts(c)) sc.add(l, 2 ** -clauseLen(c));
  const P = argmax(syms, (s) => sc.get(s) + sc.get(NOT(s)));
  return [P, sc.get(P) >= sc.get(NOT(P))];
}

/** [Figure 7.17] A model of the propositional sentence s ({symbol: boolean}), or false. With
 * options.trace, an array, push to it the steps of the search as {type, symbol, value, depth}:
 * type 'pure' or 'unit' (with the unit clause), 'decide' or 'flip' (the second branch of a
 * decision), or 'conflict' (with the false clause, no symbol); depth counts the decisions above. */
export function dpllSatisfiable(s, branchingHeuristic = noBranchingHeuristic, { trace = null } = {}) {
  s = expr(s);
  return dpll(conjuncts(toCnf(s)), propSymbols(s), {}, branchingHeuristic, { trace });
}

/** [Figure 7.17] The DPLL procedure with pure symbols, unit clauses and a branching heuristic
 * (options as in dpllSatisfiable, and depth, the decisions above). */
export function dpll(clauses, syms, model, branchingHeuristic = noBranchingHeuristic, { trace = null, depth = 0 } = {}) {
  const unknown = [];
  for (const c of clauses) {
    const v = plTrue(c, model);
    if (v === false) {
      if (trace) trace.push({ type: 'conflict', clause: c, depth });
      return false;
    }
    if (v === null) unknown.push(c);
  }
  if (!unknown.length) return model;
  const step = (type, P, value, d, more = {}) => {
    if (trace) trace.push({ type, symbol: P, value, depth, ...more });
    return dpll(clauses, removeAll(P, syms), { ...model, [key(P)]: value }, branchingHeuristic, { trace, depth: d });
  };
  let [P, value] = findPureSymbol(syms, unknown);
  if (P) return step('pure', P, value, depth);
  [P, value] = findUnitClause(clauses, model);
  if (P) return step('unit', P, value, depth, trace ? { clause: clauses.find((c) => unitClauseAssign(c, model)[0]) } : {});
  [P, value] = branchingHeuristic(syms, unknown);
  return step('decide', P, value, depth + 1) || step('flip', P, !value, depth + 1);
}

/** A symbol that appears with one sign only in clauses, and that sign; or [null, null]. */
export function findPureSymbol(syms, clauses) {
  for (const s of syms) {
    let pos = false, neg = false;
    for (const c of clauses) {
      const ds = disjuncts(c);
      if (!pos && ds.some((d) => equal(d, s))) pos = true;
      if (!neg && ds.some((d) => equal(d, NOT(s)))) neg = true;
    }
    if (pos !== neg) return [s, pos];
  }
  return [null, null];
}

/** A symbol forced by a clause with a single literal left unassigned in model; or [null, null]. */
export function findUnitClause(clauses, model) {
  for (const c of clauses) {
    const [P, value] = unitClauseAssign(c, model);
    if (P) return [P, value];
  }
  return [null, null];
}

/** The symbol and value that make clause true, if it is unit in model; or [null, null]. */
export function unitClauseAssign(clause, model) {
  let P = null, value = null;
  for (const literal of disjuncts(clause)) {
    const [sym, positive] = inspectLiteral(literal);
    if (has(model, key(sym))) {
      if (model[key(sym)] === positive) return [null, null];
    } else if (P) return [null, null];
    else [P, value] = [sym, positive];
  }
  return [P, value];
}

/** The symbol of a literal and the value that makes it true. */
export function inspectLiteral(literal) {
  return literal.op === '~' ? [literal.args[0], false] : [literal, true];
}

// ______________________________________________________________________________
// CDCL: conflict-driven clause learning (first UIP), two watched literals, VSIDS and restarts

/** Never restart. */
export function noRestart(conflicts, restarts, queueLbd, sumLbd) { return false; }

/** Restart after unit * luby(restarts) conflicts. */
export function luby(conflicts, restarts, queueLbd, sumLbd, unit = 512) {
  const lu = (i) => {
    for (let k = 1; ; k++) {
      if (i === (1 << k) - 1) return 1 << (k - 1);
      if ((1 << (k - 1)) <= i && i < (1 << k) - 1) return lu(i - (1 << (k - 1)) + 1);
    }
  };
  return unit * lu(restarts) === queueLbd.length;
}

/** Glucose: restart when the recent learnt clauses have a high literal block distance. */
export function glucose(conflicts, restarts, queueLbd, sumLbd, x = 100, k = 0.7) {
  return queueLbd.length >= x && queueLbd.reduce((a, b) => a + b, 0) / queueLbd.length * k > sumLbd / conflicts;
}

/** Drop the repeated literals of each clause, and the tautologies. */
export function simplifyClauses(clauses) {
  const out = [];
  for (const clause of clauses) {
    const lits = unique(disjuncts(clause));
    const keys = new Set(lits.map(key));
    if (!lits.some((l) => keys.has(key(l.op === '~' ? l.args[0] : NOT(l))))) out.push(associate('|', lits));
  }
  return out;
}

const li = (l) => (l > 0 ? 2 * l : -2 * l + 1);

/** An incremental CDCL SAT solver on integer literals (v and -v): two watched literals per
 * clause, first-UIP learning, VSIDS scores on literals with the given decay, a restart strategy,
 * and solving under assumptions (the learnt clauses are kept from one call to the next). With
 * trace, an array, it pushes its steps there as in cdclSatisfiable, on integer literals. */
export class SATSolver {
  constructor({ vsidsDecay = 0.95, restartStrategy = noRestart, trace = null } = {}) {
    this.decay = vsidsDecay; this.restartStrategy = restartStrategy; this.trace = trace;
    this.nVars = 0; this.clauses = []; this.watches = [[], []];
    this.value = [0]; this.level = [0]; this.reason = [-1]; this.score = [0, 0]; this.seen = [0];
    this.trail = []; this.trailLim = []; this.qhead = 0; this.ok = true; this.inc = 1;
    this.conflicts = 0; this.restarts = 1; this.sumLbd = 0; this.queueLbd = [];
    this.order = []; this.orderDirty = true; this.ptr = 0;
  }
  /** A new variable. */
  newVar() {
    const v = ++this.nVars;
    this.value.push(0); this.level.push(0); this.reason.push(-1); this.seen.push(0);
    this.watches.push([], []); this.score.push(0, 0); this.orderDirty = true;
    return v;
  }
  litValue(l) { return l > 0 ? this.value[l] : -this.value[-l]; }
  get decisionLevel() { return this.trailLim.length; }
  /** Add a clause (an array of literals); false if the clauses became unsatisfiable. */
  addClause(lits) {
    if (!this.ok) return false;
    const seen = new Set(), out = [];
    for (const l of lits) {
      if (seen.has(-l)) return true;
      if (seen.has(l)) continue;
      seen.add(l);
      const v = this.litValue(l);
      if (v === 1) return true;
      if (v === 0) out.push(l);
    }
    if (!out.length) {
      if (this.trace) this.trace.push({ type: 'conflict', clause: [...seen], level: 0, learnt: null, backjump: null });
      this.ok = false; return false;
    }
    if (out.length === 1) {
      if (this.trace) this.trace.push({ type: 'propagate', literal: out[0], reason: [...seen], level: this.decisionLevel });
      this.enqueue(out[0], -1);
      const confl = this.propagate();
      if (confl !== -1) {
        if (this.trace) this.trace.push({ type: 'conflict', clause: [...this.clauses[confl]], level: 0, learnt: null, backjump: null });
        this.ok = false;
      }
      return this.ok;
    }
    this.attach(out);
    return true;
  }
  attach(lits) {
    const i = this.clauses.length;
    this.clauses.push(lits);
    this.watches[li(lits[0])].push(i);
    this.watches[li(lits[1])].push(i);
    return i;
  }
  enqueue(l, reason) {
    if (this.trace && reason >= 0) {
      this.trace.push({ type: 'propagate', literal: l, reason: [...this.clauses[reason]], level: this.decisionLevel });
    }
    const v = Math.abs(l);
    this.value[v] = l > 0 ? 1 : -1; this.level[v] = this.decisionLevel; this.reason[v] = reason;
    this.trail.push(l);
  }
  cancelUntil(lvl) {
    if (this.decisionLevel <= lvl) return;
    const start = this.trailLim[lvl];
    for (let i = this.trail.length - 1; i >= start; i--) {
      const v = Math.abs(this.trail[i]);
      this.value[v] = 0; this.reason[v] = -1;
    }
    this.trail.length = start; this.trailLim.length = lvl; this.qhead = start; this.ptr = 0;
  }
  /** Unit propagation over the watched literals: the index of a conflict clause, or -1. */
  propagate() {
    while (this.qhead < this.trail.length) {
      const fl = -this.trail[this.qhead++];
      const ws = this.watches[li(fl)];
      let i = 0, j = 0;
      while (i < ws.length) {
        const ci = ws[i++], c = this.clauses[ci];
        if (c[0] === fl) { c[0] = c[1]; c[1] = fl; }
        if (this.litValue(c[0]) === 1) { ws[j++] = ci; continue; }
        let found = false;
        for (let k = 2; k < c.length; k++) {
          if (this.litValue(c[k]) !== -1) {
            c[1] = c[k]; c[k] = fl; this.watches[li(c[1])].push(ci); found = true; break;
          }
        }
        if (found) continue;
        ws[j++] = ci;
        if (this.litValue(c[0]) === -1) {
          while (i < ws.length) ws[j++] = ws[i++];
          ws.length = j;
          return ci;
        }
        this.enqueue(c[0], ci);
      }
      ws.length = j;
    }
    return -1;
  }
  /** First-UIP conflict analysis: [learnt clause, backjump level, literal block distance]. */
  analyze(confl) {
    const learnt = [0], dl = this.decisionLevel, seen = this.seen;
    let pathC = 0, p = 0, idx = this.trail.length - 1, c = this.clauses[confl];
    for (;;) {
      for (const q of c) {
        if (q === p) continue;
        const v = Math.abs(q);
        if (!seen[v] && this.level[v] > 0) {
          seen[v] = 1;
          if (this.level[v] === dl) pathC++; else learnt.push(q);
        }
      }
      if (pathC === 0) return null;
      while (!seen[Math.abs(this.trail[idx])]) idx--;
      p = this.trail[idx--];
      seen[Math.abs(p)] = 0;
      if (--pathC === 0) break;
      c = this.clauses[this.reason[Math.abs(p)]];
    }
    learnt[0] = -p;
    let bt = 0, maxI = 1;
    for (let i = 1; i < learnt.length; i++) {
      const v = Math.abs(learnt[i]);
      seen[v] = 0;
      if (this.level[v] > bt) { bt = this.level[v]; maxI = i; }
    }
    if (learnt.length > 1) [learnt[1], learnt[maxI]] = [learnt[maxI], learnt[1]];
    const lbd = new Set(learnt.map((l) => this.level[Math.abs(l)])).size;
    return [learnt, bt, lbd];
  }
  pickBranchLiteral() {
    if (this.orderDirty) {
      const s = this.score;
      this.order = [...Array(this.nVars).keys()].map((i) => i + 1)
        .sort((a, b) => (s[2 * b] + s[2 * b + 1]) - (s[2 * a] + s[2 * a + 1]) || a - b);
      this.orderDirty = false; this.ptr = 0;
    }
    while (this.ptr < this.order.length && this.value[this.order[this.ptr]] !== 0) this.ptr++;
    if (this.ptr === this.order.length) return 0;
    const v = this.order[this.ptr];
    return this.score[2 * v] >= this.score[2 * v + 1] ? v : -v;
  }
  /** A model (value[v] is 1 or -1) of the clauses under the assumed literals, or null. */
  solve(assumptions = []) {
    if (!this.ok) return null;
    this.cancelUntil(0);
    for (;;) {
      const confl = this.propagate();
      if (confl !== -1) {
        this.conflicts++;
        const res = this.decisionLevel === 0 ? null : this.analyze(confl);
        if (this.trace) {
          this.trace.push({ type: 'conflict', clause: [...this.clauses[confl]], level: this.decisionLevel,
            learnt: res && [...res[0]], backjump: res && res[1] });
        }
        if (!res) { this.cancelUntil(0); this.ok = false; return null; }
        const [learnt, bt, lbd] = res;
        this.queueLbd.push(lbd); this.sumLbd += lbd;
        this.cancelUntil(bt);
        if (learnt.length === 1) {
          if (this.trace) this.trace.push({ type: 'propagate', literal: learnt[0], reason: [...learnt], level: bt });
          this.enqueue(learnt[0], -1);
        } else this.enqueue(learnt[0], this.attach(learnt));
        for (const l of learnt) this.score[li(l)] += this.inc;
        this.inc /= this.decay;
        if (this.inc > 1e100) { this.score = this.score.map((x) => x * 1e-100); this.inc *= 1e-100; }
        this.orderDirty = true;
        if (this.restartStrategy(this.conflicts, this.restarts, this.queueLbd, this.sumLbd)) {
          this.cancelUntil(0); this.queueLbd = []; this.restarts++;
          if (this.trace) this.trace.push({ type: 'restart' });
        }
        continue;
      }
      if (this.decisionLevel < assumptions.length) {
        const p = assumptions[this.decisionLevel], v = this.litValue(p);
        if (v === -1) { this.cancelUntil(0); return null; }
        this.trailLim.push(this.trail.length);
        if (v === 0) {
          if (this.trace) this.trace.push({ type: 'decide', literal: p, level: this.decisionLevel });
          this.enqueue(p, -1);
        }
        continue;
      }
      const l = this.pickBranchLiteral();
      if (l === 0) { const model = this.value.slice(); this.cancelUntil(0); return model; }
      this.trailLim.push(this.trail.length);
      if (this.trace) this.trace.push({ type: 'decide', literal: l, level: this.decisionLevel });
      this.enqueue(l, -1);
    }
  }
}

/** Load the clauses of CNF sentences into a SATSolver, numbering the symbols in ids. */
function loadClauses(solver, clauses, ids) {
  const id = (sym) => {
    if (!ids.has(key(sym))) ids.set(key(sym), solver.newVar());
    return ids.get(key(sym));
  };
  const empty = () => {
    if (solver.trace && solver.ok) solver.trace.push({ type: 'conflict', clause: [], level: 0, learnt: null, backjump: null });
    solver.ok = false;
  };
  for (const c of clauses) {
    if (c === true) continue;
    if (c === false) { empty(); continue; }
    // a literal True satisfies the clause, a literal False is dropped from it: the constants
    // are not variables of the solver, and a clause left empty is unsatisfiable
    const lits = [];
    let satisfied = false;
    for (const l of disjuncts(c)) {
      const [s, pos] = inspectLiteral(l);
      if (isTruthConstant(s)) satisfied ||= (s.op === 'True') === pos;
      else lits.push(pos ? id(s) : -id(s));
    }
    if (satisfied) continue;
    if (!lits.length) { empty(); continue; }
    solver.addClause(lits);
  }
  return id;
}

/** CDCL with two watched literals, VSIDS and restarts: a model of s, or false. With
 * options.trace, an array, push to it the steps of the search, literals being Expr:
 * {type: 'decide', literal, level}, {type: 'propagate', literal, reason, level} (reason the
 * clause that forced it, a list of literals), {type: 'conflict', clause, level, learnt, backjump}
 * (learnt the first-UIP clause, its first literal the negated UIP, both null at level 0) and
 * {type: 'restart'}. */
export function cdclSatisfiable(s, vsidsDecay = 0.95, restartStrategy = noRestart, { trace = null } = {}) {
  s = expr(s);
  const syms = propSymbols(s), ids = new Map(), steps = trace ? [] : null;
  const solver = new SATSolver({ vsidsDecay, restartStrategy, trace: steps });
  for (const sym of syms) ids.set(key(sym), solver.newVar());
  loadClauses(solver, simplifyClauses(conjuncts(toCnf(s))), ids);
  const model = solver.solve();
  if (trace) {
    const lit = (l) => (l > 0 ? syms[l - 1] : NOT(syms[-l - 1]));
    const lits = (c) => c && c.map(lit);
    for (const t of steps) {
      trace.push(t.type === 'restart' ? t : t.type === 'conflict' ? { ...t, clause: lits(t.clause), learnt: lits(t.learnt) }
        : t.type === 'propagate' ? { ...t, literal: lit(t.literal), reason: lits(t.reason) } : { ...t, literal: lit(t.literal) });
    }
  }
  if (!model) return false;
  return Object.fromEntries(syms.map((sym) => [key(sym), model[ids.get(key(sym))] === 1]));
}

// ______________________________________________________________________________
// WalkSAT

/** [Figure 7.18] WalkSAT: a model of the clauses found by random and greedy flips, or null. */
export function WalkSAT(clauses, p = 0.5, maxFlips = 10000, rng = Math.random) {
  const syms = unique(clauses.flatMap(propSymbols));
  const model = {};
  for (const s of syms) model[key(s)] = rng() < 0.5;
  for (let i = 0; i < maxFlips; i++) {
    const unsatisfied = clauses.filter((c) => !plTrue(c, model));
    if (!unsatisfied.length) return model;
    const clause = unsatisfied[Math.floor(rng() * unsatisfied.length)];
    const cs = propSymbols(clause);
    let sym;
    if (rng() < p) sym = cs[Math.floor(rng() * cs.length)];
    else {
      sym = argmax(cs, (s) => {
        model[key(s)] = !model[key(s)];
        const n = clauses.filter((c) => plTrue(c, model)).length;
        model[key(s)] = !model[key(s)];
        return n;
      });
    }
    model[key(sym)] = !model[key(sym)];
  }
  return null;
}

/** Map coloring as SAT: Region_Color is true when the region takes the color. */
export function MapColoringSAT(colors, neighbors) {
  if (typeof neighbors === 'string') neighbors = parseNeighbors(neighbors);
  const clauses = [];
  for (const state of Object.keys(neighbors)) {
    const clause = colors.map((c) => new Expr(`${state}_${c}`));
    clauses.push(clause);
    for (let i = 0; i < clause.length; i++) for (let j = i + 1; j < clause.length; j++) clauses.push([NOT(clause[i]), NOT(clause[j])]);
    for (const n of neighbors[state]) {
      for (const col of colors) clauses.push([NOT(new Expr(`${state}_${col}`)), NOT(new Expr(`${n}_${col}`))]);
    }
  }
  return associate('&', clauses.map((c) => associate('|', c)));
}

// ______________________________________________________________________________
// The wumpus world and the hybrid agent

export const facingEast = (t) => new Expr('FacingEast', t);
export const facingWest = (t) => new Expr('FacingWest', t);
export const facingNorth = (t) => new Expr('FacingNorth', t);
export const facingSouth = (t) => new Expr('FacingSouth', t);
export const wumpus = (x, y) => new Expr('W', x, y);
export const pit = (x, y) => new Expr('P', x, y);
export const breeze = (x, y) => new Expr('B', x, y);
export const stench = (x, y) => new Expr('S', x, y);
export const wumpusAlive = (t) => new Expr('WumpusAlive', t);
export const haveArrow = (t) => new Expr('HaveArrow', t);
export const perceptStench = (t) => new Expr('Stench', t);
export const perceptBreeze = (t) => new Expr('Breeze', t);
export const perceptGlitter = (t) => new Expr('Glitter', t);
export const perceptBump = (t) => new Expr('Bump', t);
export const perceptScream = (t) => new Expr('Scream', t);
export const moveForward = (t) => new Expr('Forward', t);
export const shoot = (t) => new Expr('Shoot', t);
export const turnLeft = (t) => new Expr('TurnLeft', t);
export const turnRight = (t) => new Expr('TurnRight', t);
export const okToMove = (x, y, t) => new Expr('OK', x, y, t);
export const location = (x, y, t = null) => (t === null ? new Expr('L', x, y) : new Expr('L', x, y, t));
/** lhs ==> rhs. */
export const implies = (lhs, rhs) => new Expr('==>', lhs, rhs);
/** lhs <=> rhs. */
export const equiv = (lhs, rhs) => new Expr('<=>', lhs, rhs);
/** The disjunction of the sentences. */
export const newDisjunction = (sentences) => sentences.reduce((a, b) => new Expr('|', a, b));
const and = (...xs) => xs.reduce((a, b) => new Expr('&', a, b));

/** [Section 7.7] The KB of the hybrid wumpus agent on a dimrow x dimrow cave: the atemporal
 * physics and the state at time 0; addTemporalSentences adds the successor-state axioms of
 * each step. Entailment of a literal is a SAT check of KB & ~literal on an incremental solver. */
export class WumpusKB extends PropKB {
  constructor(dimrow) {
    super();
    this.dimrow = dimrow;
    this.solver = new SATSolver();
    this.ids = new Map();
    this.id = loadClauses(this.solver, [], this.ids);
    const n = dimrow, squares = [];
    for (let x = 1; x <= n; x++) for (let y = 1; y <= n; y++) squares.push([x, y]);
    const adjacent = (x, y) => [[x - 1, y], [x, y + 1], [x + 1, y], [x, y - 1]]
      .filter(([a, b]) => a >= 1 && a <= n && b >= 1 && b <= n);
    this.tell(NOT(wumpus(1, 1)));
    this.tell(NOT(pit(1, 1)));
    for (const [x, y] of squares) {
      this.tell(equiv(breeze(x, y), newDisjunction(adjacent(x, y).map(([a, b]) => pit(a, b)))));
      this.tell(equiv(stench(x, y), newDisjunction(adjacent(x, y).map(([a, b]) => wumpus(a, b)))));
    }
    this.tell(newDisjunction(squares.map(([x, y]) => wumpus(x, y))));
    for (const [i, j] of squares) {
      for (const [u, v] of squares) if (i !== u || j !== v) this.tell(new Expr('|', NOT(wumpus(i, j)), NOT(wumpus(u, v))));
    }
    this.tell(location(1, 1, 0));
    for (const [i, j] of squares) {
      if (i !== 1 || j !== 1) this.tell(NOT(location(i, j, 0)));
      this.perceptAxioms(i, j, 0);
    }
    this.tell(wumpusAlive(0));
    this.tell(haveArrow(0));
    this.tell(facingEast(0));
    this.tell(NOT(facingNorth(0)));
    this.tell(NOT(facingSouth(0)));
    this.tell(NOT(facingWest(0)));
  }

  /** The percepts at (i, j) at time t, and the safety of (i, j) at time t. */
  perceptAxioms(i, j, t) {
    this.tell(implies(location(i, j, t), equiv(perceptBreeze(t), breeze(i, j))));
    this.tell(implies(location(i, j, t), equiv(perceptStench(t), stench(i, j))));
    this.tell(equiv(okToMove(i, j, t), and(NOT(pit(i, j)), NOT(and(wumpus(i, j), wumpusAlive(t))))));
  }

  tell(sentence) {
    const cs = conjuncts(toCnf(sentence));
    this.clauses.push(...cs);
    if (this.solver) loadClauses(this.solver, cs, this.ids);
  }

  /** Whether the KB entails query. */
  askIfTrue(query) {
    query = expr(query);
    const lit = (q) => q instanceof Expr && (isPropSymbol(q.op) || (q.op === '~' && isPropSymbol(q.args[0].op)));
    if (lit(query)) {
      const [sym, pos] = inspectLiteral(query);
      const v = this.id(sym);
      return this.solver.solve([pos ? -v : v]) === null;
    }
    const solver = new SATSolver();
    loadClauses(solver, [...this.clauses, ...conjuncts(toCnf(NOT(query)))], new Map());
    return solver.solve() === null;
  }

  * askGenerator(query) { if (this.askIfTrue(query)) yield {}; }

  /** Tell which of Forward, Shoot, TurnLeft and TurnRight was taken at time (Grab and Climb are none). */
  makeActionSentence(action, time) {
    const actions = { Forward: moveForward, Shoot: shoot, TurnLeft: turnLeft, TurnRight: turnRight };
    for (const [name, a] of Object.entries(actions)) this.tell(name === action ? a(time) : NOT(a(time)));
  }

  /** Tell which of the five percepts hold at time; percept is an array of their names
   * ('Stench', 'Breeze', 'Glitter', 'Bump', 'Scream') or null. */
  makePerceptSentence(percept, time) {
    const ps = percept || [];
    const sentences = { Glitter: perceptGlitter, Bump: perceptBump, Stench: perceptStench, Breeze: perceptBreeze, Scream: perceptScream };
    for (const [name, s] of Object.entries(sentences)) this.tell(ps.includes(name) ? s(time) : NOT(s(time)));
  }

  /** The successor-state axioms from time - 1 to time: location, orientation, arrow, wumpus. */
  addTemporalSentences(time) {
    if (time === 0) return;
    const t = time - 1, n = this.dimrow;
    for (let i = 1; i <= n; i++) {
      for (let j = 1; j <= n; j++) {
        this.perceptAxioms(i, j, time);
        const s = [and(location(i, j, t), new Expr('|', NOT(moveForward(t)), perceptBump(time)))];
        if (i !== 1) s.push(and(location(i - 1, j, t), facingEast(t), moveForward(t)));
        if (i !== n) s.push(and(location(i + 1, j, t), facingWest(t), moveForward(t)));
        if (j !== 1) s.push(and(location(i, j - 1, t), facingNorth(t), moveForward(t)));
        if (j !== n) s.push(and(location(i, j + 1, t), facingSouth(t), moveForward(t)));
        this.tell(equiv(location(i, j, time), newDisjunction(s)));
      }
    }
    const turns = (keep, fromLeft, fromRight) => newDisjunction([
      and(fromRight(t), turnLeft(t)), and(fromLeft(t), turnRight(t)),
      and(keep(t), NOT(turnLeft(t)), NOT(turnRight(t)))]);
    this.tell(equiv(facingEast(time), turns(facingEast, facingNorth, facingSouth)));
    this.tell(equiv(facingWest(time), turns(facingWest, facingSouth, facingNorth)));
    this.tell(equiv(facingNorth(time), turns(facingNorth, facingWest, facingEast)));
    this.tell(equiv(facingSouth(time), turns(facingSouth, facingEast, facingWest)));
    this.tell(implies(moveForward(t), and(NOT(turnRight(t)), NOT(turnLeft(t)))));
    this.tell(equiv(haveArrow(time), and(haveArrow(t), NOT(shoot(t)))));
    this.tell(equiv(wumpusAlive(time), and(wumpusAlive(t), NOT(perceptScream(time)))));
  }
}

/** A pose in the wumpus world: a square and an orientation ('UP', 'DOWN', 'LEFT', 'RIGHT'). */
export class WumpusPosition {
  constructor(x, y, orientation) { this.X = x; this.Y = y; this.orientation = orientation; }
  getLocation() { return [this.X, this.Y]; }
  getOrientation() { return this.orientation; }
  equals(o) { return o.X === this.X && o.Y === this.Y && o.orientation === this.orientation; }
}

/** The problem of moving the agent from a pose to one of the goals (squares [x, y], or poses)
 * through the allowed squares, with the actions Forward, TurnLeft and TurnRight. */
export class PlanRoute {
  constructor(initial, goals, allowed, dimrow) { Object.assign(this, { initial, goals, allowed, dimrow }); }
  actions(state) {
    const { X: x, Y: y, orientation: o } = state, n = this.dimrow;
    const bump = (x === 1 && o === 'LEFT') || (y === 1 && o === 'DOWN') || (x === n && o === 'RIGHT') || (y === n && o === 'UP');
    return bump ? ['TurnLeft', 'TurnRight'] : ['Forward', 'TurnLeft', 'TurnRight'];
  }
  result(state, action) {
    let { X: x, Y: y, orientation: o } = state;
    if (action === 'Forward') {
      const [dx, dy] = { UP: [0, 1], DOWN: [0, -1], LEFT: [-1, 0], RIGHT: [1, 0] }[o];
      if (this.allowed.some(([a, b]) => a === x + dx && b === y + dy)) { x += dx; y += dy; }
    } else if (action === 'TurnLeft') o = { UP: 'LEFT', DOWN: 'RIGHT', LEFT: 'DOWN', RIGHT: 'UP' }[o];
    else if (action === 'TurnRight') o = { UP: 'RIGHT', DOWN: 'LEFT', LEFT: 'UP', RIGHT: 'DOWN' }[o];
    return new WumpusPosition(x, y, o);
  }
  goalTest(state) {
    return this.goals.some((g) => (g instanceof WumpusPosition ? g.equals(state) : g[0] === state.X && g[1] === state.Y));
  }
  h(state) {
    const d = this.goals.map((g) => {
      const [x, y] = g instanceof WumpusPosition ? g.getLocation() : g;
      return Math.abs(x - state.X) + Math.abs(y - state.Y);
    });
    return d.length ? Math.min(...d) : 0;
  }
}

/** A* graph search (a private copy of the one of search.js): the actions to a goal, or null. */
function astarSearch(problem) {
  const k = (s) => `${s.X},${s.Y},${s.orientation}`;
  const frontier = new PriorityQueue((n) => n.g + problem.h(n.state));
  frontier.push({ state: problem.initial, path: [], g: 0 });
  const explored = new Set();
  while (frontier.length) {
    const node = frontier.pop();
    if (problem.goalTest(node.state)) return node.path;
    if (explored.has(k(node.state))) continue;
    explored.add(k(node.state));
    for (const a of problem.actions(node.state)) {
      const s = problem.result(node.state, a);
      if (!explored.has(k(s))) frontier.push({ state: s, path: [...node.path, a], g: node.g + 1 });
    }
  }
  return null;
}

/** [Figure 7.20] The hybrid wumpus agent: a propositional KB tracks the world, the plans are
 * found by A*; program(percept) returns an action. */
export class HybridWumpusAgent {
  constructor(dimrow) {
    this.dimrow = dimrow;
    this.kb = new WumpusKB(dimrow);
    this.t = 0;
    this.plan = [];
    this.currentPosition = new WumpusPosition(1, 1, 'RIGHT');
    this.program = (percept) => this.execute(percept);
  }

  squares() {
    const out = [];
    for (let i = 1; i <= this.dimrow; i++) for (let j = 1; j <= this.dimrow; j++) out.push([i, j]);
    return out;
  }

  execute(percept) {
    const kb = this.kb, t = this.t;
    kb.makePerceptSentence(percept, t);
    kb.addTemporalSentences(t);
    const here = this.squares().find(([i, j]) => kb.askIfTrue(location(i, j, t)));
    if (here) {
      const facing = [[facingNorth, 'UP'], [facingSouth, 'DOWN'], [facingWest, 'LEFT'], [facingEast, 'RIGHT']]
        .find(([f]) => kb.askIfTrue(f(t)));
      if (facing) this.currentPosition = new WumpusPosition(here[0], here[1], facing[1]);
    }
    const safe = this.squares().filter(([i, j]) => kb.askIfTrue(okToMove(i, j, t)));
    const inSet = (set) => ([i, j]) => set.some(([a, b]) => a === i && b === j);
    if (kb.askIfTrue(perceptGlitter(t))) {
      this.plan = ['Grab', ...this.planRoute(this.currentPosition, [[1, 1]], safe), 'Climb'];
    }
    let unvisited = null;
    if (!this.plan.length) {
      unvisited = this.squares().filter(([i, j]) => {
        for (let k = 0; k <= t; k++) if (kb.askIfTrue(location(i, j, k))) return false;
        return true;
      });
      this.plan = this.planRoute(this.currentPosition, unvisited.filter(inSet(safe)), safe);
    }
    if (!this.plan.length && kb.askIfTrue(haveArrow(t))) {
      const possibleWumpus = this.squares().filter(([i, j]) => !kb.askIfTrue(NOT(wumpus(i, j))));
      this.plan = this.planShot(this.currentPosition, possibleWumpus, safe);
    }
    if (!this.plan.length) {
      const notUnsafe = this.squares().filter(([i, j]) => !kb.askIfTrue(NOT(okToMove(i, j, t))));
      this.plan = this.planRoute(this.currentPosition, unvisited.filter(inSet(notUnsafe)), safe);
    }
    if (!this.plan.length) this.plan = [...this.planRoute(this.currentPosition, [[1, 1]], safe), 'Climb'];
    const action = this.plan.shift();
    kb.makeActionSentence(action, t);
    this.t += 1;
    return action;
  }

  /** The actions from current to one of goals through the allowed squares ([] if none). */
  planRoute(current, goals, allowed) {
    return astarSearch(new PlanRoute(current, goals, allowed, this.dimrow)) || [];
  }

  /** The actions to a pose lined up with a possible wumpus square, then Shoot ([] if none). */
  planShot(current, goals, allowed) {
    const poses = [];
    for (const [x, y] of goals) {
      for (let i = 1; i <= this.dimrow; i++) {
        if (i < x) poses.push(new WumpusPosition(i, y, 'RIGHT'));
        if (i > x) poses.push(new WumpusPosition(i, y, 'LEFT'));
        if (i < y) poses.push(new WumpusPosition(x, i, 'UP'));
        if (i > y) poses.push(new WumpusPosition(x, i, 'DOWN'));
      }
    }
    const shooting = poses.filter((p) => !goals.some(([x, y]) => p.X === x && p.Y === y));
    const route = astarSearch(new PlanRoute(current, shooting, allowed, this.dimrow));
    return route === null ? [] : [...route, 'Shoot'];
  }
}

/** [Section 7.2] The wumpus world: a size x size cave with pits, the wumpus and the gold (random,
 * away from [1,1], unless given); the agent starts at [1,1] facing right. A percept is the array
 * of the names among Stench, Breeze, Glitter, Bump and Scream that hold. */
export class WumpusEnvironment {
  constructor({ size = 4, pits = null, wumpus: w = null, gold = null, rng = Math.random } = {}) {
    const squares = [];
    for (let x = 1; x <= size; x++) for (let y = 1; y <= size; y++) if (x !== 1 || y !== 1) squares.push([x, y]);
    const pick = () => squares[Math.floor(rng() * squares.length)];
    this.size = size;
    this.pits = pits || squares.filter(() => rng() < 0.2);
    this.wumpus = w || pick();
    this.gold = gold || pick();
    this.wumpusAlive = true;
    this.agent = { location: [1, 1], orientation: 'RIGHT', hasArrow: true, holding: false, alive: true, climbedOut: false, performance: 0 };
    this.bump = false; this.scream = false;
  }
  isAdjacent([a, b], [c, d]) { return Math.abs(a - c) + Math.abs(b - d) === 1; }
  /** The percept of the agent. */
  percept() {
    const loc = this.agent.location, out = [];
    if (this.isAdjacent(loc, this.wumpus)) out.push('Stench');
    if (this.pits.some((p) => this.isAdjacent(loc, p))) out.push('Breeze');
    if (!this.agent.holding && loc[0] === this.gold[0] && loc[1] === this.gold[1]) out.push('Glitter');
    if (this.bump) out.push('Bump');
    if (this.scream) out.push('Scream');
    this.bump = false; this.scream = false;
    return out;
  }
  /** Carry out the action of the agent and score it. */
  executeAction(action) {
    const ag = this.agent, [x, y] = ag.location;
    const same = (p) => p[0] === ag.location[0] && p[1] === ag.location[1];
    const delta = { UP: [0, 1], DOWN: [0, -1], LEFT: [-1, 0], RIGHT: [1, 0] }[ag.orientation];
    ag.performance -= 1;
    if (action === 'Forward') {
      const nx = x + delta[0], ny = y + delta[1];
      if (nx < 1 || ny < 1 || nx > this.size || ny > this.size) this.bump = true;
      else ag.location = [nx, ny];
      if (this.pits.some(same) || (this.wumpusAlive && same(this.wumpus))) { ag.alive = false; ag.performance -= 1000; }
    } else if (action === 'TurnLeft') ag.orientation = { UP: 'LEFT', DOWN: 'RIGHT', LEFT: 'DOWN', RIGHT: 'UP' }[ag.orientation];
    else if (action === 'TurnRight') ag.orientation = { UP: 'RIGHT', DOWN: 'LEFT', LEFT: 'UP', RIGHT: 'DOWN' }[ag.orientation];
    else if (action === 'Grab') { if (same(this.gold)) ag.holding = true; }
    else if (action === 'Shoot' && ag.hasArrow) {
      ag.hasArrow = false; ag.performance -= 9;
      for (let ax = x + delta[0], ay = y + delta[1]; ax >= 1 && ay >= 1 && ax <= this.size && ay <= this.size; ax += delta[0], ay += delta[1]) {
        if (this.wumpusAlive && ax === this.wumpus[0] && ay === this.wumpus[1]) { this.wumpusAlive = false; this.scream = true; break; }
      }
    } else if (action === 'Climb' && x === 1 && y === 1) {
      ag.climbedOut = true;
      if (ag.holding) ag.performance += 1000;
    }
  }
  /** The game is over when the agent is dead or has climbed out. */
  isDone() { return !this.agent.alive || this.agent.climbedOut; }
  /** Run the agent program for at most steps actions; return the performance. */
  run(program, steps = 1000) {
    for (let i = 0; i < steps && !this.isDone(); i++) this.executeAction(program(this.percept()));
    return this.agent.performance;
  }
}

// ______________________________________________________________________________
// A hybrid agent with a 1-CNF belief state [Exercise 7.35]

/** The squares next to square in a dimrow x dimrow cave. */
export function wumpusNeighbours([x, y], dimrow) {
  return [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]].filter(([a, b]) => a >= 1 && a <= dimrow && b >= 1 && b <= dimrow);
}

const sameSquare = (a, b) => a[0] === b[0] && a[1] === b[1];

/**
 * The models of a conjunction of literals over P(x, y), W(x, y), B(x, y) and S(x, y) together
 * with the atemporal wumpus physics (B(x, y) iff a pit is next to [x, y], S(x, y) iff the wumpus
 * is next to it, exactly one wumpus), by model checking on the symbols the literals constrain.
 * literals maps each symbol (as the string of its Expr, e.g. 'P(1, 2)') to its value. Returns
 * [pits, pitModels, wumpusSquares]: pitModels lists the consistent truth values of the pits in
 * the squares of pits (the unknown pits next to a breeze), every other pit being false if a
 * literal says so and unconstrained otherwise; wumpusSquares are the squares where the wumpus
 * can be. Throws if the literals are inconsistent.
 */
export function wumpusModels(dimrow, literals) {
  const squares = [];
  for (let x = 1; x <= dimrow; x++) for (let y = 1; y <= dimrow; y++) squares.push([x, y]);
  const get = (e) => literals[String(e)];
  const known = new Map();
  for (const s of squares) if (get(pit(...s)) !== undefined) known.set(`${s}`, get(pit(...s)));
  const constraints = [];
  for (const s of squares) {
    const b = get(breeze(...s));
    if (b === false) {
      for (const n of wumpusNeighbours(s, dimrow)) {
        if (known.get(`${n}`) === true) throw new Error('inconsistent literals');
        known.set(`${n}`, false);
      }
    } else if (b === true) constraints.push(wumpusNeighbours(s, dimrow));
  }
  const pits = [...new Map(constraints.flat().filter((n) => !known.has(`${n}`)).map((n) => [`${n}`, n])).values()]
    .sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const pitModels = [];
  for (let m = 0; m < 2 ** pits.length; m++) {
    const values = pits.map((_, i) => Boolean((m >> (pits.length - 1 - i)) & 1)).map((v) => !v);
    const model = new Map(known);
    pits.forEach((p, i) => model.set(`${p}`, values[i]));
    if (constraints.every((c) => c.some((n) => model.get(`${n}`) === true))) pitModels.push(values);
  }
  let wumpusSquares = squares.filter((s) => get(wumpus(...s)) !== false &&
    squares.every((t) => sameSquare(t, s) || get(wumpus(...t)) !== true));
  for (const s of squares) {
    const st = get(stench(...s));
    if (st !== undefined) wumpusSquares = wumpusSquares.filter((w) => wumpusNeighbours(s, dimrow).some((n) => sameSquare(n, w)) === st);
  }
  if (!pitModels.length || !wumpusSquares.length) throw new Error('inconsistent literals');
  return [pits, pitModels, wumpusSquares];
}

/**
 * [Section 7.7.3] The literals over P(x, y) and W(x, y) that a conjunction of literals over P,
 * W, B and S entails together with the wumpus physics: the 1-CNF belief state that follows.
 */
export function wumpusEntailedLiterals(dimrow, literals) {
  const [pits, pitModels, wumpusSquares] = wumpusModels(dimrow, literals);
  const result = {};
  for (const [k, v] of Object.entries(literals)) if (k.startsWith('P(')) result[k] = v;
  for (let x = 1; x <= dimrow; x++) {
    for (let y = 1; y <= dimrow; y++) {
      if (literals[String(breeze(x, y))] === false) for (const n of wumpusNeighbours([x, y], dimrow)) result[String(pit(...n))] = false;
    }
  }
  pits.forEach((s, i) => {
    const values = new Set(pitModels.map((m) => m[i]));
    if (values.size === 1) result[String(pit(...s))] = [...values][0];
  });
  for (let x = 1; x <= dimrow; x++) {
    for (let y = 1; y <= dimrow; y++) {
      if (!wumpusSquares.some((w) => sameSquare(w, [x, y]))) result[String(wumpus(x, y))] = false;
      else if (wumpusSquares.length === 1) result[String(wumpus(x, y))] = true;
    }
  }
  return result;
}

/**
 * [Exercise 7.35] A hybrid wumpus agent (Figure 7.20) for the WumpusEnvironment whose belief
 * state is in 1-CNF, a conjunction of literals over the pits P(x, y) and the wumpus W(x, y):
 * after each percept it keeps exactly the literals that the old belief state, the percept and
 * the wumpus physics entail (wumpusEntailedLiterals). Such a belief state cannot hold a
 * disjunction like P(3, 1) | P(2, 2); with extraSymbols the agent also keeps the literals
 * B(x, y) and S(x, y) of what it perceived, which stand for the disjunctions of the physics, and
 * then knows everything the full knowledge base entails. It knows where it is by dead reckoning,
 * grabs the gold when it sees it, explores the unvisited squares it proves safe, otherwise risks
 * an unvisited square next to a visited one that it cannot prove unsafe (chosen by chooseRisk),
 * and otherwise climbs out; it never shoots. It records what it perceived in each square in
 * observations, and the squares it took risks on in risks.
 */
export class OneCNFWumpusAgent {
  constructor(dimrow = 4, extraSymbols = false) {
    this.dimrow = dimrow;
    this.extraSymbols = extraSymbols;
    this.belief = {};
    this.location = [1, 1];
    this.heading = 0; // index in headings: right, up, left, down (the orientations of WumpusEnvironment)
    this.visited = new Set(['1,1']);
    this.observations = new Map();
    this.risks = [];
    this.plan = [];
    this.program = (percept) => this.execute(percept);
  }

  static headings = [[1, 0], [0, 1], [-1, 0], [0, -1]];

  squares() {
    const out = [];
    for (let x = 1; x <= this.dimrow; x++) for (let y = 1; y <= this.dimrow; y++) out.push([x, y]);
    return out;
  }

  /** The belief state entails that the square has no pit and no wumpus. */
  safe(s) { return this.belief[String(pit(...s))] === false && this.belief[String(wumpus(...s))] === false; }

  /** The belief state entails a pit or the wumpus in the square. */
  unsafe(s) { return this.belief[String(pit(...s))] === true || this.belief[String(wumpus(...s))] === true; }

  /** Update the belief state with the percept (a list of strings) of the current square; true on a glitter. */
  tell(percept) {
    const b = percept.includes('Breeze'), s = percept.includes('Stench'), loc = this.location;
    const literals = { ...this.belief, [String(breeze(...loc))]: b, [String(stench(...loc))]: s,
      [String(pit(...loc))]: false, [String(wumpus(...loc))]: false };
    try {
      this.belief = wumpusEntailedLiterals(this.dimrow, literals);
    } catch {
      // alive here, the agent assumed no pit and no wumpus here; it may be wrong
      return false;
    }
    this.observations.set(`${loc}`, [b, s]);
    if (this.extraSymbols) for (const [k, v] of Object.entries(literals)) if (k.startsWith('B(') || k.startsWith('S(')) this.belief[k] = v;
    return percept.includes('Glitter');
  }

  /** Turn and Forward actions along a shortest path to one of goals (a set of 'x,y') through allowed. */
  route(goals, allowed) {
    const start = `${this.location}`, parents = new Map([[start, null]]), frontier = [this.location];
    while (frontier.length) {
      const square = frontier.shift();
      if (goals.has(`${square}`)) {
        const path = [];
        for (let s = square; `${s}` !== start; s = parents.get(`${s}`)) path.unshift(s);
        return this.actionsAlong(path);
      }
      for (const n of wumpusNeighbours(square, this.dimrow)) {
        if (!parents.has(`${n}`) && (allowed.has(`${n}`) || goals.has(`${n}`))) { parents.set(`${n}`, square); frontier.push(n); }
      }
    }
    return [];
  }

  actionsAlong(path) {
    const actions = [];
    let square = this.location, heading = this.heading;
    for (const next of path) {
      const target = OneCNFWumpusAgent.headings.findIndex(([dx, dy]) => dx === next[0] - square[0] && dy === next[1] - square[1]);
      const turns = (target - heading + 4) % 4;
      actions.push(...(turns < 3 ? Array(turns).fill('TurnLeft') : ['TurnRight']), 'Forward');
      square = next; heading = target;
    }
    return actions;
  }

  /** The square to risk among the candidates (the first one, by default). */
  chooseRisk(candidates) { return candidates[0]; }

  execute(percept) {
    const glitter = this.tell(percept);
    const safe = new Set([...this.squares().filter((s) => this.safe(s)).map(String), ...this.visited]);
    if (glitter) this.plan = ['Grab', ...this.route(new Set(['1,1']), safe), 'Climb'];
    if (!this.plan.length) this.plan = this.route(new Set([...safe].filter((s) => !this.visited.has(s))), safe);
    if (!this.plan.length) {
      const candidates = this.squares().filter((s) => !this.visited.has(`${s}`) && !this.unsafe(s) &&
        wumpusNeighbours(s, this.dimrow).some((n) => this.visited.has(`${n}`)));
      if (candidates.length) {
        const target = this.chooseRisk(candidates);
        this.risks.push([target, candidates]);
        this.plan = this.route(new Set([`${target}`]), safe);
      }
    }
    if (!this.plan.length) this.plan = [...this.route(new Set(['1,1']), safe), 'Climb'];
    const action = this.plan.shift();
    if (action === 'Forward') {
      const [dx, dy] = OneCNFWumpusAgent.headings[this.heading], x = this.location[0] + dx, y = this.location[1] + dy;
      if (x >= 1 && x <= this.dimrow && y >= 1 && y <= this.dimrow) { this.location = [x, y]; this.visited.add(`${x},${y}`); }
    } else if (action === 'TurnLeft') this.heading = (this.heading + 1) % 4;
    else if (action === 'TurnRight') this.heading = (this.heading + 3) % 4;
    return action;
  }
}

// ______________________________________________________________________________
// SATPlan

/** [Figure 7.22] Plan by satisfiability: for t = 0 .. tMax, translate "init, transition and the
 * goal after t steps" into CNF and return the actions of a model; null if there is none. The
 * transition is {state: {action: state}}, with string states. */
export function satPlan(init, transition, goal, tMax, SATSolverFn = cdclSatisfiable) {
  const states = Object.keys(transition);
  for (let time = 0; time <= tMax; time++) {
    const stateSym = new Map(), actionSym = [];
    let sc = 0, tc = 0;
    for (const s of states) for (let t = 0; t <= time; t++) stateSym.set(`${s}@${t}`, new Expr(`S_${sc++}`));
    const S = (s, t) => stateSym.get(`${s}@${t}`);
    const clauses = [S(init, 0), S(goal, time)];
    for (const s of states) {
      for (const [action, s2] of Object.entries(transition[s])) {
        for (let t = 0; t < time; t++) {
          const a = new Expr(`T_${tc++}`);
          actionSym.push({ s, action, t, sym: a });
          clauses.push(implies(a, S(s, t)), implies(a, S(s2, t + 1)));
        }
      }
    }
    for (let t = 0; t <= time; t++) {
      clauses.push(associate('|', states.map((s) => S(s, t))));
      for (let i = 0; i < states.length; i++) for (let j = i + 1; j < states.length; j++) clauses.push(new Expr('|', NOT(S(states[i], t)), NOT(S(states[j], t))));
    }
    for (let t = 0; t < time; t++) {
      const tr = actionSym.filter((a) => a.t === t);
      clauses.push(associate('|', tr.map((a) => a.sym)));
      for (let i = 0; i < tr.length; i++) for (let j = i + 1; j < tr.length; j++) clauses.push(new Expr('|', NOT(tr[i].sym), NOT(tr[j].sym)));
    }
    const model = SATSolverFn(associate('&', clauses));
    if (model !== false) return actionSym.filter((a) => model[key(a.sym)]).sort((a, b) => a.t - b.t).map((a) => a.action);
  }
  return null;
}

// ______________________________________________________________________________
// Unification

/** [Figure 9.1] A substitution ({variable name: term}) that makes x and y equal, extending s;
 * null if there is none. x and y are expressions, numbers or arrays of them. */
export function unify(x, y, s = {}) {
  if (s === null) return null;
  if (equal(x, y)) return s;
  if (isVariable(x)) return unifyVar(x, y, s);
  if (isVariable(y)) return unifyVar(y, x, s);
  if (x instanceof Expr && y instanceof Expr) return unify(x.args, y.args, unify(x.op, y.op, s));
  if (typeof x === 'string' || typeof y === 'string') return null;
  if (Array.isArray(x) && Array.isArray(y) && x.length === y.length) {
    if (!x.length) return s;
    return unify(x.slice(1), y.slice(1), unify(x[0], y[0], s));
  }
  return null;
}

/** Unify the variable v with x under s, with the occur check. */
export function unifyVar(v, x, s) {
  if (has(s, v.op)) return unify(s[v.op], x, s);
  if (isVariable(x) && has(s, x.op)) return unify(v, s[x.op], s);
  if (occurCheck(v, x, s)) return null;
  const s2 = { ...s, [v.op]: x };
  cascadeSubstitution(s2);
  return s2;
}

/** Whether the variable v occurs in x (or in what s binds to the variables of x). */
export function occurCheck(v, x, s) {
  if (equal(v, x)) return true;
  if (isVariable(x) && has(s, x.op)) return occurCheck(v, s[x.op], s);
  if (x instanceof Expr) return x.args.some((a) => occurCheck(v, a, s));
  if (Array.isArray(x)) return x.some((a) => occurCheck(v, a, s));
  return false;
}

/** [Section 9.2.2] Apply the substitution s to x. */
export function subst(s, x) {
  if (Array.isArray(x)) return x.map((xi) => subst(s, xi));
  if (!(x instanceof Expr)) return x;
  if (isVariable(x)) return has(s, x.op) ? s[x.op] : x;
  return new Expr(x.op, ...x.args.map((a) => subst(s, a)));
}

/** Rewrite s in place so that its terms are substituted by s itself (a unifier in normal form). */
export function cascadeSubstitution(s) {
  for (const v of Object.keys(s)) {
    s[v] = subst(s, s[v]);
    if (s[v] instanceof Expr && !isVariable(s[v])) s[v] = subst(s, s[v]);
  }
}

/** Unification by the rules of Martelli and Montanari (delete, orient, decompose, eliminate)
 * on the set of the equations of s and x = y: the solved form, or null. */
export function unifyMm(x, y, s = {}) {
  let eqs = Object.entries(s).map(([v, t]) => [new Expr(v), t]);
  eqs.push([x, y]);
  const solved = [];
  const occurs = (v, t) => equal(v, t) || (t instanceof Expr && t.args.some((a) => occurs(v, a)));
  while (eqs.length) {
    let [a, b] = eqs.pop();
    if (equal(a, b)) continue;
    if (!isVariable(a) && isVariable(b)) [a, b] = [b, a];
    if (!isVariable(a)) {
      if (a instanceof Expr && b instanceof Expr && a.op === b.op && a.args.length === b.args.length) {
        a.args.forEach((ai, i) => eqs.push([ai, b.args[i]]));
        continue;
      }
      return null;
    }
    if (occurs(a, b)) return null;
    const th = { [a.op]: b };
    eqs = eqs.map(([l, r]) => [subst(th, l), subst(th, r)]);
    for (const e of solved) e[1] = subst(th, e[1]);
    solved.push([a, b]);
  }
  return Object.fromEntries(solved.map(([v, t]) => [v.op, t]));
}

let standardizeCounter = 0;

/** Rename the variables of sentence to fresh ones, v_0, v_1, ... */
export function standardizeVariables(sentence, dic = null) {
  dic = dic || {};
  if (!(sentence instanceof Expr)) return sentence;
  if (isVariable(sentence)) {
    if (!has(dic, sentence.op)) dic[sentence.op] = new Expr(`v_${standardizeCounter++}`);
    return dic[sentence.op];
  }
  return new Expr(sentence.op, ...sentence.args.map((a) => standardizeVariables(a, dic)));
}

// ______________________________________________________________________________
// First-order definite clauses: forward and backward chaining

/** A KB of first-order definite clauses, asked by backward chaining. */
export class FolKB extends KB {
  constructor(clauses = []) {
    super();
    this.clauses = [];
    for (const c of clauses) this.tell(c);
  }
  tell(sentence) {
    sentence = expr(sentence);
    if (!isDefiniteClause(sentence)) throw new Error(`Not a definite clause: ${sentence}`);
    this.clauses.push(sentence);
  }
  * askGenerator(query) { yield* folBcAsk(this, expr(query)); }
  retract(sentence) { this.clauses.splice(this.clauses.findIndex((c) => equal(c, expr(sentence))), 1); }
  /** The clauses that may prove goal (all of them). */
  fetchRulesForGoal(goal) { return this.clauses; }
}

/** [Figure 9.3] Forward chaining: yield the substitutions that answer alpha, adding the new
 * facts to kb as they are inferred. With options.trace, an array, push to it every inferred fact
 * in inference order as {fact, rule, theta, premises}: the rule fired, the substitution that
 * fired it and the instances of its premises (pushed lazily, as the generator advances). */
export function* folFcAsk(kb, alpha, { trace = null } = {}) {
  const consts = unique(kb.clauses.flatMap(constantSymbols));
  function* enumSubst(p) {
    const vars = unique(p.flatMap(variables));
    const idx = new Array(vars.length).fill(0);
    if (vars.length && !consts.length) return;
    for (;;) {
      yield Object.fromEntries(vars.map((v, i) => [v.op, consts[idx[i]]]));
      let i = vars.length - 1;
      while (i >= 0 && ++idx[i] === consts.length) idx[i--] = 0;
      if (i < 0) return;
    }
  }
  for (const q of kb.clauses) {
    const phi = unifyMm(q, alpha);
    if (phi !== null) yield phi;
  }
  for (;;) {
    const fresh = [];
    const facts = new Set(kb.clauses.map(key));
    for (const rule of [...kb.clauses]) {
      const [p, q] = parseDefiniteClause(rule);
      for (const theta of enumSubst(p)) {
        if (subst(theta, p).every((c) => facts.has(key(c)))) {
          const q2 = subst(theta, q);
          if ([...kb.clauses, ...fresh].every((x) => unifyMm(x, q2) === null)) {
            fresh.push(q2);
            if (trace) trace.push({ fact: q2, rule, theta, premises: subst(theta, p) });
            const phi = unifyMm(q2, alpha);
            if (phi !== null) yield phi;
          }
        }
      }
    }
    if (!fresh.length) return;
    for (const c of fresh) kb.tell(c);
  }
}

/** [Figure 9.6] Backward chaining: yield the substitutions that prove the atom query. With
 * options.trace, an array, push to it the roots of the search tree: a node
 * {goal, rule, theta, status, children} for every rule (renamed apart) whose head unifies with
 * goal, where theta is the substitution of its first proof (the unifier while it has none),
 * status is 'proved', 'failed' or 'open' (not yet exhausted) and children are the nodes of the
 * premises; a goal that no rule head unifies with is a leaf with rule null, status 'failed'. */
export function* folBcAsk(kb, query, { trace = null } = {}) { yield* folBcOr(kb, query, {}, trace); }

/** [Figure 9.6] Yield the substitutions proving goal by some rule of kb (pushing the nodes of the
 * search tree to trace, if given, as in folBcAsk). */
export function* folBcOr(kb, goal, theta, trace = null) {
  let tried = false;
  for (const rule of kb.fetchRulesForGoal(goal)) {
    const renamed = standardizeVariables(rule), [lhs, rhs] = parseDefiniteClause(renamed);
    const theta1 = unifyMm(rhs, goal, theta);
    if (!trace) { yield* folBcAnd(kb, lhs, theta1); continue; }
    if (theta1 === null) continue;
    tried = true;
    const node = { goal, rule: renamed, theta: theta1, status: 'open', children: [] };
    trace.push(node);
    for (const t of folBcAnd(kb, lhs, theta1, node.children)) {
      if (node.status === 'open') { node.status = 'proved'; node.theta = t; }
      yield t;
    }
    if (node.status === 'open') node.status = 'failed';
  }
  if (trace && !tried) trace.push({ goal, rule: null, theta, status: 'failed', children: [] });
}

/** [Figure 9.6] Yield the substitutions proving every one of goals. */
export function* folBcAnd(kb, goals, theta, trace = null) {
  if (theta === null) return;
  if (!goals.length) { yield theta; return; }
  const [first, ...rest] = goals;
  for (const theta1 of folBcOr(kb, subst(theta, first), theta, trace)) yield* folBcAnd(kb, rest, theta1, trace);
}

/** The KB of Peter Rabbit and Mr. MacGregor. */
export const testKb = () => new FolKB(['Farmer(Mac)', 'Rabbit(Pete)', 'Mother(MrsMac, Mac)', 'Mother(MrsRabbit, Pete)',
  '(Rabbit(r) & Farmer(f)) ==> Hates(f, r)', '(Mother(m, c)) ==> Loves(m, c)',
  '(Mother(m, r) & Rabbit(r)) ==> Rabbit(m)', '(Farmer(f)) ==> Human(f)', '(Mother(m, h) & Human(h)) ==> Human(m)']);

/** [Section 9.3.1] The crime KB: is West a criminal? */
export const crimeKb = () => new FolKB(['(American(x) & Weapon(y) & Sells(x, y, z) & Hostile(z)) ==> Criminal(x)',
  'Owns(Nono, M1)', 'Missile(M1)', '(Missile(x) & Owns(Nono, x)) ==> Sells(West, x, Nono)',
  'Missile(x) ==> Weapon(x)', 'Enemy(x, America) ==> Hostile(x)', 'American(West)', 'Enemy(Nono, America)']);

// ______________________________________________________________________________
// Compiled logic programming (Section 9.4.4)

/** A variable of compiled Prolog code, bound destructively and unbound through the trail. */
export class LogicVariable { constructor() { this.binding = null; } }

/** The empty Prolog list; a non-empty list is a cons cell ['.', head, tail]. */
export const NIL = Object.freeze([]);

/** The global trail of the bound variables. */
export const TRAIL = [];

/** The cons cell of head and tail. */
export const cons = (head, tail) => ['.', head, tail];

/** The Prolog list of items, ending with tail. */
export function prologList(items, tail = NIL) {
  for (const item of [...items].reverse()) tail = cons(item, tail);
  return tail;
}

/** Follow the bindings of a variable. */
export function deref(term) {
  while (term instanceof LogicVariable && term.binding !== null) term = term.binding;
  return term;
}

/** Unify two terms by binding variables in place, recording them on TRAIL. */
export function unifyTrail(x, y) {
  x = deref(x); y = deref(y);
  if (x === y) return true;
  if (x instanceof LogicVariable) { x.binding = y; TRAIL.push(x); return true; }
  if (y instanceof LogicVariable) { y.binding = x; TRAIL.push(y); return true; }
  if (Array.isArray(x) && Array.isArray(y) && x.length === y.length) return x.every((a, i) => unifyTrail(a, y[i]));
  return false;
}

/** Undo the bindings made since TRAIL had length mark. */
export function resetTrail(mark) { while (TRAIL.length > mark) TRAIL.pop().binding = null; }

/** [Figure 9.8] The compiled Append(ax, y, az): call continuation once for each solution. */
export function append(ax, y, az, continuation) {
  const trail = TRAIL.length;
  if (unifyTrail(ax, NIL) && unifyTrail(y, az)) continuation();
  resetTrail(trail);
  const a = new LogicVariable(), x = new LogicVariable(), z = new LogicVariable();
  if (unifyTrail(ax, cons(a, x)) && unifyTrail(az, cons(a, z))) append(x, y, z, continuation);
}

/** The term with its bound variables replaced, and Prolog lists turned into arrays. */
export function resolve(term) {
  term = deref(term);
  if (Array.isArray(term) && term.length === 0) return [];
  if (Array.isArray(term) && term.length === 3 && term[0] === '.') {
    const items = [];
    while (Array.isArray(term) && term.length === 3 && term[0] === '.') { items.push(resolve(term[1])); term = deref(term[2]); }
    return Array.isArray(term) && term.length === 0 ? items : [...items, resolve(term)];
  }
  return term;
}

/** All the solutions of Append(ax, y, az) as [ax, y, az] arrays; arrays are taken as lists,
 * LogicVariable as unknowns. */
export function appendSolutions(ax, y, az) {
  [ax, y, az] = [ax, y, az].map((t) => (Array.isArray(t) ? prologList(t) : t));
  const solutions = [], mark = TRAIL.length;
  append(ax, y, az, () => solutions.push([resolve(ax), resolve(y), resolve(az)]));
  resetTrail(mark);
  return solutions;
}

// ______________________________________________________________________________
// First-order resolution (Section 9.5)

/** Apply theta to x until no bound variable is left. */
export function fullSubst(theta, x) {
  for (;;) { const y = subst(theta, x); if (equal(y, x)) return y; x = y; }
}

/** The negation of a literal. */
export const negateLiteral = (lit) => (lit.op === '~' ? lit.args[0] : NOT(lit));

/** The atom of a literal. */
export const atom = (lit) => (lit.op === '~' ? lit.args[0] : lit);

/** The clause of the literals without duplicates (false when there are none). */
export function makeClause(literals) {
  literals = unique(literals);
  return literals.length ? associate('|', literals) : false;
}

/** A string equal for clauses equal up to the order of the literals and the variable names. */
export function canonicalClause(clause) {
  const names = {};
  const rename = (x) => {
    if (!(x instanceof Expr)) return x;
    if (isVariable(x)) { if (!has(names, x.op)) names[x.op] = new Expr(`V${Object.keys(names).length}`); return names[x.op]; }
    return new Expr(x.op, ...x.args.map(rename));
  };
  const byStr = disjuncts(clause).sort((a, b) => (String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0));
  return byStr.map((l) => String(rename(l))).sort().join(' | ');
}

/** Whether a clause contains a literal and its negation. */
export function isTautology(clause) {
  const keys = new Set(disjuncts(clause).map(key));
  return disjuncts(clause).some((l) => keys.has(key(negateLiteral(l))));
}

/** All the binary resolvents of ci and cj (whose variables are renamed apart). */
export function folResolvents(ci, cj) { return resolventsWithUnifiers(ci, cj).map((r) => r.clause); }

/** The binary resolvents of ci and cj as {clause, theta}, theta their unifier. */
function resolventsWithUnifiers(ci, cj) {
  cj = standardizeVariables(cj);
  const di = disjuncts(ci), dj = disjuncts(cj), out = [];
  di.forEach((a, i) => dj.forEach((b, j) => {
    if ((a.op === '~') !== (b.op === '~')) {
      const theta = unify(atom(a), atom(b), {});
      if (theta !== null) {
        const rest = [...di.filter((_, k) => k !== i), ...dj.filter((_, k) => k !== j)];
        out.push({ clause: makeClause(rest.map((l) => fullSubst(theta, l))), theta });
      }
    }
  }));
  return out;
}

/** The factors of a clause: two literals of the same sign that unify become one. */
export function folFactors(clause) { return factorsWithUnifiers(clause).map((r) => r.clause); }

/** The factors of a clause as {clause, theta}, theta their unifier. */
function factorsWithUnifiers(clause) {
  const lits = disjuncts(clause), out = [];
  for (let i = 0; i < lits.length; i++) {
    for (let j = i + 1; j < lits.length; j++) {
      if ((lits[i].op === '~') === (lits[j].op === '~')) {
        const theta = unify(lits[i], lits[j], {});
        if (theta !== null) out.push({ clause: makeClause(lits.map((l) => fullSubst(theta, l))), theta });
      }
    }
  }
  return out;
}

/** Yield [path, subterm] for every compound term or constant in the arguments of x. */
export function* subterms(x, path = []) {
  for (let k = 0; k < x.args.length; k++) {
    const a = x.args[k];
    if (a instanceof Expr && !isVariable(a)) {
      yield [[...path, k], a];
      yield* subterms(a, [...path, k]);
    }
  }
}

/** x with the subterm at path replaced by replacement. */
export function replaceAt(x, path, replacement) {
  if (!path.length) return replacement;
  const [k, ...rest] = path;
  return new Expr(x.op, ...x.args.map((a, i) => (i === k ? replaceAt(a, rest, replacement) : a)));
}

/** One-way unification: a substitution of the variables of pattern only that makes it term. */
export function match(pattern, term, theta = null) {
  theta = theta || {};
  if (isVariable(pattern)) {
    if (has(theta, pattern.op)) return equal(theta[pattern.op], term) ? theta : null;
    return { ...theta, [pattern.op]: term };
  }
  if (!(pattern instanceof Expr) || !(term instanceof Expr)) return equal(pattern, term) ? theta : null;
  if (pattern.op !== term.op || pattern.args.length !== term.args.length) return null;
  for (let i = 0; i < pattern.args.length; i++) {
    theta = match(pattern.args[i], term.args[i], theta);
    if (theta === null) return null;
  }
  return theta;
}

/** [Section 9.5.5] Demodulation: rewrite with the unit equation Equal(x, z) every subterm of
 * clause that is an instance of x, until none is left. */
export function demodulate(equation, clause) {
  const [x, z] = equation.args;
  let changed = true;
  while (changed) {
    changed = false;
    const lits = disjuncts(clause).map((lit) => {
      let a = atom(lit);
      for (const [path, t] of subterms(a)) {
        const theta = match(x, t);
        if (theta !== null) { a = replaceAt(a, path, subst(theta, z)); changed = true; break; }
      }
      return lit.op === '~' ? NOT(a) : a;
    });
    clause = makeClause(lits);
  }
  return clause;
}

/** [Section 9.5.5] Paramodulation: for every literal Equal(x, z) of c1 (in both directions) and
 * every subterm of c2 that unifies with x, the clause of the other literals of c1 and of c2 with
 * that subterm replaced by z, under the unifier. */
export function paramodulate(c1, c2) { return paramodulantsWithUnifiers(c1, c2).map((r) => r.clause); }

/** The paramodulants of c1 into c2 as {clause, theta}, theta their unifier. */
function paramodulantsWithUnifiers(c1, c2) {
  c2 = standardizeVariables(c2);
  const d1 = disjuncts(c1), d2 = disjuncts(c2), out = [];
  d1.forEach((eq, e) => {
    if (eq.op !== 'Equal') return;
    const others = d1.filter((_, k) => k !== e);
    for (const [x, z] of [eq.args, [...eq.args].reverse()]) {
      d2.forEach((lit, li2) => {
        const a = atom(lit);
        for (const [path, t] of subterms(a)) {
          const theta = unify(x, t, {});
          if (theta !== null) {
            const na = replaceAt(a, path, z);
            const rest = [...others, ...d2.map((l, k) => (k === li2 ? (lit.op === '~' ? NOT(na) : na) : l))];
            out.push({ clause: makeClause(rest.map((l) => fullSubst(theta, l))), theta });
          }
        }
      });
    }
  });
  return out;
}

/** Whether s is ForAll(x, body) or Exists(x, body). */
export function isQuantified(s) { return s instanceof Expr && ['ForAll', 'Exists'].includes(s.op) && s.args.length === 2; }

/** Rewrite ==>, <==, <=> and ^ with &, | and ~, also inside the quantifiers. */
export function folEliminateImplications(s) {
  if (isQuantified(s)) return new Expr(s.op, s.args[0], folEliminateImplications(s.args[1]));
  if (!s.args.length || isSymbol(s.op)) return s;
  return eliminateImplications(new Expr(s.op, ...s.args.map(folEliminateImplications)));
}

/** Move the negations inwards; ~ForAll(x, p) is Exists(x, ~p) and ~Exists(x, p) is ForAll(x, ~p). */
export function folMoveNotInwards(s) {
  if (s.op === '~') {
    const a = s.args[0];
    if (a.op === '~') return folMoveNotInwards(a.args[0]);
    if (a.op === '&' || a.op === '|') return associate(a.op === '&' ? '|' : '&', a.args.map((b) => folMoveNotInwards(NOT(b))));
    if (isQuantified(a)) return new Expr(a.op === 'ForAll' ? 'Exists' : 'ForAll', a.args[0], folMoveNotInwards(NOT(a.args[1])));
    return s;
  }
  if (isQuantified(s)) return new Expr(s.op, s.args[0], folMoveNotInwards(s.args[1]));
  if (isSymbol(s.op) || !s.args.length) return s;
  return new Expr(s.op, ...s.args.map(folMoveNotInwards));
}

/** Give every quantifier a variable of its own. */
export function standardizeQuantifiedVariables(s, env = {}) {
  if (isQuantified(s)) {
    const v = new Expr(`v_${standardizeCounter++}`);
    return new Expr(s.op, v, standardizeQuantifiedVariables(s.args[1], { ...env, [s.args[0].op]: v }));
  }
  if (!(s instanceof Expr)) return s;
  if (isVariable(s)) return has(env, s.op) ? env[s.op] : s;
  return new Expr(s.op, ...s.args.map((a) => standardizeQuantifiedVariables(a, env)));
}

let skolemCounter = 1;

/** Drop the quantifiers: universal variables become implicit, each existential variable a new
 * Skolem function of the universal variables in whose scope it is. */
export function skolemize(s, universals = []) {
  if (isQuantified(s) && s.op === 'ForAll') return skolemize(s.args[1], [...universals, s.args[0]]);
  if (isQuantified(s) && s.op === 'Exists') {
    const term = new Expr(`Sk${skolemCounter++}`, ...universals);
    return skolemize(subst({ [s.args[0].op]: term }, s.args[1]), universals);
  }
  if (['&', '|', '~'].includes(s.op)) return new Expr(s.op, ...s.args.map((a) => skolemize(a, universals)));
  return s;
}

/** [Section 9.5.1] Convert a first-order sentence (quantifiers ForAll(x, body), Exists(x, body))
 * to conjunctive normal form. */
export function folToCnf(s) {
  s = folMoveNotInwards(folEliminateImplications(expr(s)));
  return distributeAndOverOr(skolemize(standardizeQuantifiedVariables(s)));
}

/** [Section 9.5.6] Whether clause c subsumes clause d: a substitution maps every literal of c
 * onto a literal of d. */
export function subsumes(c, d) {
  const dl = disjuncts(d);
  const cover = (lits, theta) => !lits.length ||
    dl.some((lit) => { const t = match(lits[0], lit, theta); return t !== null && cover(lits.slice(1), t); });
  return cover(disjuncts(c), {});
}

/** [Section 9.5] Refutation by resolution with the set-of-support strategy, unit preference and
 * factoring (paramodulation too with equality, subsumption if asked): true when the empty clause
 * is derived, false when saturated or after maxClauses clauses. With options.trace, an array,
 * push to it every new clause as {clause, from, parents, theta}: from is 'kb' or 'query' (the
 * negated query) with parents null, or 'resolution', 'paramodulation' (parents [from, into]),
 * 'factor' or 'reflexivity' (one parent), parents being indices in trace and theta the unifier
 * (over a renamed copy of the second parent); a refutation ends with the empty clause, false. */
export function folResolution(clauses, query, equality = false, maxClauses = 5000, subsumption = false,
  { trace = null } = {}) {
  const index = new Map(); // canonical clause -> its index in trace
  const record = (clause, from, parents = null, theta = null) => {
    if (!trace) return;
    if (clause !== false && index.has(canonicalClause(clause))) return;
    if (clause !== false) index.set(canonicalClause(clause), trace.length);
    trace.push({ clause, from, parents: parents && parents.map((c) => index.get(canonicalClause(c))), theta });
  };
  const usable = clauses.map(expr).filter((c) => !isTautology(c));
  const seen = new Set(usable.map(canonicalClause));
  const negated = makeClause(conjuncts(expr(query)).map(negateLiteral));
  const support = [negated];
  seen.add(canonicalClause(negated));
  for (const c of usable) record(c, 'kb');
  record(negated, 'query');
  // the factors of the input clauses (resolvents are factored below)
  for (const [list, c] of [...usable.map((c) => [usable, c]), [support, negated]]) {
    for (const { clause: f, theta } of factorsWithUnifiers(c)) {
      const k = canonicalClause(f);
      if (!seen.has(k) && !isTautology(f)) { seen.add(k); list.push(f); record(f, 'factor', [c], theta); }
    }
  }
  let restarted = false;
  for (;;) {
    if (!support.length) {
      // the set of support is complete only when the other clauses are satisfiable: once it
      // saturates, every clause joins the support, so that a contradiction among the clauses
      // of the KB, which entails any query, is found too
      if (restarted) return false;
      restarted = true;
      support.push(...usable.splice(0));
      continue;
    }
    support.sort((a, b) => disjuncts(a).length - disjuncts(b).length);
    const given = support.shift();
    // each new clause as {clause, from, parents, theta}
    const fresh = [], tag = (from, parents) => (r) => ({ ...r, from, parents });
    for (const other of [...usable, given]) {
      fresh.push(...resolventsWithUnifiers(given, other).map(tag('resolution', [given, other])));
      if (equality) {
        fresh.push(...paramodulantsWithUnifiers(given, other).map(tag('paramodulation', [given, other])),
          ...paramodulantsWithUnifiers(other, given).map(tag('paramodulation', [other, given])));
      }
    }
    if (equality) {
      const lits = disjuncts(given);
      lits.forEach((lit, i) => {
        if (lit.op === '~' && lit.args[0].op === 'Equal') {
          const theta = unify(lit.args[0].args[0], lit.args[0].args[1], {});
          if (theta !== null) {
            const clause = makeClause(lits.filter((_, k) => k !== i).map((l) => fullSubst(theta, l)));
            fresh.push({ clause, theta, from: 'reflexivity', parents: [given] });
          }
        }
      });
    }
    usable.push(given);
    for (const { clause: c, theta, from, parents } of fresh) {
      if (c === false) { record(false, from, parents, theta); return true; }
      for (const { clause: d, theta: phi } of [{ clause: c, theta }, ...factorsWithUnifiers(c)]) {
        const k = canonicalClause(d);
        if (!seen.has(k) && !isTautology(d)) {
          seen.add(k);
          if (d === c) record(d, from, parents, theta); else record(d, 'factor', [c], phi);
          if (!(subsumption && [...usable, ...support].some((e) => subsumes(e, d)))) support.push(d);
        }
      }
    }
    if (seen.size > maxClauses) return false;
  }
}

// ______________________________________________________________________________
// Symbolic differentiation (Exercise 9.21)

const isNum = (x) => typeof x === 'number';
const same = (a, b) => (isNum(a) || isNum(b) ? a === b : equal(a, b));
const neg = (x) => (isNum(x) ? -x : new Expr('-', x));

/** The symbolic derivative dy/dx of an arithmetic Expr (+, -, *, /, ** and log), not simplified. */
export function diff(y, x) {
  if (same(y, x)) return 1;
  if (isNum(y) || !y.args.length) return 0;
  const [u, op, v] = [y.args[0], y.op, y.args[y.args.length - 1]];
  const E = (o, ...args) => new Expr(o, ...args);
  if (op === '+') return E('+', diff(u, x), diff(v, x));
  if (op === '-' && y.args.length === 1) return neg(diff(u, x));
  if (op === '-') return E('-', diff(u, x), diff(v, x));
  if (op === '*') return E('+', E('*', u, diff(v, x)), E('*', v, diff(u, x)));
  if (op === '/') return E('/', E('-', E('*', v, diff(u, x)), E('*', u, diff(v, x))), E('*', v, v));
  if (op === '**' && isNum(v)) return E('*', E('*', v, E('**', u, v - 1)), diff(u, x));
  if (op === '**') {
    return E('+', E('*', E('*', v, E('**', u, E('-', v, 1))), diff(u, x)), E('*', E('*', E('**', u, v), E('log', u)), diff(v, x)));
  }
  if (op === 'log') return E('/', diff(u, x), u);
  throw new Error(`Unknown op: ${op} in diff(${y}, ${x})`);
}

/** Simplify an arithmetic Expr with the identities of 0 and 1 and a few others. */
export function simp(x) {
  if (isNum(x) || !x.args.length) return x;
  const args = x.args.map(simp), [u, op, v] = [args[0], x.op, args[args.length - 1]];
  const opposite = () => same(u, neg(v)) || same(v, neg(u));
  if (op === '+') {
    if (v === 0) return u;
    if (u === 0) return v;
    if (same(u, v)) return new Expr('*', 2, u);
    if (opposite()) return 0;
  } else if (op === '-' && args.length === 1) {
    if (isNum(u)) return -u;
    if (u.op === '-' && u.args.length === 1) return u.args[0];
  } else if (op === '-') {
    if (v === 0) return u;
    if (u === 0) return neg(v);
    if (same(u, v)) return 0;
    if (opposite()) return new Expr('*', 2, u);
  } else if (op === '*') {
    if (u === 0 || v === 0) return 0;
    if (u === 1) return v;
    if (v === 1) return u;
    if (same(u, v)) return new Expr('**', u, 2);
  } else if (op === '/') {
    if (u === 0) return 0;
    if (v === 0) return new Expr('Undefined');
    if (same(u, v)) return 1;
    if (opposite()) return -1;
  } else if (op === '**') {
    if (u === 0) return 0;
    if (v === 0) return 1;
    if (u === 1) return 1;
    if (v === 1) return u;
  } else if (op === 'log') {
    if (u === 1) return 0;
  } else throw new Error(`Unknown op: ${op}`);
  return new Expr(op, ...args);
}

/** Differentiate y with respect to x, then simplify. */
export function d(y, x) { return simp(diff(y, x)); }
