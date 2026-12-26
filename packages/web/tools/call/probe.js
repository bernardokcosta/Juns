// Roda dentro de cada jogo, antes dele. Conta o que a pessoa vê e joga no lugar dela.
(() => {
  const own = Number(/p(\d)\./.exec(location.hostname)?.[1] ?? 0);
  // O mesmo sorteio em toda execução, para as versões jogarem a mesma partida.
  let seed = 11 + own;
  const real = crypto.getRandomValues.bind(crypto);
  crypto.getRandomValues = (list) => (list instanceof Uint32Array ? (list.fill((seed = (seed * 48271) % 2147483647)), list) : real(list));

  const m = (window.measure = { on: false, frames: [], cpu: [], render: [], gpu: [], long: [], fixes: [], ownFixes: [], ahead: [], jumps: 0, drawn: 0, programs: [], heap: [], aim: [] });
  /** Programas da placa que já existiam: só os que nascem durante a contagem são tardios. */
  const known = new Set();
  new PerformanceObserver((l) => m.on && l.getEntries().forEach((e) => m.long.push(e.duration))).observe({ type: 'longtask' });
  let inFrame = null;
  let last = 0;
  const raf = window.requestAnimationFrame.bind(window);
  /** Com `hz`, os quadros saem de um relógio próprio, para imitar outros monitores. */
  let next = 0;
  let asked = [];
  const { port1, port2 } = new MessageChannel();
  port2.onmessage = () => {
    const now = performance.now();
    if (now < next) return port1.postMessage(0);
    next = Math.max(next + 1000 / m.hz, now - 1000 / m.hz);
    const due = asked;
    asked = [];
    due.forEach((run) => run(now));
  };
  window.requestAnimationFrame = (run) => {
    const timed = (now) => {
      const t = performance.now();
      inFrame = { now, drew: false };
      run(now);
      if (m.on && inFrame.drew) {
        m.cpu.push(performance.now() - t);
        if (last) m.frames.push(now - last);
        last = now;
      }
      inFrame = null;
    };
    if (!m.hz) return raf(timed);
    asked.push(timed);
    port1.postMessage(0);
    return 0;
  };
  m.start = () => {
    last = 0;
    Object.assign(m, { frames: [], cpu: [], render: [], gpu: [], long: [], fixes: [], ownFixes: [], ahead: [], jumps: 0, drawn: 0, programs: [], heap: [], aim: [], began: performance.now(), on: true });
    // Os que já existem não são tardios, mesmo que a cena ainda não tenha sido desenhada.
    for (const p of window.game.view.renderer.info.programs) known.add(p);
  };

  /** Imita uma placa de vídeo mais fraca: este tanto de conta a mais em cada ponto da tela. */
  let weigh = null;
  function burden(view) {
    const gl = view.renderer.getContext();
    if (!weigh) {
      const shader = (type, text) => {
        const s = gl.createShader(type);
        gl.shaderSource(s, '#version 300 es\nprecision highp float;\n' + text);
        gl.compileShader(s);
        return s;
      };
      const program = gl.createProgram();
      gl.attachShader(program, shader(gl.VERTEX_SHADER, 'void main(){ gl_Position = vec4(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0, 0.0, 1.0); }'));
      gl.attachShader(program, shader(gl.FRAGMENT_SHADER, 'uniform int n; out vec4 c; void main(){ float v = gl_FragCoord.x; for (int i = 0; i < n; i++) v = sin(v * 1.3 + gl_FragCoord.y); c = vec4(0.0, 0.0, 0.0, v * 0.0001); }'));
      gl.linkProgram(program);
      weigh = { program, n: gl.getUniformLocation(program, 'n'), vao: gl.createVertexArray() };
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, view.composer.renderTarget1.width, view.composer.renderTarget1.height);
    gl.useProgram(weigh.program);
    gl.uniform1i(weigh.n, m.burden);
    gl.bindVertexArray(weigh.vao);
    gl.disable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    view.renderer.resetState();
  }

  // Tempo da placa de vídeo, sem segurar o quadro.
  let timer = null;
  const queries = [];
  function watch(game) {
    const { view } = game;
    const gl = view.renderer.getContext();
    timer = gl.getExtension('EXT_disjoint_timer_query_webgl2');
    const render = view.composer.render.bind(view.composer);
    view.composer.render = (dt) => {
      const query = m.on && timer && queries.length < 8 ? gl.createQuery() : null;
      if (query) gl.beginQuery(timer.TIME_ELAPSED_EXT, query);
      const t = performance.now();
      render(dt);
      if (m.burden) burden(view);
      if (query) {
        gl.endQuery(timer.TIME_ELAPSED_EXT);
        queries.push(query);
      }
      m.shown = true;
      if (inFrame) inFrame.drew = true;
      if (!m.on) return;
      m.drawn++;
      m.render.push(performance.now() - t);
      for (const p of view.renderer.info.programs) if (!known.has(p)) known.add(p), m.programs.push(whose(view, p));
      while (queries.length && gl.getQueryParameter(queries[0], gl.QUERY_RESULT_AVAILABLE)) {
        const q = queries.shift();
        if (!gl.getParameter(timer.GPU_DISJOINT_EXT)) m.gpu.push(gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6);
        gl.deleteQuery(q);
      }
      if (performance.memory) m.heap.push(performance.memory.usedJSHeapSize);
      seen(game);
    };
  }

  /** De quem é um programa que surgiu tarde. */
  function whose(view, program) {
    const found = new Set();
    view.scenePass.scene.traverse((o) => {
      for (const x of [o.material].flat()) if (x && view.renderer.properties.get(x).programs?.has(program.cacheKey)) found.add(`${o.type} ${x.type} ${x.transparent ? 'transparente' : ''}`);
    });
    return `${program.type}@${Math.round(performance.now() - m.began)}: ${[...found].join(' | ') || 'fora da cena'}`;
  }

  /** Onde cada pessoa apareceu neste quadro: salto é o que nenhuma corrida explica. */
  let before = null;
  let beforeAt = 0;
  function seen({ session: s }) {
    const now = performance.now();
    const places = s.state.players.map((p, i) => {
      const a = s.previous[i];
      const c = s.correction?.[i] ?? { x: 0, z: 0 };
      return [a.x + (p.x - a.x) * s.alpha + c.x, a.z + (p.z - a.z) * s.alpha + c.z];
    });
    const dt = (now - beforeAt) / 1000;
    // Rodada nova: todos voltam ao lugar.
    if (before?.s === s && s.state.tick >= before.tick && s.state.phase !== 'over')
      places.forEach(([x, z], i) => {
        const d = Math.hypot(x - before.places[i][0], z - before.places[i][1]);
        // Acima de 8 m é a troca de lugares entre uma vez e outra.
        if (s.state.players[i].alive && d > 0.12 + 9 * dt && d < 8) m.jumps++;
      });
    before = { s, places, tick: s.state.tick };
    beforeAt = now;
  }

  function follow(session) {
    if (session.watched || !session.receiveSnapshot) return;
    session.watched = true;
    // Versões antigas voltavam ao estado do anfitrião ao receber; as novas, no quadro seguinte.
    const moment = session.adopt ? 'adopt' : 'receiveSnapshot';
    const receive = session[moment].bind(session);
    const you = session.roster.findIndex((c) => c.you);
    session[moment] = (packet) => {
      const was = session.shift.map((p) => ({ ...p }));
      const shift = session.shift;
      receive(packet);
      if (!m.on || session.shift === shift) return;
      session.shift.forEach((p, i) => {
        const d = Math.hypot(p.x - was[i].x, p.z - was[i].z);
        (i === you ? m.ownFixes : m.fixes).push(d);
      });
      m.ahead.push((session.pending.length * 1000) / 60);
    };
  }

  // Mãos: correm em zigue-zague, miram e apertam, sempre do mesmo jeito.
  let step = 0;
  setInterval(() => {
    const { game } = window;
    if (!game) return;
    if (!m.watching) {
      m.watching = true;
      watch(game);
    }
    const s = game.session;
    follow(s);
    if (m.idle || game.view.menu || s.hold > 0 || s.settled) return;
    step++;
    const { input } = game;
    const a = own * 1.7 + Math.floor(step / 14) * 1.9;
    if (s.minigame === 'linha') {
      if (input.aiming) input.drag(Math.sin(step / 9) * 14, Math.cos(step / 13) * 3, 50);
      input.stick.x = Math.sin(a) * 0.8;
      input.stick.z = step % 60 < 25 ? 0 : -0.6;
      if (step % 47 === 0) input.press();
    } else if (s.minigame === 'eletroima') {
      input.stick.x = Math.sin(a);
      input.stick.z = Math.cos(a);
      if (step % 31 === 0) input.press();
    } else if (step % 40 === 0) input.press();
  }, 50);
})();
