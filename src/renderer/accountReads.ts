/**
 * When to read an account again: its margin follows the positions, and the stream mostly does not say it.
 * Reads are asked for by an event, never by a clock.
 */
import type { AccountInfo, AccountState, PositionPush, PositionRow } from '../shared/types';

/** For when the margin of before no longer holds and the new one is not known (yet). */
export const withoutMargin = (info: AccountInfo | null): AccountInfo | null => info && { ...info, margin: null };

/** Tells the events that change a margin from the many that only bring a new price. */
export function marginWatch() {
  const seen = new Map<string, { size: string; priced: boolean }>();
  const of = (p: PositionRow, was?: { priced: boolean }) => ({ size: `${p.side} ${p.volume} ${p.entryPrice}`, priced: p.profit !== null || !!was?.priced });
  return {
    seed(accountId: string, positions: PositionRow[]): void {
      for (const p of positions) seen.set(`${accountId}:${p.ticket}`, of(p));
    },
    /** 'moved' = the margin of before is wrong. 'priced' = the position has its first price: a margin that was
     *  not known without it may be known now. */
    changedBy({ accountId, event, position }: PositionPush): 'moved' | 'priced' | null {
      const key = `${accountId}:${position.ticket}`, was = seen.get(key), now = event === 'position-closed' ? undefined : of(position, was);
      if (now) seen.set(key, now); else seen.delete(key);
      return was?.size !== now?.size ? 'moved' : now?.priced && !was!.priced ? 'priced' : null;
    },
  };
}

/**
 * One request at a time per account. Calls of the same moment share one; a call while one is out makes one
 * more, and all get the answer to the last: an answer asked before the last event never counts.
 * null = the account could not be read.
 */
export function accountReader(read: (accountId: string) => Promise<AccountState>) {
  const out = new Map<string, { again: boolean; answer: Promise<AccountState | null> }>();
  const ask = async (accountId: string, run: { again: boolean }): Promise<AccountState | null> => {
    let got: AccountState | null;
    do {
      await null; // the rest of this moment's events
      run.again = false;
      got = await read(accountId).catch(() => null);
    } while (run.again);
    out.delete(accountId);
    return got;
  };
  return {
    busy: (accountId: string): boolean => out.has(accountId),
    read(accountId: string): Promise<AccountState | null> {
      const now = out.get(accountId);
      if (now) { now.again = true; return now.answer; }
      const run = { again: false, answer: Promise.resolve<AccountState | null>(null) };
      out.set(accountId, run);
      return run.answer = ask(accountId, run);
    },
  };
}
