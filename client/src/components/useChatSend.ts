// Sending a message from the chat panel (D18, D142): the question shows at
// once, the answer joins it when it comes, and a failed message goes back
// in the box.
//
// Some failures don't say if the server saved the message: a dropped
// connection, or a bare 500. Then the saved chat is read first, now and
// again before the next send, so a question is not asked twice (D218).
import { type Dispatch, type RefObject, type SetStateAction, useRef, useState } from 'react';
import { type Asker, type Chat, type ChatAnswer, MAX_MESSAGE, type ShownTurn, chatPath, messageLength } from '../api/chat';
import { ApiError, SessionEnded, api } from '../api/http';

/** What sending needs from the panel. */
interface Panel {
  asker: Asker;
  hidden?: boolean;
  here: RefObject<boolean>; // false once the panel is gone
  draft: string;
  setDraft: (draft: string) => void;
  turns: ShownTurn[] | null;
  setTurns: Dispatch<SetStateAction<ShownTurn[] | null>>;
  fail: (err: unknown) => void;
  clearError: () => void;
  answering: boolean; // a card's answer is out (useConfirmCard)
  // After the pair is shown; one read from the saved chat has no card.
  onReply: (reply: Pick<ChatAnswer, 'confirmation' | 'transfer'>) => void;
}

/** True when nobody knows whether the server saved the message. */
function isLost(err: unknown): boolean {
  if (err instanceof ApiError) return err.code === 'INTERNAL_ERROR';
  return !(err instanceof SessionEnded);
}

/** The question being answered (null = none), whether the user must decide
 * to send the text again, and how to send the draft. */
export function useChatSend(panel: Panel) {
  const [sending, setSending] = useState<ShownTurn | null>(null);
  const [maybeSaved, setMaybeSaved] = useState(false);
  const lost = useRef<string | null>(null); // the message of unknown fate

  /** Reads the saved chat for the lost message's answer. True = `message`
   * must not be sent now: it was answered, or the user has to look. */
  async function wasSaved(message: string): Promise<boolean> {
    const { asker, here, turns, setDraft, setTurns, onReply } = panel;
    const chat = await api<Chat>(chatPath(asker));
    if (!here.current) return true;
    const answer = chat.turns.at(-1);
    // An answer keeps its server id; a question sent from here never had it.
    if (!answer || turns?.some((t) => t.id === answer.id)) return false;
    const same = message === lost.current;
    lost.current = null;
    setTurns(chat.turns);
    onReply({ transfer: answer.transfer });
    if (!same) return false; // another text by now: the old one is settled
    // Only an exact match clears the box: the saved copy has its emails and
    // codes masked. A transfer's card came with the lost answer only, so
    // that text must go again to get a new one.
    const exact = chat.turns.at(-2)?.content === message && answer.kind !== 'confirm';
    setDraft(exact ? '' : message);
    setMaybeSaved(!exact);
    return true;
  }

  async function send() {
    const { asker, hidden, draft, setDraft, setTurns, fail, clearError, answering, onReply } = panel;
    const message = draft.trim(); // as the server does, before it counts
    const length = messageLength(message);
    // As the panel hides, Chrome can leave the focus in its box for a
    // moment, and Enter there would still get here.
    if (hidden || length === 0 || length > MAX_MESSAGE || sending || answering) return;
    // Its key here only; GET gives the saved question its real id.
    const question: ShownTurn = { id: crypto.randomUUID(), role: 'user', content: message };
    setSending(question);
    setDraft('');
    setMaybeSaved(false);
    clearError();
    let posted = false;
    try {
      if (lost.current !== null && (await wasSaved(message))) return setSending(null);
      posted = true;
      // Only the new message: the server holds the chat (D142).
      const reply = await api<ChatAnswer>(chatPath(asker), { method: 'POST', json: { message } });
      lost.current = null;
      const { id, kind, answer, votable, transfer } = reply;
      setTurns((prev) => [
        ...(prev ?? []),
        question,
        { id, role: 'assistant', content: answer, kind, votable, ...(transfer && { transfer }) },
      ]);
      onReply(reply);
    } catch (err) {
      if (posted && isLost(err)) {
        lost.current = message;
        // Still offline: the next send reads it again.
        if (await wasSaved(message).catch(() => false)) return setSending(null);
      }
      setDraft(message); // back in the box, to send again
      fail(err);
    }
    setSending(null);
  }

  return { sending, maybeSaved, send: () => void send() };
}
