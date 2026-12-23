/** Todas devuelven un arreglo alineado con la entrada; NaN donde todavía no hay historia suficiente. */

export function sma(x: number[], n: number): number[] {
  const out = new Array<number>(x.length).fill(NaN)
  let sum = 0
  for (let i = 0; i < x.length; i++) {
    sum += x[i]
    if (i >= n) sum -= x[i - n]
    if (i >= n - 1) out[i] = sum / n
  }
  return out
}

/** Suma de los últimos n valores, incluido el actual. */
export function rollingSum(x: number[], n: number): number[] {
  return sma(x, n).map((v) => v * n)
}

/** Máximo de los n valores ANTERIORES, sin incluir el actual. */
export function priorMax(x: number[], n: number): number[] {
  const out = new Array<number>(x.length).fill(NaN)
  const q: number[] = []
  for (let i = 0; i < x.length; i++) {
    while (q.length && q[0] < i - n) q.shift()
    if (i >= n) out[i] = x[q[0]]
    while (q.length && x[q[q.length - 1]] <= x[i]) q.pop()
    q.push(i)
  }
  return out
}
