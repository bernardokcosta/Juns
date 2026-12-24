export function Controls({ touch }: { touch: boolean }) {
  if (touch) {
    return (
      <dl className="controls">
        <dt>Lado esquerdo</dt>
        <dd>Andar</dd>
        <dt>Botão vermelho</dt>
        <dd>Pegar, arremessar ou empurrar</dd>
        <dt>Botão amarelo</dt>
        <dd>Segurar no poste</dd>
      </dl>
    );
  }
  return (
    <dl className="controls">
      <dt>
        <kbd>W</kbd>
        <kbd>A</kbd>
        <kbd>S</kbd>
        <kbd>D</kbd>
      </dt>
      <dd>Andar</dd>
      <dt>
        <kbd>Espaço</kbd> ou clique
      </dt>
      <dd>Pegar, arremessar ou empurrar</dd>
      <dt>
        <kbd>Shift</kbd> ou botão direito
      </dt>
      <dd>Segurar no poste (mantenha apertado)</dd>
    </dl>
  );
}
