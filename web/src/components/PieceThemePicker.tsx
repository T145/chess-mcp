import { useEffect, useLayoutEffect, useRef, useState } from 'react';

import { PieceImage } from '../lib/pieceRenderers';
import { pieceThemeFamilies, type PieceThemeCatalogEntry } from '../lib/pieceThemes';
import { compareThemeNames } from '../lib/themeOrder';
import { CheckIcon } from './Icons';

interface PieceThemePickerProps {
  readonly themes: readonly PieceThemeCatalogEntry[];
  readonly selectedId: string;
  readonly onSelect: (id: string) => void;
  readonly onHover: (id: string | null) => void;
}

function ThemeIcon({ theme }: Readonly<{ theme: PieceThemeCatalogEntry }>) {
  return <PieceImage theme={theme} color="white" kind="n" className="h-[86%] w-[86%]" />;
}

/**
 * The piece-set tiles: one knight per set. A set that has colour variants opens
 * a popup listing them, and a variant picked there replaces the tile's knight
 * so the grid always shows what is selected.
 */
export function PieceThemePicker({ themes, selectedId, onSelect, onHover }: PieceThemePickerProps) {
  const families = pieceThemeFamilies(themes)
    .map(({ base, variants }) => ({
      base,
      variants: variants.toSorted((left, right) => compareThemeNames(left.name, right.name))
    }))
    .toSorted((left, right) => compareThemeNames(left.base.name, right.base.name));
  const [openId, setOpenId] = useState<string | null>(null);
  const [popupLeft, setPopupLeft] = useState(0);
  const fieldsetRef = useRef<HTMLFieldSetElement>(null);
  const popupRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (openId === null) return () => {};
    const close = (): void => {
      setOpenId(null);
    };
    const onPointerDown = (event: PointerEvent): void => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      if (popupRef.current?.contains(target) === true) return;
      if (target.closest(`[data-family="${openId}"]`) !== null) return;
      close();
    };
    const onKeyDown = (event: { readonly key: string }): void => {
      if (event.key === 'Escape') close();
    };
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [openId]);

  // Keep the popup inside the picker column so it cannot spill into the preview.
  useLayoutEffect(() => {
    if (openId === null) return () => {};
    const popup = popupRef.current;
    const fieldset = fieldsetRef.current;
    const anchor = popup?.parentElement;
    if (popup === null || fieldset === null || anchor === undefined || anchor === null) {
      return () => {};
    }
    const place = (): void => {
      const bounds = fieldset.getBoundingClientRect();
      const tile = anchor.getBoundingClientRect();
      const width = popup.offsetWidth;
      if (width === 0) return;
      const maxLeft = Math.max(bounds.left, bounds.right - width);
      const left = Math.min(Math.max(tile.left, bounds.left), maxLeft);
      setPopupLeft(left - tile.left);
    };
    place();
    window.addEventListener('resize', place);
    return () => {
      window.removeEventListener('resize', place);
    };
  }, [openId]);

  return (
    <fieldset ref={fieldsetRef} className="min-w-0 border-0 p-0">
      <legend className="sr-only">Piece set</legend>
      <div className="grid grid-cols-4 gap-2 sm:grid-cols-5 lg:grid-cols-6">
        {families.map(({ base, variants }) => {
          const picked = variants.find((variant) => variant.id === selectedId);
          const shown = picked ?? base;
          const active = picked !== undefined || base.id === selectedId;
          const hasVariants = variants.length > 0;
          const open = openId === base.id;

          return (
            <div key={base.id} data-family={base.id} className="relative">
              <button
                type="button"
                aria-pressed={active}
                aria-haspopup={hasVariants ? 'menu' : undefined}
                aria-expanded={hasVariants ? open : undefined}
                aria-label={
                  hasVariants ? `${base.name} — ${variants.length + 1} colours` : base.name
                }
                title={base.name}
                onClick={() => {
                  if (hasVariants) setOpenId(open ? null : base.id);
                  else onSelect(base.id);
                }}
                onMouseEnter={() => {
                  onHover(shown.id);
                }}
                onMouseLeave={() => {
                  onHover(null);
                }}
                className={`flex aspect-square w-full items-center justify-center rounded-xl border transition-colors ${
                  active
                    ? 'border-accent bg-accent/10'
                    : 'border-line bg-panel-2 hover:border-muted/40'
                }`}
              >
                <ThemeIcon theme={shown} />
                {active && (
                  <span className="absolute right-1 top-1 grid h-5 w-5 place-items-center rounded-full bg-accent text-panel">
                    <CheckIcon className="h-3.5 w-3.5" />
                  </span>
                )}
                {hasVariants && (
                  <span className="absolute bottom-1 right-1 rounded-full border border-line bg-panel px-1 text-[10px] font-semibold leading-4 text-muted">
                    {variants.length + 1}
                  </span>
                )}
              </button>

              {open && (
                <div
                  ref={popupRef}
                  role="menu"
                  aria-label={`${base.name} colours`}
                  style={{ left: popupLeft }}
                  className="absolute top-full z-30 mt-1 w-max max-w-[min(28rem,calc(100vw-2rem))] rounded-xl border border-line bg-panel p-1.5 shadow-2xl"
                >
                  <p className="px-1 pb-1 text-[11px] font-semibold uppercase tracking-wider text-muted">
                    {base.name} colours
                  </p>
                  <div className="flex max-h-80 flex-wrap gap-1 overflow-y-auto">
                    {[base, ...variants].map((variant) => (
                      <button
                        key={variant.id}
                        type="button"
                        role="menuitemradio"
                        aria-checked={variant.id === shown.id}
                        title={variant.name}
                        onMouseEnter={() => {
                          onHover(variant.id);
                        }}
                        onMouseLeave={() => {
                          onHover(null);
                        }}
                        onClick={() => {
                          onSelect(variant.id);
                          setOpenId(null);
                        }}
                        className={`w-16 shrink-0 rounded-lg border p-1 text-center transition-colors ${
                          variant.id === shown.id
                            ? 'border-accent bg-accent/10'
                            : 'border-line bg-panel-2 hover:border-muted/40'
                        }`}
                      >
                        <span className="flex aspect-square items-center justify-center">
                          <ThemeIcon theme={variant} />
                        </span>
                        <span className="block truncate text-[10px] text-muted">
                          {variant.name}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </fieldset>
  );
}
