// D111: an ad slot that never gives up. It shows ad number `turn`. Its [X]
// hides it, and it comes back after AD_SECONDS.comeback with the next ad;
// a slot that rotates also moves on every AD_SECONDS.rotate while shown,
// until `hold()`: an ad in play (WB-79), or one the keyboard is in, stays
// until its [X].
// `onClosed` tells the page each close, so the pop-up can count them.
// On a device set to reduce motion nothing changes by itself: no rotation,
// and a closed ad stays closed until the next page (WB-84).
import { useMediaQuery } from '@mui/material';
import { type SyntheticEvent, useEffect, useRef, useState } from 'react';
import { AD_SECONDS } from './motion';

export function useRecurringAd(rotates: boolean, onClosed: () => void) {
  const [turn, setTurn] = useState(0);
  const [open, setOpen] = useState(true);
  const [held, setHeld] = useState(false);
  const calm = useMediaQuery('(prefers-reduced-motion: reduce)');
  // Stands where the ad was (ClosedMark): a pressed [X] goes with its ad,
  // and the keyboard's place on the page would go too.
  const mark = useRef<HTMLSpanElement>(null);

  // One timer at a time: the comeback while closed, the rotation while
  // open. The cleanup clears it when the state flips or the page leaves,
  // so no timer fires into an unmounted slot.
  useEffect(() => {
    if (calm) return undefined;
    if (!open) {
      const id = setTimeout(() => {
        setTurn((t) => t + 1);
        setOpen(true);
      }, AD_SECONDS.comeback * 1000);
      return () => clearTimeout(id);
    }
    if (!rotates || held) return undefined;
    const id = setInterval(() => setTurn((t) => t + 1), AD_SECONDS.rotate * 1000);
    return () => clearInterval(id);
  }, [open, rotates, held, calm]);

  const close = (event: SyntheticEvent) => {
    // Only when the ad has the focus, never from a field in use.
    if (event.currentTarget.contains(document.activeElement)) mark.current?.focus({ preventScroll: true });
    setOpen(false);
    setHeld(false);
    onClosed();
  };
  return { turn, open, close, mark, hold: () => setHeld(true) };
}
