// A state that, once on, stays on for at least a given time (issue #292). A tap lasts about 100 ms,
// and the instant press of a test or a quick finger lifts before the glow has lit up at all; held
// on for a moment, it is seen on every tap.
import { useEffect, useState } from 'react';

/** True while `on`, and for at least `ms` after it last turned on. */
export function useMinimumOn(on: boolean, ms: number): boolean {
  // Counts the times it turned on, so each new press holds it for its own full time.
  const [turnedOn, setTurnedOn] = useState(0);
  const [held, setHeld] = useState(false);
  const [wasOn, setWasOn] = useState(on);
  if (on !== wasOn) {
    // Adjusting state during render, as React recommends for following a prop.
    setWasOn(on);
    if (on) {
      setTurnedOn((count) => count + 1);
      setHeld(true);
    }
  }

  useEffect(() => {
    const timer = setTimeout(() => setHeld(false), ms);
    return () => clearTimeout(timer);
  }, [turnedOn, ms]);

  return on || held;
}
