import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { mateScore } from '../../src/shared/eval.js';
import { EvalBar, EVAL_BAR_WIDTH } from '../src/components/EvalBar';

/** The percentage a bar paints, read back from its inline style. */
function fillPercent(style: string | null): number {
  const match = /height:\s*([\d.]+)%/u.exec(style ?? '');
  return match?.[1] === undefined ? Number.NaN : Number(match[1]);
}

describe('the evaluation bar', { tags: ['component'] }, () => {
  it('prints the formatted evaluation as its label and title', () => {
    const { container } = render(<EvalBar cp={120} orientation="white" height={100} />);

    expect(container.textContent).toBe('+1.20');
    expect(container.firstElementChild?.getAttribute('title')).toBe('Evaluation +1.20');
  });

  it('names the moves to mate in its label and title', () => {
    const { container, rerender } = render(
      <EvalBar cp={mateScore(3, true)} orientation="white" height={100} />
    );
    expect(container.textContent).toBe('+M3');
    expect(container.firstElementChild?.getAttribute('title')).toBe('Evaluation +M3');

    rerender(<EvalBar cp={mateScore(5, false)} orientation="white" height={100} />);
    expect(container.textContent).toBe('-M5');
    expect(container.firstElementChild?.getAttribute('title')).toBe('Evaluation -M5');
  });

  it('keeps one width whatever the label says', () => {
    // The board reserves EVAL_BAR_WIDTH for the bar; a wider label would push the
    // board narrower, which is what used to make it shrink mid-review.
    const { container, rerender } = render(<EvalBar cp={120} orientation="white" height={100} />);
    const width = (): string | null =>
      (container.firstElementChild as HTMLElement | null)?.style.width ?? null;

    expect(width()).toBe(`${EVAL_BAR_WIDTH}px`);

    rerender(<EvalBar cp={-9_800} orientation="white" height={100} />);
    expect(container.textContent).toBe('-98.00');
    expect(width()).toBe(`${EVAL_BAR_WIDTH}px`);
  });

  it('reserves the label height inside the bar', () => {
    const { container } = render(<EvalBar cp={0} orientation="white" height={100} />);

    expect(container.querySelector('.bg-slate-900')?.getAttribute('style')).toContain(
      'height: 82px'
    );
  });

  it('grows White from the bottom and Black from the top', () => {
    const { container, rerender } = render(<EvalBar cp={0} orientation="white" height={100} />);
    expect(container.querySelector('.bg-slate-100')?.className).toContain('bottom-0');

    rerender(<EvalBar cp={0} orientation="black" height={100} />);
    expect(container.querySelector('.bg-slate-100')?.className).toContain('top-0');
  });

  it('clamps the share to the scale it can draw', () => {
    const { container, rerender } = render(<EvalBar cp={5_000} orientation="white" height={100} />);
    const style = (): string | null =>
      container.querySelector('.bg-slate-100')?.getAttribute('style') ?? null;

    // A mate score saturates the logistic curve near, but not exactly at, the edge.
    expect(fillPercent(style())).toBeGreaterThan(99);

    rerender(<EvalBar cp={-5_000} orientation="white" height={100} />);
    expect(fillPercent(style())).toBeLessThan(1);
  });
});
