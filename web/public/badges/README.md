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
- `classification-tricky.svg` (original artwork, see below)
- `classification-good.svg`
- `classification-book.svg`
- `classification-inaccuracy.svg`
- `classification-mistake.svg`
- `classification-blunder.svg`
- `classification-miss.svg`
- `classification-missed-win.svg`
- `classification-forced.svg`

## Original artwork

Chess.com publishes no badge for two of the labels this app shows, so they are
drawn here:

- `classification-ingenious.svg` — a violet disc with a four-point spark;
- `classification-tricky.svg` — a fuchsia disc with a question mark and a spark.

Both follow the 18×18 viewBox of the mirrored set so they line up with the other
badges, and both are covered by the repository's Apache-2.0 license like the rest
of our source.

## Licensing

The badge artwork remains Chess.com's and is not covered by this repository's
Apache-2.0 license. It is included only for local, offline use in this app.
`classification-ingenious.svg` and `classification-tricky.svg` are the exceptions:
they are original artwork owned by this project.
