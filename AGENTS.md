# AGENTS.md — JUNS

Jogo de festa 3D para o Veyvox, irmão do Juno e do Jolf. Monorepo pnpm 10, TypeScript estrito, `AGPL-3.0-only`.
Comandos e estrutura: `README.md`.

- **`packages/engine` é puro e determinístico.** Sem `Math.random`, relógio ou API de Node/navegador. O
  sorteio usa `state.rng`, e o tempo entra como `SIM_DT`. O estado é JSON puro, porque vai viajar pela rede.
- **Minijogo novo** implementa `Minigame` (`src/types.ts`) em uma pasta própria da engine e entra em
  `src/minigames.ts`. No web, precisa de uma `Arena` (`three/arena.ts`), de nome, regra, imagem e controles em
  `game/minigames.ts` e das ordens da tela em `components/Hud.tsx`. A imagem é uma foto do próprio jogo.
  `rounds` é o número padrão de rodadas dele na partida.
- **A meta são 10 minijogos.** Escolha, sala, sorteio e resultados têm de caber com 10, no computador e no celular.
- **Cada minijogo sai uma vez por partida**, com as próprias rodadas. Elas somam pontos, e o XP só é pago quando
  ele fecha, igual para todos os minijogos e só pela colocação (`src/match.ts`).
- **Nenhum texto fica no código.** Tudo passa por `t()`/`useT()` e existe nos 25 arquivos de
  `src/i18n/locales`, inclusive nomes de bots e avisos pintados no chão; o teste acusa chave faltando. Confira
  alemão e russo (palavras longas), japonês e árabe (direita para a esquerda: use propriedades lógicas no CSS).
- **PC fraco conta.** Efeito novo caro precisa sair ou encolher em `Arena.setQuality('low')`. Não troque o número
  de luzes durante a rodada: recompila os materiais e trava a tela.
- **Bots devolvem o mesmo `PlayerInput` de uma pessoa.** Nada de atalho nas regras.
- **Mudou número de equilíbrio? Rode `balance`.** Medianas com 2, 3, 4 e 6 bots:
  - Eletroímã: 25, 40, 55 e 85 s. Ninguém deve morrer sem o peso ter trocado de mãos ao menos uma vez.
  - Linha de Tiro: 65, 100, 140 e 225 s, com cerca de dois terços dos corredores baleados. Com 2, cada lado
    vence perto de metade das vezes.
  - Triagem: 34, 38, 40 e 43 s, com a primeira morte perto de 25 s.
- **Tom: 16+, sombrio e pesado, nada de brinquedo.** O que fazer tem de estar claro nos primeiros segundos, sem
  ler instruções: uma regra por minijogo, poucas ações e a ordem do momento em letras enormes.
- **Rede:** o anfitrião decide tudo; o convidado roda a mesma engine alguns passos à frente e se corrige a
  cada retrato (`src/net/guestSession.ts`). Mortes e vitória só aparecem depois de confirmadas.
  - Todo minijogo precisa de `pack`/`unpack` curtos. `unpack` e `readEvent` validam tudo: os dados vêm de
    outra pessoa. `predict` avança sem matar nem pontuar, e `isOwnNow` diz quais eventos seus aparecem na hora.
  - `src/net` só conhece `Link` e `Network` (`link.ts`). O WebRTC fica em `peer.ts`; o Veyvox terá o dele.
  - Mudou mensagem ou regra que afete a previsão? Suba `PROTOCOL` em `protocol.ts`.
  - Mudou a rede? Os testes usam `fakeNetwork.ts`, com atraso, tremor e perda. `REPORT=1 pnpm test` mostra o erro.
- **Aparência** (`game/look.ts`) é uma lista curta de números, validada por `readLook`. Peça nova entra **no fim**
  da lista dela, senão muda a roupa de quem já salvou, e pede `PROTOCOL` novo. Depois gere de novo
  `assets/wardrobe.webp` com `tools/wardrobeSheet.ts`, no navegador com `pnpm dev` aberto.
- **Nada surge nem some de repente.** Porta abre, peça sai pela cortina, corpo cai com `ragdoll.ts`. Confira de
  perto se algo atravessa parede, roupa ou cenário.
- **Nada de `fetch` em `packages/web`.** O iframe de jogos do Veyvox usa `connect-src 'none'`: carregar GLB,
  som ou JSON por rede falha lá. Texturas são desenhadas em canvas e modelos são montados em código.
- **URLs de assets relativas** (`base: './'`), para servir no Pages e no Veyvox.
- **Sons:** hoje sintetizados com WebAudio. No iframe do Veyvox eles tocam, mas ignoram o aparelho de saída, o
  volume e o "ensurdecer" da chamada. A ponte `game:audio_*` resolve isso, mas só toca arquivos do pacote.
  O que falta no Veyvox está em `docs/pedido-para-o-veyvox.md`.
