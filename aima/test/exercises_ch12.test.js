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
});
