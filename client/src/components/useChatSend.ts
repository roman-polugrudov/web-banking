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
import type { Reply } from './useConfirmCard';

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
  // Awaited, so no message goes while it reads the saved chat; `fresh` =
  // that was just read.
  onReply: (reply: Partial<Reply>, fresh?: boolean) => Promise<void>;
}

/** True when nobody knows whether the server saved the message. */
function isLost(err: unknown): boolean {
  if (err instanceof ApiError) return err.code === 'INTERNAL_ERROR';
  return !(err instanceof SessionEnded);
}

/** A message of unknown fate, and the answers shown when it was sent: any
 * other answer in the saved chat came later, so it may be this one's. */
interface Lost {
  message: string;
  known: Set<string>;
}

const idsOf = (turns: ShownTurn[] | null) => new Set(turns?.map((t) => t.id));

/** The saved copy hides emails and codes (the server's mask.ts), so a copy
 * with one of these may be the message, though it reads differently. */
const isMasked = (text: string) => /\[(email|code)\]/.test(text);

/** The question being answered (null = none), whether the user must decide
 * to send the text again, and how to send the draft. */
export function useChatSend(panel: Panel) {
  const [sending, setSending] = useState<ShownTurn | null>(null);
  const [maybeSaved, setMaybeSaved] = useState(false);
  const lost = useRef<Lost | null>(null);
  const read = useRef(new Set<string>()); // the ids of the last read below

  /** Reads the saved chat for the lost message's answer. True = `message`
   * must not be sent now: it was answered, or the user has to look. */
  async function wasSaved(message: string, { message: sent, known }: Lost): Promise<boolean> {
    const { asker, here, setDraft, setTurns, onReply } = panel;
    const { turns } = await api<Chat>(chatPath(asker));
    if (!here.current) return true;
    read.current = idsOf(turns);
    // Each later answer, with the question before it.
    const later = turns.flatMap((answer, i) =>
      answer.role === 'assistant' && !known.has(answer.id) ? [{ answer, question: turns[i - 1]?.content ?? '' }] : [],
    );
    if (later.length === 0) return false;
    setTurns(turns);
    // The server settled any waiting card first (D177); one may have paid.
    await onReply({ transfer: later.find((l) => l.answer.transfer?.status === 'sent')?.answer.transfer }, true);
    if (!here.current) return true;
    const own = later.find((l) => l.question === sent) ?? later.find((l) => isMasked(l.question));
    // Not found: it may still be running, so the next send looks again.
    lost.current = own?.question === sent ? null : { message: sent, known: read.current };
    if (!own || message !== sent) return false;
    // A transfer's card came with the lost answer only, so that text must go
    // again to get a new one.
    const done = own.question === sent && own.answer.kind !== 'confirm';
    setDraft(done ? '' : message);
    setMaybeSaved(!done);
    return true;
  }

  async function send() {
    const { asker, hidden, draft, setDraft, turns, setTurns, fail, clearError, answering, onReply } = panel;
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
      if (lost.current && (await wasSaved(message, lost.current))) return setSending(null);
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
      await onReply(reply);
    } catch (err) {
      if (posted && isLost(err)) {
        // `turns` is as it was at the press; an earlier message's answer may
        // have been read since, and is not this one's.
        lost.current = { message, known: new Set([...idsOf(turns), ...read.current]) };
        // Still offline: the next send reads it again.
        if (await wasSaved(message, lost.current).catch(() => false)) return setSending(null);
      }
      setDraft(message); // back in the box, to send again
      fail(err);
    }
    setSending(null);
  }

  return { sending, maybeSaved, send: () => void send() };
}
