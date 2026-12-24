# JUNS

Jogo de festa 3D com minijogos curtos, para os canais de voz do
[Veyvox](https://github.com/bernardokcosta/veyvox) e também no navegador.

**Jogar agora:** https://bernardokcosta.github.io/Juns/

**Estado:** protótipo. Dá para jogar o primeiro minijogo contra bots ou com até 6 pessoas
por código de sala. O plugin do Veyvox ainda não existe.

## Rodar

```bash
pnpm install
pnpm dev         # abre o jogo em http://localhost:5173
pnpm test        # regras do jogo
pnpm typecheck
pnpm build       # gera packages/web/dist
pnpm --filter @juns/engine balance   # simula centenas de rodadas só com bots
```

## Eletroímã (2 a 6 jogadores)

Uma pessoa está acorrentada a um peso de ferro. **Quando o ímã ligar, ela morre. Encoste em outra para passar
o peso.** O último vivo vence a rodada. A partida tem 3 rodadas, ou 5 quando são só dois jogadores.

- **Ninguém sabe a hora certa.** A luz falha, o zumbido sobe e o coração acelera conforme ela chega perto.
- **Com o peso:** você corre mais que os outros. O bote alcança quem está um pouco além do braço.
- **Sem o peso:** o bote empurra. Serve para se livrar de quem persegue ou jogar alguém em cima dele.
- **Quem acabou de passar** não pode receber de volta na hora.

Contém violência e sangue.

| | Teclado e mouse | Controle | Toque |
|---|---|---|---|
| Correr | WASD ou setas | Alavanca esquerda | Lado esquerdo da tela |
| Dar o bote | Espaço ou clique (mira no cursor) | A ou X | Botão vermelho |

## Jogar com amigos

Uma pessoa cria a sala e passa o código ou o convite; os lugares vazios viram bots.

- **O computador de quem criou a sala roda a partida.** Se essa pessoa sair, a sala fecha. Trocar de aba
  não atrapalha.
- **Quem cai** é substituído por um bot e retoma o lugar se voltar na mesma aba antes do fim da partida.
- **Quem chega no meio** assiste e entra na partida seguinte.
- **A conexão é direta entre os navegadores** (WebRTC). O servidor público do PeerJS só apresenta os dois
  lados, então ele precisa estar no ar para alguém entrar. Redes de empresa ou escola podem bloquear.
- Conexão direta quer dizer que os participantes da sala podem descobrir o IP uns dos outros.

Para publicar: envie o repositório para o GitHub e, em Settings > Pages, escolha "GitHub Actions".
O fluxo está em `.github/workflows/pages.yml`.

## Estrutura

```text
packages/engine/  regras puras e determinísticas, bots e pontuação (@juns/engine)
  src/types.ts      contrato Minigame, comum a todos os minijogos
  src/eletroima/    constants.ts (números de equilíbrio), sim.ts, bot.ts
packages/web/     React 19, Vite, Zustand e Three.js (@juns/web)
  src/game/         sessão, controles e sons
  src/net/          salas, previsão de movimento e transporte WebRTC
  src/three/        cenário, pessoas, corrente, ímã, efeitos e câmera
  src/components/   menu, sala e telas
```

## Licença

AGPL-3.0-only.
