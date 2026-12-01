// Language identification with character trigrams: the models are trained offline by
// trainLanguageModels.js, and the page loads only their counts (languageModels.json).
import { languageClassifier } from './languageModels.js';

const names = { english: 'English', french: 'French', german: 'German' };

fetch('languageModels.json')
  .then((response) => response.json())
  .then((models) => {
    const classify = languageClassifier(models);
    const button = document.getElementById('test_button');
    button.disabled = false;
    button.addEventListener('click', () => {
      const text = document.getElementById('test_phrase').value;
      document.getElementById('test_result').textContent = text.trim() ? names[classify(text)] : '';
    });
  });
