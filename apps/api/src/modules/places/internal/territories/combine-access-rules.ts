import type { AccessLevel, CombinedAccessRules, Price } from '../../places.api.ts';

/**
 * Combines the Access Rules that bind a Place (`PLC-3`; specification §3.2):
 * its own and those of every Territory above it.
 *
 * `levels` holds the Place first, then the Territories above it. Whatever
 * their order, the totals are the same: prices are added up and a ticket is
 * needed when any level needs one. Hours are not combined here — each level
 * keeps them as written, and the hours part resolves and intersects them.
 *
 * A level that states no Access Rules is a level of which nothing is known:
 * its price is not known and whether it needs a ticket is not known. So a
 * total is complete, and a ticket is known not to be needed, only when every
 * level says so.
 */
export function combineAccessRules(
  levels: readonly [AccessLevel, ...AccessLevel[]],
): CombinedAccessRules {
  const totals = new Map<string, number>();
  let pricesComplete = true;
  let someTicket = false;
  let ticketUnknown = false;

  for (const { rules } of levels) {
    const price = rules?.price ?? null;
    if (price === null) {
      pricesComplete = false;
    } else {
      totals.set(price.currency, (totals.get(price.currency) ?? 0) + price.amountMinor);
    }

    const ticketRequired = rules?.ticketRequired ?? null;
    if (ticketRequired === null) ticketUnknown = true;
    else if (ticketRequired) someTicket = true;
  }

  const prices: Price[] = [...totals]
    .map(([currency, amountMinor]) => ({ amountMinor, currency }))
    // A currency is three capital letters, so the order of code units is the order of the codes.
    .sort((a, b) => (a.currency < b.currency ? -1 : 1));

  return {
    placeId: levels[0].placeId,
    levels,
    prices,
    pricesComplete,
    ticketRequired: someTicket ? true : ticketUnknown ? null : false,
  };
}
