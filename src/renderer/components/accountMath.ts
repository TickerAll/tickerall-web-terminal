import type { PositionRow } from '../../shared/types';
import type { ConnAcct } from '../types';

/** Σ floating P&L. null while a position has none. */
export const floatingPnl = (positions: PositionRow[]): number | null => positions.reduce<number | null>((s, p) => (s === null || p.profit === null ? null : s + p.profit), 0);

/** What the equity counts beside the profits, as in the API's account answer: each swap, and on MT4 each
 *  commission (MT5 books that into the balance). */
export const openCosts = (broker: string | undefined, positions: PositionRow[]): number =>
  positions.reduce((s, p) => s + p.swap + (broker === 'mt4' ? p.commission ?? 0 : 0), 0);

/** The total of a list of closed trades. null while one of them has no profit. */
export const closedPnl = (rows: { profit: number | null }[]): number | null => rows.reduce<number | null>((s, r) => (s === null || r.profit === null ? null : s + r.profit), 0);

/** MT5-faithful LIVE account financials.
 *
 *  The broker's WS account-update push carries only BALANCE (and margin changes only when a
 *  position opens/closes), so a connect-time equity / free-margin / margin-level snapshot goes
 *  STALE — `info.equity` would freeze while floating P&L moves. The terminal must recompute the
 *  three derived figures every tick from balance + the live floating P&L, exactly as the MT5
 *  client does:
 *      equity      = balance + Σ floating P&L + the open costs (swaps, …)
 *      freeMargin  = equity − margin
 *      marginLevel = margin > 0 ? equity / margin × 100 : null      (null = no margin in use)
 *
 *  `balance` null/undefined (the account snapshot hasn't decoded yet) → all three null. A balance
 *  of 0 is a VALID funded-but-empty / blown account (§29), so it is NOT treated as "absent":
 *  equity = 0 + floating + costs, not null. A floating P&L or margin that is not known (null) leaves what
 *  is made of it null. Single source of truth for Toolbox (desktop) + MobileTrade +
 *  MobileAccountView so the formula can never drift between surfaces. */
export function liveFinancials(
  balance: number | null | undefined,
  margin: number | null,
  floating: number | null,
  costs: number,
): { equity: number | null; freeMargin: number | null; marginLevel: number | null } {
  const equity = balance != null && floating !== null ? balance + floating + costs : null;
  const freeMargin = equity !== null && margin !== null ? equity - margin : null;
  const marginLevel = equity !== null && margin !== null && margin > 0 ? (equity / margin) * 100 : null;
  return { equity, freeMargin, marginLevel };
}

/** An account's live figures, for every surface that shows them. */
export interface LiveAccount extends ReturnType<typeof liveFinancials> { floating: number | null }
export function liveAccount(a: Pick<ConnAcct, 'broker' | 'info' | 'positions'> | null | undefined): LiveAccount {
  const positions = a?.positions ?? [], floating = floatingPnl(positions);
  return { floating, ...liveFinancials(a?.info?.balance, a?.info?.margin ?? null, floating, openCosts(a?.broker, positions)) };
}
