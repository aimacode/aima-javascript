// Trains the character trigram models of the language classifier on the texts of aima-data and
// writes them to languageModels.json, which the page loads instead of the texts.
// Run from the root of the repository: node 22-Natural-Language-Processing/trainLanguageModels.js
import { readFileSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { unicodeWords, NgramCharModel } from '../aima/nlp.js';
import { languageClassifier } from './languageModels.js';

const WORDS = 24000;  // training words of each language (Faust, the German text, has about 31000)
const TOP = 1000;     // trigrams kept for each language
const read = (...files) => unicodeWords(files.map((f) => readFileSync(new URL('../aima-data/' + f, import.meta.url), 'utf8')).join('\n'));
const faust = read('GE-text/faust.txt');
const corpora = {
  english: [read('EN-text/pride.txt', 'EN-text/sense.txt'), read('EN-text/flatland.txt')],
  french: [read('FR-text/zola.txt', 'FR-text/persuasion.txt'), read('FR-text/olivier_twist.txt')],
  german: [faust.slice(0, WORDS), faust.slice(WORDS)],
};

const models = {};
for (const [language, [train]] of Object.entries(corpora)) {
  const model = new NgramCharModel(3, train.slice(0, WORDS));
  models[language] = Object.fromEntries(model.top(TOP).map(([count, t]) => [t.join(''), count]));
}
const json = JSON.stringify(models);
writeFileSync(new URL('languageModels.json', import.meta.url), json + '\n');
const text = Object.values(corpora).map(([train]) => train.slice(0, WORDS).join(' ')).join(' ');
console.log(`training text: ${Buffer.byteLength(text)} bytes, ${gzipSync(text).length} gzipped`);
console.log(`languageModels.json: ${Buffer.byteLength(json) + 1} bytes, ${gzipSync(json).length} gzipped`);

// accuracy on pieces of 1, 3 and 10 words of texts not used in training
const classify = languageClassifier(models);
for (const n of [1, 3, 10]) {
  let right = 0, total = 0;
  for (const [language, [, test]] of Object.entries(corpora)) {
    for (let i = 0; i + n <= test.length && i < 1000 * n; i += n, total++) {
      if (classify(test.slice(i, i + n).join(' ')) === language) right++;
    }
  }
  console.log(`${n} words: ${(100 * right / total).toFixed(1)}% right`);
}
