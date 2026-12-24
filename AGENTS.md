# AGENTS.md — JUNS

Jogo de festa 3D para o Veyvox, irmão do Juno e do Jolf. Monorepo pnpm 10, TypeScript estrito, `AGPL-3.0-only`.
Comandos e estrutura: `README.md`.

- **`packages/engine` é puro e determinístico.** Sem `Math.random`, relógio ou API de Node/navegador. O
  sorteio usa `state.rng`, e o tempo entra como `SIM_DT`. O estado é JSON puro, porque vai viajar pela rede.
- **Minijogo novo** implementa `Minigame` (`src/types.ts`) em uma pasta própria da engine e entra em
  `src/minigames.ts`. No web, precisa de uma `Arena` (`three/arena.ts`), de nome, regra, imagem e controles em
  `game/minigames.ts` e das ordens da tela em `components/Hud.tsx`. A imagem é uma foto do próprio jogo.
- **Todo minijogo vale o mesmo XP**, dado só pela colocação (`src/match.ts`). Pontos internos ficam no minijogo.
- **Bots devolvem o mesmo `PlayerInput` de uma pessoa.** Nada de atalho nas regras.
- **Mudou número de equilíbrio? Rode `balance`.** Medianas com 2, 3, 4 e 6 bots:
  - Eletroímã: 25, 40, 55 e 85 s. Ninguém deve morrer sem o peso ter trocado de mãos ao menos uma vez.
  - Linha de Tiro: 45, 70, 90 e 130 s, com cerca de metade dos corredores baleados. Com 2, cada lado vence
    perto de metade das vezes.
- **Tom: 16+, sombrio e pesado, nada de brinquedo.** O que fazer tem de estar claro nos primeiros segundos, sem
  ler instruções: uma regra por minijogo, poucas ações e a ordem do momento em letras enormes.
- **Rede:** o anfitrião decide tudo; o convidado roda a mesma engine alguns passos à frente e se corrige a
  cada retrato (`src/net/guestSession.ts`). Mortes e vitória só aparecem depois de confirmadas.
  - Todo minijogo precisa de `pack`/`unpack` curtos. `unpack` e `readEvent` validam tudo: os dados vêm de
    outra pessoa. `predict` avança sem matar nem pontuar, e `isOwnNow` diz quais eventos seus aparecem na hora.
  - `src/net` só conhece `Link` e `Network` (`link.ts`). O WebRTC fica em `peer.ts`; o Veyvox terá o dele.
  - Mudou mensagem ou regra que afete a previsão? Suba `PROTOCOL` em `protocol.ts`.
  - Mudou a rede? Os testes usam `fakeNetwork.ts`, com atraso, tremor e perda. `REPORT=1 pnpm test` mostra o erro.
- **Nada de `fetch` em `packages/web`.** O iframe de jogos do Veyvox usa `connect-src 'none'`: carregar GLB,
  som ou JSON por rede falha lá. Texturas são desenhadas em canvas e modelos são montados em código.
- **URLs de assets relativas** (`base: './'`), para servir no Pages e no Veyvox.
- **Sons:** hoje sintetizados com WebAudio. No Veyvox terão de passar pela ponte `game:audio_*`, que só toca
  arquivos do pacote, para respeitar o volume e o "ensurdecer" da chamada.
