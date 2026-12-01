// The character trigram models of the language classifier, shared by the page and by the
// script that trains them offline (trainLanguageModels.js).
import { unicodeWords, NgramCharModel } from '../aima/nlp.js';
import { CountingProbDist, NaiveBayesSimple } from '../aima/learning.js';

/** The character trigrams of the words of a text, each as a string such as ' th' or 'the'. */
export function trigrams(text) {
  const model = new NgramCharModel(3, unicodeWords(text));
  return [...model.objects.values()].flatMap((t) => Array(model.count(t)).fill(t.join('')));
}

/** A naive Bayes classifier from {language: {trigram: count}}, with add-one smoothing and
 * the same prior for every language; it takes a text and returns its language. */
export function languageClassifier(models) {
  const languages = Object.keys(models);
  const distribution = new Map();
  for (const language of languages) {
    const dist = new CountingProbDist([], 1);
    for (const [trigram, count] of Object.entries(models[language])) {
      for (let i = 0; i < count; i++) dist.add(trigram);
    }
    distribution.set([language, 1 / languages.length], dist);
  }
  const classify = NaiveBayesSimple(distribution);
  return (text) => classify(trigrams(text));
}
