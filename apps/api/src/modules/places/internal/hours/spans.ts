/**
 * A half-open span of whole seconds: from `from` up to, not including, `to`.
 * What the seconds count — a city's wall clock or instants — is the caller's.
 */
export interface Span {
  readonly from: number;
  readonly to: number;
}

/** The same seconds as spans in ascending order that neither overlap nor touch; empty spans are dropped. */
export function mergeSpans(spans: readonly Span[]): Span[] {
  const ordered = spans
    .filter((span) => span.from < span.to)
    .sort((a, b) => a.from - b.from || a.to - b.to);
  const merged: Span[] = [];

  for (const span of ordered) {
    const last = merged.at(-1);
    if (last !== undefined && span.from <= last.to) {
      merged[merged.length - 1] = { from: last.from, to: Math.max(last.to, span.to) };
    } else {
      merged.push(span);
    }
  }

  return merged;
}

/** The seconds that lie in both lists. Both are merged already, and so is the answer. */
export function intersectSpans(first: readonly Span[], second: readonly Span[]): Span[] {
  const common: Span[] = [];
  let a = 0;
  let b = 0;

  for (;;) {
    const one = first[a];
    const other = second[b];
    if (one === undefined || other === undefined) return common;

    const from = Math.max(one.from, other.from);
    const to = Math.min(one.to, other.to);
    if (from < to) common.push({ from, to });

    if (one.to < other.to) a += 1;
    else b += 1;
  }
}
