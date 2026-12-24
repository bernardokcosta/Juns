# Pedido: jogos 3D em tempo real dentro da chamada

> **Atendido no Veyvox 1.18.4.** Fica como registro do que o JUNS pediu. O contrato que vale é o
> `docs/systems/games-platform.md` do Veyvox.

> Cole este texto inteiro no agente que cuida do repositório `veyvox`.
> Escrito a partir da leitura da versão 1.18.3 (`19aec6d`). Confira cada referência antes de mudar: o código pode ter andado.

## Objetivo

Deixar o Veyvox 100% compatível com jogos de ação em tempo real como o JUNS: um jogo de festa 3D (Three.js), de 1 a 6
pessoas, em que o computador de quem abriu a sala decide tudo e manda de 20 a 30 retratos pequenos por segundo para os
convidados. Juno e Jolf têm de continuar funcionando exatamente como hoje.

Já funciona e não precisa mudar: pacote e instalação por manifesto, permissões aprovadas pelo administrador, WebGL no
iframe, `import()` de arquivos do pacote, `host:init` com usuário, idioma e sala, `game:storage_*`, e o Electron sem
redução de ritmo em segundo plano.

Antes de escrever código, leia `AGENTS.md`, `docs/systems/games-platform.md`, `voice.md` e `web-security.md`, e
escreva a nota de projeto que o repositório pede para mudanças de contrato e de permissão.

## Bloqueia o jogo

### 1. Canal em tempo real entre os jogadores

Hoje o estado só anda por HTTP (60 comandos por minuto) e pelo aviso no WebSocket, e o iframe tem `connect-src 'none'`.
Não há como mandar 30 mensagens por segundo.

Use o LiveKit, que já está conectado na chamada, por meio da ponte `VeyvoxGameBridge`. Os tokens já levam
`canPublishData: true` (`server/src/routes/livekit.ts`).

Permissão nova: `realtime.data`, aprovada pelo administrador e anunciada em `host:init` como `features: { realtime: 1 }`.

| Mensagem | Conteúdo |
| --- | --- |
| `game:realtime_open` | `{ requestId }` |
| `host:realtime_opened` | `{ requestId, ok, selfId, maxFastBytes, maxReliableBytes, code? }` |
| `host:realtime_peers` | `{ peers: [{ userId, displayName, avatarUrl }] }`, a lista inteira a cada mudança |
| `game:realtime_send` | `{ to: userId[], channel: 'fast' \| 'reliable', data: string \| ArrayBuffer }` |
| `host:realtime_message` | `{ from: userId, channel, data }` |
| `host:realtime_state` | `{ state: 'open' \| 'reconnecting' \| 'closed', congested }` |
| `host:realtime_error` | `{ code: 'too_large' \| 'rate_limited' \| 'not_peer' \| 'not_permitted' \| 'closed' }`, sem inundar |
| `game:realtime_close` | vazio |

Regras:

- `fast` usa o envio com perda e sem ordem do LiveKit; `reliable` usa o confiável e ordenado.
- Só é par quem está na sala do LiveKit **e** com o mesmo jogo e a mesma sala abertos (`voiceUserStates[..].game`).
  Confira ao enviar e ao receber. `from` vem da identidade do LiveKit, nunca do conteúdo.
- Tópico `game:<gameId>:<roomId>`, com `destinationIdentities` explícito.
- Separe pelo tópico **antes** de `handleDataReceived` (`web/src/hooks/useLiveKit.ts`), que trata todo pacote como
  dado de voz.
- Limites sugeridos: `fast` até 1200 bytes, `reliable` até 14 KiB, 200 mensagens/s e 256 kB/s por cliente. Com a fila
  cheia, descarte os `fast`; nunca os enfileire. A voz tem prioridade.
- Quem entra no meio aparece em `host:realtime_peers`. Quem cai tem cerca de 15 s para voltar antes de sair da lista.

### 2. A partida não pode morrer quando a voz reconecta

`web/src/components/games/GameSession.tsx` devolve `null` sempre que o estado da voz não é `connected`. Uma oscilação de
rede desmonta o iframe e apaga a partida de todos, se for a do anfitrião.

Mantenha o iframe montado durante `reconnecting`, com uma tolerância de cerca de 60 s. Desmonte só ao sair, trocar de
canal ou cair de vez.

### 3. Liberar workers do próprio jogo

`buildGameAssetCsp` (`server/src/utils/csp.ts`) não define `worker-src`, então vale o `script-src`, que não aceita
`blob:`. O JUNS usa um worker desses para o anfitrião continuar simulando com a janela escondida.

Acrescente `worker-src blob:` à política dos jogos, com teste e a mudança em `web-security.md`.

## Importante

4. **Permissões antigas.** Manifestos sem `permissions` recebem a lista inteira (`shared/src/games.ts`). Congele uma
   lista legada com as quatro atuais, para `realtime.data` não ser dada de graça a jogos antigos.
5. **Visível ou não.** `host:focus_changed` vira falso ao minimizar, mas também ao ensurdecer ou abrir uma janela.
   Crie `host:visibility_changed { visible, reason }` e mantenha o evento atual como está.
6. **Teclado.** Dê foco ao iframe ao entrar no jogo e ao voltar para ele; hoje WASD só funciona depois de um clique.
   No navegador, o apertar-para-falar ouve só a janela principal: crie `game:key_event { code, down }`, opcional e aceito
   apenas para os atalhos de voz, soltando tudo ao perder o foco. Avise se a tecla de falar for também tecla do jogo.
7. **Mouse preso para mirar.** O iframe é `sandbox="allow-scripts"`. Acrescente `allow-pointer-lock`, porque há um
   minijogo de tiro, e `allow="fullscreen; gamepad; autoplay"`. **Nunca** acrescente `allow-same-origin`.
8. **Celular.** Crie `game:set_presentation { immersive, orientation, keepAwake }`: esconder as barras, pedir tela
   deitada e não deixar a tela apagar. Microfone e sair têm de continuar alcançáveis.

## Bom ter

9. **Som gerado pelo jogo.** O som feito dentro do iframe toca, mas ignora o aparelho de saída escolhido e o limitador.
   Um `game:audio_register_sfx { id, wavBytes }`, com limite de tamanho, resolveria.

## Pronto quando

1. Dois clientes na mesma sala do jogo trocam mensagens nos dois canais, e um terceiro na chamada, sem o jogo aberto,
   não recebe nada.
2. Pacotes de quem não é par, de outra sala ou acima do limite são descartados.
3. Sem `realtime.data`, abrir o canal responde `not_permitted`. Manifestos antigos não ganham a permissão.
4. Reconexão curta e reconexão completa do LiveKit não recarregam o iframe, e as mensagens voltam.
5. O anfitrião minimiza ou esconde a janela por 60 s e os convidados continuam recebendo.
6. Seis pessoas por 10 minutos, com voz e tela compartilhada, sem fila crescendo e sem piora na voz. Registre a
   latência mediana e a de 95%.
7. `stream_watch`, ensurdecer, Juno e Jolf continuam iguais.
8. O apertar-para-falar no navegador funciona com o jogo em foco e nunca fica preso aberto.

Siga as regras do repositório: TypeScript estrito, textos no catálogo de idiomas, testes, `docs/systems/*` no mesmo
PR e commits em inglês no padrão Conventional Commits. A API v1 dos plugins só cresce com membros opcionais.

No fim, me diga o que ficou diferente deste pedido, com os nomes finais das mensagens e os limites, para o JUNS se
adaptar.

## O que não foi testado

Isto veio de leitura do código, sem rodar nada. Falta medir a latência real e o efeito na voz, e conferir o controle
de videogame dentro do iframe, o Safari do iPhone e o Android em segundo plano.
