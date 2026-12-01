import { test } from 'node:test';
import assert from 'node:assert/strict';
import { expr, subst, equal, FolKB, folBcAsk } from '../logic.js';
import { romaniaMap } from '../search.js';

// 12-Knowledge-Representation/ex_16
test('ch12_ex16: a definite-clause route KB finds a Romanian path within the fuel of the tank', () => {
  const roads = Object.entries(romaniaMap.graphDict).flatMap(([a, ns]) => Object.keys(ns).map((b) => `Road(${a}, ${b})`));
  // Path(x, y, p, n): p is a path of at most n roads from x to y (n in successor notation)
  const kb = new FolKB([...roads, 'Path(x, x, Cons(x, Nil), n)', '(Road(x, y) & Path(y, z, p, n)) ==> Path(x, z, Cons(x, p), S(n))']);
  const q = expr('Path(Arad, Bucharest, p, S(S(S(Zero))))'), theta = folBcAsk(kb, q).next().value;
  let path = expr('p');
  for (let i = 0; i < 50; i++) { const t = subst(theta, path); if (equal(t, path)) break; path = t; }
  const cities = [];
  for (; path.op !== 'Nil'; path = path.args[1]) cities.push(path.args[0].op);
  assert.equal(cities[0], 'Arad');
  assert.equal(cities.at(-1), 'Bucharest');
  const legs = cities.slice(1).map((b, i) => romaniaMap.graphDict[cities[i]][b]);
  assert.ok(legs.every((d) => d !== undefined));
  // 0.02 gallons per mile from a 20-gallon tank
  assert.ok(0.02 * legs.reduce((s, d) => s + d, 0) <= 20);
  // as in the community answer: the roads out of Arad, a path the query returns, and a 1000-mile range
  assert.deepEqual(romaniaMap.get('Arad'), { Zerind: 75, Sibiu: 140, Timisoara: 118 });
  const given = expr('Path(Arad, Bucharest, Cons(Arad, Cons(Sibiu, Cons(Fagaras, Cons(Bucharest, Nil)))), S(S(S(Zero))))');
  assert.ok(!folBcAsk(kb, given).next().done);
  assert.ok(20 / 0.02 === 1000 && 1000 >= 140 + 80 + 97 + 101);
});

// 12-Knowledge-Representation/ex_15
test('ch12_ex15: Allen relations between the six intervals of the Kennedys and Johnson', () => {
  // as in the community answer: Allen's relations between the six intervals, from their dates
  const intervals = { LK: ['1917-05-29', '1963-11-22'], IK: ['1917-05-29', '1919-05-29'], PK: ['1961-01-20', '1963-11-22'],
    LJ: ['1908-08-27', '1973-01-22'], PJ: ['1963-11-22', '1969-01-20'], LO: ['1961-08-04', '2026-12-01'] };
  const relation = (i, j) => {
    const [[bi, ei], [bj, ej]] = [intervals[i], intervals[j]];
    if (ei < bj) return 'Before';
    if (ei === bj) return 'Meet';
    if (bi === bj && ei === ej) return 'Equals';
    if (bi === bj && ei < ej) return 'Starts';
    if (ei === ej && bi > bj) return 'Finishes';
    if (bj < bi && ei < ej) return 'During';
    if (bi < bj && bj < ei && ei < ej) return 'Overlap';
    return null;
  };
  const expected = [['Starts', 'IK', 'LK'], ['Finishes', 'PK', 'LK'], ['During', 'LK', 'LJ'], ['Meet', 'LK', 'PJ'],
    ['Overlap', 'LK', 'LO'], ['Before', 'IK', 'PK'], ['During', 'IK', 'LJ'], ['Before', 'IK', 'PJ'], ['Before', 'IK', 'LO'],
    ['During', 'PK', 'LJ'], ['Meet', 'PK', 'PJ'], ['Overlap', 'PK', 'LO'], ['During', 'PJ', 'LJ'], ['Overlap', 'LJ', 'LO'],
    ['During', 'PJ', 'LO']];
  assert.equal(new Set(expected.map(([, i, j]) => [i, j].sort().join())).size, 15);
  for (const [rel, i, j] of expected) assert.equal(relation(i, j), rel, `${i} ${j}`);
});

// 12-Knowledge-Representation/ex_28
test('ch12_ex28: compatibility of camera parts through interfaces, conflicts and replacements', () => {
  // as in the community answer: compatibility through interfaces, conflicts and replacements
  const kb = new FolKB(['Accepts(x, k, i) & Provides(y, k, i) ==> Compatible(y, x)',
    'InOrder(o, x) & InOrder(o, y) & Accepts(x, k, j) & Provides(y, k, i) & Different(i, j) ==> Conflict(o, y, x)',
    'Conflict(o, y, x) & Provides(y, k, i) & Accepts(x, k, j) & Provides(z, k, j) ==> Replacement(o, y, z)',
    'Accepts(CamA, Battery, BT40)', 'Accepts(CamA, Card, SD)', 'Accepts(CamB, Battery, BT60)', 'Accepts(CamB, Card, CFexpress)',
    'Provides(Bat1, Battery, BT40)', 'Provides(Bat2, Battery, BT60)', 'Provides(Card1, Card, SD)', 'Provides(Card2, Card, CFexpress)',
    'Different(BT40, BT60)', 'Different(BT60, BT40)', 'Different(SD, CFexpress)', 'Different(CFexpress, SD)',
    'InOrder(O1, CamA)', 'InOrder(O1, Bat2)']);
  const answers = (q, v) => [...new Set([...folBcAsk(kb, expr(q))].map((t) => String(subst(t, expr(v)))))].sort();
  assert.deepEqual(answers('Compatible(y, CamA)', 'y'), ['Bat1', 'Card1']);
  assert.deepEqual(answers('Conflict(O1, y, x)', 'y'), ['Bat2']);
  assert.deepEqual(answers('Replacement(O1, Bat2, z)', 'z'), ['Bat1']);
});

const HANDS = ['AA', 'AK', 'KK'];
const deals = () => HANDS.flatMap((a) => HANDS.flatMap((b) => HANDS.map((c) => [a, b, c])))
  .filter((d) => [...d.join('')].filter((x) => x === 'A').length <= 4 && [...d.join('')].filter((x) => x === 'K').length <= 4);

// A player knows their own hand if every world they cannot tell apart agrees on it
const knows = (player, deal, worlds) => new Set(worlds.filter((w) => [0, 1, 2].every((i) => i === player || w[i] === deal[i]))
  .map((w) => w[player])).size === 1;
const announceDontKnow = (player, worlds) => worlds.filter((w) => !knows(player, w, worlds));

// Run the truthful announcements of the players in turns; whether they were truthful, and the worlds left
function announce(turns, deal) {
  let worlds = deals(), truthful = true;
  for (const p of turns) {
    truthful = truthful && !knows(p, deal, worlds);
    worlds = announceDontKnow(p, worlds);
  }
  return [truthful, worlds];
}

// 12-Knowledge-Representation/ex_22
test('ch12_ex22: what Carlos can announce in the three card games', () => {
  const [alice, bob, carlos] = [0, 1, 2];
  // game 1: Alice and Bob do not know; Carlos sees A-A and K-K
  const [ok1, w1] = announce([alice, bob], ['AA', 'KK', 'AK']);
  assert.ok(ok1 && knows(carlos, ['AA', 'KK', 'AK'], w1));
  assert.deepEqual([...new Set(w1.filter((w) => w[0] === 'AA' && w[1] === 'KK').map((w) => w[2]))], ['AK']);
  for (const wrong of ['AA', 'KK']) {
    const deal = ['AA', 'KK', wrong], worlds = deals();
    assert.ok(knows(alice, deal, worlds) || knows(bob, deal, announceDontKnow(alice, worlds)));
  }
  // game 2: Carlos, Alice and Bob do not know; Alice K-K, Bob A-K
  for (const deal of deals().filter((d) => d[0] === 'KK' && d[1] === 'AK')) {
    const [truthful, worlds] = announce([carlos, alice, bob], deal);
    assert.equal(truthful, deal[2] === 'AK');
    if (truthful) assert.ok(knows(carlos, deal, worlds));
  }
  // game 3: Alice, Carlos, Bob and Alice again do not know; Alice and Bob hold A-K
  for (const deal of deals().filter((d) => d[0] === 'AK' && d[1] === 'AK')) {
    const [truthful, worlds] = announce([alice, carlos, bob, alice], deal);
    assert.equal(truthful, deal[2] === 'AK');
    if (truthful) assert.ok(knows(carlos, deal, worlds));
  }
  // as in the community answer: 19 deals, and in every order of play someone knows his hand at the
  // latest on the 5th turn
  assert.equal(deals().length, 19);
  let longest = 0;
  for (const order of [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]]) {
    for (const deal of deals()) {
      let worlds = deals(), turn = 0;
      while (!knows(order[turn % 3], deal, worlds)) { worlds = announceDontKnow(order[turn % 3], worlds); turn++; }
      longest = Math.max(longest, turn + 1);
    }
  }
  assert.equal(longest, 5);
});

// Description -> Category [Connector Modifier]*, Modifier -> Attribute [Op Value]
function parseDescription(text) {
  const tokens = text.match(/with|and|,|=|>|<|\$?[\d.]+\s*(?:GHz|GB)?|[A-Za-z]+/g).map((t) => t.trim());
  const [category, ...rest] = tokens, modifiers = [];
  while (rest.length) {
    const connector = rest.shift(), attribute = rest.shift();
    assert.ok(['with', 'and', ','].includes(connector));
    if (['=', '>', '<'].includes(rest[0])) {
      const op = rest.shift();
      modifiers.push([attribute, op, Number(rest.shift().replace(/[^\d.]/g, ''))]);
    } else modifiers.push([attribute, null, null]);
  }
  return [category, modifiers];
}

const ops = { '=': (a, b) => a === b, '>': (a, b) => a > b, '<': (a, b) => a < b };
const matches = (product, modifiers) => modifiers.every(([attr, op, v]) => attr in product && (op === null || ops[op](product[attr], v)));

// 12-Knowledge-Representation/ex_29
test('ch12_ex29: the product-description grammar extracts the CPU and price constraints', () => {
  const [category, modifiers] = parseDescription('computer with CPU > 2.5 GHz and price < $500');
  assert.equal(category, 'computer');
  assert.deepEqual(modifiers, [['CPU', '>', 2.5], ['price', '<', 500]]);
  const offers = [{ CPU: 3.0, price: 450 }, { CPU: 2.0, price: 300 }, { CPU: 3.2, price: 700 }];
  assert.deepEqual(offers.filter((o) => matches(o, modifiers)), [offers[0]]);
  // as in the community answer: only the first computer, and a modifier may be a bare attribute
  assert.deepEqual(parseDescription('computer with CPU'), ['computer', [['CPU', null, null]]]);
});
