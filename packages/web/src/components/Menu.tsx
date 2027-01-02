import { useEffect, useState, type FormEvent } from 'react';
import type { Game } from '../game/game';
import { NAME_LENGTH } from '../game/roster';
import { saveCount, savedCount, savedName, savedPlan, savePlan } from '../game/settings';
import { recall, remember } from '../game/storage';
import { cleanCode, cleanName, CODE_LENGTH } from '../net/protocol';
import { useT } from '../i18n';
import { useHud } from '../store';
import { CountPicker } from './CountPicker';
import { GamePicker } from './GamePicker';
import { WardrobeButton } from './Wardrobe';

/** Código que veio no convite. Fica depois do #, que o navegador não manda para o servidor. */
function invitedCode(): string {
  return cleanCode(new URLSearchParams(location.hash.slice(1)).get('sala') ?? '');
}

function Title() {
  const t = useT();
  return (
    <header className="title">
      <h1 className="logo">JUNS</h1>
      <p className="pitch">{t('pitch')}</p>
    </header>
  );
}

/** O aviso de conteúdo e a versão, que ajuda quando alguém conta um problema. */
function Foot() {
  const t = useT();
  return (
    <p className="small foot">
      <span>{t('blood')}</span>
      <span dir="ltr">v{__VERSION__}</span>
    </p>
  );
}

export function Menu({ game }: { game: Game }) {
  const t = useT();
  const [name, setName] = useState(() => recall('name') ?? '');
  const [code, setCode] = useState(invitedCode);
  const joining = useHud((s) => s.joining);
  const notice = useHud((s) => s.notice);

  const rename = (value: string) => {
    setName(value);
    remember('name', cleanName(value, ''));
  };
  const join = (e: FormEvent) => {
    e.preventDefault();
    if (code.length === CODE_LENGTH) void game.joinRoom(savedName(t('player')), code);
  };

  return (
    <section className="menu">
      <Title />
      <div className="gates">
        <div className="identity">
          <label className="field">
            <span>{t('yourName')}</span>
            <input
              value={name}
              maxLength={NAME_LENGTH}
              placeholder={t('nameHint')}
              autoComplete="off"
              onChange={(e) => rename(e.target.value)}
            />
          </label>
          <WardrobeButton game={game} />
        </div>
        {notice && (
          <p className="warning" role="alert">
            {t(notice)}
          </p>
        )}
        <button
          className="gate main-gate"
          type="button"
          disabled={joining}
          onClick={() => void game.createRoom(savedName(t('player')), savedCount(), savedPlan())}
        >
          <strong>{t(joining ? 'connecting' : 'createRoom')}</strong>
          <span>{t('withFriends')}</span>
        </button>
        <form className="join" onSubmit={join}>
          <label className="field">
            <span>{t('roomCode')}</span>
            <input
              className="code-input"
              dir="ltr"
              value={code}
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              onChange={(e) => setCode(cleanCode(e.target.value))}
            />
          </label>
          <button className="push steel small-push" type="submit" disabled={joining || code.length !== CODE_LENGTH}>
            {t('join')}
          </button>
        </form>
        <button className="gate" type="button" disabled={joining} onClick={() => game.openSetup(true)}>
          <strong>{t('buildMatch')}</strong>
          <span>{t('aloneHint')}</span>
        </button>
        <Foot />
      </div>
    </section>
  );
}

/** Na chamada do Veyvox não há menu: a sala já existe, e o jogo entra nela sozinho. */
export function CallWait({ game }: { game: Game }) {
  const t = useT();
  const notice = useHud((s) => s.notice);
  return (
    <section className="menu">
      <Title />
      <div className="gates">
        {notice ? (
          <p className="warning" role="alert">
            {t(notice)}
          </p>
        ) : (
          <p className="waiting" role="status">
            {t('connecting')}
          </p>
        )}
        <div className="actions">
          <WardrobeButton game={game} />
          <button className="plain" onClick={() => game.toMenu()}>
            {t('leaveRoom')}
          </button>
        </div>
        <Foot />
      </div>
    </section>
  );
}

/** Montar uma partida contra bots. */
export function Setup({ game }: { game: Game }) {
  const t = useT();
  const [plan, setPlan] = useState(savedPlan);
  const [count, setCount] = useState(savedCount);
  const change = (next: typeof plan) => {
    setPlan(next);
    savePlan(next);
  };
  useEffect(() => {
    const leave = (e: KeyboardEvent) => {
      if (e.code === 'Escape') game.openSetup(false);
    };
    window.addEventListener('keydown', leave);
    return () => window.removeEventListener('keydown', leave);
  }, [game]);
  return (
    <div className="board">
      <section className="plate board-plate" aria-labelledby="setup-title">
        <div className="board-main">
          <h2 id="setup-title">{t('setupTitle')}</h2>
          <GamePicker plan={plan} onPlan={change} />
        </div>
        <div className="board-side">
          <CountPicker
            count={count}
            onPick={(n) => {
              setCount(n);
              saveCount(n);
            }}
          />
          {plan.pool.length > 1 && <p className="small">{t('onceHint')}</p>}
          <div className="actions stack">
            <button className="push" onClick={() => game.start(savedName(t('player')), count, plan)}>
              {t('start')}
            </button>
            <button className="plain" onClick={() => game.openSetup(false)}>
              {t('toMenu')}
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
