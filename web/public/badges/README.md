# Move-review badges

These badge SVGs are Chess.com's published move-classification artwork, mirrored
from:

```text
https://www.chess.com/bundles/web/images/color-icons/
```

They are bundled so game reviews render fully offline. The SVGs are
self-contained (colour and shape are baked in) and are served from `/badges/`
by the web app.

## Included assets

Classification badges (the app currently uses all except `missed-win`):

- `classification-brilliant.svg`
- `classification-ingenious.svg` (original artwork, see below)
- `classification-great-find.svg`
- `classification-best.svg`
- `classification-excellent.svg`
- `classification-good.svg`
- `classification-book.svg`
- `classification-inaccuracy.svg`
- `classification-mistake.svg`
- `classification-blunder.svg`
- `classification-miss.svg`
- `classification-missed-win.svg`
- `classification-forced.svg`

## Ingenious

Chess.com has no "Ingenious" badge, so `classification-ingenious.svg` is drawn
for this project — a violet disc with a four-point spark — and is covered by the
repository's Apache-2.0 license like the rest of our source. It follows the
18×18 viewBox of the mirrored set so it lines up with the other badges.

## Licensing

The badge artwork remains Chess.com's and is not covered by this repository's
Apache-2.0 license. It is included only for local, offline use in this app.
`classification-ingenious.svg` is the exception: it is original artwork owned by
this project.

