/**
 * The languages a browser asks for in its `Accept-Language` header, most
 * wanted first: `en-001,en;q=0.8,ru;q=0.5` gives `en-001`, `en`, `ru`. A
 * language refused with `q=0`, the wildcard and anything that cannot be read
 * are left out. Languages of the same weight keep the order of the header.
 */
export function parseAcceptLanguage(header: string | null | undefined): readonly string[] {
  if (header === null || header === undefined) return [];

  const wanted: { tag: string; weight: number; position: number }[] = [];
  header.split(',').forEach((item, position) => {
    const [tag = '', ...parameters] = item.split(';').map((part) => part.trim());
    if (!/^[A-Za-z]{2,3}(-[A-Za-z0-9]{1,8})*$/.test(tag)) return;

    let weight = 1;
    for (const parameter of parameters) {
      const match = /^q\s*=\s*([01](?:\.\d{0,3})?)$/i.exec(parameter);
      if (match?.[1] !== undefined) weight = Number(match[1]);
    }
    if (weight > 0) wanted.push({ tag, weight, position });
  });

  return wanted
    .sort((a, b) => b.weight - a.weight || a.position - b.position)
    .map((item) => item.tag);
}
