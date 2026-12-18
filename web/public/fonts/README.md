# Chess V3 icon font

`chessglyph-v3.woff2` is Chess.com's "Chess V3" icon font, mirrored from:

```text
https://www.chess.com/bundles/web/fonts/chessglyph-v3/chessglyph-v3.woff2
```

It is bundled so the piece icons inside informational lessons look like
Chess.com's move list without a network request. It is loaded from
`/fonts/chessglyph-v3.woff2` and used through the `.move-piece` classes in
`web/src/styles.css`.

## Piece glyphs

Chess.com's stylesheet maps each piece-and-colour class to a private-use code
point, with a dark-mode pairing that swaps the two variants of every piece (the
light-mode glyphs draw White's pieces hollow and Black's solid; the dark-mode
pairing draws White solid and Black outlined so both read on a dark panel). This
app is dark-only, so `styles.css` uses the dark-mode pairing:

| Class          | Code point |
| -------------- | ---------- |
| `king-white`   | `\100`     |
| `king-black`   | `\104`     |
| `queen-white`  | `\12e`     |
| `queen-black`  | `\136`     |
| `rook-white`   | `\13d`     |
| `rook-black`   | `\13b`     |
| `bishop-white` | `\102`     |
| `bishop-black` | `\c4`      |
| `knight-white` | `\c7`      |
| `knight-black` | `\116`     |

Pawns have no move-list icon because SAN writes pawn moves as a bare square
(`e4`, `exd5`). Castle moves (`O-O`) are text too.

## Licensing

The font remains Chess.com's and is not covered by this repository's Apache-2.0
license. It is included only for local, offline use in this app.
