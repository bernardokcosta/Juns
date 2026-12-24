import { describe, expect, it } from 'vitest';
import { fill, type Texts } from '.';
import { detectLanguage, LANGUAGES } from './languages';

const locales = import.meta.glob<Texts>('./locales/*.json', { import: 'default', eager: true });
const marks = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort().join();
const base = locales['./locales/pt.json']!;

describe('idiomas', () => {
  it('tem um arquivo para cada idioma da lista, e nenhum a mais', () => {
    expect(Object.keys(locales).sort()).toEqual(LANGUAGES.map((l) => `./locales/${l.code}.json`).sort());
  });

  it.each(Object.entries(locales))('%s tem todos os textos e marcadores', (_, texts) => {
    expect(Object.keys(texts)).toEqual(Object.keys(base));
    for (const [key, text] of Object.entries(texts)) {
      expect(text.trim(), key).not.toBe('');
      expect(marks(text), key).toBe(marks(base[key as keyof Texts]));
    }
    expect(texts.botNames.split(',')).toHaveLength(8);
    expect(texts.floor.split('|')).toHaveLength(2);
    // A ordem do momento precisa caber em letras enormes.
    for (const [key, text] of Object.entries(texts)) if (/^o[A-Z]/.test(key)) expect([...text].length, key).toBeLessThan(15);
  });

  it('usa o primeiro idioma do navegador que o jogo tem', () => {
    expect(detectLanguage(['ca-ES', 'pt-PT', 'en'])).toBe('pt');
    expect(detectLanguage(['nn-NO'])).toBe('nb');
    expect(detectLanguage(['zh-Hant-TW'])).toBe('zh');
    expect(detectLanguage(['xx'])).toBe('en');
    expect(detectLanguage([])).toBe('en');
  });

  it('troca os marcadores e isola nomes no árabe', () => {
    expect(fill('{n} de {total}', { n: 1, total: 3 }, false)).toBe('1 de 3');
    expect(fill('{name}', { name: 'Ana' }, true)).toBe('\u2068Ana\u2069');
  });
});
