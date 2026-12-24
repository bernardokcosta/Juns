export function Controls({ touch }: { touch: boolean }) {
  if (touch) {
    return (
      <dl className="controls">
        <dt>Lado esquerdo</dt>
        <dd>Correr</dd>
        <dt>Botão vermelho</dt>
        <dd>Dar o bote: agarra com o peso, empurra sem ele</dd>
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
      <dd>Correr</dd>
      <dt>
        <kbd>Espaço</kbd> ou clique
      </dt>
      <dd>Dar o bote: agarra com o peso, empurra sem ele</dd>
    </dl>
  );
}
