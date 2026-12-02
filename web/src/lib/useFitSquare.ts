import { useLayoutEffect, useRef, useState } from 'react';

/**
 * Measures the free space next to the player cards and returns the largest
 * square that fits inside it, so the board, clocks and move list stay on one
 * screen without scrolling.
 */
export function useFitSquare(reserve = 0) {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState(0);

  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return () => {};
    const measure = (width: number, height: number): void => {
      const next = Math.floor(Math.min(Math.max(0, width - reserve), height));
      setSize((current) => (Math.abs(current - next) > 1 ? next : current));
    };
    const bounds = element.getBoundingClientRect();
    measure(bounds.width, bounds.height);
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      measure(entry.contentRect.width, entry.contentRect.height);
    });
    observer.observe(element);
    return () => {
      observer.disconnect();
    };
  }, [reserve]);

  return { ref, size };
}
