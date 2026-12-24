import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import sheet from '../assets/wardrobe.webp';
import type { Game } from '../game/game';
import { COLORS, PARTS, presetLook, randomLook, TONES, type Look, type LookPart } from '../game/look';
import { savedLook } from '../game/settings';
import { useLanguage, useT, type TextKey } from '../i18n';
import type { Framing } from '../three/wardrobe';

const hex = (color: number) => `#${color.toString(16).padStart(6, '0')}`;

/** Onde começa cada parte na folha de fotos, contada em quadros. Ver `tools/wardrobeSheet.ts`. */
export const SHEET_COLUMNS = 8;
export const SHEET_PARTS = ['build', 'outfit', 'gloves', 'hat', 'mask', 'extra', 'print'] as const;
const FRAMES = SHEET_PARTS.reduce((sum, part) => sum + PARTS[part], 0);
const ROWS = Math.ceil(FRAMES / SHEET_COLUMNS);
const firstFrame = (part: (typeof SHEET_PARTS)[number]) =>
  SHEET_PARTS.slice(0, SHEET_PARTS.indexOf(part)).reduce((sum, p) => sum + PARTS[p], 0);

interface Row {
  part: LookPart;
  label: TextKey;
  /** Só faz sentido em certas escolhas: cor de máscara sem máscara, por exemplo. */
  when?: (look: Look) => boolean;
}
interface Tab {
  id: string;
  label: TextKey;
  framing: Framing;
  rows: readonly Row[];
}

const TABS: readonly Tab[] = [
  { id: 'outfit', label: 'clothes', framing: 'body', rows: [{ part: 'outfit', label: 'clothes' }, { part: 'main', label: 'color' }, { part: 'trim', label: 'detailColor' }] },
  { id: 'hat', label: 'headwear', framing: 'head', rows: [{ part: 'hat', label: 'headwear' }, { part: 'hatColor', label: 'color', when: (l) => l.hat > 0 }] },
  { id: 'mask', label: 'mask', framing: 'head', rows: [{ part: 'mask', label: 'mask' }, { part: 'maskColor', label: 'color', when: (l) => l.mask > 0 }] },
  {
    id: 'hands',
    label: 'handsFeet',
    framing: 'body',
    rows: [{ part: 'gloves', label: 'gloves' }, { part: 'gloveColor', label: 'gloveColor', when: (l) => l.gloves > 0 }, { part: 'bootColor', label: 'bootColor' }],
  },
  { id: 'back', label: 'back', framing: 'back', rows: [{ part: 'extra', label: 'gear' }, { part: 'print', label: 'print' }] },
  { id: 'body', label: 'body', framing: 'body', rows: [{ part: 'build', label: 'body' }, { part: 'tone', label: 'skin' }] },
];

const isPictured = (part: LookPart): part is (typeof SHEET_PARTS)[number] => (SHEET_PARTS as readonly string[]).includes(part);

export function WardrobeButton({ game }: { game: Game }) {
  const t = useT();
  return (
    <button className="push steel small-push" type="button" onClick={() => game.openWardrobe(savedLook() ?? presetLook(0))}>
      {t('character')}
    </button>
  );
}

function Choices({ row, look, onPick }: { row: Row; look: Look; onPick: (part: LookPart, value: number) => void }) {
  const t = useT();
  const { part, label } = row;
  const palette = part === 'tone' ? TONES : COLORS;
  const pictured = isPictured(part);
  return (
    <fieldset className="wear-row">
      <legend>{t(label)}</legend>
      <div className={pictured ? `wear-pictures${PARTS[part] === 9 ? ' five' : ''}` : 'wear-colors'}>
        {Array.from({ length: PARTS[part] }, (_, i) => {
          const frame = pictured ? firstFrame(part) + i : 0;
          const style = pictured
            ? {
                backgroundImage: `url(${sheet})`,
                backgroundSize: `${SHEET_COLUMNS * 100}% ${ROWS * 100}%`,
                backgroundPosition: `${((frame % SHEET_COLUMNS) / (SHEET_COLUMNS - 1)) * 100}% ${(Math.floor(frame / SHEET_COLUMNS) / (ROWS - 1)) * 100}%`,
              }
            : { backgroundColor: hex(palette[i]!) };
          return (
            <label key={i} style={style}>
              <input type="radio" name={part} checked={look[part] === i} aria-label={`${t(label)} ${i + 1}`} onChange={() => onPick(part, i)} />
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}

/** Montar o próprio personagem, vendo tudo no corpo na hora. */
export function Wardrobe({ game }: { game: Game }) {
  const t = useT();
  const [look, setLook] = useState<Look>(() => savedLook() ?? presetLook(0));
  const [tab, setTab] = useState(TABS[0]!);
  const panel = useRef<HTMLElement>(null);
  const drag = useRef<number | null>(null);
  // Em árabe o painel muda de lado.
  const language = useLanguage((s) => s.code);

  // O painel tapa um lado da tela: a pessoa fica no meio do que sobra.
  useLayoutEffect(() => {
    const fit = () => {
      const box = panel.current!.getBoundingClientRect();
      const [w, h] = [window.innerWidth, window.innerHeight];
      const wide = box.width < w * 0.8;
      const side = box.left > w / 2 - box.width / 2 ? 1 : -1;
      game.view.frameWardrobe(tab.framing, wide ? { x: (side * box.width) / w, y: 0 } : { x: 0, y: (h - box.top) / h });
    };
    fit();
    const watch = new ResizeObserver(fit);
    watch.observe(panel.current!);
    window.addEventListener('resize', fit);
    return () => {
      watch.disconnect();
      window.removeEventListener('resize', fit);
    };
  }, [game, tab, language]);

  useEffect(() => {
    panel.current?.focus();
    const key = (e: KeyboardEvent) => {
      if (e.code === 'Escape') game.closeWardrobe();
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [game]);

  const change = (next: Look) => {
    setLook(next);
    game.wear(next);
  };
  const turn = (e: ReactPointerEvent) => {
    if (drag.current === null) return;
    game.view.turnWardrobe((e.clientX - drag.current) * 0.011);
    drag.current = e.clientX;
  };
  const release = () => {
    drag.current = null;
  };

  return (
    <div className="wardrobe">
      <div
        className="wear-stage"
        onPointerDown={(e) => {
          drag.current = e.clientX;
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={turn}
        onPointerUp={release}
        onPointerCancel={release}
      />
      <section className="plate wear-panel" ref={panel} tabIndex={-1} aria-labelledby="wear-title">
        <h2 id="wear-title">{t('character')}</h2>
        <div className="modes wear-tabs">
          {TABS.map((item) => (
            <label key={item.id} className={item === tab ? 'on' : ''}>
              <input
                type="radio"
                name="wear-tab"
                checked={item === tab}
                onChange={(e) => {
                  setTab(item);
                  e.target.closest('label')?.scrollIntoView({ block: 'nearest', inline: 'center' });
                }}
              />
              {t(item.label)}
            </label>
          ))}
        </div>
        <div className="wear-rows" key={tab.id}>
          {tab.rows
            .filter((row) => row.when?.(look) ?? true)
            .map((row) => (
              <Choices key={row.part} row={row} look={look} onPick={(part, value) => change({ ...look, [part]: value })} />
            ))}
        </div>
        <div className="wear-actions">
          <button className="push steel" type="button" onClick={() => change(randomLook())}>
            {t('random')}
          </button>
          <button className="push" type="button" onClick={() => game.closeWardrobe()}>
            {t('done')}
          </button>
        </div>
      </section>
    </div>
  );
}
