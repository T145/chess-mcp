import { useLayoutEffect, useRef, useState, type RefObject } from 'react';

import { fitSquare } from '../../../src/shared/layout';

/**
 * Measures a container and returns the largest square that fits inside it, so
 * the board, clocks and move list stay on one screen without scrolling.
 *
 * `reserve` is the width taken by siblings beside the square (the eval bar),
 * and `reserveHeight` the height taken by siblings above and below it (the
 * player cards). Both are subtracted from the container before the square is
 * fitted, so on a tall 2K/4K viewport the board grows to fill the height while
 * the cards still sit flush against it.
 */
export function useFitSquare(reserve = 0, reserveHeight = 0) {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState(0);

  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return () => {};
    const measure = (width: number, height: number): void => {
      // Reserves are measured boxes, so they arrive with fractions. Rounding them
      // up keeps a card that grows by a hair from resizing the board by a pixel.
      // The device pixel ratio keeps each cell on whole physical pixels.
      const next = fitSquare(
        width,
        height,
        Math.ceil(reserve),
        Math.ceil(reserveHeight),
        window.devicePixelRatio
      );
      setSize((current) => (Math.abs(current - next) > 1 ? next : current));
    };
    // The observer reports the element's size as soon as it starts observing, so
    // the content box is the only source: reading the border box here as well
    // would fit the board to borders and padding it does not occupy.
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      measure(entry.contentRect.width, entry.contentRect.height);
    });
    observer.observe(element);
    return () => {
      observer.disconnect();
    };
  }, [reserve, reserveHeight]);

  return { ref, size };
}

/**
 * Tracks an element's height as it resizes, for callers that have to reserve
 * that height when fitting a square. A player card grows when captured pieces
 * wrap onto a second line, so the height cannot be a constant.
 *
 * Returns the ref to attach and the element's current height in pixels.
 */
export function useMeasuredHeight(): readonly [RefObject<HTMLDivElement | null>, number] {
  const ref = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState(0);

  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return () => {};
    const measure = (): void => {
      const next = element.getBoundingClientRect().height;
      setHeight((current) => (Math.abs(current - next) > 0.5 ? next : current));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => {
      observer.disconnect();
    };
  }, []);

  return [ref, height] as const;
}
