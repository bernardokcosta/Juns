# AGENTS.md — JUNS

Jogo de festa 3D para o Veyvox, irmão do Juno e do Jolf. Monorepo pnpm 10, TypeScript estrito, regras em Rust,
`AGPL-3.0-only`.
Comandos e estrutura: `README.md`.

- **As regras existem uma vez só**, em `packages/engine/rules`: um módulo WebAssembly que o servidor do Veyvox e a página
  rodam iguais, a 128 passos por segundo. Regra repetida em TypeScript é erro: peça ao módulo por `src/questions.ts`.
- **O módulo é puro e determinístico.** Sem relógio, acaso ou dependência que não esteja no `Cargo.toml` por um bom motivo.
  O sorteio usa `Rng`, o tempo é `DT` e passos inteiros, e seno, raiz e parentes vêm de `math.rs`, que leva a `libm`.
- **Campo que se calcula** (o lugar de cada pessoa na Triagem, por exemplo) vai por `derived`: a página o lê, e a rede não o leva.
  Faltou um, a página recebe `undefined` e o boneco some sem erro nenhum. `session.test.ts` confere o lugar de todos.
- **Minijogo novo** ganha uma pasta em `rules/` e uma variante em `Id`, `Game` e `Bot` (`world.rs`). O estado diz os campos uma
  vez, em `Fields` (`fields.rs`), e daí saem a rede e o que a página lê. No web, precisa de uma `Arena` (`three/arena.ts`), de nome, regra, imagem e controles em
  `game/minigames.ts` e das ordens da tela em `components/Hud.tsx`. A imagem é uma foto do próprio jogo.
- **A meta são 10 minijogos.** Escolha, sala, sorteio e resultados têm de caber com 10, no computador e no celular.
- **Cada minijogo sai uma vez por partida**, com as próprias rodadas. Elas somam pontos, e o XP só é pago quando
  ele fecha, igual para todos os minijogos e só pela colocação (`rules/party.rs`).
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
- **Atrás de menu, cartaz ou pausa** (`Game.behind`) a cena sai a 75 quadros por segundo: ninguém vê mais do que isso ali.
- **Menus pelo controle:** `game/padMenu.ts` anda por qualquer botão visível da tela e manda Escape no B. Tela nova fecha com Escape.
- **Abertura:** o pacote entra em partes (`vite.config.ts`), pedidas já no `index.html`, e as regras vão comprimidas dentro do
  JavaScript: assim o base64 delas fica menor do que só com o gzip do servidor.
  Espera entre fatias usa `soon`, e não `setTimeout`, que para 4 ms por vez.
- **A sombra das pessoas é uma malha só**, leve e invisível (`silhouette`, `shadowOnly`). Bonecos passam de uma rodada
  para a outra: o que a cena muda neles tem de voltar em `Person.stand`.
- **Mouse preso:** o navegador o solta ao trocar de tela cheia, e só um clique prende de novo. `InputHub.onLoose` avisa, a tela
  pede o clique, e esse clique não atira. Quem cuida disso é `game/mouseLock.ts`: cada movimento vale uma vez só, na hora em que chega,
  e a recusa do navegador logo depois de um Escape não aparece para ninguém. Em sala, só motivo de teclado perdido (`hidden`, `window`, `covered`) solta as teclas.
- **Celular e tablet são só toque.** Todo botão tem pelo menos `--tap` de lado, e os tamanhos são em `rem`, que cresce com
  a tela. Mexeu em tela? Confira 320×568, 390×844 e 820×1180, em pé e deitado, 1366×650 e 1920×1080, com e sem `.immersive`.
- **Um material não serve a malhas de tipos diferentes** (comum, repetida, com osso): o Three.js procura o programa de novo a
  cada quadro. `separate` e `skinned` (`three/kit.ts`) cuidam disso.
- **Bots devolvem a mesma `Input` de uma pessoa.** Nada de atalho nas regras.
- **Mudou número de equilíbrio? Rode `balance`.** Medianas com 2, 3, 4 e 6 bots:
  - Eletroímã: 25, 40, 55 e 85 s. Ninguém deve morrer sem o peso ter trocado de mãos ao menos uma vez.
  - Linha de Tiro: 105, 145, 200 e 295 s, com perto de metade dos corredores mortos e três quartos feridos. Com 2, quem
    corre vence três de cada quatro vezes. A recarga longa (15 a 3,4 s) foi pedida: cada tiro tem de pesar.
  - Triagem: 34, 38, 40 e 43 s, com a primeira morte perto de 25 s.
- **Tom: 16+, sombrio e pesado, nada de brinquedo.** O que fazer tem de estar claro nos primeiros segundos, sem
  ler instruções: uma regra por minijogo, poucas ações e a ordem do momento em letras enormes.
- **Rede:** a sala (`rules/room.rs`) decide tudo. No Veyvox ela roda no servidor, dentro do `veyvox-play`; no Pages, na página de
  quem a criou (`net/table.ts`). A página fala com as duas do mesmo jeito, por uma `Door` e um `Link` (`net/link.ts`).
  - **A hora é a da sala:** os passos de uma rodada seguem `Door.now()`, que no Veyvox é o `time` da conexão. Silêncio, espera e
    nova tentativa (`net/client.ts`) seguem a da página, que não depende de ninguém.
  - **Cada pessoa anda à frente do servidor** só o bastante para as entradas chegarem a tempo, e vê os outros no retrato mais
    novo que a rede deixa. O começo vem da ida e volta que o Veyvox mediu (`Door.lead()`), e a rodada se acerta pelos retratos
    (`net/client.rs`). Tempo que a própria página ficou travada não
    é medida da rede: já deixou gente 50 passos adiantada sem motivo.
  - **Retratos** saem a cada passo, só com o que mudou desde o último que a pessoa diz ter. Entradas repetem as que o servidor
    ainda não confirmou, e acontecimentos repetem até serem ouvidos: perder um pacote não custa nada.
  - **Tiro:** o servidor volta os alvos até onde o atirador os via, no máximo 200 ms e nunca mais do que a
    rede dele explica: o atraso vem da página, e o servidor o confere com a própria medida (`latency`, `net/inbox.rs`). Vale o que
    estava na tela dele.
  - Regra que muda o que a pessoa vê de si mesma precisa rodar igual na previsão. O que é segredo (a hora do ímã, o que vem na
    esteira) nunca vai no retrato. `unpack` e os leitores validam tudo.
  - Um retrato passa longe dos 1100 bytes: hoje, perto de 100. Um passo custa uns 10 µs, e todos os jogos do servidor
    dividem o processador; o Veyvox só para o módulo que passa de 1 s em uma chamada. Conta cara entra em `prepare`, que roda
    ao abrir a sala.
  - Mudou mensagem, estado ou regra? Suba `PROTOCOL` em `room.rs`.
  - Mudou a rede? `rules/net/tests.rs` joga com atraso, tremor e perda, e `cargo test net:: -- --nocapture` mostra os números.
    Depois jogue com o servidor de verdade: `tools/call/check.mjs` e `tools/call/measure.mjs` (README).
- **Aparência** (`game/look.ts`) é uma lista curta de números, validada por `readLook`. Peça nova entra **no fim**
  da lista dela, senão muda a roupa de quem já salvou. Depois gere de novo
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
- **Nada de `fetch` em `packages/web`.** Texturas são desenhadas em canvas, modelos são montados em código e sons são
  sintetizados. O Veyvox só deixa buscar arquivos do próprio pacote; qualquer outro endereço falha lá.
- **URLs de assets relativas** (`base: './'`), para servir no Pages e no Veyvox.
- **Sons:** sintetizados com WebAudio em `game/audio.ts`. No Veyvox, `veyvox/callSfx.ts` grava cada um ao abrir
  (`sounds.make`) e toca por ele (`sounds.playMade`), no aparelho e no volume da chamada. Som novo entra também em `TAKES`: até 64 sons, 10 s cada e 120 s
  no total.
- **Veyvox** (API de jogos 1; contrato em `docs/systems/games-platform.md` de lá):
  - A página fala com ele só pelo `veyvox.js`, que o servidor põe ao lado do `index.html` e por isso não está no pacote.
    `veyvox/bridge.ts` o importa na hora, pelo endereço da página, para o Vite não procurar o arquivo. `veyvox/veyvox.d.ts` é
    cópia dos tipos de lá: não edite aqui. Mensagem direta para a página de fora não faz parte do contrato.
  - O pacote leva `server/rules.wasm`, e o manifesto diz em `simulation` onde ele está e quantos passos dá por segundo: mudou `HZ`
    em `lib.rs`, mude em `scripts/pack-plugin.mjs`. O Veyvox o abre com o que `createRoom` devolve em `simulation`.
  - `packages/server-plugin` cuida do cartão da sala, dos nomes e do XP, pelo que o módulo diz (`people`, `result`). Ele roda em um
    interpretador simples do Veyvox: nada de conta pesada. `src/server.d.ts` é
    cópia dos tipos de lá (`game_pages/server.d.ts`): não edite aqui.
  - `main.tsx` carrega o jogo só depois de `openCall()`: o que estava salvo já precisa estar em mãos. Chave nova de
    armazenamento entra em `KEYS` (`game/storage.ts`).
  - No celular há três botões do Veyvox no alto e no meio da tela. O que ficar ali desce com `.immersive`.
  - Versão nova: mude `version` no `package.json` da raiz e envie a etiqueta `vX.Y.Z`.
