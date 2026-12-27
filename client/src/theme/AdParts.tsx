// D111: the pieces every parody ad shares: its text, a fake button, and
// its [X]. An ad that acts out its joke gets real buttons (AdGags.tsx).
import { Box, IconButton } from '@mui/material';
import type { MouseEventHandler, Ref } from 'react';
import type { Ad } from './ads';
import { GAGS } from './AdGags';

export const BEVEL = '2px outset #dfdfdf';
export const LABEL = { fontSize: 9, color: '#c0c0c0', letterSpacing: 1 };

/** A fake button: a span, since an ad that links nowhere has no action. */
function Cta(props: { text: string }) {
  return (
    <Box
      component="span"
      sx={{
        display: 'inline-block',
        border: BEVEL,
        bgcolor: '#ff0000',
        color: '#ffff00',
        fontWeight: 700,
        px: 1,
      }}
    >
      {props.text}
    </Box>
  );
}

/** `onPlay`: a press on an acting ad, so its banner stops rotating. */
export function AdBody(props: { ad: Ad; dark?: boolean; onPlay?: () => void }) {
  const { ad, dark } = props;
  const Gag = ad.gag ? GAGS[ad.gag] : undefined;
  const text = <Box sx={{ fontSize: 11, my: dark ? 0.5 : 0, color: dark ? '#000000' : '#ffffff' }}>{ad.body}</Box>;
  return (
    <>
      <Box sx={{ fontWeight: 700, color: dark ? '#000080' : '#ffff00' }}>{ad.title}</Box>
      {Gag ? <Gag dark={dark} onPlay={props.onPlay} /> : <>{text}<Cta text={ad.cta} /></>}
    </>
  );
}

/** Every ad's [X]: a button, so a keyboard can close it too.
 * Its name says which ad ("Close banner ad"). */
export function CloseX(props: { label: string; onClose: MouseEventHandler }) {
  const look = { color: '#000000', bgcolor: '#c0c0c0', border: BEVEL, borderRadius: 0, width: 20, height: 20, fontSize: 12 };
  return (
    <IconButton aria-label={props.label} size="small" onClick={props.onClose} sx={look}>
      X
    </IconButton>
  );
}

/** Never seen; it holds the keyboard's place once its ad is closed, and
 * stays when the ad comes back, so the place is not lost then either. */
export function ClosedMark(props: { mark: Ref<HTMLSpanElement>; open: boolean }) {
  return (
    <Box
      component="span"
      ref={props.mark}
      tabIndex={-1}
      sx={{ position: 'absolute', width: '1px', height: '1px', overflow: 'hidden', clipPath: 'inset(50%)', whiteSpace: 'nowrap' }}
    >
      {props.open ? '' : 'Ad closed.'}
    </Box>
  );
}
