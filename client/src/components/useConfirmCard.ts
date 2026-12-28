// The assistant's transfer card in the chat panel (phase 9; D173, D177):
// the card the last answer proposed, and the user's yes or no to it.
// Only the card's id and the answer go to the server; what is paid is the
// card the server saved.
import { type Dispatch, type RefObject, type SetStateAction, useRef, useState } from 'react';
import { CARD_ANSWERS, type Chat, type ChatAnswer, type ConfirmationAnswer, type ShownCard, type ShownTurn } from '../api/chat';
import { ApiError, api } from '../api/http';

/** What an answer needs from the panel. */
interface Panel {
  setTurns: Dispatch<SetStateAction<ShownTurn[] | null>>;
  hidden?: boolean;
  here: RefObject<boolean>; // false once the panel is gone
  section: RefObject<HTMLElement | null>; // the open panel
  box: RefObject<HTMLTextAreaElement | null>; // the message box
  fail: (err: unknown) => void;
  clearError: () => void;
  onSent: () => void; // money moved: the pages reload their numbers
}

/** The waiting card (null = none), and how to answer it. */
export function useConfirmCard(panel: Panel) {
  const [card, setCard] = useState<ShownCard | null>(null);
  const [answering, setAnswering] = useState(false);
  const unsure = useRef(false); // an answer failed, so the bank may have acted on it

  async function answer(confirm: boolean) {
    const { setTurns, hidden, here, fail, clearError, onSent } = panel;
    if (hidden || !card || answering) return;
    setAnswering(true);
    clearError();
    try {
      const reply = await api<ConfirmationAnswer>('/chat/confirmations', {
        method: 'POST',
        json: { confirmationId: card.confirmationId, confirm },
      });
      unsure.current = false;
      if (!here.current) return;
      // The server saves the same pair (`GET /chat` after a reload).
      const question = confirm ? CARD_ANSWERS.yes : CARD_ANSWERS.no;
      const { id, kind, answer: content, votable, transfer } = reply;
      setTurns((prev) => [
        ...(prev ?? []),
        { id: crypto.randomUUID(), role: 'user', content: question },
        { id, role: 'assistant', content, kind, votable, transfer },
      ]);
      setCard(reply.confirmation ?? null); // a new card, when Claude proposed one
      if (transfer.status === 'sent') onSent();
    } catch (err) {
      // 404: the card is gone. Any other error: keep it, so the same answer
      // can be sent again (D215).
      unsure.current = !(err instanceof ApiError && err.status === 404);
      if (!unsure.current) {
        setCard(null);
        await showSaved();
      }
      fail(err);
    }
    if (!here.current) return;
    setAnswering(false);
    refocus();
  }

  /** The saved chat: a yes whose answer was lost on the way shows how it
   * ended there (#298's review). A failed read changes nothing. */
  async function showSaved() {
    const chat = await api<Chat>('/chat').catch(() => undefined);
    if (!chat || !panel.here.current) return;
    panel.setTurns(chat.turns);
    // The last outcome, not the last turn: a message may have followed it.
    if (chat.turns.findLast((t) => t.transfer)?.transfer?.status === 'sent') panel.onSent();
  }

  /** Back to the message box once an answer is done, unless the user moved
   * on: a pressed button that turns disabled or goes drops the focus to the
   * page, and Tab would start again from the top (#298's review). */
  function refocus() {
    const now = document.activeElement;
    if (!now || now === document.body || panel.section.current?.contains(now)) panel.box.current?.focus();
  }

  /** A message went through: it settled any waiting card (D177), and may
   * have proposed a new one. A failed message left the card waiting, so
   * this never runs for one. The reply has the card's outcome, unless an
   * answer that seemed to fail had settled the card: then the saved chat
   * has it, or a paid transfer would look cancelled (2026-12-28 audit). */
  async function afterMessage(reply: Pick<ChatAnswer, 'confirmation' | 'transfer'>) {
    const missing = unsure.current && !reply.transfer;
    unsure.current = false;
    setCard(reply.confirmation ?? null);
    if (reply.transfer?.status === 'sent') panel.onSent(); // the card's earlier yes had paid
    if (missing) await showSaved();
  }

  return { card, answering, answer: (confirm: boolean) => void answer(confirm), afterMessage };
}
