import { act, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useFitSquare, useMeasuredHeight } from '../src/lib/useFitSquare';

/**
 * The arithmetic lives in `fitSquare` and is covered by `test/layout.test.ts`.
 * What is under test here is the wiring around it: what gets measured, when it
 * is re-measured, how the reserves are rounded, and that the observer is
 * dropped on unmount.
 */
interface Box {
  readonly width: number;
  readonly height: number;
}

/** What a ResizeObserver callback receives, narrowed to the fields the hooks read. */
type ResizeEntry = { readonly contentRect: Box };
type ResizeCallback = (entries: readonly ResizeEntry[]) => void;

interface ObserverFixture {
  callbacks: ResizeCallback[];
  disconnected: number;
  /** Deliver a resize to the last observer that was created. */
  resize(next: Box): void;
}

/** What an element reports: its border box, and optionally a distinct content box. */
let box: Box = { width: 0, height: 0 };
let contentBox: Box | null = null;
let sizes: number[] = [];
let heights: number[] = [];

/** A ResizeObserver the test drives, instead of the browser's. */
function stubResizeObserver(): ObserverFixture {
  const fixture: ObserverFixture = {
    callbacks: [],
    disconnected: 0,
    resize(next) {
      const callback = fixture.callbacks.at(-1);
      if (!callback) throw new Error('No ResizeObserver was registered');
      callback([{ contentRect: next }]);
    }
  };
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(callback: ResizeCallback) {
        fixture.callbacks.push(callback);
      }
      observe(): void {
        // A real ResizeObserver reports the element's size as soon as observing
        // starts, and it reports the content box.
        const callback = fixture.callbacks.at(-1);
        if (callback) callback([{ contentRect: contentBox ?? box }]);
      }
      unobserve(): void {}
      disconnect(): void {
        fixture.disconnected += 1;
      }
    }
  );
  return fixture;
}

/** Point every element's bounding box at {@link box}, and hand back the spy. */
function stubElementBox() {
  return vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(() => ({
    width: box.width,
    height: box.height,
    top: 0,
    left: 0,
    right: box.width,
    bottom: box.height,
    x: 0,
    y: 0,
    toJSON: () => ({})
  }));
}

/** Records every size the hook reports, so a skipped update is visible. */
function FitProbe({
  reserve = 0,
  reserveHeight = 0
}: Readonly<{ reserve?: number; reserveHeight?: number }>) {
  const { ref, size } = useFitSquare(reserve, reserveHeight);
  sizes.push(size);
  return <div ref={ref} />;
}

/** Records every height the hook reports. */
function HeightProbe() {
  const [ref, height] = useMeasuredHeight();
  heights.push(height);
  return <div ref={ref} />;
}

beforeEach(() => {
  box = { width: 0, height: 0 };
  contentBox = null;
  sizes = [];
  heights = [];
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('fitting a square into its container', { tags: ['component'] }, () => {
  it('starts at zero and fits the measured box once it is attached', () => {
    stubResizeObserver();
    box = { width: 1200, height: 1800 };
    stubElementBox();

    render(<FitProbe />);

    // The first render has no measurement; the layout effect supplies it.
    expect(sizes[0]).toBe(0);
    // 1200 is the narrower side, so the width caps a tall column.
    expect(sizes.at(-1)).toBe(1200);
  });

  it('fits the content box, not the border box', () => {
    stubResizeObserver();
    // A slot with a border or padding reports a box larger than the space the
    // board actually gets, so the content box is the one to measure.
    box = { width: 1200, height: 1800 };
    contentBox = { width: 1190, height: 1790 };
    const rect = stubElementBox();

    render(<FitProbe />);

    // 1190 / 8 = 148.75 -> 148 cells -> 1184; the border box would fit 1200.
    expect(sizes.at(-1)).toBe(1184);
    // The border box must not be read at all, or the fit starts from a box the
    // board does not own.
    expect(rect).not.toHaveBeenCalled();
  });

  it('rounds a fractional reserve up, so a card cannot grow the board by a hair', () => {
    stubResizeObserver();
    // 1200.9 - 24.1 = 1176.8, which fits 147 cells. The reserve rounds up to 25,
    // leaving 1175.9, which fits only 146 — so the board stays on whole cells
    // instead of gaining a row of pixels from a fractional card height.
    box = { width: 1200.9, height: 1800 };
    stubElementBox();

    render(<FitProbe reserve={24.1} reserveHeight={0} />);

    expect(sizes.at(-1)).toBe(1168);
  });

  it('re-measures when a reserve changes', () => {
    stubResizeObserver();
    box = { width: 1200, height: 1800 };
    stubElementBox();

    const { rerender } = render(<FitProbe reserve={0} reserveHeight={0} />);
    expect(sizes.at(-1)).toBe(1200);

    // The eval bar appears and the cards are measured: the fit has to re-run.
    rerender(<FitProbe reserve={28} reserveHeight={104} />);

    expect(sizes.at(-1)).toBe(1168);
  });

  it('refits when the container resizes', () => {
    const observer = stubResizeObserver();
    box = { width: 1200, height: 1800 };
    stubElementBox();

    render(<FitProbe reserve={28} reserveHeight={104} />);
    expect(sizes.at(-1)).toBe(1168);

    // A shorter viewport now caps the board, minus the reserved height.
    act(() => {
      observer.resize({ width: 1200, height: 600 });
    });

    // fitSquare(1200, 600, 28, 104) = min(1172, 496) -> 496.
    expect(sizes.at(-1)).toBe(496);
  });

  it('fits in device pixels so each cell lands on a physical pixel', () => {
    stubResizeObserver();
    box = { width: 1000, height: 1000 };
    stubElementBox();
    vi.stubGlobal('devicePixelRatio', 1.25);

    render(<FitProbe />);

    // 1000 CSS px is 1250 device px: 156 cells fit, so the board is 998.4 px.
    expect(sizes.at(-1)).toBe(998.4);
  });

  it('drops the observer when the view unmounts', () => {
    stubElementBox();
    const observer = stubResizeObserver();

    const { unmount } = render(<FitProbe />);
    expect(observer.disconnected).toBe(0);

    unmount();

    expect(observer.disconnected).toBe(1);
  });
});

describe('measuring a height to reserve', { tags: ['component'] }, () => {
  it('reports the element height and follows its resizes', () => {
    const observer = stubResizeObserver();
    box = { width: 480, height: 64 };
    stubElementBox();

    render(<HeightProbe />);
    expect(heights.at(-1)).toBe(64);

    // A player card grows when captured pieces wrap onto a second line.
    act(() => {
      box = { width: 480, height: 88 };
      observer.resize(box);
    });

    expect(heights.at(-1)).toBe(88);
  });

  it('holds the height for sub-pixel drift', () => {
    const observer = stubResizeObserver();
    box = { width: 480, height: 64 };
    stubElementBox();

    render(<HeightProbe />);
    act(() => {
      box = { width: 480, height: 64.3 };
      observer.resize(box);
    });

    // Only a third of a pixel moved, so the hook keeps 64 rather than 64.3.
    expect(heights.at(-1)).toBe(64);
  });

  it('drops the observer when the view unmounts', () => {
    box = { width: 480, height: 64 };
    stubElementBox();
    const observer = stubResizeObserver();

    const { unmount } = render(<HeightProbe />);
    unmount();

    expect(observer.disconnected).toBe(1);
  });
});
