/** Six tefachim in one amah: one board square is an amah (D-173). */
export const TEFACHIM_IN_AMAH = 6;

const QUARTERS = ["", "¼", "½", "¾"];

/**
 * A length in squares as "amot.tefachim" (D-173): 2 amot and one tefach is "2.1".
 * Parts of a tefach are written as ¼ ½ ¾; a length that is not made of quarter
 * tefachim is written as an exact fraction of an amah ("2+1/5").
 */
export function formatLength(value: number): string {
  const quarters = Math.round(value * TEFACHIM_IN_AMAH * 4);
  if (Math.abs(value * TEFACHIM_IN_AMAH * 4 - quarters) > 1e-4) {
    const whole = Math.floor(value);
    for (let d = 2; d <= 24; d++) {
      const n = Math.round((value - whole) * d);
      if (n > 0 && n < d && Math.abs((value - whole) * d - n) < 1e-4) return whole ? `${whole}+${n}/${d}` : `${n}/${d}`;
    }
  }
  const amot = Math.floor(quarters / 24);
  const rest = quarters - amot * 24;
  if (rest === 0) return String(amot);
  const part = QUARTERS[rest % 4]!;
  const text = `${amot}.${Math.floor(rest / 4)}${part}`;
  // Direction marks keep the fraction sign on the right-hand end inside Hebrew text.
  return part ? `\u200e${text}\u200e` : text;
}
