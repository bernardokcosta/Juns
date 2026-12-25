# Pedido: deixar o Veyvox o mais leve possível com um jogo aberto na chamada

> Cole este texto inteiro no agente que cuida do repositório `veyvox`.
> Escrito a partir da leitura do código da versão 1.18.5 (`34432158`). Nada aqui foi medido em chamada real: o que está
> como **lido no código** é fato, o que está como **medir** é suspeita. Confira cada referência antes de mudar.

## Objetivo

Jogadores do JUNS (jogo 3D de ação, 1 a 6 pessoas) reclamam de lag, teleporte, mira lagada e mouse perdendo o foco.
A maior parte era do próprio jogo e já foi corrigida lá. Falta garantir que o Veyvox não acrescente atraso, travadas nem
perda de foco enquanto um jogo está aberto. Juno e Jolf têm de continuar funcionando como hoje, e a voz continua com
prioridade sobre o jogo.

Como o JUNS usa o Veyvox:

- O computador de quem abriu a sala decide a partida. Ele manda de 20 a 30 retratos por segundo para cada convidado, até
  1200 bytes, pelo canal `fast`. Cada convidado manda até 60 pacotes pequenos de comandos por segundo, também por `fast`.
- O jogo desenha a cada quadro da tela, em WebGL, e prende o mouse em um dos minijogos.
- 30 ms de travada já aparecem como tranco. 100 ms no computador do anfitrião atrapalham todos.

Antes de escrever código, leia `AGENTS.md`, `docs/systems/games-platform.md`, `voice.md` e `web-security.md`.

## Regra do trabalho: medir, mudar, medir

Não otimize por palpite. Primeiro monte a medição do item 1, guarde os números de antes, e só mantenha a mudança que
melhorar um deles. O que não melhorar nada, desfaça e diga no relatório. Trate cada item como uma mudança separada.

## 1. Medição (faça primeiro)

Com uma chamada de 3 a 6 pessoas, todas falando, um jogo aberto e uma transmissão de tela sendo assistida, meça no
aplicativo de computador, no navegador e no celular:

1. **Ida e volta do canal `fast`**: um par de páginas de teste (ou um jogo de teste) manda um pacote com o horário a
   30 por segundo e o outro devolve. Anote mediana, p95, p99, perda e maior intervalo entre chegadas.
2. **Parte que é do Veyvox**: tempo entre `RoomEvent.DataReceived` e a mensagem chegar ao iframe, e entre
   `postMessage` do jogo e `publishData`. Mediana e p95.
3. **Tarefas longas** (`PerformanceObserver` com `longtask`) e quadros perdidos no documento do Veyvox, por minuto, com o
   jogo aberto. Diga o que causou as dez maiores.
4. **Quantas vezes por minuto** `VoiceGrid`, os quadros dos participantes e a barra lateral são desenhados de novo com o
   jogo ocupando a tela (Profiler do React).

Deixe a medição atrás de uma opção de desenvolvimento, para poder repetir.

## 2. O jogo e o Veyvox dividem a mesma linha de execução? (medir; pode ser o item que mais pesa)

**Lido no código:** o iframe vem da mesma origem do Veyvox, com `sandbox="allow-scripts allow-pointer-lock"`
(`packages/web/src/components/games/GameIframeHost.tsx`). A origem dele é opaca, mas isso sozinho não garante um processo
próprio: depende da versão do Chromium e das opções do Electron.

**Medir:** em uma gravação de desempenho e em `chrome://process-internals`, veja se o iframe roda em outro processo no
Electron empacotado, no Chrome, no Edge e no Chrome do Android.

**Se dividir o processo:** cada renderização do React para o jogo, e cada quadro do jogo (10 ms ou mais em computador fraco)
atrasa a voz e os pacotes. Dê ao jogo um processo próprio. Caminhos, do mais simples ao mais trabalhoso: isolamento de
iframes com `sandbox` do Chromium no Electron, ou servir os arquivos dos jogos em uma origem separada de verdade. Nunca
use `allow-same-origin`, e não afrouxe a CSP.

## 3. O caminho dos pacotes passa pela linha principal nos dois sentidos

**Lido no código:** `DataReceived` (`hooks/useLiveKit.ts`) → `dispatchGameData` → `GameRealtimeChannel.receive` →
`postMessage` para o iframe, e o inverso em `send`. Qualquer renderização longa do Veyvox segura os pacotes e os entrega
amontoados. O tratamento em si é curto; o problema é a fila atrás de outro trabalho.

- Reduza o que concorre com esse caminho (itens 4 e 5). É o ganho principal.
- **Avalie** entregar ao iframe um `MessagePort` no `host:realtime_opened`, só para dados, separado das outras mensagens da
  ponte. Só vale se a medição mostrar ganho: a porta sozinha não tira o trabalho da linha principal.
- Não passe nenhum pacote do jogo por store, estado do React ou `console`. Hoje não passa; proteja isso com um teste.
- Em `send`, a lista de identidades é refeita a cada pacote com `new Set(message.to.slice(...))`. É barato; só mexa se
  aparecer na medição.

## 4. O que continua sendo desenhado por trás do jogo

**Lido no código:**

- Com `immersive`, o jogo fica em `position: fixed; inset: 0; z-index: 15` por cima da chamada (`GameSession.tsx`), mas a
  tela da chamada continua montada embaixo.
- `VoiceGrid` monta os quadros e chama `useTrackStats` se houver transmissão assistida ou própria. A leitura
  (`getStats` de toda a conexão) se repete a cada 2 s, e o resultado redesenha o `VoiceGrid` inteiro.
- `SpeakingDetector` lê todos os participantes a cada 50 ms. Só grava quando a lista muda, mas em uma conversa animada ela
  muda várias vezes por segundo, e barra lateral e lista da chamada assinam `speakingUserIds` inteiro.

**Pedido:**

1. Com o jogo em `immersive` e visível, não desenhe o que está coberto: quadros de participantes, indicadores de fala,
   animações e desfoques. Se desmontar for arriscado, use `content-visibility: hidden` ou `visibility: hidden` e pause
   animações. A voz e a posição do jogo não podem mudar.
2. Câmera e transmissão que ninguém vê não precisam ser decodificadas: deixe a política de recepção
   (`utils/receivePolicy`) pausar esses vídeos enquanto o jogo cobrir a tela, e volte ao sair, sem recarregar nada. Isso
   alivia placa de vídeo, processador e rede ao mesmo tempo.
3. Pare a leitura de estatísticas enquanto nenhuma tela visível as mostra.
4. Em cada linha de participante, assine só "esta pessoa está falando", não o conjunto inteiro.
5. Fora do modo `immersive`, garanta que não há `backdrop-filter`, `filter`, `border-radius` com recorte animado nem
   sombra grande por cima do iframe: isso obriga a compor o WebGL de novo a cada quadro.

## 5. Trabalho que se repete com o jogo aberto

**Lido no código:** `sync()` em `GameIframeHost.tsx` roda a cada mudança de `gameStore`, `voiceStore`, `uiStore`,
`soundboardStore` e `screenShareSetupStore`, inclusive a cada troca de quem fala. É leve, mas lê `document.activeElement`
e `document.hasFocus()` toda vez.

- Junte as chamadas do mesmo instante em uma só (`queueMicrotask`), ou assine apenas os campos usados.
- `GameSession` lista `spaceChannelIndex`, participantes e posição do palco. Confira que falar, entrar e sair da chamada
  não renderiza o `GameSession` nem mexe no estilo do contêiner do iframe.
- `GameStage` mede o palco em todo evento de `scroll` da página, com captura. Use um cálculo por quadro e só publique
  quando o retângulo mudar.

## 6. Foco, teclado e mouse preso

**Lido no código:**

- `focusGame()` só devolve o foco ao iframe em alguns momentos (jogo pronto, teclas declaradas, volta a ser jogável).
  Se um campo, um aviso ou um botão do Veyvox tomar o foco no meio da partida, o jogo para de receber teclas e ninguém
  devolve o foco.
- `computeEffectiveFocus` mistura motivos diferentes em um só sinal: ensurdecer, reconexão da voz, painel aberto e janela
  sem foco viram todos `focused: false`. O jogo não sabe se deve soltar as teclas ou só baixar o som.
- O Electron não recusa o mouse preso: não há `setPermissionRequestHandler` no `packages/desktop/src/main.ts`. Isso está
  certo e deve continuar assim.

**Pedido:**

1. Com o jogo visível e jogável, nada do Veyvox toma o foco sozinho: avisos, chamada recebida, atualização disponível,
   mensagem nova, montagem de campo com foco automático. Só um clique ou atalho da pessoa.
2. Quando um painel fechar, devolva o foco ao jogo na hora, a menos que a pessoa esteja digitando.
3. Acrescente o motivo a `host:focus_changed` (`reason: 'window' | 'covered' | 'deafened' | 'reconnecting' | 'hidden'`), sem
   tirar o campo atual. Jogos antigos ignoram o campo novo.
4. Confira se algum atalho global, mudança de tela cheia, `moveBefore`/`appendChild` do contêiner ou troca de
   `iframe.focus()` com o iframe já focado solta o mouse preso. Escreva um teste para cada caso achado.
5. Confira se o rádio (aperte para falar) funciona com o mouse preso e teclas do jogo seguradas.

## 7. Rede da chamada

- **Medir:** quantas pessoas caem em TURN por TCP ou TLS. Um canal sem reenvio perde a graça por cima de TCP: qualquer perda
  vira pausa. Prefira UDP, e mostre o tipo de conexão nas informações da chamada.
- **Medir:** o atraso até o servidor do LiveKit e se ele está na região dos jogadores.
- **Lido no código:** o `fast` já é sem ordem e sem reenvio, e descarta em vez de enfileirar. Não mude isso.
- **Medir:** com que frequência `congested` liga em uma chamada boa. O jogo para de mandar retratos enquanto ele está
  ligado, então um aviso falso vira tranco. Se ligar por rajadas de poucos milissegundos, só avise depois de a fila ficar
  cheia por um tempo curto, por exemplo 50 ms.
- Transmissão de tela e câmera próprias não podem encher a subida a ponto de atrasar voz e jogo. Com o jogo aberto, reduza
  primeiro a transmissão.
- **Acrescente ao contrato**, com um número novo em `features`: `host:realtime_state` com `rttMs` e perda estimada, uma vez
  por segundo no máximo. O jogo usa isso para escolher a folga e para mostrar o sinal a cada jogador.

## 8. Ritmo dos quadros

- **Lido no código:** minimizado, o contêiner fica com tamanho 0×0, e o navegador pode parar o `requestAnimationFrame`. O
  JUNS já tem um relógio próprio para o anfitrião continuar. Documente esse comportamento no contrato.
- **Medir:** se o aplicativo segura o jogo em 60 quadros em monitores de 120, 144 e 300 Hz, e se a placa de vídeo dedicada
  é a usada em notebooks com duas. No Electron, avalie `force_high_performance_gpu`; meça bateria e calor antes de decidir.
- Confira se a aceleração de vídeo está ligada no aplicativo empacotado (`chrome://gpu`), principalmente no Linux.

## Critérios de pronto

- Os números do item 1, de antes e de depois, no mesmo computador e na mesma chamada, em uma tabela.
- A parte do Veyvox no caminho de um pacote: mediana abaixo de 2 ms e p95 abaixo de 8 ms, com todos falando.
- Nenhuma tarefa acima de 50 ms no documento do Veyvox em 5 minutos de jogo sem abrir painéis.
- `VoiceGrid` não renderiza enquanto o jogo cobre a tela e ninguém entra nem sai.
- Uma partida de 10 minutos sem perder o foco nem o mouse sem ação da pessoa, com avisos e mensagens chegando.
- Voz sem piora: mesmos números de perda, atraso e cortes de antes.
- Juno e Jolf abertos e jogados, no computador e no celular.
- Testes, `docs/systems/games-platform.md` e notas da versão atualizados. Mudança no contrato só acrescenta campos.
- No relatório final: o que melhorou, o que não melhorou e foi desfeito, e o que não deu para medir.
