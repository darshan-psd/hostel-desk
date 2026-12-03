import { useEffect, useState } from 'react';

const secondsUntil = (target) => (target ? Math.max(0, Math.ceil((new Date(target).getTime() - Date.now()) / 1000)) : 0);

/** Whole seconds remaining until `target` (Date | ISO string), updated every second. */
export function useCountdown(target) {
  const [seconds, setSeconds] = useState(() => secondsUntil(target));

  useEffect(() => {
    setSeconds(secondsUntil(target));
    if (!target) return undefined;
    const timer = setInterval(() => {
      const left = secondsUntil(target);
      setSeconds(left);
      if (left === 0) clearInterval(timer);
    }, 1000);
    return () => clearInterval(timer);
  }, [target]);

  return seconds;
}
