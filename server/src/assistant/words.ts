// The assistant's own sentences (phase 9; D173, D177): the card and the
// outcomes our code knows, in place of Claude's words wherever those
// cannot be trusted or used. Amounts are whole agorot, never a float.

import { DEMO_RECEIVER } from '../services/demo';
import type { TransferInput } from '../services/transfer';
import type { CardOutcome } from '../store/store';
import { CONFIRM_LIFETIME_MS, type ConfirmCard } from './transfer';

/** ₪1,234.50 for 123450 agorot. */
function shekels(agorot: number): string {
  const cents = String(agorot % 100).padStart(2, '0');
  return `₪${Math.floor(agorot / 100).toLocaleString('en-US')}.${cents}`;
}

/** The card's question. */
export function cardSentence({ toEmail, amountAgorot }: ConfirmCard): string {
  const minutes = CONFIRM_LIFETIME_MS / 60_000;
  return `Send ${shekels(amountAgorot)} to ${toEmail}? Confirm or cancel within ${minutes} minutes.`;
}

/** A card a new message settled, told without its amount. */
export const SETTLED_WORDS = {
  sent: 'Your earlier transfer went through.',
  cancelled: 'Your earlier transfer was cancelled. Nothing was sent.',
};

/** The questions a card's answer saves (D177). The page reads the no to
 * say why it reads sent (client/src/api/chat.ts, `CARD_ANSWERS`). */
export const CARD_QUESTIONS = { yes: 'Yes, send it.', no: 'No, cancel it.' } as const;

/** The bank's refusals in words, as `sendMoney` says them
 * (services/transfer.ts), never the raw code (#298's review). A Map, so
 * no code can reach an object's built-in names. */
const REFUSED = new Map([
  ['INSUFFICIENT_FUNDS', 'The amount is more than your balance.'],
  ['RECEIVER_NOT_FOUND', 'No verified account has that email.'],
  ['SELF_TRANSFER', 'You cannot send money to yourself.'],
  ['DEMO_RECEIVER_ONLY', `A demo account can send only to a demo account, such as ${DEMO_RECEIVER}.`],
  ['IDEMPOTENCY_KEY_REUSED', 'This transfer was already sent with other details.'],
]);

/** True if `text` holds `email` whole, in any letter case: neither
 * "not-dov@example.com" nor "dov@example.com.evil" holds
 * "dov@example.com", but "to: dov@example.com." does. */
function holdsEmail(text: string, email: string): boolean {
  const exact = email.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?<![a-z0-9._%+]|[a-z0-9]-)${exact}(?!-?[a-z0-9]|\\.[a-z0-9])`, 'i').test(text);
}

/** `words`, the answer after `card`, with our own sentence first when
 * money moved and they don't name its receiver (D223): who was paid is
 * told by our code, never left to Claude. `another`: `words` ask about a
 * new card, so an email in them may be that card's. */
export function withReceiver(words: string, card: TransferInput, { status }: CardOutcome, ours: string, another: boolean): string {
  const told = status !== 'sent' || (!another && holdsEmail(words, card.toEmail));
  return told ? words : `${ours} ${words}`;
}

/** What the user's answer (`confirm`: yes or no) did to `card`. A no
 * can read sent: a dead run's earlier yes had paid (D64), so say why. */
export function outcomeSentence(card: TransferInput, { status, code }: CardOutcome, confirm: boolean): string {
  const what = `${shekels(card.amountAgorot)} to ${card.toEmail}`;
  if (status === 'sent' && !confirm) return `Your earlier yes had already sent ${what}, so it could not be cancelled.`;
  if (status === 'sent') return `Sent ${what}.`;
  if (status === 'refused') {
    const why = REFUSED.get(code ?? '');
    return `The bank refused ${what}.${why ? ` ${why}` : ''} Nothing was sent.`;
  }
  if (status === 'expired') return `The confirmation for ${what} expired. Nothing was sent.`;
  return `Cancelled ${what}. Nothing was sent.`;
}
