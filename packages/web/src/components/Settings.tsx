import { useEffect, useRef } from 'react';
import type { Game } from '../game/game';
import { chooseLanguage, useLanguage, useT, type TextKey } from '../i18n';
import { LANGUAGES, type LanguageChoice } from '../i18n/languages';
import { aimFactor } from '../game/settings';
import { useHud } from '../store';
import { GRAPHICS, type Graphics } from '../three/quality';

const GRAPHICS_NAMES: Record<Graphics, TextKey> = { auto: 'automatic', low: 'low', medium: 'medium', high: 'high' };

/** Som e ajustes, no canto de todas as telas. */
export function CornerButtons({ game }: { game: Game }) {
  const t = useT();
  const muted = useHud((s) => s.muted || s.volume === 0);
  const open = useHud((s) => s.settings);
  const sound = t(muted ? 'soundOn' : 'soundOff');
  return (
    <>
      <button className="icon" onClick={() => game.toggleMute()} aria-label={sound} title={sound}>
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M4 9v6h4l5 4V5L8 9z" fill="currentColor" />
          {muted ? <path d="M16 9l5 6m0-6l-5 6" /> : <path d="M16 9q2 3 0 6M18.5 6.5q4 5.5 0 11" />}
        </svg>
      </button>
      <button
        className="icon settings-button"
        onClick={() => game.openSettings(!open)}
        aria-expanded={open}
        aria-label={t('settings')}
        title={t('settings')}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M3 7h9m6 0h3M3 17h3m6 0h9" />
          <circle cx="15" cy="7" r="3" />
          <circle cx="9" cy="17" r="3" />
        </svg>
      </button>
    </>
  );
}

export function SettingsPanel({ game }: { game: Game }) {
  const t = useT();
  const choice = useLanguage((s) => s.choice);
  const code = useLanguage((s) => s.code);
  const graphics = useHud((s) => s.graphics);
  // No mudo, o controle mostra o que se ouve: nada.
  const volume = useHud((s) => (s.muted ? 0 : s.volume));
  const touch = useHud((s) => s.touch);
  const aimSpeed = useHud((s) => s.aimSpeed);
  const speed = new Intl.NumberFormat(code, { maximumFractionDigits: 2 }).format(aimFactor(aimSpeed));
  const percent = new Intl.NumberFormat(code, { style: 'percent' }).format(volume);
  // Fora do jogo os botões ficam em coluna, e o painel abre ao lado deles.
  const docked = useHud((s) => s.screen === 'menu' || s.screen === 'setup' || s.screen === 'lobby');
  const panel = useRef<HTMLElement>(null);

  useEffect(() => {
    panel.current?.focus();
    const leave = (e: Event) => {
      const at = e.target as Element;
      if (panel.current?.contains(at) || at.closest?.('.settings-button')) return;
      game.openSettings(false);
    };
    const key = (e: KeyboardEvent) => {
      if (e.code !== 'Escape') return;
      // Escape fecha só este painel, não a pausa que está atrás.
      e.stopImmediatePropagation();
      game.openSettings(false);
    };
    window.addEventListener('pointerdown', leave);
    window.addEventListener('keydown', key, true);
    return () => {
      window.removeEventListener('pointerdown', leave);
      window.removeEventListener('keydown', key, true);
    };
  }, [game]);

  const detected = LANGUAGES.find((l) => l.code === code)!.name;
  return (
    <section className={`plate settings${docked ? ' docked' : ''}`} ref={panel} tabIndex={-1} aria-labelledby="settings-title">
      <h2 id="settings-title">{t('settings')}</h2>
      <label className="field">
        <span>{t('language')}</span>
        <select value={choice} onChange={(e) => void chooseLanguage(e.target.value as LanguageChoice)}>
          <option value="auto">{choice === 'auto' ? `${t('automatic')} (${detected})` : t('automatic')}</option>
          {LANGUAGES.map((l) => (
            <option key={l.code} value={l.code} lang={l.code}>
              {l.name}
            </option>
          ))}
        </select>
      </label>
      <fieldset className="field">
        <legend>{t('graphics')}</legend>
        <div className="choices">
          {GRAPHICS.map((g) => (
            <label key={g} className={g === graphics ? 'on' : ''}>
              <input type="radio" name="graphics" checked={g === graphics} onChange={() => game.setGraphics(g)} />
              {t(GRAPHICS_NAMES[g])}
            </label>
          ))}
        </div>
      </fieldset>
      {graphics === 'auto' && <p className="small">{t('graphicsHint')}</p>}
      <label className="field">
        <span className="volume">
          {t('volume')}
          <b aria-hidden="true">{percent}</b>
        </span>
        <input
          type="range"
          min={0}
          max={100}
          aria-label={t('volume')}
          aria-valuetext={percent}
          style={{ '--v': `${volume * 100}%` } as React.CSSProperties}
          value={Math.round(volume * 100)}
          onChange={(e) => game.setVolume(Number(e.target.value) / 100)}
        />
      </label>
      {!touch && (
        <label className="field">
          <span className="volume">
            {t('aimSpeed')}
            <b aria-hidden="true">{speed}</b>
          </span>
          <input
            type="range"
            min={0}
            max={100}
            aria-label={t('aimSpeed')}
            style={{ '--v': `${aimSpeed * 100}%` } as React.CSSProperties}
            value={Math.round(aimSpeed * 100)}
            onChange={(e) => game.setAimSpeed(Number(e.target.value) / 100)}
          />
        </label>
      )}
      <button className="push steel" onClick={() => game.openSettings(false)}>
        {t('close')}
      </button>
    </section>
  );
}
