import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useMinimumOn } from './useMinimumOn';

describe('useMinimumOn (issue #292)', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const render = (on: boolean) =>
    renderHook(({ on }) => useMinimumOn(on, 150), { initialProps: { on } });
  const wait = (ms: number) => act(() => void vi.advanceTimersByTime(ms));

  it('is off until turned on', () => {
    const { result } = render(false);
    wait(1000);
    expect(result.current).toBe(false);
  });

  it('stays on for the minimum time after a quick on and off', () => {
    const { result, rerender } = render(false);
    rerender({ on: true });
    rerender({ on: false });
    expect(result.current).toBe(true);
    wait(149);
    expect(result.current).toBe(true);
    wait(1);
    expect(result.current).toBe(false);
  });

  it('follows the state when it was on for longer than the minimum', () => {
    const { result, rerender } = render(false);
    rerender({ on: true });
    wait(500);
    expect(result.current).toBe(true);
    rerender({ on: false });
    expect(result.current).toBe(false);
  });

  it('holds each new turn-on for its own full time', () => {
    const { result, rerender } = render(false);
    rerender({ on: true });
    rerender({ on: false });
    wait(100);
    rerender({ on: true });
    rerender({ on: false });
    wait(100); // 200 ms after the first, 100 ms after the second
    expect(result.current).toBe(true);
    wait(50);
    expect(result.current).toBe(false);
  });

  it('is on from the start when it starts on', () => {
    const { result } = render(true);
    expect(result.current).toBe(true);
  });
});
