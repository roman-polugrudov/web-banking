// The Y2K ads for people who use a keyboard, or who asked their device to
// reduce motion (WB-84, items 7 and 9).
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { STORAGE_KEY } from './mode';
import { AD_SECONDS } from './motion';
import { SCAMS } from './scams';
import { ThemeModeProvider } from './ThemeMode';
import { Y2kAds } from './Y2kAds';

beforeEach(() => {
  localStorage.setItem(STORAGE_KEY, 'y2k');
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const ADS = ['Banner ad', 'Left skyscraper ad', 'Right skyscraper ad', 'Pop-up ad', 'Scam ad'];
// Not by role: a narrow screen's CSS hides the skyscrapers.
const ad = (name: string) => document.querySelector(`aside[aria-label="${name}"]`);
const show = () => render(<ThemeModeProvider><Y2kAds page="Login" /></ThemeModeProvider>);
const wait = (seconds: number) => act(() => vi.advanceTimersByTime(seconds * 1000));

/** A device whose setting is "reduce motion". */
function reduceMotion() {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query.includes('prefers-reduced-motion: reduce'),
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
}

describe('reduce motion', () => {
  it('no ad changes by itself, and a closed one stays closed', () => {
    reduceMotion();
    show();
    const before = ADS.map((name) => ad(name)?.textContent);
    expect(before.every(Boolean)).toBe(true);
    wait(AD_SECONDS.rotate * 3);
    expect(ADS.map((name) => ad(name)?.textContent)).toEqual(before);
    fireEvent.click(screen.getByRole('button', { name: 'Close scam ad' }));
    wait(AD_SECONDS.comeback * 3);
    expect(ad('Scam ad')).toBeNull();
  });

  it('without the setting they do change and come back', () => {
    show();
    const before = ad('Banner ad')?.textContent;
    wait(AD_SECONDS.rotate);
    expect(ad('Banner ad')?.textContent).not.toBe(before);
    fireEvent.click(screen.getByRole('button', { name: 'Close scam ad' }));
    expect(ad('Scam ad')).toBeNull();
    wait(AD_SECONDS.comeback);
    expect(ad('Scam ad')).not.toBeNull();
  });
});

describe('the keyboard keeps its place', () => {
  it.each([
    ['Close banner ad'], ['Close left ad'], ['Close right ad'], ['Close pop-up ad'], ['Close scam ad'],
  ])('%s: the focus stays where the ad was, also when it comes back', (name) => {
    show();
    const close = screen.getByRole('button', { name, hidden: true });
    // As on a wide screen: what CSS hides can't have the focus.
    close.closest('aside')!.style.display = 'flex';
    close.focus();
    expect(document.activeElement).toBe(close);
    fireEvent.click(close);
    const mark = document.activeElement;
    expect(mark?.textContent).toBe('Ad closed.');
    wait(AD_SECONDS.comeback);
    expect(document.activeElement).toBe(mark);
  });

  it('an ad the keyboard is in does not rotate away from under it', () => {
    show();
    const close = screen.getByRole('button', { name: 'Close banner ad' });
    const before = ad('Banner ad')?.textContent;
    act(() => close.focus());
    wait(AD_SECONDS.rotate * 2);
    expect(ad('Banner ad')?.textContent).toBe(before);
    expect(document.activeElement).toBe(close);
  });

  it('an ad closed from the keyboard lets go: the next one rotates again', () => {
    show();
    const close = screen.getByRole('button', { name: 'Close banner ad' });
    act(() => close.focus()); // held
    fireEvent.click(close);
    wait(AD_SECONDS.comeback);
    const back = ad('Banner ad')?.textContent;
    expect(back).toBeTruthy();
    wait(AD_SECONDS.rotate);
    expect(ad('Banner ad')?.textContent).not.toBe(back);
  });

  it('the bait goes when pressed: the focus moves to what it revealed', () => {
    show();
    const bait = screen.getByRole('button', { name: SCAMS[0]!.bait });
    bait.focus();
    fireEvent.click(bait);
    expect(document.activeElement?.textContent).toBe(SCAMS[0]!.reveal);
  });

  it('an ad that is closed takes no focus from a field in use', () => {
    render(<ThemeModeProvider><input aria-label="Amount" /><Y2kAds page="Login" /></ThemeModeProvider>);
    screen.getByLabelText('Amount').focus();
    fireEvent.click(screen.getByRole('button', { name: 'Close scam ad' }));
    expect(document.activeElement).toBe(screen.getByLabelText('Amount'));
  });
});
