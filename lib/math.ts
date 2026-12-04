// radar-6: the small numeric toolkit. Nothing here knows about protocols;
// it solves linear systems, fits least squares, and scores errors. Every
// number the board prints that comes from a fit passes through these
// functions, so a reader who wants to check the arithmetic starts here.

/** Solve a square system by Gauss-Jordan with partial pivoting; null when singular. */
export function solveLinear(a: number[][], b: number[]): number[] | null {
  const n = a.length;
  const m = a.map((row, i) => [...row, b[i]!]);
  for (let c = 0; c < n; c++) {
    let piv = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(m[r]![c]!) > Math.abs(m[piv]![c]!)) piv = r;
    if (Math.abs(m[piv]![c]!) < 1e-12) return null;
    if (piv !== c) {
      const tmp = m[c]!;
      m[c] = m[piv]!;
      m[piv] = tmp;
    }
    const d = m[c]![c]!;
    for (let j = c; j <= n; j++) m[c]![j]! /= d;
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = m[r]![c]!;
      if (f === 0) continue;
      for (let j = c; j <= n; j++) m[r]![j]! -= f * m[c]![j]!;
    }
  }
  return m.map((row) => row[n]!);
}

/** Least squares for y ~ 1 + features, optionally weighted; null when singular. */
export function leastSquares(rows: number[][], ys: number[], weights?: number[]): number[] | null {
  const k = rows[0]!.length + 1;
  const a: number[][] = Array.from({ length: k }, () => new Array<number>(k).fill(0));
  const b = new Array<number>(k).fill(0);
  for (let i = 0; i < rows.length; i++) {
    const r = [1, ...rows[i]!];
    const w = weights === undefined ? 1 : weights[i]!;
    for (let u = 0; u < k; u++) {
      for (let v = 0; v < k; v++) a[u]![v]! += w * r[u]! * r[v]!;
      b[u]! += w * r[u]! * ys[i]!;
    }
  }
  return solveLinear(a, b);
}

/** The median miss factor of a list of log10 errors: 10 to the median absolute error. */
export function missOf(errors: number[]): number {
  const abs = errors.map((e) => Math.abs(e)).sort((x, y) => x - y);
  const m = abs.length >> 1;
  const med = abs.length % 2 === 1 ? abs[m]! : (abs[m - 1]! + abs[m]!) / 2;
  return 10 ** med;
}

/** The p-quantile of a list (p in [0, 1]), by nearest rank. */
export function quantile(values: number[], p: number): number {
  const s = [...values].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.floor(p * s.length)))]!;
}

/** The mean of a list. */
export function mean(values: number[]): number {
  return values.reduce((a, b) => a + b, 0) / values.length;
}
