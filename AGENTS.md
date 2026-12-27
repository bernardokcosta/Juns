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
  de luzes durante a rodada: recompila os materiais e trava a tela. Esconder um grupo com luz dentro também conta.
- **O que só aparece no meio da rodada já fica na cena, escondido**, para `GameView.warm` prepará-lo antes. Confira com
  `tools/bench.ts`: `late` tem de vir vazio. Compare tempos na mesma execução, porque eles mudam com o uso do computador.
  Para comparar versões como na chamada, `tools/call/measure.mjs` as intercala, com rede ruim e um iframe por pessoa.
- **Montagem cara vai em fatias.** Peça de boneco entra por `keep` (`three/slices.ts`), e `Arena.sew` veste as pessoas aos
  poucos atrás do cartaz. Trocar de ou para `low` refaz os materiais: só acontece no cartaz ou no menu. Não mude o
  tamanho do canvas no meio da rodada: com a placa cheia isso trava por até um segundo.
- **Quadros:** `FramePace` (`game/pace.ts`) limita acima de 170 Hz, menos com a mira na mão. O `dt` do desenho é o tempo
  desde o último desenho, e não desde o último passo: em sala o relógio do worker anda entre os dois.
- **A sombra das pessoas é uma malha só**, leve e invisível (`silhouette`, `shadowOnly`). Bonecos passam de uma rodada
  para a outra: o que a cena muda neles tem de voltar em `Person.stand`.
- **Mouse preso:** o navegador o solta ao trocar de tela cheia, e só um clique prende de novo. `InputHub.onLoose` avisa, a tela
  pede o clique, e esse clique não atira. Em sala, só motivo de teclado perdido (`hidden`, `window`, `covered`) solta as teclas.
- **Celular e tablet são só toque.** Todo botão tem pelo menos `--tap` de lado, e os tamanhos são em `rem`, que cresce com
  a tela. Mexeu em tela? Confira 320×568, 390×844 e 820×1180, em pé e deitado, 1366×650 e 1920×1080, com e sem `.immersive`.
- **Um material não serve a malhas de tipos diferentes** (comum, repetida, com osso): o Three.js procura o programa de novo a
  cada quadro. `separate` e `skinned` (`three/kit.ts`) cuidam disso.
- **Bots devolvem o mesmo `PlayerInput` de uma pessoa.** Nada de atalho nas regras.
- **Mudou número de equilíbrio? Rode `balance`.** Medianas com 2, 3, 4 e 6 bots:
  - Eletroímã: 25, 40, 55 e 85 s. Ninguém deve morrer sem o peso ter trocado de mãos ao menos uma vez.
  - Linha de Tiro: 105, 145, 200 e 295 s, com perto de metade dos corredores mortos e três quartos feridos. Com 2, quem
    corre vence três de cada quatro vezes. A recarga longa (15 a 3,4 s) foi pedida: cada tiro tem de pesar.
  - Triagem: 34, 38, 40 e 43 s, com a primeira morte perto de 25 s.
- **Tom: 16+, sombrio e pesado, nada de brinquedo.** O que fazer tem de estar claro nos primeiros segundos, sem
  ler instruções: uma regra por minijogo, poucas ações e a ordem do momento em letras enormes.
- **Rede:** o anfitrião decide tudo; o convidado roda a mesma engine alguns passos à frente e se corrige a
  cada retrato (`src/net/guestSession.ts`). Mortes e vitória só aparecem depois de confirmadas.
  - Todo minijogo precisa de `pack`/`unpack` curtos. `unpack` e `readEvent` validam tudo: os dados vêm de
    outra pessoa. `predict` avança sem matar nem pontuar, e `isOwnNow` diz quais eventos seus aparecem na hora.
  - Decisão que depende do instante exato (o alçapão da Triagem) viaja no comando, por `claim`, e o anfitrião a aceita
    com uma folga pequena. Sem isso, o que a pessoa viu acontecer é desfeito na tela dela.
  - O canal garantido trava de 200 a 500 ms quando perde um pacote. Por isso morte, tiro e troca do peso vão também nos
    retratos, numerados (`receiveEvents`): vale o que chegar primeiro. `news.test.ts` mede a demora.
  - O canal rápido leva bytes (`net/bytes.ts`), e um retrato só serve a todos (`Network.cast`). Pacote grande ou demais
    enfileira: com 850 bytes a 60 por segundo e perda, até a conexão direta engasgou. Confira o tamanho com `REPORT=1`.
  - `Link.direct` decide o ritmo: 60 retratos por segundo direto, 30 pelo servidor da chamada, que para por cerca de 1 s
    quando perde certos pacotes. Isso é do LiveKit e não tem conserto daqui; quem liga as pessoas direto é o Veyvox.
  - 120 passos por segundo foram medidos: 10 a 25 ms a menos no comando, pelo dobro de processador e de rede. Ficou em 60.
  - Engasgo do anfitrião não pode virar atraso: a `InputQueue` gasta o excesso aos poucos. `stall.test.ts` cobre.
  - `src/net` só conhece `Link` e `Network` (`link.ts`). O WebRTC fica em `peer.ts`; o canal da chamada, em
    `veyvox/callNetwork.ts`, com no máximo 1200 bytes por retrato e 14 KiB por mensagem garantida.
  - Mudou mensagem ou regra que afete a previsão? Suba `PROTOCOL` em `protocol.ts`.
  - Mudou a rede? Os testes usam `fakeNetwork.ts`, com atraso, tremor e perda. `REPORT=1 pnpm test` mostra o erro.
    `smooth.test.ts` mede correção, saltos e atraso do comando em cada tipo de rede.
- **Aparência** (`game/look.ts`) é uma lista curta de números, validada por `readLook`. Peça nova entra **no fim**
  da lista dela, senão muda a roupa de quem já salvou, e pede `PROTOCOL` novo. Depois gere de novo
  `assets/wardrobe.webp` com `tools/wardrobeSheet.ts`, no navegador com `pnpm dev` aberto.
- **Força aplicada a cada quadro depende de `dt`.** Há monitor de 300 Hz: empurrão fixo por quadro fez o corpo voar.
  Use `Ragdoll.drive`, e `shove` só uma vez. `towerFall.test.ts` cobre a queda de 24 a 500 Hz.
- **Luz de frente não pode virar clarão.** `capShine` (`three/kit.ts`) põe teto no reflexo de cada luz, menor quando ela
  bate de raspão, e `roundBlur` (`three/grade.ts`) arredonda o brilho. Luz na parede sai sempre de uma lâmpada visível.
- **Sombra do holofote:** `sharpen` (`yardArena.ts`) aproxima o começo dela conforme a distância. Sem isso, longe, a luz da
  mira atravessa as caixas. A lâmpada fica junto do olho do atirador, para a sombra se esconder atrás de cada coisa.
- **Mãos:** `Person.hold` escolhe a pose dos dedos e `grasp` agarra; toda pose usada entra em `HOLDS` (`three/arena.ts`).
- **Mexeu em boneco, roupa ou cena? Fotografe** com `tools/lab.ts`, de frente e de costas, nos três portes.
- **Nada surge nem some de repente.** Porta abre, peça sai pela cortina, corpo cai com `ragdoll.ts`. Confira de
  perto se algo atravessa parede, roupa ou cenário.
- **Nada de `fetch` em `packages/web`.** O iframe de jogos do Veyvox usa `connect-src 'none'`: carregar GLB,
  som ou JSON por rede falha lá. Texturas são desenhadas em canvas e modelos são montados em código.
- **URLs de assets relativas** (`base: './'`), para servir no Pages e no Veyvox.
- **Sons:** sintetizados com WebAudio em `game/audio.ts`. No Veyvox, `veyvox/callSfx.ts` grava cada um ao abrir e toca
  pela ponte, no aparelho e no volume da chamada. Som novo entra também em `TAKES`: até 64 sons, 10 s cada e 120 s
  no total.
- **Veyvox** (contrato em `docs/systems/games-platform.md` de lá, a partir da 1.18.4):
  - `packages/server-plugin` só cuida da sala: presença, quem é o anfitrião, fase e XP. A partida não passa por ele.
    `src/hostTypes.ts` é cópia da API do Veyvox. O XP sai da colocação, com `xpForPlace`, nunca do navegador.
  - `main.tsx` carrega o jogo só depois de `openCall()`: o que estava salvo já precisa estar em mãos. Chave nova de
    armazenamento entra em `KEYS` (`game/storage.ts`).
  - No celular há três botões do Veyvox no alto e no meio da tela. O que ficar ali desce com `.immersive`.
  - Versão nova: mude `version` no `package.json` da raiz e envie a etiqueta `vX.Y.Z`.
