/** Largura da palavra mais comprida, em letras latinas: ideogramas ocupam quase o dobro. */
const widest = (text: string) =>
  Math.max(...text.split(' ').map((word) => [...word].reduce((sum, c) => sum + (c > '\u2e80' ? 1.7 : 1), 0)));

/** Diz ao CSS o tamanho do texto, para letras enormes encolherem até caber. `nowrap` conta a frase toda. */
export function fit(text: string, nowrap = false): React.CSSProperties {
  return { '--n': widest(nowrap ? text.replaceAll(' ', '_') : text) } as React.CSSProperties;
}
