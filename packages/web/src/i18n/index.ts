import { create } from 'zustand';
import { recall, remember } from '../game/storage';
import { detectLanguage, isRtl, readLanguage, type Language, type LanguageChoice } from './languages';
import en from './locales/en.json';

export type Texts = typeof en;
export type TextKey = keyof Texts;
interface Vars {
  name?: string;
  game?: string;
  n?: number;
  total?: number;
}

/** Só o idioma em uso é baixado. O inglês vem junto e cobre uma falha de rede. */
const files = import.meta.glob<Texts>(['./locales/*.json', '!./locales/en.json'], { import: 'default' });

interface LanguageState {
  choice: LanguageChoice;
  code: Language;
  texts: Texts;
}
export const useLanguage = create<LanguageState>(() => ({ choice: 'auto', code: 'en', texts: en }));

export function fill(text: string, vars: Vars, rtl: boolean): string {
  return text.replace(/\{(\w+)\}/g, (_, key: string) => {
    const value = String(vars[key as keyof Vars] ?? '');
    // Isola o nome, para ele não embaralhar uma frase da direita para a esquerda.
    return rtl ? `\u2068${value}\u2069` : value;
  });
}

export function t(key: TextKey, vars: Vars = {}): string {
  const { texts, code } = useLanguage.getState();
  return fill(texts[key], vars, isRtl(code));
}

/** O mesmo `t`, redesenhando a tela quando o idioma muda. */
export function useT(): typeof t {
  useLanguage((s) => s.texts);
  return t;
}

let asked = 0;
let wanted: () => readonly string[] = () => navigator.languages ?? [navigator.language];

/** No automático, segue este idioma em vez do navegador. */
export async function followLocale(locale: string): Promise<void> {
  wanted = () => [locale];
  if (useLanguage.getState().choice === 'auto') await chooseLanguage('auto');
}

export async function chooseLanguage(choice: LanguageChoice): Promise<void> {
  const turn = ++asked;
  remember('language', choice);
  let code = choice === 'auto' ? detectLanguage(wanted()) : choice;
  let texts = en;
  const load = files[`./locales/${code}.json`];
  if (load) {
    try {
      texts = await load();
    } catch {
      code = 'en';
    }
  }
  // Outra escolha pode ter chegado durante a espera.
  if (turn !== asked) return;
  document.documentElement.lang = code === 'pt' ? 'pt-BR' : code;
  document.documentElement.dir = isRtl(code) ? 'rtl' : 'ltr';
  useLanguage.setState({ choice, code, texts });
}

/** Espera a fonte dos avisos pintados no chão e dos números das roupas. */
export async function floorFont(): Promise<void> {
  await document.fonts.load('40px "Saira Stencil One"', `${t('floor')} ${t('oRun')} 0`);
}

export function savedLanguage(): LanguageChoice {
  return readLanguage(recall('language')) ?? 'auto';
}
