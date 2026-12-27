# JUNS

Jogo de festa 3D com minijogos curtos, para os canais de voz do
[Veyvox](https://github.com/bernardokcosta/veyvox) e também no navegador.

**Jogar agora:** https://bernardokcosta.github.io/Juns/

**Estado:** protótipo. Dá para jogar três minijogos contra bots ou com até 6 pessoas, no navegador por código de
sala ou dentro de uma chamada do Veyvox.

Contém violência e sangue.

## A partida

Jogue um minijogo só ou marque vários. **Cada um sai uma vez por partida**, em ordem sorteada, com o próprio
número de rodadas: 3 no Eletroímã, 1 na Linha de Tiro e 3 na Triagem, ou de 1 a 5, à sua escolha.

As rodadas de um minijogo somam pontos entre si. Quando ele acaba, a colocação paga XP, de 100 para o primeiro
a 10 para o último, e todos os minijogos valem o mesmo. Quem somar mais XP no fim vence. No navegador, o XP
vale só para aquela partida; no Veyvox, ele também soma no ranking do servidor.

## Personagem

O botão **Personagem**, no menu e na sala, abre o vestiário: 9 roupas, 12 opções para a cabeça, 12 máscaras,
luvas, botas, 7 equipamentos, 8 estampas, 3 corpos e a cor de cada parte. Arraste a pessoa para girar.
A aparência fica salva, e todos na sala veem a sua. Quem não monta a própria usa a do lugar.

## Ajustes

No canto da tela, com o jogo aberto ou no menu:

- **Idioma:** 25, os mesmos do Juno e do Jolf. No automático, segue o do navegador ou o do Veyvox. Cada pessoa da sala vê no seu.
- **Velocidade da mira**, no fuzil.
- **Gráficos:** baixos, médios ou altos. No automático, o jogo reduz até rodar liso e desiste se reduzir não ajudar.
  No meio da rodada só a nitidez muda; materiais e luzes mais leves esperam o próximo minijogo.
- **Volume** e mudo.

## No Veyvox

Precisa do Veyvox **1.18.4 ou mais novo**. Um administrador instala com este endereço de manifesto e aprova as
permissões:

```text
https://github.com/bernardokcosta/Juns/releases/latest/download/manifest.json
```

| Permissão | Para quê |
|---|---|
| `voice.presence` | saber quem saiu da chamada e passar a sala adiante |
| `profiles.read` | mostrar o nome do anfitrião no cartão da sala |
| `ranking.write` | pagar o XP no ranking do servidor |
| `realtime.data` | levar a partida de uma pessoa a outra pelo canal da chamada |

- **Sem código de sala:** quem está na chamada entra pelo cartão da sala. O nome é o do Veyvox.
- **Se o anfitrião sair**, a partida acaba e a sala volta para a montagem com a próxima pessoa como anfitriã. Leva
  um instante pelo botão de sair, cerca de 5 segundos ao fechar o jogo e até uns 20 se o computador dela travar.
- **Ranking:** cada minijogo com pelo menos duas pessoas paga XP pela colocação. O servidor faz a conta, mas confia
  nas colocações que o computador do anfitrião manda.
- **Sons** saem no aparelho e no volume escolhidos no Veyvox.

## Rodar

```bash
pnpm install
pnpm dev         # abre o jogo em http://localhost:5173
pnpm test        # regras do jogo
pnpm typecheck
pnpm build       # gera packages/web/dist e packages/server-plugin/dist
pnpm pack:plugin # monta em dist/ o pacote e o manifesto do Veyvox
pnpm --filter @juns/engine balance   # simula centenas de rodadas só com bots
```

Para medir o desenho, com `pnpm dev` aberto, no console do navegador:
`(await import('/tools/bench.ts')).bench('linha', 'medium')`.

Para medir como na chamada, com uma pessoa por iframe e rede com atraso, tremor e perda (precisa do Chrome instalado),
dentro de `packages/web`:

```bash
node tools/call/build.mjs . /tmp/depois           # e outra pasta para a versão a comparar
node tools/call/measure.mjs --build antes=/tmp/antes --build depois=/tmp/depois --game linha --seat 1
```

## Eletroímã

Uma pessoa está acorrentada a um peso de ferro. **Quando o ímã ligar, ela morre. Encoste em outra para passar
o peso.** O último vivo vence.

- **Ninguém sabe a hora certa.** A luz falha, o zumbido sobe e o coração acelera conforme ela chega perto.
- **Com o peso:** você corre mais que os outros. O bote alcança quem está um pouco além do braço.
- **Sem o peso:** o bote empurra. Serve para se livrar de quem persegue ou jogar alguém em cima dele.
- **Quem acabou de passar** não pode receber de volta na hora.

## Linha de Tiro

Uma pessoa tem o fuzil no alto da torre. **As outras precisam chegar até ela. O primeiro tiro deixa lento, o segundo
mata.** Cada um atira uma vez por rodada, e quem somar mais pontos vence.

- **O laser aceso** avisa que o fuzil está carregado. Depois de cada tiro há uma recarga: é a hora de correr.
- **Parado, você se abaixa** e cabe atrás das coberturas baixas. O mergulho cruza um vão mais depressa.
- **Empurre** quem estiver na sua frente: ele cambaleia e fica exposto. Só esbarrar quase não desloca ninguém.
- **Em 80 segundos** as coleiras de quem ficou no pátio explodem.
- **Pontos:** 3 para quem chegar primeiro e 1 para quem ainda estiver vivo. Para o atirador, 2 por pessoa
  baleada e mais 2 se ninguém chegar.

## Triagem

Cada um está acorrentado à própria esteira, ao lado de uma fornalha. **Queime os quadros. Deixe as ferramentas
passarem. No terceiro erro, quem queima é você.** O último vivo vence.

- **Todos recebem as mesmas peças**, na mesma ordem. A esteira só acelera e, de tempos em tempos, dispara.
- **Cada erro** acende uma lâmpada e encurta a corrente. Apertar sem nada na fornalha não conta como erro.
- **Pegadinhas:** um martelo pintado é quadro; uma ferramenta com uma mão decepada agarrada é ferramenta.
- **Ninguém errou em 100 segundos?** Vence quem errou menos e, no empate, quem queimou mais rápido.

## Controles

| | Teclado e mouse | Controle | Toque |
|---|---|---|---|
| Correr | WASD ou setas | Alavanca esquerda | Arrastar o dedo no lado esquerdo da tela |
| Dar o bote, mergulhar | Espaço ou clique | A ou X | Botão vermelho |
| Empurrar, na Linha de Tiro | E, K ou botão direito | B ou RB | Botão menor |
| Queimar | Espaço ou clique | A ou X | Botão vermelho ou qualquer lugar da tela |
| Mirar o fuzil | Mouse | Alavanca | Arrastar o dedo, até em cima do botão de tiro |
| Atirar | Clique ou Espaço | A ou X | Botão vermelho |

O jogo se ajusta a telas do celular ao monitor de 24 polegadas, em pé ou deitado. No celular e no tablet dá para
fazer tudo só com toque: o direcional nasce onde o dedo encosta e acompanha o dedo. Onde o navegador deixa, há um
botão de tela cheia no menu, e a tela não apaga durante a partida.

## Jogar com amigos no navegador

Uma pessoa cria a sala e passa o código ou o convite; os lugares vazios viram bots.

- **Quem criou a sala** escolhe os minijogos, as rodadas e o número de jogadores.
- **O computador de quem criou a sala roda a partida.** Se essa pessoa sair, a sala fecha. Trocar de aba
  não atrapalha.
- **Quem cai** é substituído por um bot e retoma o lugar se voltar na mesma aba antes do fim da partida.
- **Quem chega no meio** assiste e entra na partida seguinte.
- **A conexão é direta entre os navegadores** (WebRTC). O servidor público do PeerJS só apresenta os dois
  lados, então ele precisa estar no ar para alguém entrar. Redes de empresa ou escola podem bloquear.
- **Internet fraca:** quem está atrasado recebe só o retrato mais novo da partida, em vez de uma fila de velhos.
- Conexão direta quer dizer que os participantes da sala podem descobrir o IP uns dos outros.

Para publicar: envie o repositório para o GitHub e, em Settings > Pages, escolha "GitHub Actions".
O fluxo está em `.github/workflows/pages.yml`.

Para lançar uma versão do plugin: mude `version` no `package.json` da raiz, faça o commit e envie a etiqueta de mesmo
número, como `v0.1.0`. O fluxo `.github/workflows/release.yml` testa, monta o pacote e cria a release.

## Estrutura

```text
packages/engine/  regras puras e determinísticas, bots e pontuação (@juns/engine)
  src/types.ts      contrato Minigame, comum a todos os minijogos
  src/minigames.ts  lista dos minijogos
  src/match.ts      sorteio das rodadas, XP e classificação
  src/eletroima/    constants.ts (números de equilíbrio), sim.ts, bot.ts, wire.ts
  src/linha/        a mesma divisão, para a Linha de Tiro
  src/triagem/      a mesma divisão, para a Triagem
  tools/            relatórios de equilíbrio, um por minijogo
packages/server-plugin/  lado do servidor no Veyvox: salas, troca de anfitrião e XP (@juns/server-plugin)
packages/web/     React 19, Vite, Zustand e Three.js (@juns/web)
  src/game/         sessão, plano da partida, ajustes, controles e sons
  src/i18n/         idiomas: um JSON por língua, carregado só quando usado
  src/net/          salas, previsão de movimento e transporte WebRTC
  src/veyvox/       ponte com o Veyvox, rede pelo canal da chamada, lugar na sala e sons
  src/three/        view.ts (renderização), quality.ts (níveis gráficos) e uma arena por minijogo
                    person.ts, outfits.ts, gear.ts e ragdoll.ts: corpo, roupas, equipamento e quedas
  src/components/   menu, vestiário, escolha dos minijogos, sala, ajustes, sorteio e telas
  tools/            wardrobeSheet.ts: fotos das peças do vestiário; lab.ts: bonecos e cenas quadro a quadro; call/: medição como na chamada
scripts/          pack-plugin.mjs: monta o pacote do Veyvox
```

## Licença

AGPL-3.0-only.
