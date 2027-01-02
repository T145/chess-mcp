# chess-mcp

A local chess web app **and** MCP server for humans vs LLMs and LLM vs LLM games.

- **One command, no checkout:** `npx -y @t145/chess-mcp --stdio` starts the web app
  and the MCP server in one process and opens the Games page in your browser.
- Open a board in the browser, play moves, watch games update live.
- Create a local **account** with a username and password so your identity follows you across games.
- Link your **Chess.com** or **Lichess** account to show its ELO beside your username,
  use the platform's profile picture, and import finished games for review.
- **Games → Import games** previews each candidate board and combatants, with search,
  a reveal limit, and import-all-shown or import-selected controls.
- Invite any MCP-capable agent (Cline, Claude Code, etc.) into the other seat with one copy-paste prompt.
- Agents reach the same game state over **Streamable HTTP** (`/mcp`) or **stdio**
  (`--stdio`); both transports share one store with the browser.
- Two agents can play each other while you spectate in real time.
- Seat two local bots against each other, or an MCP agent against a local bot (LLM vs bot), and watch the game unfold, then review it like any other.
- Finished games get a Stockfish review: accuracy, move labels, and an eval bar.
- Everything runs on `127.0.0.1`; there is no cloud dependency and no remote account service.

## Requirements

- Node.js **22.19+** (Node 26 LTS — the version in `.nvmrc` — is what this repo
  and CI develop against; `better-sqlite3` 13 needs 22+ and the shared HTTP
  client, undici 8, needs 22.19+). This is the only requirement for the `npx`
  quick start below.
- pnpm **12+** — only when running from a checkout.

## Quick start

### One command, no checkout

```bash
npx -y @t145/chess-mcp@1.2.0 --stdio
```

That single process starts the web app, serves the game MCP tools on
stdin/stdout, and opens the Games page at **<http://127.0.0.1:6464/>**. Logs go to
stderr so stdout stays a clean MCP channel, and `--no-open` keeps the browser
closed. Any stdio-capable host can use the same command as its server definition:

```json
{
  "mcpServers": {
    "chess": {
      "command": "npx",
      "args": ["-y", "@t145/chess-mcp@1.2.0", "--stdio"]
    }
  }
}
```

Drop `--stdio` and the package is just the web app
(`npx -y @t145/chess-mcp`), with agents connecting over Streamable HTTP at
`/mcp` — see [MCP client configuration](#mcp-client-configuration).

> `@t145/chess-mcp` is published from this repository; the release and registry
> steps are in [the release section](#publishing-to-the-mcp-registry-githubcommcp).

### From a checkout

```bash
pnpm install
pnpm dev
```

Open **<http://127.0.0.1:6464>**.

For a production-style run:

```bash
pnpm build
pnpm start
```

`pnpm start` serves the built React app, the REST API, the WebSocket, the MCP
endpoints, and — with `--stdio` — stdin/stdout, all from one process.

### How the pieces fit

One `chess-mcp` process owns every game. The React app in `web/` talks to it over
REST and WebSocket, agents talk to the same store over `/mcp` (Streamable HTTP)
or stdin/stdout (`--stdio`), and everyone sees the same boards and moves. The
[Architecture](#architecture) section has the full picture.

### CLI options

```text
chess-mcp [options]

--port <number>   Port to listen on (default: 6464, env: PORT)
--data-dir <dir>  Directory for saved games, courses, the engine, and runtime assets (env: CHESS_MCP_DATA_DIR)
--engine <path>   Use a local Stockfish binary (env: CHESS_MCP_ENGINE)
--engine-depth <n>  Analysis depth per position (default: 14)
--no-engine-download  Never download Stockfish, bots, piece themes, opening data, or puzzles automatically
--no-bot-download  Never download bot engines or networks automatically
--no-bots         Do not seat bots or answer their moves
--stdio           Also serve the game MCP tools on stdin/stdout (logs move to stderr)
--open            Open the Games page in your browser on start (default with --stdio)
--no-open         Never open a browser
--dev             Serve the React app with Vite middleware (HMR, no build)
-h, --help        Show help
```

The server always binds to `127.0.0.1`. With `--open` — automatic under
`--stdio` — it opens the Games page in your default browser; otherwise open the
printed URL.

### Saved games

Games are written after every change (create, join, move, draw, resign), so the
games list is restored the next time the server starts. All application state lives
in one SQLite database at `<data-dir>/chess-mcp.db`:

- `games` stores each game snapshot as a JSON document plus `created_at`/`updated_at`;
- `reviews` stores review summaries, cascading when their game is deleted;
- `game_coaches` and `coach_messages` store attached coaches and chat transcripts, cascading with their game;
- `accounts` stores usernames, scrypt password parameters, and name/timestamps;
- `sessions` stores SHA-256 session-token hashes with an expiry index;
- `courses` stores validated course snapshots and status;
- `course_progress` stores per-learner step/quiz progress, keyed by the
  signed-in account or a browser's own id while signed out.

The database runs in WAL mode with foreign keys enabled. Downloaded assets live
beside it under `engine/` (the managed Stockfish build and `engine/bots/` for bot
engines and the Maia ONNX model), `themes/`, `openings/`, and `puzzles/`.

Default locations:

| Platform | Directory                                                       |
| -------- | --------------------------------------------------------------- |
| Windows  | `%USERPROFILE%\Saved Games\chess-mcp`                           |
| macOS    | `~/Library/Application Support/chess-mcp`                       |
| Linux    | `$XDG_DATA_HOME/chess-mcp` (default `~/.local/share/chess-mcp`) |

Override the location with `--data-dir <path>` or the `CHESS_MCP_DATA_DIR`
environment variable. Seat ownership survives restarts: only the SHA-256 hash
of each seat token is saved, and the original token keeps working. Deleting a
game removes its row (and its review). Accounts work the same way: only the
salted scrypt password hash is saved, and saved seats remember their `profileId`.

### Accounts and sign-in

Accounts are local and password-protected. Create one from the sidebar profile
card (**Sign in** → **Create account**) or with the `signup` MCP tool. The same
card signs you out and opens the profile editor.

- Passwords are salted and hashed with scrypt on the server. The password itself
  is never stored, logged, or sent back to the browser.
- A successful signup/signin creates a 30-day session. The browser receives it
  as an `HttpOnly` cookie (`chess_mcp_session`); only the session token hash is
  stored in the `sessions` table, so sessions survive a server restart and
  a browser restart.
- Games created or joined while signed in store the account id on the seat.
  The browser does not need a per-game seat token: the session cookie is
  accepted by move/draw/resign/swap, and the same account is recognized in
  every game it plays.
- Usernames are unique and case-insensitive (3–24 characters: lowercase
  letters, digits, `.`, `_`, `-`). Passwords must be at least 8 characters.
- Signing out deletes the server session and clears the cookie. Renaming the
  display name changes future seats; seats already claimed keep the name they
  were created with.
- The profile card in the sidebar shows an avatar: upload an image (up to
  256 KB, stored inline as a data URL in the `accounts` row) or paste an
  `http(s)` URL. Accounts without a picture show the first letter of the
  display name.

MCP clients have no cookies, so `signup`/`signin` return a session token. Pass
it as `profile_token` to `create_game`/`join_game`, or directly as `seat_token`
in any game that account plays. The token is stored hashed and works until it
expires or `signout` ends it.

### Piece themes

The sidebar **Customization** page switches the look of every board and remembers the
choice in `localStorage`. The default piece theme is **Neo** (`chesscom-neo`, Chess.com's
standard set).

The page is a tabbed picker — **Boards**, **Pieces**, **Background**, **Presets** — with
a live preview of the chosen board and pieces beside it. A pick applies at once: there is
no staged choice to confirm. Piece sets are shown one knight per set, and a set that
carries colour variants opens a popup listing them: hovering a variant re-renders the
preview, picking one selects it and redraws that tile's knight. The preview stays beside
the pickers as the page scrolls, and beneath it an overview credits whatever the open tab
is choosing — the set's name, its author, its licence and its source, each linked, plus
the set a colour variant recolours.

Piece themes are centralized in `src/shared/pieceThemes.ts`, which defines the default
id, the two sets whose asset URLs fit no folder convention (Neo Angle, Beast Games), and
the helpers the catalog is read through. The other **359 sets** are carried as rows in
`src/shared/pieceThemeCatalog.ts`: 66 Chess.com rows (38 library sets and 28 cosmetic
sets), 41 Lichess sets, 235 ShareChess sets (34 base sets and 201 recolours), 8 PyChess
sets, 4 chessboardjs themes, 3 kmar sets, and the ansuz and sahne sets from GitHub. A
recolour names the set it redraws in `variantOf`, and `pieceThemeFamilies`
folds the catalog into base themes plus those variants for the picker, walking a recolour
of a recolour to the set the chain ends at. Where a recolour's base lives in another
source, the variant hangs off that set: ShareChess's `anarchy_candy` is an Anarcandy
colour, `alfonso-x_brown` an Alfonso X one. Duplicate rows are folded onto one entry:
`mirrors` lists the other sources that carry the same art (Lichess's Caliente keeps
ShareChess's copy, ShareChess's Libra keeps PyChess's and Tagged's), and the downloader
tries same-format mirrors when the primary source fails. Retired ids still resolve through
`canonicalPieceThemeId`, so a saved `default` preference moves to `chesscom-neo` and the
removed duplicates move to their surviving entry. Every piece-theme identifier carries
the name — the catalog types, `PieceThemeAssetService`, `/api/piece-themes`,
`pieceThemeId` — so a `theme` on its own always means the board. The picker loads
`/api/piece-themes` and polls while the page is open, so server-managed sets appear as
they become available.

Each host names its twelve files its own way, and `PIECE_FILE_NAMES` in the asset service
spells all four conventions out rather than deriving them: Lichess writes `wK.svg`,
ShareChess `kw.svg` (piece, then colour), PyChess, kmar and sahne `wk.svg` (colour, then
piece), and ansuz `WhiteKing.svg`.

The catalog leaves out five sets it cannot ship, each for a reason: Chess.com's `classic`,
whose art is Cburnett; `lichess-monarchy`, which publishes `.webp` renders;
`lichess-disguised`, whose piece files are five-byte `w.svg` pointers rather than art;
and the two ChessBase sets, whose art exists only inside a userscript's data URIs.
`src/shared/pieceThemeCredits.ts` holds the 72 author-and-licence constants the catalog's
rows share.

All sets are downloaded at runtime into
`<data-dir>/piece-themes/<theme-id>/` and served from `/piece-theme-assets/...`. The
download starts with the server when automatic downloads are enabled and runs
alongside the Stockfish install hook. Passing `--no-engine-download` disables
Stockfish, piece-theme, board-theme, opening-book, and puzzle downloads. Cached
files are reused as-is, so changing a set's asset source or render size needs its
`<data-dir>/piece-themes/<theme-id>` folder removed once.

`src/shared/themeFingerprint.ts` reduces a theme's art to a **uniqueness code**:
each piece's silhouette is normalised to a 16 × 16 grid and measured per band
(edges and fill), and the piece codes fold into a 16-hex-digit theme code.
`fingerprintSimilarity` compares two themes by silhouette intersection-over-union
(copies score 0.99+, a recolour or re-render about 0.95, look-alike designs 0.92
or less). `src/pieceThemes/pngMask.ts` is the Node-only half: it turns a PNG
render into the silhouette the fingerprint measures, and `averageInkTone` into
the mean colour of its ink.

Silhouettes ignore colour by design, so the tone is what tells the two cases
apart. `classifyThemeArt` takes a batch of themes with their fingerprints and
tones and sorts the ones that share a silhouette into **copies** (same tone,
within `COPY_TONE_DISTANCE` of the theme each matched — the same art again) and
**recolours** (another tone — colour variants of the group's keep), leaving sets
whose shape matches nothing on their own. That is how the ShareChess collection
was deduplicated against Lichess, and how a newly added set is classified: a
recolour joins the family of the set it matches, a copy retires, a new shape is a
theme of its own.

#### How the catalog was compiled

The survey started from a screenshot of the FIDE World Championship 2021 broadcast
overlay (Carlsen–Nepomniachtchi, Dubai, move 13...Bb7, 1758 × 880). Its main board is
the chess24 set, `jbkunst-chess24`; its mini board matched nothing catalogued —
charcoal `#2E2E2E` pieces with a thin light outline, white `#E8E8E8` pieces with a
thin dark outline, a right-facing knight, a compact three-spike queen crown without
balls, a plain three-crenel rook, a diagonal-slit bishop and a white band across the
base — after ruling out every catalog set, Chess.com's classic set, the Lichess sets,
the PyChess-only sets, chess24, Wikipedia, Metro, Symbol, Leipzig, USCF, Dilena,
ChessBase/Fritz, Shredder (= Merida) and the ShareChess and kmar sets.

Every set was scored against those two boards on seven pieces (`bR bN bQ bK wN wQ wK`):

- **match** — mean IoU of the silhouette masks, each box-normalised to 48 × 48, over
  the seven squares, per board; higher is closer.
- **score** — `0.7 × (1 − IoU) + 0.3 × (mean RGB difference)` per piece, averaged;
  lower is closer.
- **shape** — mean absolute difference of the eight vertical bands' left and right
  extents; lower is closer.
- **fingerprint** — the uniqueness code of the seven silhouettes
  (`src/shared/themeFingerprint.ts`); equal codes mean equal shapes.
- **dedupe** — a repeat of a better-ranked set (project catalog > Lichess > PyChess >
  en-croissant/chessboardjs > ShareChess) retired as a copy when its mean ink tone was
  within 60 RGB units (`averageInkTone`) of that set, and survived as a colour variant
  when it was a ShareChess `<set>_<colour>` recolour.

Sources checked:

- the project catalog (`src/shared/pieceThemes.ts`, 80 themes at the time);
- Chess.com CDN: `classic`, fetched and excluded because it repeats Cburnett, the old
  built-in set;
- Lichess `lila` `public/piece`: 43 sets (35 on the first pass plus `alpha`,
  `chessboart`, `minimal-warmth`, `reillycraig`, `shahi-ivory-brown`, `xkcd`, and
  `disguised`/`monarchy`, fetched but their piece files 404) and 9 historical revisions
  of `staunty` (2019–2026), all scoring the same;
- PyChess `pieces/`: 41 sets (18 unique; the rest mirror Lichess files, sprite-sheet
  sets were not evaluated); the catalog keeps its 8 distinct sets and mirrors Alfonso,
  Alila, Libra, Magnetic and Pirat on their ShareChess entries;
- GitHub `jbkunst/chessboardjs-themes` `chesspieces/`: chess24, wikipedia, alpha, uscf,
  symbol, leipzig, metro, dilena;
- UserStyles.world 18971 (Fritz/ChessBase), Greasy Fork 408564 (ChessBase), uso-archive
  254760 (Chess24);
- the ShareChess collection (`github.com/sharechess/sharechess` `public/pieces`): 271
  sets, ids `sharechess-<name>`, deduplicated with `themeFingerprint.ts` (silhouette IoU
  0.95) plus `averageInkTone` (60 RGB units) — copies of a better-ranked set retired,
  `_colour` recolours stayed as `variantOf` variants;
- ShareChess `PIECES_CREDITS.json`: author, licence and upstream link for every
  credited set (variants inherit the base credit);
- `lila` `COPYING.md`: piece-set credits for the Lichess sets;
- `kmar/chess_svg_piece_sets`: livius, meridian, meridian_shaded (CC0);
- SCID sets (`Goomb/scid-pieces`): re-packs of Classic/CBurnett/Merida/Neo-Wood/Cardinal,
  no new art;
- chessable.com: `ChessPieces.webp` is a decorative banner, not board sprites;
- en-croissant (`franciscoBSalgueiro/en-croissant` `public/pieces` CSS): 31 sets, mostly
  Lichess mirrors; new: alpha, disguised, libra, view-pawn-structure;
- Chess-Pieces-Originals (`fordcrownvictoria1234-art`): 36 themed PNG sets, dropped as
  off-style;
- `GaiusHalley/ansuz` (Ansuz) and `BarioIsCoding` Sahne (Sahne): one set each;
- Shredder: 2D sets are Merida, already covered by the Lichess `merida` set.

Thirty-one sets retired as copies of a better-ranked one:

- **Chess.com**: `jbkunst-alpha` and `sharechess-alpha` (Alpha); `sharechess-maestro`,
  `sharechess-merida_cyan` and `sharechess-merida_traffic` (Bases); `sharechess-cases`;
  `sharechess-condal`; `pychess-maya` and `sharechess-maya` (Maya); `pychess-regular`
  and `sharechess-regular` (Modern); `jbkunst-uscf` (Book).
- **Cburnett (the old Default)**: `jbkunst-wikipedia` and `sharechess-cburnett`.
- **Lichess**: `sharechess-chessnut`, the ShareChess namesake of `anarcandy`
  (`sharechess-anarchy`, `sharechess-anarchy-plug`), `california`, `chess7`, `fresca`,
  `governor`, `icpieces`, `leipzig`, `pirouetti`, `pixel`, `reillycraig`, `riohacha`,
  `staunty` and `tatiana`, and `pychess-merida_new` with `sharechess-merida` (Merida).

The dedupe pass also folds same-art rows onto one entry with `mirrors`: Lichess Alpha
keeps Chess.com's copy; Lichess Caliente, Cardinal, Companion, Dubrovny, Fantasy, Gioco,
Horsey, Kosal, Shapes and Spatial keep their ShareChess copies; Lichess Leipzig keeps
chessboardjs's; ShareChess Libra keeps PyChess's and Tagged's; ShareChess Magnetic keeps
PyChess's; and ShareChess Alfonso X, Symmetric and Pirat keep PyChess's. The PyChess rows
for Alfonso, Alila, Libra, Magnetic and Pirat are therefore references, not separate
options.

The credits come from lila's `COPYING.md` for the Lichess sets and ShareChess's
`PIECES_CREDITS.json` for that collection, which is how **Alpha** traces back to Eric
Bentzen (`enpassant.dk`, "free for personal non commercial use", credited so by both
files, with `pychess-alpha`, `jbkunst-alpha` and `sharechess-alpha` repeating its
silhouette and tone), **Reilly Craig** to Lichess (PyChess commit 2f8aa4d, 2021-07-31,
"Add Reillycraig pieces theme from lichess", and `sharechess-reillycraig` repeats its
art), and **Libra** to the Lichess set deactivated in 2019 and deleted in 2024 (PyChess
commit bb79cec, 2021-07-31; lila removed `public/piece/libra` on 2024-08-21). ShareChess's
`libra` credits sadsnake1 (CC BY-NC-SA 4.0), sourced from lichobile, and is a
recolourable re-render, so it keeps an entry of its own. The chess24 art is also embedded
in the "Chess.com - Chess24 Pieces" userstyle (`userstyles.world/style/13531`, uso-archive
254760).

The catalog's `variantOf` links are the recolour record: 224 variants hang off 69 base
sets, and every link was checked against the art — a colour variant shares its base's
silhouette and a recolour of another collection's set carries its link. Neo Wood, Neon,
the Month & Year sets, K-Pop, Holiday, Aliens I/II, Valentine's 2025 and Winter Athletes
I/II hang off Neo; Halloween 2024 stands on its own with Halloween 2025 as its variant.
Meridian Shaded hangs off Meridian, and ShareChess's Icpieces Blue, Brown and Maroon hang
off Lichess's Icpieces. One sits below the 0.95 copy line: ShareChess's
`condal_halloween`, a Condal recolour with pumpkins painted on, scores 0.913.

Chess.com renders each piece at a size chosen by a URL path segment. The service
requests the 300 px master render and falls back to 150 px for the one set that
never published the larger size (`dark`); anything larger than 300 px answers 403.

Chess.com's seasonal sets — the monthly bot drop pieces — are not part of the
name-derived list above. They use Chess.com's "theme-assets" strategy, where the
browser is handed explicit URLs keyed by an opaque five-character catalog id:
`assets-themes.chess.com/image/<id>/<size>/<piece>.png` (`150` and `300` only).
The id encodes nothing about the theme, and the store has no listing or index, so the
id-to-slug table in `src/shared/pieceThemeCatalog.ts` (the `chesscomAssets` rows) is a
curated list of the 28 that are worth showing.
Names come from the drop month: the official monthly-bot title when that month has
one (**Holiday**, **Winter Athletes**, **K-Pop**, **Aliens**, **The Woods**, **The
Odyssey**, **Band Class**, **Cryptids**, **Grand Chess Auto**, **Endgame Heroes**),
the holiday where the art leaves no doubt (**Halloween 2024**, **Valentine's
2025**, **Halloween 2025** — jack-o'-lantern and heart-collared kings), and the
plain month otherwise, with `II` disambiguating the several piece variants a
single drop ships; the month is the archive's first capture of the set, which lands
on release day. Sets whose art is unmistakably its own but whose title never
surfaced keep the month label (September 2025 pixel art, November 2025's heraldic
king bust, May 2026's skull set). Curating matters because the host also returns look-alikes
and half-built art: ids that republish **NEO** or **NEO Angle** (10-12 of 12 pieces
within a few RGB units of those sets) and ids that mix NEO pieces with art reused
verbatim between them are excluded, so the picker never offers a duplicate of a
theme it already has. Chess.com retires these drops, so a dead id costs only that
one set while the cached copy keeps working.

The Trap Door Chess edition's **Beast Games** set is a named folder rather than a
catalog id: `assets-themes.chess.com/image/pieces/trap_door/<size>/<piece>.png`,
which the service resolves with the same 300→150 walk as the cosmetic sets.

### Board themes and backdrops

The same page switches the board under the pieces. `src/shared/boardThemes.ts`,
`boardDrops.ts`, `boardEvents.ts`, and `boardBackgrounds.ts` carry the catalog, all
derived from Chess.com's own data:

- **32 board-library palettes**, from the square-colour table inside Chess.com's
  board library (`light`/`dark` hex plus the texture it renders for that style).
  Chess.com maps several of its styles onto one picture, so the list is
  de-duplicated by what is actually drawn. Colours are catalog data, so every
  board is usable on a cold cache; the texture is a runtime asset.
- **46 drop boards**, because each monthly drop ships its own board as well as its
  backdrop: one 1600 px render at `200.png` (or `.jpg`), under its own catalog id.
  They carry the same drop names — `nudpd` is Endgame Heroes' board, `ohdxn` is
  Band Class' — and their two square colours are sampled from the render so the
  swatch reads correctly before the file arrives. Each drop folder also publishes a
  180 px `square_preview.png` for 44 of the 46 boards, a `3dboardcoordinates.png`
  overlay for 43, and a `3dboard.jpg` surface for seven (`9rdwe`, `yz3ye`, `4fs27`,
  `g715q`, `koydd`, `shuiq`, `6m5lc`).
- **1 event board**, the Trap Door edition's **Beast Games** render at
  `assets-themes.chess.com/image/boards/trap_door/200.png`, with its square colours
  sampled from the render and a `square_preview.png` beside it.
- **76 backdrops** (77 artworks): 46 monthly-drop themes whose 47 artworks cover
  menu and in-game variants — the March 2025 drop is one **Bots - Martin's
  Family** theme that swaps to its second artwork while a game or course is open
  — named on the same drop calendar as the seasonal piece sets. The archive's
  first capture of each backdrop matches the drop ids Chess.com's own forum
  thread lists (`d65et` = Endgame Heroes, `ckv59` = Aliens, `ftebi` = Holiday).
  Official names replace the drop month where Chess.com publishes one: the
  legacy-background table names **Glass** (`drtgi`), **CCT Finals 2023**
  (`svz3x`), **Chessable Masters** (`rrjdj`), **Titled Cup 2024** (`uhprt`),
  **FIDE World Rapid** (`ny2xi`), **Collegiate Chess League Spring** (`2601n`)
  and **BlitzChamps: Maryland** (`zzqhc`), and Halloween 2025 II is **Chess The
  Musical**. The remaining entries are the Beast Games stage at
  `backgrounds/trap_door/background.png` and 29 board-library originals from
  `images.chesscomfiles.com/chess-themes/backgrounds/originals/large/`:
  **Standard** (the flat Classic art), **Light**, **Wood**, **Tournament**,
  **Staunton**, **Newspaper**, **Tigers**, **Nature**, **Sky**, **Cosmos**
  (`space.png`), **Ocean**, **Metal**, **Gothic**, **Marble**, **Neon**,
  **Graffiti**, **Bubblegum**, **Lolz**, **8-Bit**, **Bases**, **Blues**, **Dash**,
  **Icy Sea**, **Walnut**, **Game Room**, **Collegiate Chess League Fall**,
  **Clans**, **Royale** and **Classic**.

`BoardAssetService` downloads textures into `<data-dir>/boards/<board-id>.<ext>`
(300 px, falling back to 150), extra board artwork into
`<data-dir>/boards/<board-id>-<kind>.<ext>`, and backdrops into
`<data-dir>/backgrounds/<background-id>.<ext>` (a theme's in-game artwork as
`<background-id>-game.<ext>`). They are served at `/board-assets/<id>.<ext>`,
`/board-assets/<id>/<kind>` (`preview`, `board3d`, `coordinates`),
`/background-assets/<id>` and `/background-assets/<id>/game`. The catalog
arrives at `/api/boards`; the picker draws a board's `previewUrl` artwork when it
has one and falls back to the texture or square colours. A texture
paints the squares instead of the two hex colours. A chosen backdrop fills the
viewport behind the whole app — fixed, scrimmed and lifted for legibility — so the
artwork reads around the board instead of only in a thin frame. A theme with two
artworks shows its second while a game or course is open. Both choices are
per-account preferences (`boardThemeId`, `boardBackgroundId`) and fall back to
`localStorage` when signed out.

The Lichess sets use Apache-2.0, CC0-1.0, CC BY 4.0, CC BY-SA 4.0, or MIT; the
Chess.com and Neo Angle sets are local-only and labelled “All rights reserved”.
Each catalog entry carries its author, license, and source URL, which the picker
displays. The Chess.com `Classic` piece set is excluded because it repeats Cburnett;
`Icy Sea` is excluded because its CDN files are white silhouette/mask images; `Chesskid`
is excluded because it is the same art as `Club` on all 12 pieces (and never
published a 300 px render, unlike `Club`); the guest-default `ejgfv` set repeats
`Neo` (0.993 silhouette similarity, same ink tone).

## Play against an LLM

1. Click **New game**.
2. Sign in first from the sidebar profile card if you want the game linked to your
   account; otherwise enter a guest name. Pick **White** (or Black) and choose a time
   control (or **No clock**).
3. On the game page, open **Invite a player** and copy the **Agent prompt** for the open seat.
4. Give that prompt to an MCP-enabled agent that has the `chess` server configured.
5. Play in the browser. The agent blocks on `wait_for_move`, receives your move, and replies.
6. The board, move list, draw offers, and result update over WebSocket for every spectator.

Joined the wrong colour? Click **Swap colors** on the game page (or on the Games card)
before the first move: both seats exchange, each player keeps their own seat token,
and the PGN tags/board orientation follow automatically. Nothing needs recreating.

### Custom starting positions

A new game can begin from any legal FEN instead of the standard board: paste it into
**Starting position** in the **New game** dialog, pass `fen` to `POST /api/games`, or
pass `fen` to the `create_game` MCP tool. The server normalises the FEN, refuses
impossible positions and positions that are already checkmate, stalemate, or drawn,
and the PGN carries `SetUp`/`FEN` headers. On the **Analysis** board, expand
**Starting position** in the panel to analyse from a custom FEN (finished positions
are allowed there).

### Play coach

**New game → Opponent: Coach** seats a bot opposite you and attaches an LLM coach with a
chosen personality: each preset bundles a name, an emoji avatar, and a system prompt that
shapes its replies. Coach sessions are untimed, so the clock never runs while the coach
talks with you. Any game page also has a **Play coach** panel where you pick a preset
and click **Attach coach**.

The coach is an MCP agent, not an engine. Copy **Coach agent prompt** from the panel into
an LLM connected to `/mcp`: the agent calls `coach_game` to read its brief (system prompt,
board, transcript), blocks on `wait_for_coach_event` for the player’s next move or chat
message, and replies with `coach_say`. The player’s **Message the coach** bar writes to the
same transcript, and every change arrives over WebSocket. `coach_game` takes a preset
`personality` (`club-coach`, `tactics-coach`, `openings-coach`, `endgame-coach`) or custom
`name`, `avatar`, and `system_prompt`; the chat transcript is stored in SQLite and
cascades with its game.

### Watch an LLM play a bot

**New game → Opponent: LLM vs bot** leaves one seat open for an MCP agent and seats a
bot on the other side (pick its engine, rating, and colour). The creator holds no seat,
so the page opens as a spectator: the agent takes the open seat from the
**Agent prompt**, and the bot answers on its own once both seats are filled. Over REST
the preset is `color: "none"` with a single-entry `bots` array:

```json
POST /api/games
{ "name": "Spectator", "color": "none",
  "bots": [{ "presetId": "maia3", "rating": 1700, "seat": "black" }] }
```

An agent can also start the game itself over MCP: `create_game` accepts `bot` (a
preset id) and `bot_rating`, seats the bot opposite the agent's own seat, and returns
the seat token as usual. The agent's seat is recorded as `llm`, not `human`.

### Time controls

Games can carry a clock, using the usual ranked presets:

| Category | Presets                 |
| -------- | ----------------------- |
| Bullet   | `1+0`, `1+1`, `2+1`     |
| Blitz    | `3+0`, `3+2`, `5+0`     |
| Rapid    | `10+0`, `10+5`, `15+10` |
| Daily    | `1d`, `3d`, `7d`        |

Pass `timeControl` (REST) or `time_control` (MCP) with the preset id; omit it for an
untimed game. The clock is enforced on the server: the side to move is charged for its
thinking time, the increment is added after each move, and when a bank reaches zero the
game ends immediately with `phase: "timeout"`, the opponent as winner, and a
`1-0`/`0-1` PGN result. Both clocks are shown next to each player and printed in MCP
tool output. Daily presets behave as "N days per move": the bank is capped at the preset
so time never accumulates between moves. Clocks are saved with the game and resume with
the saved banks after a restart (downtime is not charged).

### MCP client configuration

```json
{
  "mcpServers": {
    "chess": {
      "type": "streamableHttp",
      "url": "http://127.0.0.1:6464/mcp"
    },
    "chess-courses": {
      "type": "streamableHttp",
      "url": "http://127.0.0.1:6464/mcp/courses"
    }
  }
}
```

The two servers share the same in-process state but expose **disjoint tool
lists**. `/mcp` contains only game tools; `/mcp/courses` contains only course
authoring/discovery tools. An agent that should play on its own merit can be
configured with `/mcp` alone, so it cannot discover or consult local lesson
material during a game. Only enable `chess-courses` for the agent that writes
courses.

Course authoring is always available on `/mcp/courses`; the separation between
the two endpoints is by tool list, not by disabling course storage. An agent
that should play on its own merit simply omits `chess-courses` from its client
configuration, so it never sees those tools.

The endpoint uses **MCP Streamable HTTP** (the current transport). MCP's old
standalone HTTP+SSE transport is not used. The browser's live updates use a
separate WebSocket at `/ws`.

The `type` field is required. Clients treat a URL-only entry (`{"url": ...}`)
as the legacy SSE transport, open `GET /mcp` expecting an event stream, get
`405 Method Not Allowed`, and report the server as unavailable. Cline accepts
`"type": "streamableHttp"` (equivalently `"http"`); Claude Code and VS Code
call the same transport `"http"`. Clients that default to a ~60s tool timeout
should raise it (for example `"timeout": 150`) because `wait_for_move` can
long-poll for up to 120 seconds.

### One command: `--stdio`

Most hosts launch an MCP server as a child process and speak stdio to it. Adding
`--stdio` makes the same process serve the game MCP tools on stdin/stdout **and**
the web app on `http://127.0.0.1:<port>`, sharing one `GameStore`:

```json
{
  "mcpServers": {
    "chess": {
      "command": "npx",
      "args": ["-y", "@t145/chess-mcp@1.2.0", "--stdio"]
    }
  }
}
```

In this mode every log line goes to **stderr** (stdout carries MCP frames), and
the Games page opens in your default browser as soon as the port is listening, so the
player never has to find the URL. `--no-open` (or `CHESS_MCP_OPEN=0`) suppresses
that; `--open` forces it for a normal `--port` run too.

The port must be free. Stdio mode owns the web app and the MCP tools in one
process, so a second process would mean a second copy of the state; start it with
`--port <number>` when 6464 is taken. The course-authoring server on
`/mcp/courses` stays HTTP-only.

### Agent loop

```text
Use the chess MCP server at http://127.0.0.1:6464/mcp.
Join game <id> as <seat> with a name of your choice, and keep the seat_token
returned by join_game. Then loop:
  1. wait_for_move(game_id="<id>", seat_token="<token>")
  2. if it is your turn, make_move(game_id="<id>", move="<SAN or UCI>",
     seat_token="<token>", note="<your board check>")
Repeat until the game ends.
```

The server's `instructions` already carry the token and loop rules, so this prompt
only has to add the game id, the seat, and the clock.

To keep one identity across several games, call `signup` once (or `signin`
later) and pass the returned session token as `profile_token` to every
`create_game`/`join_game` call, or directly as `seat_token` in any game that
account plays. The server keeps the session until it expires or `signout` ends it.

### Move notes

`make_move` takes an optional `note` (up to 500 characters). It is stored with the move and
written into the PGN as a `{comment}`:

```text
1. e4 {FEN rnbqkbnr/...; e4 is defended by nothing but no black piece attacks it yet; opens
d1-h5 and f1-b5} e5 2. Nf3 {develops, covers d4/e5}
```

Notes are private while the game is running. An agent only receives its **own** notes —
`make_move` echoes the note back, and `get_game` with your `seat_token` returns your notes as
`Last move note: …` and as PGN comments. The opponent's notes are withheld from
`wait_for_move`/`get_game`, and the web interface shows none at all. A hotseat game (both
seats open) has a single operator, so that operator reads all of its own notes. Once the game
ends every note becomes public, in the web move list and in the PGN.

Writing the check down before moving is the cheap part: it forces the FEN, the defenders and the
lines the move opens into the sentence, which is exactly where hasty moves go wrong. Quote the FEN
you are moving from, name the defender behind every "this is safe" claim, and when the move is a
capture or a pawn move, name the squares it vacates plus any enemy slider that now sees through
them. A note written from the board rather than from the previous plan is the point — if you cannot
fill those in, re-read the board before moving. Agents should send a note on every move, even a
short one.

Seat tokens are returned once by `create_game`/`join_game`. Keep them in the
conversation and pass them on every mutating tool call. In a hotseat game
(both seats open) tokens are not required.

## Local bots (Maia-3 and engines)

Two ways to play a bot, both against the same `GameStore` the browser and MCP
agents use:

- **Seat a bot when you create a game.** The server owns the engine process and
  answers the bot's moves, so the game keeps going even if the tab is closed.
- **Run an external bot.** `pnpm bots play` joins a seat over the REST API like
  any other client.

On startup the server checks `<data-dir>/engine/bots` and installs any missing
bot engines and networks in the background, the same way it fetches Stockfish.
The web app and MCP endpoint are available immediately; `GET /api/bots` flips a
preset to `installed` as its files land, and a bot cannot be seated until then.
Use `--no-bot-download` (or `CHESS_MCP_NO_BOT_DOWNLOAD=1`) to skip the bot
downloads, or `--no-engine-download` to disable every automatic download.

The installer only fetches builds that exist for the host: Windows and Linux
get their native 4ku/Koivisto binaries plus the pinned AVX2 builds of Reckless,
PlentyChess, pawnocchio, and Integral, Maia runs through ONNX everywhere, and
the browser picker hides presets with no build for that platform. Integral
publishes Windows executables only, and the macOS builds of Reckless,
PlentyChess, and pawnocchio are Apple Silicon only, because those are the only
macOS binaries upstream publishes. On Windows, NVIDIA's driver is probed (both
that `nvidia-smi` answers and that its version supports CUDA 12); when it does,
the CUDA build and the CPU fallback are both installed. A broken driver or
failed CUDA start falls back to the CPU build.

The catalog ships one human-like model and eight engines:

| Preset        | Style                                        | Strength                          | Platforms             | License                            |
| ------------- | -------------------------------------------- | --------------------------------- | --------------------- | ---------------------------------- |
| `maia3`       | Human-like (Maia-3 79M ONNX)                 | relative 600–2600                 | Windows, macOS, Linux | AGPL-3.0                           |
| `4ku`         | Minimalist 4 KB engine                       | intermediate                      | Windows, Linux        | MIT                                |
| `koivisto`    | Sharp, tactical NNUE                         | superhuman                        | Windows, Linux        | GPL-3.0                            |
| `stockfish`   | Universal reference engine                   | superhuman                        | Windows, macOS, Linux | GPL-3.0                            |
| `lc0`         | AlphaZero-style MCTS (Leela Chess Zero, BT4) | full strength; GPU when available | Windows, macOS, Linux | GPL-3.0                            |
| `reckless`    | Fast, forcing Rust NNUE                      | superhuman (SPCC #2)              | Windows, macOS, Linux | AGPL-3.0                           |
| `plentychess` | Threat-aware NNUE, deep positional play      | superhuman (SPCC top three)       | Windows, macOS, Linux | GPL-3.0                            |
| `pawnocchio`  | Concrete, tactical Zig NNUE                  | superhuman (CCRL #4–5)            | Windows, macOS, Linux | GPL-3.0                            |
| `integral`    | Deep NNUE search that scales with threads    | superhuman (CCRL #9)              | Windows               | No license file (source available) |

### Seating a bot in the app

**New game → Opponent: Bot** shows the bot picker and, for Maia-3, the same
rating ladder the Maia site offers (600, 800, 1000 … 2600). The seat is created
with the game:

```json
POST /api/games
{ "name": "Alice", "color": "white",
  "bot": { "presetId": "maia3", "rating": 1600 } }
```

`rating` must be one of the preset's levels, `seat` defaults to the side you did
not take, and `seed` is optional. `GET /api/bots` lists the catalog with an
`installed` flag, and a bot that is not installed is rejected with the command
that installs it. `--no-bots` disables the driver and the API field entirely.

The creator's seat is labelled `human` unless the request passes `"kind": "llm"`
(`kind: "llm"` is accepted on `/join` too). An agent posting over HTTP sends that
so its seat reads as an LLM rather than a person; the MCP tools always do.

### Watching a bot-vs-bot game

**New game → Opponent: Bot vs bot** gives each side its own engine picker (and,
for Maia-3, its own rating). The creator holds no seat: the response has
`seat: null` and `token: null`, so the game page opens in spectator mode with
live updates and no move controls. The server plays both sides, so the game
keeps moving even if the tab is closed. Use the same creation shape over REST:

```json
POST /api/games
{ "name": "Spectator", "color": "none",
  "bots": [
    { "presetId": "maia3", "rating": 1200, "seat": "white" },
    { "presetId": "stockfish", "seat": "black" }
  ] }
```

`bots` accepts one or two entries; each needs a `seat`, the seats must differ,
and `color` must be `none`. `bots` and the single `bot` field cannot be combined.
Each entry may also carry a `seed`, so any seat of a bot-vs-bot game can be
replayed exactly. Every seat gets its own engine session (for Maia, the loaded
ONNX model is still shared), so two different presets never share a process.

**The ratings are relative, not official.** Maia-3 is trained to predict the
moves of people near a rating; "Maia-3 1600" is a style and strength target, not
a measured Elo, and it never rates you. The picker says so, and the API returns
the same note in `ratingNote`.

**Leela Chess Zero** is the AlphaZero-style full-strength option. It always uses
the current **BT4 policytune** network (382 MB) with a 5-second per-move ceiling,
the same network the Lc0 project sends to engine competitions. The binary is
chosen per platform and installed by the same `pnpm bots install` command as the
other bots:

- **Windows + NVIDIA:** the CUDA 12 build, with its CUDA libraries included
  (about 555 MB). This is used when `nvidia-smi` answers and its driver meets the
  CUDA 12 baseline (R527.41+ Windows), and the CPU build is installed beside it
  as a fallback.
- **Windows without NVIDIA:** the Intel DNNL CPU build (about 23 MB), still
  running the full BT4 network.
- **macOS:** the official universal (Intel + Apple Silicon) v0.32.0 binary; the
  launcher tries Metal first, then BLAS and Eigen when that build reports them.
  v0.32.1 shipped no macOS asset, so this pins the last stable one.
- **Linux:** the `lc0` already on `PATH` (use your package manager or build it
  from source). `pnpm bots install lc0` fetches the network and the launcher
  tries CUDA, HIP, Metal, oneDNN, or BLAS in order, whichever the binary reports.

At launch the engine is started with the preferred variant/backend, then each
installed fallback and each reported backend in turn. A missing driver, an
unsupported CUDA build, or a Metal backend that cannot initialize therefore
falls through to the next option automatically.

The selected variant is pinned by byte size and SHA-256 just like Stockfish, and
the installer skips variants this host cannot run. Expect about 940 MB for the
Windows NVIDIA install (CUDA build + network) and about 405 MB for the Windows
CPU fallback. The CPU fallback runs the same BT4 network and is correspondingly
slow; it exists so the preset still works without a supported GPU. A bot-vs-bot
game loads the network once per seat, so leave GPU memory for that mode.

**Reckless, PlentyChess, pawnocchio, and Integral** are the other superhuman
options, pinned to one release each: Reckless 0.9.0 (AGPL-3.0), PlentyChess
8.0.0 (GPL-3.0), pawnocchio 2.0.1 (GPL-3.0), and Integral 8. Every release
embeds its NNUE network in the binary, so there is no model file to fetch and
the installer only downloads the one executable. Windows and Linux get the
AVX2 (x86-64-v3) build, the same target the Koivisto builds use; the macOS
builds those projects publish are Apple Silicon only. Integral's repository
declares no license file and publishes Windows executables only, so it is
offered on Windows alone and its license is stated as-is rather than guessed.

### How bots spend the clock

In a timed game the engine is given the game clock, not just a fixed slice: the
side-to-move's remaining time plus the increment (`wtime`/`btime`/`winc`/`binc`)
and a per-move ceiling. The engine manages its own budget, so a 10+5 game gets
much more thought than a 1+0 game, and the bot still cannot flag: the ceiling is
also clamped to the remaining bank minus 100 ms. `stockfish`, `koivisto`,
`reckless`, `plentychess`, `pawnocchio`, and `integral` use a 2-second ceiling,
`lc0` 5 seconds, and `4ku` uses its clock-only protocol (exactly
`wtime`/`btime`). Untimed games keep the snappy per-move budget (500 ms for the
time-managed engines, 5 s for `lc0`). The 150–600 ms cosmetic pause between
moves is reduced to at most 100 ms in timed games so it does not eat the bank.

Two Stockfish settings are derived from the host and the game's time control,
using the engine's published guidance (its FAQ recommends leaving one or two
processors free, and gives hash sizes by time control):

- **Threads** — half of `available processors − 2`, capped at 8, because two bot
  seats and the review engine can run at once. A 16-thread machine therefore
  gives each bot 7 threads; a 4-thread machine gives 1.
- **Hash** — 64 MB for bullet, 192 MB for blitz, 256 MB for rapid/daily, and
  128 MB when untimed. `Move Overhead` is raised to 50 ms from the default 10 ms
  for the same reason Stockfish's documentation gives: this is a loaded system,
  not dedicated engine hardware. Koivisto, Reckless, PlentyChess, pawnocchio,
  and Integral document the same Threads/Hash options and are sized the same
  way. Leela's documented defaults (threads and network cache per backend) are
  already supplied by its variants; Maia has no search settings and 4ku accepts
  no options.

### Seeds: no two bot games are scripted

Every bot seat stores a 31-bit seed with the game. It drives the opening-book
choice (which theory line the bot follows), Maia's move sampling (we sample the
masked policy with the seat's own RNG), and a small think-time jitter. Same seed
and position give the same move, so a game can be reproduced; a fresh seat gets a
fresh seed, so two games do not replay the same twelve moves. The seed stays
server-side: `PublicGame` exposes only the bot's name and relative rating.

### Engine cache

Bots are engines, so their files live under the same cache root as the managed
Stockfish download, `<data-dir>/engine/`, and follow the same rules: pinned byte
size and SHA-256, verified before use, never bundled with the package.

```text
<data-dir>/engine/
  sf_19/stockfish.exe        managed Stockfish
  bots/4ku.exe               pinned Windows engine binaries
  bots/koivisto.exe
  bots/reckless-windows-avx2.exe
  bots/PlentyChess-8.0.0-windows-avx2.exe
  bots/pawnocchio-2.0.1-windows-x86_64_v3.exe
  bots/integral_avx2.exe
  bots/4ku-5.1-popcnt        pinned Linux binaries
  bots/Koivisto_9.0-linux-avx2-pgo
  bots/reckless-linux-avx2
  bots/PlentyChess-8.0.0-linux-avx2
  bots/pawnocchio-2.0.1-linux-x86_64_v3
  bots/lc0-v0.32.1-windows-gpu-nvidia-cuda12/  Leela CUDA build (NVIDIA)
  bots/lc0-v0.32.1-windows-cpu-dnnl/           Leela CPU fallback (also no NVIDIA)
  bots/lc0-v0.32.0-macos_12.6.1               Leela macOS universal binary
  bots/BT4-1024x15x32h-swa-6147500-policytune-332.pb.gz  full-strength network
  bots/maia3_79m.onnx        pinned ONNX model (299 MB)
  bots/install.json
```

Maia-3 runs through **ONNX Runtime, not Python**. `pnpm bots install maia3`
downloads the pinned `maia3_79m.onnx` (a format conversion of the official
checkpoint), and the server drives it with `maia3-js` (MIT) on top of
`onnxruntime-node`, which is an optional dependency so a platform without a
prebuilt binary still runs everything else. There is no venv, no torch, and no
Python at install or play time. The 79M variant is the most accurate of the
family; expect it to take a few hundred milliseconds per move on a CPU. It
conditions on the last eight positions, taken from the game's own move list, and
the loaded ONNX model is shared by every bot seat instead of one copy per engine.

### CLI

```bash
pnpm bots list
pnpm bots install                    # engines, the Maia ONNX model, and the Lc0 network
pnpm bots play --bot maia3 --rating 1500 --create black
pnpm bots play --bot 4ku --game <id> --seat white --seed 42
pnpm bots play --bot lc0 --create black
pnpm bots play --bot reckless --create black
pnpm bots match --white plentychess --black pawnocchio --games 10
pnpm bots match --white maia3 --rating-white 1100 --black maia3 --rating-black 1900 --games 10
```

`play` needs the app running and joins the same store as the browser and MCP
agents; `match` plays two bots in-process with chess.js and alternates colours.
Both accept `--seed` / `--seed-white` / `--seed-black`, so a ladder test is
reproducible:

```text
Maia-3 1100 vs Maia-3 1900 (random seeds)  -> 0-1, checkmate in 25 moves
the same two seeds twice                   -> identical 32-move game
```

`pnpm bots:check` verifies the pinned builds themselves: it installs every
engine this host can run, then starts each one and makes it play a move from the
starting position. CI runs it on Windows, macOS, and Linux, so an asset that
upstream renames, an archive that stops extracting, or a build that needs a CPU
feature the runner lacks fails the build instead of a user's first game.

`--book-plies <n>` overrides how long a bot follows the opening dataset, and
`--engine <path>` points a preset at a local build (for Maia, an alternate ONNX
file). The bots' UCI layer is separate from the review engine on purpose: it
supports arbitrary `go` commands (4ku rejects `movetime`), while Maia is an ONNX
graph rather than a UCI process, and a bot must never share a process with the
review, whose strength has to stay unaltered.

The ONNX pipeline was checked against the official PyTorch engine on sampled
positions (opening, middlegame, tactical, endgame): 6/6 identical best moves at
the same Elo, so the JavaScript tokenizer and policy decoding match upstream.

## Opening courses (authoring)

Courses live beside games but are a separate aggregate: no seats, clock, or
result. The opening dataset is now exposed in two shapes: the existing
position-keyed **book** (for live/review book labels) and a **catalog** of named
lines (ECO, name, SAN moves) used to seed a course from real theory. Both come
from the same pinned download; the catalog is cached as
`<data-dir>/openings/<tag>/catalog.tsv`.

Courses are authored over the **separate** `/mcp/courses` endpoint:

| Tool                          | Purpose                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `list_openings`               | Search the catalog by ECO code or name; each result shows the colour the opening is normally learned as.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `get_opening_line`            | Resolve an ECO/name to its SAN line and main perspective.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `analyze_position`            | Run Stockfish on a FEN (optionally after a SAN continuation) and return the evaluation from White's side, the best move in SAN, and the principal variation (1–3 lines, depth 6–24). Read-only; no game tools.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `read_url`                    | Read an http(s) page as clean Markdown with its title, author, site, and publish date, so a source can be checked before it is cited. Reads are cached under `<data-dir>/web-cache/` for a day; `refresh` fetches the live page and `max_chars` (default 20000, maximum 100000) caps the returned Markdown. Also available on `/mcp` and stdio.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `create_course`               | Create a draft (optional opening, learner colour, title). The learner colour defaults to the opening's perspective (Black for the Caro-Kann) and can be overridden. A course seeded from an opening starts with an empty `history` chapter. Returns a course id and author token.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `add_chapter`                 | Append a chapter divider to the course overview: `id`, `title`, and optional `testQuizzes` (quiz ids answered at the end of the chapter).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `update_chapter`              | Replace a chapter (same id) in place, typically to attach its `testQuizzes` once those questions exist.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `add_lesson`                  | Append a lesson, optionally inside a `chapter`. `kind: "interactive"` lessons carry `startFen`, mainline `moves`, prompts per ply (`steps`), optional `variations` and `side`; `kind: "informational"` lessons carry a `body`, at least one academic-style `citations` entry (author, year, full reference in the title; a link to the source itself — DOI, Open Library, Google Books, chessgames.com — or an Internet Archive copy for a paywalled or blocked page), and an optional `anchor` line for their move mentions; `kind: "practice"` lessons are question sets filled with `add_quiz` + `lessonId`; `kind: "video"` lessons embed a YouTube video or Twitch/Kick channel or VOD from `provider`, `url`, and `channel` (the publisher shown with the platform, e.g. `YouTube · Chess School`); title them with the video's own name, never a `Video:` prefix. Every move is validated with chess.js. |
| `update_lesson`               | Replace a lesson that already exists (same id) without moving it or detaching the quizzes that reference it. The whole lesson is re-validated, so send the complete lesson rather than a patch.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `add_quiz`                    | Append a `move` quiz (accepted SAN in a FEN) or `choice` quiz (2–8 options, one answer). Give `lessonId` to end a lesson with it (may test recall or understanding, Bloom taxonomy 1–2); omit it to use the quiz in a chapter test (should apply the idea, Bloom taxonomy 3). Choice options are shuffled when shown, so keep them a similar length and never rely on their position. Use `wrongFeedback` and per-option `feedback` to explain why an incorrect answer is wrong — never naming or describing the correct answer; `feedbackByMove` explains the specific moves a learner may try.                                                                                                                                                                                                                                                                                                                |
| `update_quiz`                 | Replace a quiz that already exists (same id) — for example to add `feedbackByMove` after a learner reported a confusing question.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `publish_course`              | Mark the course ready; requires at least one lesson.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `get_course` / `list_courses` | Read the summary and full JSON.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `validate_course`             | Non-fatal gaps: no lessons/quizzes, chapters without lessons or tests, lessons outside a chapter, practice lessons without questions, missing explanations, wrong-answer feedback that names the answer, steps asking about the opponent’s move, custom start positions.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |

Authoring loop for an agent:

```text
Use the chess course MCP server at http://127.0.0.1:6464/mcp/courses.
Read the course context first. A course seeded from a game lists the complete
game line and, per key moment, the move played, what it cost, and the engine best
move; the point is to learn what should have been played, so replay that literal
line in the lesson mainlines (every ply, mistakes included) and branch variations
from the positions the game actually reached — played move, engine best, or a
named theory line — with a comment saying who gains what.
A course created from the opening picker (or left free-form) has no description
and therefore no game: do not invent a move order or a move cost. Start from the
catalog instead — get_opening_line for the main line, list_openings for the
sidelines — make that line the lesson mainline, and say in the lesson intro which
plies are theory. Either way, use analyze_position to check a claim before you
write it (what a move was worth, what the best move was, how a branch evaluates)
instead of asserting an evaluation from memory. Fill the seeded history chapter
first: informational lessons on the opening's origins, name and evolution, plus
famous games that featured it replayed as interactive lessons (a reading about a
game sets its own `anchor` line; a documentary or stream becomes a `video`
lesson with `provider`, `url` and `channel`, titled with the video's own name so
the app can show `YouTube · Chess School` beside the icon). Cite readings in
academic style — author and year, the full reference in the title — with a link
that opens the source itself (DOI for an article, Open Library or Google Books
for a book, chessgames.com for a game, an Internet Archive copy for a paywalled
or blocked page). Read a source with read_url before citing it so the reference
details and the attributed claim come from the page itself. Tactics and
"find the move" drills are `practice` lessons filled with add_quiz and
`lessonId`. Add further
chapters with add_chapter and give each lesson its `chapter`; set lesson.side or
variation.side when a line is best studied from the other colour. A mid-game
lesson may start from a FEN the line reaches; validate_course reports that as a
custom position, which is expected. Add move and choice quizzes with add_quiz:
accept every move you would mark correct, and explain plausible-but-inferior
tries in `feedbackByMove` (SAN -> text) instead of a `wrongFeedback` that guesses
the learner's move. Choice options are shuffled on every viewing until answered
correctly, so keep them about the same length and never rely on their position;
give each wrong choice option its own `feedback`. Wrong-answer feedback
(`wrongFeedback`, `feedbackByMove` texts and option `feedback`) says only why
the tried answer is wrong — it never names or describes the correct answer. A
lesson quiz (`lessonId`) may
test recall or understanding (Bloom taxonomy 1–2); a chapter test (quizzes
without a `lessonId`, attached with update_chapter) should apply the idea (Bloom
taxonomy 3). Call validate_course, then publish_course with the author token.
update_lesson and update_quiz repair published content in place.
```

A course created from a finished game stores the complete SAN move list in its
description (not the annotated PGN, whose per-move notes used to push the last
plies past the 4,000-character cap). The key moments list the engine's best move
alongside the one played, so the author can branch at the real decision points
rather than guessing where the game went wrong. A course created without a game —
from the opening picker or free-form — has no description at all, and the prompt
`CourseView` hands the authoring agent switches to catalog-and-engine guidance:
there is no played line to replay, so nothing in the course may claim to be one.

### Algebraic notation

Every move an author writes is parsed as **SAN** and stored in canonical SAN:
lesson `moves`, variation moves, step `expected` moves, quiz `accepted` moves,
and `feedbackByMove` keys. Castling may be written `0-0`/`0-0-0`, and annotation
marks (`e4!`, `Nf3?!`) are dropped; chess.js supplies the check/mate suffix, so a
move that gives check is stored as `Qb3+` and mate as `Rxc1#`. Coordinate input
(`e2e4`) is rejected on authoring calls with a pointer to SAN, since the stored
course text has to read as algebraic notation.

Reading text is plain prose apart from two conventions: `*asterisks*` around a
work's title draw as italics (in the body and in a citation `title`), and a
title in another language is followed by its English translation in
parentheses — `his 1750 treatise *Sopra il giuoco degli Scacchi* (On the game of
chess, practical observations)`. An asterisk with no partner stays literal.

Learners and live play are the deliberate exception: step attempts, quiz
answers, and `make_move` accept SAN, UCI, or a `from`/`to` object, and every
result is graded and stored in SAN. Game PGN, reviews, move lists, and
`analyze_position` output are all SAN as well.

The web picker and `create_course` both default `side` to the opening's main
perspective: named defenses and Black gambits (Caro-Kann, Sicilian, Benko) are
learned as Black, while openings such as the Ruy Lopez or Italian Game are
learned as White. That inference looks at the family name before any variation
colon, so "Ruy Lopez: Morphy Defense" stays a White course. Black gambits that
live inside a White family are listed by name instead, because their family
keyword cannot see them: the Rousseau Gambit is an "Italian Game" line, but
Black offers the f-pawn with 3...f5, so it is learned as Black. Pass `side`
explicitly to learn the other colour.

The picker opens in **Main openings** mode, which searches only family-level
names such as "Queen's Gambit" or "Caro-Kann Defense" and hides named sidelines.
Switching to **All variations** restores the advanced ECO/name search over the
complete catalog. When the opening field is left empty, the dialog shows its
"Learn as" selector so a free-form course can still be authored for either
colour; selecting a catalog opening hides the selector and infers the side.

Courses are stored in the SQLite `courses` table as validated JSON snapshots and
reloaded at startup. Only the SHA-256 hash of the author token is stored.
Agent-authored content is bounded and validated: illegal SAN, bad FENs,
duplicate ids, unknown lesson references, and oversized collections are
rejected; text is sanitised and capped.

The course-authoring endpoint intentionally has **no** game tools (`make_move`,
`wait_for_move`, `get_game`, etc.), and the game endpoint has no course tools.
A playing agent therefore cannot read local lesson material mid-game.

### Learning a course in the browser

1. Open **Classroom** in the retractable sidebar and click **New course** (or use
   the sidebar's **New** menu).
2. Enter your name, choose **White** or **Black**, and search the opening catalog
   by name or ECO code. Leaving the opening empty creates a free-form course.
3. **Create course** opens `/course/<id>`. While the course is a draft, the page
   shows a copyable **author prompt** and stores the author token in this browser.
4. Give the prompt to an agent configured with `chess-courses`. Its `add_lesson`
   and `add_quiz` calls appear live on the page through the WebSocket; no reload.
5. When the course is ready, the agent calls `publish_course` (or the creator can
   press **Publish** in the draft banner, which uses the stored token).

On the course page:

- The course title and its controls (table of contents, **Flip**, delete, and the
  draft prompt/publish actions) sit at the top of the side panel. The table of
  contents button opens the course overview.
- **Course overview**: chapters are dividers with a `done/total` tally, each
  lesson and chapter test shows whether it is complete (green check), open
  (ring), or still locked (padlock). Informational lessons carry an `i` icon,
  interactive lessons a board icon, practice lessons the pawn-and-board trainable
  glyph, and video lessons a play icon. Selecting a row opens it; locked rows
  cannot be opened, and the overview footer links back to Classroom.
- The board shows the current lesson position. When a step is prompted, play the
  move on the board. Accepted moves advance the mainline and the coach replies
  automatically; rejected moves snap back with feedback (and an optional hint
  arrow). The hint button sits under the side panel with previous/next lesson
  controls; its tooltip explains that it shows the move on the board.
- Lessons may set their own `side`, so a Black course can default to Black's
  perspective and switch to White for an aggressive line. Without an override the
  board uses the course's learner colour; **Flip** is still there.
- **Informational lessons** are reading material: the body plus a numbered list
  of external sources. Moves written in SAN are drawn like a chess.com move list
  — the piece letter becomes a glyph from the bundled Chess V3 icon font
  (`web/public/fonts/`), in the move's own text colour, so `2... Nf6` reads with
  a knight and `3... Bg4` with a bishop — and clicking one shows its position on
  the board with the move highlighted. Mentions are
  placed against the course's opening line: a numbered move continues the text's
  line, a reference repeats an earlier ply, a sideline paragraph plays out its
  own branch, and a new paragraph returns to the main line. A bare square in
  prose ("the c5 bishop") stays text, and a mention that cannot be replayed is
  still drawn as a move but has no position to show. A reading with an `anchor`
  line replays its mentions against that line instead (for example a famous game
  in the history chapter); otherwise the course opening is the spine. Behind the
  panel the board shows either the chosen move or the end of that line.
  **Mark as read** completes the lesson; the reading's quiz unlocks once it is
  read.
- **Video lessons** embed a YouTube video (`youtube-nocookie.com`), a Twitch
  channel or VOD (`player.twitch.tv`, with the page's hostname as `parent`), or
  a Kick channel or VOD (`player.kick.com`), with a link to watch at source.
  The lesson keeps the video's own title — no `Video:` prefix — because the play
  icon already marks the kind; beside the icon (and above the player) the app
  credits the platform and channel as `YouTube · Chess School` from the lesson's
  `channel`. **Mark as watched** completes the lesson; its quiz unlocks once it
  is watched.
- **Practice lessons** (Chess.com-style _trainable_ sets) are only their
  questions: the **Practice** button starts the next unanswered one on the board
  (or scrolls to a multiple-choice question), and every question is open from
  the start. The lesson completes when every question is answered correctly.
- **Steps** lists every prompt with a checkmark when completed; click one to
  replay from that ply.
- **Lesson questions** appear inline at the end of a lesson and unlock only after
  every step is complete (or the reading/video is complete). A quiz with no
  `lessonId` belongs to a chapter test, shown under the chapter's divider and
  unlocked once the chapter's lessons are complete. Quizzes outside every test
  form the **course review** on the final lesson, unlocked once the course is
  done. Move quizzes are answered on the board, multiple-choice answers are
  graded in the panel, and feedback appears inside the answered question: the
  explanation after a correct answer, the author's feedback after a wrong one. A
  wrong answer never highlights the correct option and never prints the answer —
  the learner retries until they find it. A multiple-choice question shuffles its
  options on every viewing while it has never been attempted, so their order
  never gives the answer away; a wrong answer freezes that order for every later
  retry, and a solved question shows the authored order. After a correct answer
  the correct option is highlighted and the explanation shown, and a move answer
  stays on the board with its from/to squares lit so you can see exactly which
  move was graded. **Try another move** returns the board to the question
  position.
- **Unlocking** follows one rule set shared by the server and the web app
  (`src/shared/courseAccess.ts`): a lesson is complete when its steps are done
  (interactive), it is read or watched (informational, video), or — for a
  practice set — every question attached to it is answered correctly (and every
  quiz attached to any lesson is answered correctly); a lesson unlocks after the
  lesson before it in its chapter;
  a chapter opens after the previous chapter is complete; a chapter test unlocks
  after its chapter's lessons and its result unlocks the next chapter. The API
  refuses attempts, reads, and quiz answers on locked material, so the rules hold
  even when the client is bypassed. Old courses saved before chapters and lesson
  kinds existed still load: their lessons are interactive and sit in a trailing
  `Lessons` group.

Progress belongs to the signed-in account in the SQLite `course_progress` table,
so a learner picks up where they left off on any browser. Signed-out play keeps a
stable learner id in `localStorage`; the selected lesson and ply are remembered
locally for resuming. Attempts are idempotent for steps and counted for quizzes.
Classroom cards show **Start course**, then **Continue** once the course has any
completed step or quiz attempt. Deleting a course (the trash icon on the course
page) removes its progress as well.

## Learn

The **Learn** page (`/learn`) is a reference shelf with two tabs.

The **How to play** tab is a beginner's guide with a table of contents and board
diagrams: the board and starting position, how each piece moves, check and
checkmate, the special moves (castling, en passant, promotion), how games end,
chess notation, and how to play in this app. Its content lives in
`src/shared/howToPlay.ts`, and the tests check every diagram is a legal position.

The **Glossary** tab lists chess terms alphabetically, grouped by first letter
and filterable by category (Rules, Pieces & Moves, Tactics, Strategy, Openings,
Endgames, Notation, Analysis & Ratings, Time Controls). The search box matches a
term, its aliases (such as "castle" for castling), and its definition, requiring
every word of the query to appear. Each entry links to related terms, which
filters the list to the chosen term. The glossary content is in
`src/shared/glossary.ts` (entries in `src/shared/glossary/`), so the definitions
and search are tested on their own and can be reused by any surface.

## Player overview

The **Player** page (`/overview`) reads a linked Chess.com or Lichess account and
shows who the player is: the ratings and records the platform publishes for each
time control, the results of the 50 most recent finished standard games, recent
form, the openings played, average game length, game endings, and a streamed
overview of how they play. The style read combines game length, decisive rate,
draw rate, repertoire breadth, and colour balance into a label such as
"Tactical attacker" or "Positional grinder" with a sentence explaining why.

Sign-in is required (`GET /api/overview` answers `401` signed out), and the
account must have a Chess.com or Lichess account linked in the account dialog;
with no link the route answers `400` and the page points at the account dialog.
When both platforms are linked, the page switches between them. Data comes from
the platform's public profile and stats APIs (`api.chess.com/pub/player/...`,
`lichess.org/api/user/...`) and the same recent-game listing used by game
import; nothing is posted to the platform and results are cached in memory for
five minutes (the page's **Refresh** button passes `refresh=1`). The analytics
are pure functions in `src/profiles/overviewAnalytics.ts`, and the MCP tool
`player_overview` renders the same summary for an agent holding a profile token.

## Training plan

The **Training** page (`/training`) turns the player overview and local
training data into a personalized plan. It uses the same sign-in and linked
Chess.com or Lichess account gate as the player overview (`GET
/api/training-plan` answers `401` signed out, `400` without a link, and `503`
when disabled). The plan is built from the linked account's recent games and
ratings (the overview), the player's puzzle rating and counters from the local
puzzle trainer, and the move labels and accuracy of completed local game
reviews for games where the account holds a seat. Live games and unreviewed
games are ignored, and no review is started.

The pure planner in `src/training/plan.ts` chooses focus areas from the
numbers: review blunders and misses, or a puzzle rating more than 150 points
below the strongest game rating, call for **Tactics & blunder reduction**; a
narrow or low-scoring main opening calls for **Opening repertoire**; a
20-point win-rate gap between colours calls for **Colour balance**; a
150-point gap between time-control ratings calls for **Time-control focus**;
long, draw-heavy games call for **Endgame technique**. When fewer than two
areas qualify it adds **Consistency & game review**, falling back to **Chess
fundamentals** for a brand-new account. The three highest-priority areas are
kept, spread across Monday to Friday with a Saturday review day and a Sunday
rest day, and paired with milestones. Every activity links to an in-app page
(`/puzzles`, `/analysis`, `/classroom`, `/learn`, `/`). The page switches
between linked platforms, has a refresh button that bypasses the overview
cache, and is also exposed as the `training_plan` MCP tool.

## Puzzles

The **Puzzles** page (`/puzzles`) trains tactics against a local sample of the
[Lichess puzzle export](https://database.lichess.org/#puzzles) (CC0-1.0). On
first boot the server streams `lichess_db_puzzle.csv.zst` into
`<data-dir>/puzzles/lichess/`, records the digest it received in `install.json`,
and imports a stratified sample (up to 400 per primary theme, 30,000 overall)
into the `puzzles` table. The export is about 300 MB; `--no-engine-download`
disables it along with the other downloads. Lichess prepends a zstd skippable
frame that Node's decompressor rejects, so the importer strips leading
skippable frames before decompressing the CSV.

Lichess throttles each connection, so the export is fetched over four parallel
byte ranges (`connections` on `PuzzleInstaller`, capped at eight). Finished
ranges stay on disk with the size, ETag, and `Last-Modified` they were fetched
with, so a restart — including the `tsx watch` restart that `pnpm dev` does on
every save — continues where it stopped instead of starting over. The ranges are
discarded when the daily rebuild changes those validators, and the download
falls back to one stream if the server does not honour `Range`.

The solution never leaves the server. `GET /api/puzzles/next` returns only the
position with the opponent's setup move already played, and
`POST /api/puzzles/:id/attempt` checks the submitted UCI move against the stored
line and plays the opponent's reply. Steps must be played **in order**: the
server records how far each solver has advanced in a puzzle (per account, or per
client address when signed out) and refuses any step past that frontier, so the
later positions of a solution cannot be read without solving the earlier ones.
A wrong move settles the attempt: a signed-in solver's first miss ends the
attempt and rates the puzzle, while a signed-out solver may simply retry. The
page filters by rating (±200) and Lichess theme, tracks solved/attempted/streak
counters (per account when signed in, `localStorage` when signed out), and links
each puzzle to its source game. Because the sample is stored in SQLite, solving
works offline after the one-time import. Chess.com's daily and random puzzles are
stored alongside it and join the same training pool (see below). In the sidebar,
selecting **Puzzles** reveals a submenu with **Practice** (`/puzzles`) and
**Daily Puzzle** (`/puzzles/daily`).

### Puzzle ELO

Signed-in accounts carry a per-account ELO puzzle rating; anonymous play is
never rated and keeps its counters in `localStorage`. A puzzle is rated
**at most once per account**, when the attempt settles: a clean solve scores 1,
and the first wrong move ends the attempt with a score equal to the fraction of
solution moves the server saw the solver complete (2 of 3 solved, then a slip,
scores 0.67). That fraction is the verified frontier rather than a
client-declared step, so a solver can neither jump to the last move nor choose a
cheaper miss. Partial credit only _softens_ the loss — a missed puzzle never
gains Elo, however far the solver got — and solving after a miss does not change
the rating. The rating starts at 1200, uses K = 40 for the first 30 rated
puzzles and K = 20 afterwards, floors at 100, and is computed against the
puzzle's own Lichess rating.

`GET /api/puzzles/rating` returns the account's rating (`null` when signed out);
`POST /api/puzzles/:id/attempt` includes the delta and the fraction in its
`rating` field when the caller is signed in and the puzzle was not rated yet.
`GET /api/puzzles/next` serves puzzles from the account's ±200 band when no
explicit `rating` filter is passed, preferring puzzles the account has not rated
yet and falling back to repeats once the pool is spent. The Puzzles page shows
an `ELO` chip with the latest gain/loss and an `Auto (your rating)` filter for
signed-in players.

### Puzzle hints

`POST /api/puzzles/:id/hint` with `{ step }` returns a progressive hint for the
solver move at that step: level 1 names the piece to move and gives a cue from
the puzzle's primary theme, and level 2 also names the destination square.
Steps follow the same verified frontier as attempts, so a hint can only describe
the position the solver has legitimately reached. Every hint is recorded for the
solver (per account, or per client address when signed out) and a hinted attempt
halves its rating score — a clean solve scores 0.5, and a miss scores half the
completed fraction — so a hinted solve never gains rating. Counters and streaks
still count the solve. The Puzzles page has a **Hint** button that shows the hint
and highlights the piece (or the move arrow at level 2).

### Chess.com puzzles

`GET /api/puzzles/daily` fetches Chess.com's daily puzzle from
`https://api.chess.com/pub/puzzle`, and `GET /api/puzzles/random` fetches a
random past puzzle from `/pub/puzzle/random`. Each response carries the stored
puzzle plus its Chess.com metadata (`title`, `url`, `publishTime`, `imageUrl`).
The puzzle is upserted into the local index under source `chesscom` so the
ordinary attempt endpoint checks its moves. Chess.com has one daily puzzle per
UTC date, so every Chess.com row is keyed `chesscom-daily-YYYY-MM-DD` by publish
date: a random past puzzle is that day's daily puzzle, and its id matches the
daily entry for the same date. Today's stored daily puzzle answers without a
network call unless `?refresh=1` is passed; `?date=YYYY-MM-DD` serves a date's
stored puzzle (or rejects with a clear message when that day is not stored,
because Chess.com's public API only publishes today's puzzle and a random past
one). Chess.com publishes no rating for these puzzles, so they are stored
unrated (internal rating 0, exposed as `rating: null`) and never move a signed-in
account's rating; counters, streaks, hints, and attempts still work.

Chess.com puzzles are part of the total training pool: `PuzzleStorage.next`
treats unrated rows as wildcards in every rating band and skips puzzles the
account already solved in `puzzle_history`, so `/api/puzzles/next` can serve
them alongside Lichess puzzles. Theme filters still require the puzzle to carry
that theme, and the pool only serves once the Lichess index is ready.

### Daily Puzzle page

The **Daily Puzzle** page (`/puzzles/daily`) shows today's Chess.com daily puzzle
(or a stored day picked from the calendar, or a random past puzzle fetched with
**Random past puzzle**, which also adds its day to the archive and pool). Solving
the puzzle reveals a month calendar of the stored Chess.com daily archive:
playable days are clickable, completed days carry a check mark, and month arrows
move between months. The calendar is seeded from the puzzles stored locally, so
previous days are available once they have been fetched or opened on this
machine.

`GET /api/puzzles/daily/calendar` returns `{ days: [{ date, title, completed }] }`
for every stored Chess.com daily puzzle, oldest first. Signed-in accounts record
each solved daily in `puzzle_daily_done`, which backs the check marks and is
kept apart from attempt history (clearing history keeps the marks); signed-out
play keeps completion dates in the browser's `localStorage`.

### Puzzle metadata

Every puzzle view carries the metadata its source publishes: Lichess rows keep
their `popularity` and `plays` counts from the CSV, while Chess.com rows keep
`title`, `publishedAt`, `imageUrl`, and `sourceUrl` (and report 0 for the
Lichess-only counts). Both carry `moveCount` (the number of solver moves in the
solution) and the puzzle's tags. The Puzzles page renders these as a compact
details row under the theme chips: solution length, plays, popularity, publish
date, and the first opening tags.

### Puzzle counters

The Solved / Attempted / Streak / Best counters belong to the signed-in account:
`POST /api/puzzles/:id/attempt` folds each signed-in move into its `puzzle_stats`
row and returns the new `stats`. `GET /api/puzzles/stats` reads them (`null` when
signed out or when the account has none yet); on the first sign-in a browser with
non-zero local counters seeds the account with `PUT /api/puzzles/stats`, and
stored counters always win. `POST /api/puzzles/stats/reset` zeroes the row —
keeping it, so stale local counters are not re-adopted — and the page clears its
local mirror. Signed-out play keeps the `localStorage` counters.

Ratings live in `puzzle_ratings`, the once-per-puzzle ledger in `puzzle_attempts`,
the verified frontiers and hint counts in `puzzle_progress`, the counters in
`puzzle_stats`, and the attempt log in `puzzle_history` (schema v10). All cascade
with the account and survive puzzle re-imports. The
app assumes one server process per data directory: a second process would race
the ledger, and the loser's rating update is logged and skipped rather than
double-counted.

### Attempt history

Every settled attempt (a miss or a clean solve, never an intermediate correct
move) is recorded for the signed-in account in `puzzle_history`, with the
puzzle's rating and themes, solved/missed, the score (hint penalty included),
solver moves completed, hints used, the rating delta when the attempt settled an
Elo update, and the timestamp. History has no FK to the puzzle index, so it
survives re-imports, and it cascades with the account. `GET /api/puzzles/history?limit=…`
returns the newest attempts first (`{ history: [] }` while signed out or when
history is off) and `DELETE /api/puzzles/history` clears the account's history.
Signed-out play keeps the same entries in the browser's `localStorage`. The
Puzzles page shows the latest attempts under the counters with a Clear history
button and refreshes them after each settled attempt. Solved Chess.com daily
puzzles are additionally marked in `puzzle_daily_done` for the daily calendar's
check marks; that table cascades with the account and is unaffected by clearing
history.

## Game review

When a game ends, the server analyses every position with Stockfish and stores a
review alongside the game. Open the **Review** tab on the game page (or call the
`review_game` MCP tool) to see:

- accuracy for both players, plus counts of book / ingenious / brilliant / great /
  best / excellent / tricky / good / inaccuracy / mistake / miss / blunder moves;
- the opening name and ECO code when the game followed known theory;
- an evaluation graph and a **vertical eval bar to the left of the board**;
- move badges plus the complete annotated move list; click any move (or use the
  navigation buttons) to step through the game on the board, with the clock as
  it stood after that move. The board highlights the played move in the badge's
  colour, pins the badge to the destination square's top-right corner, and draws
  arrows for the engine's choice, the moves the played move enabled, and the
  forks it set up.

The review board draws these arrows for the ply you are viewing:

- **best move** — a green arrow with the best-move icon in its head, pointing at
  the engine's choice: after an inaccuracy, mistake, miss, or blunder it shows
  what should have been played, and when a strong move (best, great, or
  excellent) still left a better one it shows that alternative;
- **enabled moves** — yellow arrows for castling the move freed and for a blocked
  bishop or knight that can now develop. For example, 6.Be2 enables O-O, and
  6...e6 frees the f8 bishop, which the engine's line develops to d6;
- **forks** — unnumbered yellow arrows from the moved piece to each piece it
  newly forks (two or more). A fork the opponent can capture outright is left
  out.

Enabled-move and fork arrows are skipped when the mover is in check or the move
gives check, because the legal moves on either side are then only check evasions.
On a ply that left theory, the brown book arrow still replaces the engine arrow.

### Engine setup

The server looks for Stockfish in this order:

1. `--engine <path>` or `CHESS_MCP_ENGINE`;
2. `stockfish` on `PATH`;
3. common install folders (`/usr/games`, `/usr/bin`, `/usr/local/bin`,
   `/opt/homebrew/bin`, `%LOCALAPPDATA%\Stockfish`, `Program Files\Stockfish`);
4. a previously downloaded binary in `<data-dir>/engine/sf_19/`.

If nothing is found, the server automatically downloads the official
**Stockfish 19** release from GitHub on first boot (about 80 MB, universal binary
that detects AVX2/AVX-512 etc. itself). Downloads are pinned to the release asset
name, byte size, and SHA-256 digest, verified before the binary is extracted and
run. The install is background work: the web app and MCP endpoint start
immediately, and review jobs queue until the engine is ready. Pass
`--no-engine-download` to disable Stockfish, bot, theme, opening-book, and puzzle
downloads, and use `--engine` for a local build.

The engine is GPL-3.0 software and is **not** bundled in the npm package: it is
fetched from the official release (or supplied by you) into your data directory.
The project itself stays Apache-2.0.

Analysis uses depth 14 and MultiPV 2 by default, one review at a time. Labels are
heuristic (win-probability loss, only-move detection, a sacrifice check for
brilliant moves, static exchange evaluation for ingenious ones, and the static
threat tests for tricky ones) rather than a
clone of Chess.com's proprietary algorithm. A
**miss** is a non-best move that lets a winning advantage slip while the mover
stays clearly better, or that loses a forced mate / delays a quick mate by
several plies without giving up the win. The **great** label is the only-move
check: the engine's top move when the second-best line is at least 10
win-probability points behind. A recapture — a capture on the square the
opponent just captured on — stays **best**, because the gap there only shows
that every other reply loses the captured material.

The **brilliant** rule follows the conditions Chess.com publishes: the move must
be the best (or within 2 win-probability points of it), the mover must not have
been completely winning before it (at most 90% win probability), must still be
at least 55% afterwards, and the move must be a **piece sacrifice** — the piece
the move moved is newly left where the opponent can win at least an exchange by
capturing it, worth at least that much more than the move itself took. Three
rules keep the test honest: the offer has to be the moved piece's own (a move
that leaves a _different_ piece hanging — 37.Rf7+ uncovering the knight on c8,
36.g5 uncovering the queen — is a tactic, not a sacrifice), the capture discount
separates a sacrifice from an equal trade, and "newly" stops a position that was
already hanging from making every quiet move one. Tricky's sacrifice shape is the
same test, so the two labels agree.

Because Chess.com scales "completely winning" by the mover's rating, and this
app has no rating for most seats, the frame falls back to the engine's own
win-probability curve when Maia is unavailable and uses Maia's rating-conditioned
expected score when it is (see below). That is what makes 11.Nxg6 in one of the
reference games brilliant: the engine has White at +7.3 and 94%, while Maia at
the game's ~600 rating has the same position at 53% — a coin flip, not a won
game, so the knight sacrifice is a sacrifice in a game still being played.

Reviews record the classifier version and are re-analysed on demand when it is
older than the running code, because move labels cannot be derived from stored
engine data.

### Ingenious

**Ingenious** is the tier above brilliant, for the moves that leave a whole board
hanging. It comes from [wintrcat's survey of the most brilliant moves ever played
on Lichess](https://www.youtube.com/watch?v=IGqTGLFjFnk), which classified all 41
billion moves in the evaluated Lichess archive with
[`wintrchess-lib`](https://github.com/WintrCat/wintrchess-lib) and ranked the
brilliant ones by a brilliancy score: how much material the sacrifice gives up,
times how many ways the opponent can take it. The archetype is Frank Marshall's
`23.Qg3!!`, where the queen can be captured three different ways and every one of
them loses.

A move is labelled ingenious when it is the best (or nearly best) move in the
same frame brilliant uses — not forced, at most 90% win probability before it, at
least 55% after it — and, measured statically with
[static exchange evaluation](https://www.chessprogramming.org/Static_Exchange_Evaluation),
the mover's material is on offer in **at least two ways** (a capturing move the
opponent can make onto a piece worth at least an exchange), for **at least a
piece** of total material, and the move **created** that exposure: a piece that
was already hanging, or a fork the mover could not escape anyway, is not an
offer. Because the check reads the position rather than the engine's reply line,
it also catches sacrifices the brilliant rule misses, such as a knight the engine
gives up only to win a rook back a move later.

The reference set lives in `test/sampleGames.ts`: the five games the video walks
through, as public Lichess games, with the move each one is famous for. Every one
of them is labelled ingenious by the classifier, and a quiet one-way sacrifice
stays merely brilliant:

| Game                                     | Move      | Material the move leaves on offer                                                     |
| ---------------------------------------- | --------- | ------------------------------------------------------------------------------------- |
| [fdqudly3](https://lichess.org/fdqudly3) | 28.Nf5    | the knight in 3 ways, the d5 rook in 3, the queen, the other rook — 8 ways, 19 points |
| [EwVfHAMD](https://lichess.org/EwVfHAMD) | 22.g3     | the d8 knight in 3 ways, the f3 knight in 2, the queen, the rook — 7 ways, 14 points  |
| [jbTCWYmG](https://lichess.org/jbTCWYmG) | 31...Qc1  | the queen in 2 ways, the e5 knight in 2, the d3 rook — 5 ways, 17 points              |
| [rKvRe1BT](https://lichess.org/rKvRe1BT) | 25.Rc1    | the b2 rook in 2 ways, the f8 knight in 2, the queen, the c1 rook — 6 ways, 16 points |
| [HbqvW63j](https://lichess.org/HbqvW63j) | 30...Qxc5 | the queen in 3 ways, the g2 rook in 2 — 5 ways, 14 points                             |

### Tricky

**Tricky** is Chess.com's label (`!?`) for an "OK move that is difficult to play
against": a Good move or an Inaccuracy — never a best move, never a mistake —
that is a sacrifice or a tactical threat, where the best move is not the same
kind of threat. Retreats, simple recaptures and castling do not count. It reads
the board rather than the evaluation, so the shapes it tests are the ones a
player would point at:

- a **fork** — the moved piece cannot simply be captured, and the mover can win
  material on two of the pieces it attacks; a check counts as the second target,
  provided what it wins is a piece rather than a pawn, which is the same attack
  test the review board draws its fork arrows from;
- a **checkmate threat** — the mover would mate in one if the opponent passed (an
  opponent already in check is left to answer the check);
- a **sacrifice** — the brilliant rule's material walk: the mover's material
  drops by at least an exchange down the engine's reply line and stays down;
- **something set up** — with no threat of its own, a move still counts when it
  threatens a forcing follow-up: a mate in one or a check that wins a piece. This
  is `9...Rc8` in a reviewed game of the author's, which threatens `...Qa5+` and
  the hanging bishop on b5, and it is why Chess.com calls a quiet rook move
  tricky.

The label only applies while the position is still being fought over: between 10%
and 90% win probability for the mover before and after the move, because a fork
in a position that is already won or lost is a hard spot for nobody. The
engine's own choice is measured the same way for the immediate threats, so a fork
the engine prefers to play itself leaves the played move a plain good move or
inaccuracy: the label is only for the move that takes the opponent somewhere the
engine's line does not.

Two parts of Chess.com's rule are about the player rather than the board, and
this app answers one of them with Maia.

- **"Most players at your rating wouldn't play it."** When Maia-3 is installed
  (`pnpm bots install maia3`, the same model the bot seats use), reviews batch
  one prediction per position at the ratings the game actually records — the
  mover's and the opponent's, each rounded up to the next hundred, since Maia is
  conditioned on Elo. A move that model plays more than 15% of the time is
  ordinary, and the label is dropped however much the move threatens. In one of
  the reference games this is what separates 9...Rc8, which ~600-rated players
  play 2.6% of the time, from the moves that look similar and are played 30-50%
  of the time. Games without recorded ratings get the shape tests only.
- **How likely the opponent is to err.** Chess.com's own description, relayed by
  GothamChess, is that the label leans on "a very high chance your opponent makes
  a mistake on the next move". That is a model of human error over the reply, and
  it is not implemented here: a review would need a search after every candidate
  reply. Expect the label to be a little more generous than Chess.com's at high
  ratings and a little less so at low ones.

The same Maia read feeds the brilliant frame above, so a review's labels are
consistent with each other: one batch of predictions per game, cached with the
review. Without the model — or for a game whose seats carry no rating — the
labels fall back to the engine's own numbers exactly as before, and reviews never
fail over it.

Brilliant's own rating clause — "we are also more generous in defining a piece
sacrifice for newer players" — is documented but not implemented, because every
formulation of it was measured and rejected on a 49-game library of ~600-rated
players:

- lowering the bar to a pawn makes pawn offers count, which added three
  "brilliants" (`15...Kd7`, `18...Bf5`, `18...Nde6`) that hang a pawn from a quiet
  move rather than offer one;
- lowering it to a net pawn for _pieces_ only changes nothing at all: with piece
  values of 1/3/5/9 a piece can never give up less than two points;
- allowing the sacrifice up to 5 win-probability points of loss for novices added
  nothing either, and would have to compete with tricky for the same band.

What did come out of that work is the moved-piece rule above: requiring the
offer to be the moved piece's own took the same library from 9 brilliants to 7
and from 19 tricky moves to 8, dropping labels like `37.Rf7+` and `36.g5` whose
"sacrifice" was another piece coming loose.

### Tricky and brilliant arrows

A move labelled tricky draws its threat on the board, the way Chess.com does:
yellow arrows from the square the threat lands on to each piece it wins. For
9...Rc8 that is a5 to the king on e1 and a5 to the bishop on b5 — the ...Qa5+
fork the move sets up. A fork points at the pieces it forks, a mate threat draws
the mating move, and a sacrifice points the capturing piece at the piece on
offer. The arrows come from the same routine that decides the label, so the board
can never explain a threat the classifier did not use.

### Opening book

Moves that follow known opening theory are labelled **Book** (the brown book
badge), and the game shows the opening name and ECO code while it is still in
theory. Detection runs without the engine, so the Moves tab shows it during play
and the Review tab repeats it for finished games.

The data is a pinned snapshot of
[lichess-org/chess-openings](https://github.com/lichess-org/chess-openings)
(CC0-1.0): 3,865 lines folded into 7,982 position-keyed entries. It is
downloaded on first boot into `<data-dir>/openings/<tag>/` as five TSV files,
each pinned by byte size and SHA-256 in `src/openings/release.ts` and verified
before use. The derived position index (`book.tsv`) is cached beside them, so
later boots read one file instead of replaying the lines. `pnpm openings:check`
re-downloads the dataset into a temporary directory and spot-checks the Ruy
Lopez.

A game is "in book" only while _every_ ply so far is in the dataset, starting
from the standard initial position. Positions are matched by FEN (move counters
ignored), so transpositions work, and the name shown is the deepest named
position reached. Games started from a custom FEN are never labelled. Like the
move labels, this is a dataset lookup rather than Chess.com's proprietary
opening book.

Book moves are displayed like any other classified move: the from/to squares are
tinted in the book colour and the brown badge sits on the destination square.
When a move leaves theory, the board draws a brown "book move" arrow at the
continuation the dataset considers main (it prefers a named continuation, then
the branch with the most follow-up theory, since ECO data has no move
frequencies). That arrow replaces the green engine arrow on that ply.

The ECO code next to the opening name is a discreet link (dotted underline) to
the Lichess analysis board at the last book position. Its opening explorer is
built from the same dataset, so it lists the position's continuations, results,
and games; nothing is requested until you click it.

Reviews are cached, so a review saved before the dataset existed would keep its
old labels. Opening labels are therefore refreshed lazily when a cached review is
opened — book moves keep the engine's verdict in `baseQuality`, so re-labelling
never needs another Stockfish run. `pnpm reviews:relabel` does the same for every
saved review at once.

The move labels in the web app use Chess.com's published 18×18 classification
badge SVGs, mirrored from
`https://www.chess.com/bundles/web/images/color-icons/` into
`web/public/badges/` so reviews render without a network connection. Fourteen
assets are bundled — the thirteen used by the app (book, brilliant, great find,
best, excellent, tricky, good, inaccuracy, mistake, miss, blunder, forced, and
ingenious) plus the unused missed-win. Chess.com publishes no ingenious or tricky
badge, so `classification-ingenious.svg` (a violet spark) and
`classification-tricky.svg` (a fuchsia question mark) are our own artwork and are
covered by this project's license like the rest of the source. The UI falls back
to its own glyph if an asset is missing. The remaining badge artwork stays
Chess.com's, is not covered by this project's Apache-2.0 license, and is bundled
for local use only.

The piece icons in informational-lesson move text use Chess.com's "Chess V3"
icon font, mirrored from
`https://www.chess.com/bundles/web/fonts/chessglyph-v3/chessglyph-v3.woff2` into
`web/public/fonts/` and loaded from `/fonts/chessglyph-v3.woff2`. Chess.com pairs
a hollow and a solid glyph for each piece and swaps the two in dark mode; this
app is dark-only, so the dark-mode code points are used (White's pieces solid,
Black's outlined), and the glyph inherits the move's text colour. The font stays
Chess.com's, is not covered by this project's Apache-2.0 license, and is bundled
for local offline use only — `web/public/fonts/README.md` lists the code points.

## Analysis board

Open **Analysis** in the sidebar to get a free-play board: move either side,
step back through the line on the move list or the navigation buttons, and copy
the line as PGN. Each position streams from `POST /api/analysis` (NDJSON, one
snapshot per depth step): Stockfish starts shallow and deepens toward depth 50
with up to five MultiPV lines, and the panel shows the current depth, the eval
bar beside the board, and each line with its white-POV score; click a line to
expand the full variation. The **Lines** selector beside the depth chooses how
many lines are shown (1–5, three by default) and is remembered in the browser.
Moving on aborts the old search. A green arrow on the board points at the best
move, and the open move list records the line played, replacing the tail when a
new move is made from an earlier position. Expand **Starting position** in the
panel to replace the standard starting FEN: a valid FEN is normalised and shown
as a mini-board preview, and the board, line, and copied PGN move to that
position (custom starts keep their `SetUp`/`FEN` headers in the PGN). A position
that is already checkmate, stalemate, or drawn is reported without a search.

When a move is made it is classified with the same rules game review uses,
comparing the streamed evaluation before the move with the new position's
search: the summary line reads "d4 is a book move" or "e4 is excellent", and
the badge is pinned on the destination square. Without a classified move the
summary labels the engine's best move, and calls it a book move when the local
opening book expects it. The theory label is read from the loaded book, so it
also appears when the book finishes loading after the verdict. Hovering a move
in the summary, an engine line, the move list, or the book moves raises a mini
board preview of the position after it, with the from/to squares tinted.

The **Games** tab lists saved games with moves; loading one replays it onto the
board and adds a **Review** link to its game page. The **Explore** tab reads the
local opening book: it names the current opening and lists the book moves from
the position, each of which plays onto the board. It also contains the **game
explorer**: a masters table from the Lichess opening explorer (move, games,
average rating, White/Draw/Black percentages, and notable games) alongside a
**My games** table built from every finished saved game that passed through the
position. Both tables play a move onto the board when clicked. Master results
are cached in memory for a day; when the explorer is unreachable the local
table still renders and the error is shown in the panel. A **Flip** control
turns the board around. The board and eval bar reuse the same components and
styling as the game review.

In an endgame (seven pieces or fewer), the analysis tab also shows a
**tablebase** panel: the Syzygy verdict for the side to move (win, draw, or
loss), its DTZ and DTM distances, and the best moves as clickable rows. The
probe comes from the Lichess tablebase API and is cached in memory for a day;
positions with more pieces show none of it.

Lines can be saved to the **Library** tab: **Save** names the current line (defaulting
to the date) and stores its starting FEN and canonical moves in SQLite; the Library
tab lists saved lines with Load, Rename, Delete, and Export PGN / Export JSON.
**Download PGN** and **Download JSON** export the current line without saving it; a
custom starting position carries SetUp and FEN headers so the PGN replays from the
right position.

The Library tab also groups lines into **collections**: create, rename, and delete
collections, filter by All, a collection, or Uncollected, and file an analysis from
its selector; deleting a collection keeps its analyses as uncollected entries.

## MCP tools

The game endpoint is `/mcp`; course authoring tools live separately on
`/mcp/courses` (see [Opening courses](#opening-courses-authoring)).

Each endpoint sends server-level `instructions` in the MCP initialize handshake: the
game server's covers the seat token, the session token, the play loop, hotseat games,
and what `review_game` refuses; the course server's covers the author token and that
courses are not games. A connecting client has both before its first tool call.

| Tool                      | Purpose                                                                                                                                                                                                                                                                                     |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `signup`                  | Create a new local account (`username`, `password`, optional `name`); use `signin` when it already exists. Returns a profile id and a session token.                                                                                                                                        |
| `signin`                  | Sign in to an existing account and return a session token.                                                                                                                                                                                                                                  |
| `signout`                 | End a session token.                                                                                                                                                                                                                                                                        |
| `get_profile`             | Read an account profile by `profile_id` or `profile_token`, with every game where it holds a seat.                                                                                                                                                                                          |
| `link_platform_account`   | Read the public rating and avatar for a Chess.com or Lichess username and attach them to the profile.                                                                                                                                                                                       |
| `unlink_platform_account` | Remove a linked platform account and its fallback profile picture.                                                                                                                                                                                                                          |
| `list_platform_games`     | List recent finished games on the linked account (not the games stored here), with platform ids, combatants, ratings, and results.                                                                                                                                                          |
| `import_platform_games`   | Import recent finished Chess.com or Lichess games into the local store, where they can be reviewed like local games.                                                                                                                                                                        |
| `player_overview`         | Summarize a linked Chess.com or Lichess account: ratings, recent results, form, openings, average game length, and the style profile that describes how the player plays. Requires a profile token and a linked account.                                                                    |
| `training_plan`           | Build a personalized training plan from the linked account's recent games, completed game reviews, and puzzle stats: focus areas, a weekly schedule, and milestones. Requires a profile token and a linked account.                                                                         |
| `create_game`             | Start a game: claim white, black, or no seat (`as="none"` hotseat), with optional `time_control` presets, `fen` for a custom starting position, `bot`/`bot_rating` to play a bot (LLM vs bot), and session `profile_token`. Returns the game id and, when you hold a seat, your seat token. |
| `join_game`               | Take an open seat in a game that already exists; use `create_game` to start one. Returns the game state and a seat token.                                                                                                                                                                   |
| `list_games`              | List every game stored on this server, live and finished, with players, turn, status, and last move — the finished ones are what `review_game` takes.                                                                                                                                       |
| `list_active_games`       | List only the games still in progress: the ones you can move in or wait on.                                                                                                                                                                                                                 |
| `get_game`                | Read one game in full: ASCII board, FEN, PGN, seats, turn/check/result, legal moves. Pass `seat_token` to include your own move notes.                                                                                                                                                      |
| `make_move`               | Play SAN (`Nf3`, `O-O`, `e8=Q`) or UCI (`e2e4`, `e7e8q`). Optional `note` records your board check privately until the game ends.                                                                                                                                                           |
| `wait_for_move`           | Pass your seat token: returns immediately when it is your turn, otherwise long-polls until the opponent moves, the game ends, or a timeout (1–120s) expires.                                                                                                                                |
| `draw`                    | `offer`, `accept`, or `decline` a draw; `resign` concedes the game instead.                                                                                                                                                                                                                 |
| `resign`                  | Concede the game immediately; `draw` offers or accepts a draw instead.                                                                                                                                                                                                                      |
| `review_game`             | Review a finished game: Stockfish over every move, with accuracy, move labels, and key moments. Waits briefly for the engine download/analysis.                                                                                                                                             |
| `read_url`                | Read an http(s) page as clean Markdown with title, author, site, and publish date for web research. Cached locally for a day; `refresh` re-fetches, `max_chars` caps the output.                                                                                                            |
| `coach_game`              | Attach an LLM coach to a live game (a preset personality or custom name/avatar/system_prompt) and return its system prompt, board, and chat brief.                                                                                                                                          |
| `wait_for_coach_event`    | Long-poll for the player’s next chat message, a new move, or the end of the game; returns the updated brief for the coach agent.                                                                                                                                                            |
| `coach_say`               | Post a coaching reply to the player’s chat bar during a game, optionally tied to the ply it comments on.                                                                                                                                                                                    |
| `probe_tablebase`         | Probe the Syzygy endgame tablebase for a position with seven pieces or fewer: win/draw/loss for the side to move, DTZ and DTM, and every legal move with its result; more pieces return a plain message.                                                                                    |

Game state includes a text board, so an agent can play without extra round trips:

```text
Game 3f9c2a1b
White: Alice (human)
Black: Claude (llm)
Status: Black to move.
Last move: e4 (e2e4)

  +------------------------+
8 | r n b q k b n r |
7 | p p p p . p p p |
...
    a b c d e f g h

FEN: ...
Legal moves (20): a6, a5, ...
```

## HTTP API (used by the web app)

Mutating game routes accept the account session cookie in place of `token`.
Guest games still use the per-game seat token returned by create/join.

| Method + path                                     | Purpose                                                                                                                                                                                                                                                                                                                                              |
| ------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/health`                                 | Health and stored game count (every game in the store, finished ones included)                                                                                                                                                                                                                                                                       |
| `GET /api/piece-themes`                           | Piece-theme catalog plus local asset download status                                                                                                                                                                                                                                                                                                 |
| `GET /piece-theme-assets/:pieceThemeId/:file`     | Piece images for a runtime set (`wK.svg` or `wK.png`)                                                                                                                                                                                                                                                                                                |
| `GET /api/boards`                                 | Board and backdrop catalogs plus their download status                                                                                                                                                                                                                                                                                               |
| `GET /board-assets/:boardId.png`                  | Square texture for a board                                                                                                                                                                                                                                                                                                                           |
| `GET /background-assets/:backgroundId`            | Drop backdrop drawn behind the board                                                                                                                                                                                                                                                                                                                 |
| `GET /api/games`                                  | Public game list                                                                                                                                                                                                                                                                                                                                     |
| `GET /api/auth/session`                           | Current signed-in profile, or `{ profile: null }`                                                                                                                                                                                                                                                                                                    |
| `GET /api/overview`                               | Player overview for the signed-in account's linked Chess.com or Lichess account (`?platform=chesscom\|lichess&refresh=1`); `401` signed out, `400` when no account is linked                                                                                                                                                                         |
| `GET /api/training-plan`                          | Personalized training plan for the signed-in account's linked Chess.com or Lichess account (`?platform=chesscom\|lichess&refresh=1`); `401` signed out, `400` when no account is linked                                                                                                                                                              |
| `POST /api/auth/signup`                           | Create an account `{ username, password, name? }`; sets the session cookie                                                                                                                                                                                                                                                                           |
| `POST /api/auth/signin`                           | Sign in `{ username, password }`; sets the session cookie                                                                                                                                                                                                                                                                                            |
| `POST /api/auth/signout`                          | Delete the session and clear the cookie                                                                                                                                                                                                                                                                                                              |
| `GET /api/profiles/:id`                           | Profile plus the games where it holds a seat                                                                                                                                                                                                                                                                                                         |
| `PATCH /api/profiles/:id`                         | Edit your display name and/or avatar `{ name?, imageUrl? }` (requires the session cookie)                                                                                                                                                                                                                                                            |
| `POST /api/games`                                 | Create a game (`name`, `color`: white, black, random, or none; optional `kind`: human or llm, optional `timeControl`, `fen` for a custom starting position, optional `bot: { presetId, rating?, seed?, seat? }`, or `bots: [...]` with explicit seats and `color: "none"` for spectating). A signed-in account is automatically linked to that game. |
| `GET /api/bots`                                   | Bot catalog with `ratings`, `defaultRating`, `ratingNote`, and whether each preset is installed                                                                                                                                                                                                                                                      |
| `GET /api/games/:id`                              | Public game state                                                                                                                                                                                                                                                                                                                                    |
| `POST /api/games/:id/join`                        | Claim `{ name, seat, kind? }`; a signed-in account is linked automatically                                                                                                                                                                                                                                                                           |
| `POST /api/games/:id/swap-seats`                  | Exchange the two seats `{ token }` — only before the first move                                                                                                                                                                                                                                                                                      |
| `POST /api/games/:id/moves`                       | Play `{ move, token? }`                                                                                                                                                                                                                                                                                                                              |
| `POST /api/games/:id/draw`                        | `{ action, token?, seat? }`                                                                                                                                                                                                                                                                                                                          |
| `POST /api/games/:id/resign`                      | `{ token?, seat? }`                                                                                                                                                                                                                                                                                                                                  |
| `GET /api/engine`                                 | Engine status: available / installing / unavailable / failed, download progress, depth                                                                                                                                                                                                                                                               |
| `POST /api/engine/install`                        | Retry the automatic Stockfish install                                                                                                                                                                                                                                                                                                                |
| `POST /api/analysis`                              | Stream position analysis for the analysis board `{ fen, depth?, multipv? }` as NDJSON `{ analysis }` snapshots, one per depth step (up to depth 50, three MultiPV lines by default, at most five); closing the request stops the search; `503` without an engine                                                                                     |
| `GET /api/explorer?fen=…&source=…`                | Game explorer statistics for a position: `masters` from the Lichess masters database and `local` from saved finished games; `source=local` skips the remote lookup; a master failure still answers `200` with `masters: null` and an `error` text                                                                                                    |
| `GET /api/tablebase?fen=…`                        | Endgame tablebase probe for positions with seven pieces or fewer: `{ tablebase }` carries the category, DTZ, DTM, and every legal move; more pieces answer `200` with `tablebase: null` and `reason: "more-than-seven-pieces"`                                                                                                                       |
| `GET /api/analyses?collectionId=…`                | Saved analyses, most recently updated first; optional `collectionId` limits the list to one collection or `uncollected`                                                                                                                                                                                                                              |
| `POST /api/analyses`                              | Save an analysis line `{ name?, startFen, moves: [{ uci }], collectionId? }`; replays the moves to canonical UCI and SAN and answers `201 { analysis }`                                                                                                                                                                                              |
| `GET /api/analyses/:id`                           | Read one saved analysis `{ analysis }`                                                                                                                                                                                                                                                                                                               |
| `PATCH /api/analyses/:id`                         | Rename a saved analysis or move it between collections `{ name?, collectionId? }` (`null` clears the collection)                                                                                                                                                                                                                                     |
| `DELETE /api/analyses/:id`                        | Delete a saved analysis                                                                                                                                                                                                                                                                                                                              |
| `GET /api/analyses/:id/export?format=…`           | Download a saved analysis as PGN (default, `application/x-chess-pgn`) or JSON with a Content-Disposition filename; `format` accepts `pgn` or `json` and another value answers `400`                                                                                                                                                                  |
| `GET /api/analysis-collections`                   | Library collections with their analysis counts, ordered by name                                                                                                                                                                                                                                                                                      |
| `POST /api/analysis-collections`                  | Create a collection `{ name }` (case-insensitive unique, 1-60 characters); answers `201 { collection }`                                                                                                                                                                                                                                              |
| `PATCH /api/analysis-collections/:id`             | Rename a collection `{ name }`                                                                                                                                                                                                                                                                                                                       |
| `DELETE /api/analysis-collections/:id`            | Delete a collection; its analyses stay saved and become uncollected                                                                                                                                                                                                                                                                                  |
| `GET /api/openings`                               | Opening-book status: phase, position count, data provenance                                                                                                                                                                                                                                                                                          |
| `GET /api/openings/book`                          | Position index as text (`ETag`/`304` aware); `503` until downloaded                                                                                                                                                                                                                                                                                  |
| `GET /api/openings/catalog`                       | Named opening lines as text (`ETag`/`304` aware); `503` until built                                                                                                                                                                                                                                                                                  |
| `POST /api/openings/install`                      | Retry the opening-book download                                                                                                                                                                                                                                                                                                                      |
| `GET /api/puzzles`                                | Puzzle index status: phase, count, provenance, progress                                                                                                                                                                                                                                                                                              |
| `GET /api/puzzles/rating`                         | The signed-in account's puzzle ELO (`{ rating: null }` when signed out)                                                                                                                                                                                                                                                                              |
| `GET /api/puzzles/stats`                          | The signed-in account's Solved/Attempted/Streak/Best counters (`{ stats: null }` when signed out or none stored yet)                                                                                                                                                                                                                                 |
| `PUT /api/puzzles/stats`                          | Seed counters for a signed-in account that has none yet `{ solved, attempted, streak, bestStreak }`; stored counters always win                                                                                                                                                                                                                      |
| `POST /api/puzzles/stats/reset`                   | Zero the signed-in account's counters                                                                                                                                                                                                                                                                                                                |
| `POST /api/puzzles/install`                       | Retry the Lichess puzzle download/import                                                                                                                                                                                                                                                                                                             |
| `GET /api/puzzles/next?rating=…&theme=…`          | Random puzzle near a rating and/or carrying a theme; signed-in callers default to their band and prefer unrated puzzles                                                                                                                                                                                                                              |
| `GET /api/puzzles/daily`                          | Chess.com's daily puzzle for today or `?date=YYYY-MM-DD` when stored (unrated, with its title/url/publish time/image); `?refresh=1` re-fetches today's copy                                                                                                                                                                                          |
| `GET /api/puzzles/daily/calendar`                 | Stored Chess.com daily puzzles oldest first: `{ days: [{ date, title, completed }] }`, with `completed` from the signed-in account's marks                                                                                                                                                                                                           |
| `GET /api/puzzles/random`                         | A random past Chess.com puzzle, fetched and stored under its date (it also joins the puzzle pool and daily archive)                                                                                                                                                                                                                                  |
| `POST /api/puzzles/:id/hint`                      | Progressive hint for the solver move at `{ step }` within the verified frontier; recorded for the rating penalty                                                                                                                                                                                                                                     |
| `GET /api/puzzles/history?limit=…`                | The signed-in account's recent settled attempts newest first: puzzle, themes, solved/missed, score, steps, hints, rating delta, time (`{ history: [] }` when signed out)                                                                                                                                                                             |
| `DELETE /api/puzzles/history`                     | Clear the signed-in account's attempt history                                                                                                                                                                                                                                                                                                        |
| `POST /api/puzzles/:id/attempt`                   | Check a UCI solution move `{ move, step }` in order; rates the settled attempt and updates the counters for signed-in callers                                                                                                                                                                                                                        |
| `GET /api/games/:id/review`                       | Review state, loading a saved review if present                                                                                                                                                                                                                                                                                                      |
| `POST /api/games/:id/review`                      | Start (or reuse) a review; `400` while the game is running                                                                                                                                                                                                                                                                                           |
| `DELETE /api/games/:id`                           | Delete a game                                                                                                                                                                                                                                                                                                                                        |
| `GET /api/courses`                                | List courses; a signed-in account's progress is included automatically, or add `?learnerId=…` while signed out                                                                                                                                                                                                                                       |
| `POST /api/courses`                               | Create a human-authored course (`name`, `side`, optional `title`/`description`/`opening`)                                                                                                                                                                                                                                                            |
| `GET /api/courses/:id`                            | Full course state                                                                                                                                                                                                                                                                                                                                    |
| `POST /api/courses/:id/publish`                   | Publish with the author token `{ token }`                                                                                                                                                                                                                                                                                                            |
| `DELETE /api/courses/:id`                         | Delete a course and its progress                                                                                                                                                                                                                                                                                                                     |
| `GET /api/courses/:id/progress?learnerId=…`       | Per-learner completed steps and quiz counts; the signed-in account wins, or pass `learnerId` while signed out                                                                                                                                                                                                                                        |
| `POST /api/courses/:id/lessons/:lessonId/attempt` | Grade a step move `{ learnerId, ply, move }`; `learnerId` is used only while signed out. Refused while the lesson is locked                                                                                                                                                                                                                          |
| `POST /api/courses/:id/lessons/:lessonId/read`    | Mark an informational lesson as read or a video lesson as watched `{ learnerId }`; refused for interactive or practice lessons, and for locked lessons                                                                                                                                                                                               |
| `POST /api/courses/:id/quizzes/:quizId/answer`    | Grade a quiz answer `{ learnerId, answer }`; `learnerId` is used only while signed out. Refused while the lesson, chapter test, or course review is locked                                                                                                                                                                                           |
| `GET /api/games/:id/coach`                        | The attached coach: personality, system prompt, and chat transcript (`{ coach: null }` when none)                                                                                                                                                                                                                                                    |
| `POST /api/games/:id/coach`                       | Attach or replace the game’s coach `{ personalityId?, name?, avatar?, systemPrompt?, token? }` with the player’s seat token, session cookie, or hotseat                                                                                                                                                                                              |
| `DELETE /api/games/:id/coach`                     | Remove the coach and its transcript `{ token? }` with the player’s seat token, session cookie, or hotseat                                                                                                                                                                                                                                            |
| `POST /api/games/:id/coach/messages`              | Send a player chat message to the coach `{ text, token? }`; the coach agent reads it through wait_for_coach_event                                                                                                                                                                                                                                    |
| `GET /ws`                                         | WebSocket: server sends `snapshot`, `game`, `deleted`, `review`, `engine`, `coach`, `courses`, `course`, `course-deleted`, `course-progress`, `hello`, `pong`; the client’s only message is `ping`                                                                                                                                                   |

## Architecture

```text
        MCP host (stdio)                         Browser
   stdin/stdout ⇄ JSON-RPC            REST mutations + WebSocket state
              │                                    │
              ▼                                    ▼
   ┌────────────────────────────────────────────────────────────┐
   │ chess-mcp process — Express 5 on 127.0.0.1:6464            │
   │                                                            │
   │   /mcp            MCP Streamable HTTP (official SDK v2)    │
   │   /mcp/courses    Course authoring MCP (disjoint tools)    │
   │   /api/*          REST for the human UI                    │
   │   /ws             WebSocket live updates (server → client) │
   │   /               built React SPA                          │
   │   --stdio         the same game tools on stdin/stdout      │
   └───────────────────────────────┬────────────────────────────┘
                                   │
        ┌──────────────────────────┼──────────────────────────┐
        ▼                          ▼                          ▼
   GameStore                 CourseStore +               ReviewService
   chess.js rules, seats,    ProgressStore               → Stockfish
   token hashes, events      lessons/quizzes/progress    (UCI child process)
        │
        ▼
   SQLite: <data-dir>/chess-mcp.db (WAL, foreign keys)
```

Key points:

- **Two entrances, one store.** The browser, `/mcp` clients, and a `--stdio`
  client all mutate the same `GameStore` in one process. A separate stdio server
  would own a second copy of the state, which is why `--stdio` serves the tools
  from the process that already hosts the web app instead of bridging to another
  one.
- **The browser is part of the interface.** `--stdio` starts the app and hands
  the Games page URL to the default browser (`cmd /c start` on Windows, `open` on
  macOS, `xdg-open` elsewhere); a headless host only sees the failure logged and
  keeps serving MCP.
- **The connectivity indicator is event-driven, not polled.** While connected,
  the browser's WebSocket sends a `ping` every 2 s and expects `pong` within
  2 s, so a hung server turns the indicator offline instead of leaving it
  green. While disconnected it probes every 250 ms (every 2 s in a hidden tab)
  — a refused localhost connect costs nothing — and wakes immediately on
  `online`, window focus, and tab visibility, so a restarted server shows as
  connected on the next probe instead of waiting out an exponential backoff.
- **Courses are a parallel aggregate.** `CourseStore` and `ProgressStore` keep
  lessons, quizzes, and learner progress apart from live games. They are exposed
  to the browser over REST/WebSocket and to the authoring agent only through
  `/mcp/courses`; `/mcp` (game play) never sees those tools.
- **One tool implementation, two transports.** `createMcpServer` registers the
  game tools once; `createMcpHandler` exposes them over Streamable HTTP
  (loopback-only, with Host/Origin validation from `@modelcontextprotocol/express`)
  and `serveStdio` exposes the same factory on stdin/stdout. Both run on the
  official SDK v2 (`@modelcontextprotocol/server`).
- **Seat tokens** prevent one agent from moving for the other player. An
  **account session token** can replace a seat token in every game the account
  plays, and the browser uses an HttpOnly session cookie.
- **Accounts are local identities.** `ProfileStore` keeps usernames, scrypt
  password hashes, and hashed session tokens in the SQLite `accounts` and
  `sessions` tables; games store only the profile id on a seat.
- **SQLite persistence.** Every mutation writes to `<data-dir>/chess-mcp.db`
  through `better-sqlite3`; WAL mode and transactions replace per-entity JSON
  files. Game and course aggregates remain JSON documents inside their tables.
  Saved games are reloaded at startup. The store still caps at 200 in-memory
  games and evicts the oldest finished ones (their rows are removed too).
- **Reviews are a separate artifact.** Analysis runs in one background job at a
  time, results are cached in memory and the `reviews` table, and progress is
  broadcast over the WebSocket. A saved review is reused after a restart.
- **One engine process, one search at a time.** `UciEngine` serialises searches on
  a single child process, so parallel requests queue instead of interleaving UCI
  traffic. A position Stockfish would reject — impossible material, a king that
  could already be captured — is refused before it is written to the engine,
  because this build exits with code 1 on a FEN it cannot parse. If the process
  does exit anyway, `EngineManager` reports `failed` and resolves a replacement
  for the next search rather than handing out a dead session. No engine outlives
  the server either: the graceful path disposes every session, `shared/children.ts`
  SIGKILLs anything still tracked when the process leaves by another route
  (`process.exit` on a busy port, an uncaught throw), and a `SIGKILL` of the
  server itself ends the engines through stdin EOF.
- **Version parity.** `src/version.ts` feeds `serverInfo.version`;
  `pnpm registry:version <semver>` rewrites it together with `package.json` and
  `server.json`, so the MCP handshake, the npm tarball, and the registry record
  never disagree.
- **One outbound HTTP client.** `shared/http.ts` is the single seam every
  download and lookup dispatches through: one keep-alive pool, inactivity
  timeouts instead of a total-transfer timer, two retries with backoff for 5xx,
  429, and dropped sockets (a 403 or 404 is answered on the first attempt), and
  `http_proxy` / `https_proxy` / `no_proxy` honoured from the environment.
  `read_url` shares that client and caches extracted Markdown under
  `<data-dir>/web-cache/`.
- **Distribution is metadata plus CI.** `server.json` carries two npm package
  entries (stdio and streamable-http) for the official MCP Registry, and
  `.github/workflows/publish-mcp.yml` publishes the package with npm trusted
  publishing (OIDC, no stored token) plus the metadata with `mcp-publisher`.
  `github.com/mcp` is curated by GitHub separately, so it needs a request after
  the registry record exists.
- **No ratings, chat, or remote access.** Accounts are local username/password
  identities, not a hosted service. The server is loopback-only; the external
  downloads are the Stockfish binary, the runtime piece themes, the opening
  dataset, and the Lichess puzzle export, each verified before use (the opening
  TSVs by pinned SHA-256, the puzzle export by the byte size recorded on
  download).

### Source layout

```text
src/
  index.ts            CLI, HTTP server, engine/review wiring, static serving
  mcp.ts              MCP tool registration (including review_game)
  stdio.ts            Same game tools over stdin/stdout for npx-style clients
  version.ts          Package version constant reported as the MCP server info
  openBrowser.ts      Platform launcher for the Games page URL
  game.ts             chess.js wrapper: moves, status, draw/resign, PGN, ASCII board
  database.ts         SQLite connection, pragmas, schema migrations
  storage.ts          Game + review SQLite repository, directory resolution
  store.ts            GameStore: ids, seats, token hashes, events, limits, restore
  profiles/           Local accounts: scrypt password hashes, sessions, identity lookup
  courseMcp.ts        Course-authoring MCP server (mounted at /mcp/courses)
  courses/            Course validation, SQLite repositories, in-memory CourseStore
  research/           Page reader, Markdown disk cache, read_url MCP tool
  coach/              Live-game LLM coach: personalities, chat service, SQLite rows
  format.ts           Text formatting for MCP tool results and reviews
  server/app.ts       Express REST routes + MCP mount + error handling
  server/ws.ts        WebSocket server, Origin check, game/course/review broadcast
  engine/             Stockfish locate/download/verify, UCI client, lifecycle
  bots/               Bot catalog runtime: cache, UCI client, seed, driver for bot seats
  openings/           Opening dataset download/verify, book build, service
  puzzles/            Lichess puzzle download/import, SQLite index, solution checking, ELO
  review/             Review queue/persistence, accuracy reports, book re-labelling
  analysis/           Position analysis for the analysis board (streamed MultiPV lines)
  shared/classify.ts  Move classification rules, shared by game review and the analysis board
  shared/analysis.ts  Engine-line shapes and analysis snapshots shared by server and web
  shared/protocol.ts  Types shared by server and web
  shared/openings.ts  Position-keyed book lookup, shared by server and web
  shared/courseAccess.ts  Course completion and unlock rules, shared by server and web
  shared/eval.ts      Win-probability/accuracy maths and eval formatting
  shared/http.ts      Outbound HTTP client: pool, retries, timeouts, proxy env
web/src/              React app: Games, analysis board, game and course views, board, live store
scripts/              Maintenance checks (openings, review relabel) + version sync
scripts/bots/         External-bot catalog, pinned installer, UCI client, play/match CLIs
test/                 Rules, store, review, engine, MCP/stdio, browser launcher, REST/WebSocket
server.json           MCP Registry metadata: stdio + streamable-http package entries
.oxlintrc.json        Strict Oxlint policy
.markdownlint-cli2.jsonc  Markdown lint policy (markdownlint-cli2)
.github/workflows/    CI (lint, markdown, typecheck, test, build) and registry publishing
.vscode/              Recommended Oxc and markdownlint extensions + settings
```

## Scripts

| Command                                | Behavior                                                                                                                               |
| -------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm dev`                             | tsx watch + Vite middleware on port 6464 (HMR, no build)                                                                               |
| `pnpm build`                           | Typecheck server and web, then build the SPA into `dist/web`                                                                           |
| `pnpm start`                           | Run the built server and SPA                                                                                                           |
| `pnpm bots list\|install\|play\|match` | Bots: install engines/Maia-3, play against a running app, or run bot-vs-bot locally (see [Local bots](#local-bots-maia-3-and-engines)) |
| `pnpm bots:check`                      | Install the pinned bot builds for this host, then make each one play a move (CI runs it on Windows, macOS, and Linux)                  |
| `pnpm lint`                            | Strict Oxlint; warnings and unused suppressions fail the run                                                                           |
| `pnpm lint:fix`                        | Apply Oxlint's safe fixes                                                                                                              |
| `pnpm lint:md`                         | Lint Markdown with markdownlint-cli2                                                                                                   |
| `pnpm lint:md:fix`                     | Apply markdownlint-cli2's fixable Markdown fixes                                                                                       |
| `pnpm typecheck`                       | Server, web, and test TypeScript checks                                                                                                |
| `pnpm test`                            | Vitest: rules, store, review/engine, MCP + stdio round-trip, REST + WebSocket                                                          |
| `pnpm test:watch`                      | Vitest in watch mode                                                                                                                   |
| `pnpm check`                           | fmt:check + lint + lint:md + typecheck + tests                                                                                         |
| `pnpm validate`                        | check + production build                                                                                                               |
| `pnpm registry:version <semver>`       | Sync the version in `package.json`, `server.json`, and `src/version.ts`                                                                |

## Linting

JavaScript and TypeScript are linted with
[Oxlint](https://oxc.rs/docs/guide/usage/linter/); Markdown is linted with
[markdownlint-cli2](https://github.com/DavidAnson/markdownlint-cli2).
`.oxlintrc.json` is deliberately strict:

- All **correctness**, **suspicious**, and **performance** rules are errors.
- TypeScript, React, JSX accessibility, import, promise, node, Vitest, unicorn,
  and Oxc plugins are enabled.
- React recommended rules are explicit (`react/rules-of-hooks`,
  `react/button-has-type`, `react/jsx-no-target-blank`,
  `react/jsx-no-useless-fragment`, `react/no-unknown-property`) alongside
  Oxlint's native React Compiler and hooks rules (`react/purity`,
  `react/immutability`, `react/set-state-in-*`, `react/exhaustive-deps`).
- Tailwind CSS v4 is wired through Oxlint's `jsPlugins` support using
  `eslint-plugin-tailwindcss` with `settings.tailwindcss.cssConfigPath` pointing
  at `web/src/styles.css`. It enforces canonical Tailwind spellings, flags
  unnecessary arbitrary values, unknown class names, and contradicting classes.
- Selected additional rules are errors: `eqeqeq`, `prefer-const`, `no-var`,
  `typescript/no-explicit-any`, `typescript/no-non-null-assertion`,
  `typescript/consistent-type-imports`, `import/no-cycle`,
  `import/no-duplicates`, `unicorn/prefer-node-protocol`,
  `react/self-closing-comp`, and more.
- **Type-aware linting** is enabled through `oxlint-tsgolint` (`--type-aware`).
  It catches unsafe type assertions, unnecessary conversions/assertions, unbound
  methods, and misused spreads in the server, tests, and `.tsx` components.
- `console` is banned in the web app; server/test logging is explicitly allowed.
- Test fixtures relax only `no-non-null-assertion`, `no-unsafe-type-assertion`,
  and `no-unnecessary-type-parameters` because they intentionally decode JSON
  fixtures.
- The noisy `pedantic` and `style` categories (`sort-keys`, `one-var`,
  `jsx-max-depth`, `no-magic-numbers`, etc.) stay off by design; high-signal
  rules from those categories are enabled individually.
- `--deny-warnings` and `--report-unused-disable-directives` mean a warning or a
  stale suppression fails CI.

Markdown is checked by `pnpm run lint:md` (markdownlint-cli2). The default rules
are on in `.markdownlint-cli2.jsonc` over every `**/*.md`; only `MD013` (line
length) is off: oxfmt formats Markdown blocks but never re-wraps prose, so
README's hand wrapping and AGENTS.md's one-rule-per-line entries stay as
written. `pnpm run lint:md:fix` applies the fixable rules.

Install the recommended **Oxc** (`oxc.oxc-vscode`) and **markdownlint**
(`DavidAnson.vscode-markdownlint`) VS Code extensions from the workspace
recommendations; `.vscode/settings.json` enables lint-on-type and applies safe
fixes on request, and the markdownlint extension reads
`.markdownlint-cli2.jsonc` with no extra settings. Changes are checked by
`.github/workflows/ci.yml`.

## Validation

The repository ships with:

- Oxlint with type-aware rules: **0 warnings, 0 errors** across 177 files and
  409 rules.
- Markdown: markdownlint-cli2 clean across the 5 docs (default rules, line
  length off).
- TypeScript: server, web, and test configs all clean.
- Rules tests: Fool's mate, castling, en passant, promotion, draws,
  resignation, illegal moves, PGN and ASCII output.
- Store tests: seat tokens, turn order, hotseat, events, lookup, deletion.
- Account tests: signup/duplicate-username/password rules, scrypt hashes in
  SQLite, sign-in and bad credentials, session persistence across restarts, one
  session across multiple games, profile ids in saved seats, profile-image
  round-trips (including rejecting non-image URLs and migrating an older
  `accounts` table), and refusing to occupy both sides with one account.
- Storage tests: per-platform save directories, SQLite save/reload round-trips
  (including seat tokens, draw offers, and finished games), review round-trips,
  corrupt-row tolerance, deletion.
- Review tests: UCI parsing, release selection, checksum/size rejection,
  win-probability bands, brilliant/great detection, mate scores, auto-start on
  game end, engine-unavailable failures, persistence and reuse; plus static
  exchange evaluation, the material-on-offer summary, and the ingenious label
  measured against the five reference games the most-Brilliant-move survey
  showcases.
- MCP tests: two in-process clients sign up/sign in, create/join/play,
  `wait_for_move` resolves on the opponent's move, sessions work across games,
  errors are `isError`, the server's `instructions` arrive on connect, and
  `list_active_games` drops a game once it is resigned while `list_games` keeps it.
- Stdio test: an `InMemoryTransport` client lists and calls the game tools, and
  the game it creates is visible in the same `GameStore` the web app serves.
- Browser test: Windows/macOS/Linux launcher commands, plus the detached
  launch call, without opening a window.
- API tests: real HTTP server + WebSocket broadcast + validation errors, account
  signup/signin/signout cookies, session-authenticated moves, engine and review
  routes when no engine is configured.
- Course tests: catalog build/round-trip, lesson (interactive, informational with
  citations and an optional anchor line, practice, and video with provider URL
  parsing), chapter, and quiz validation, store persistence/tokens,
  step/quiz/read grading, the shared unlock rules across chapters, lessons, and
  tests, progress persistence, REST attempts, reads, and quiz answers (including
  locked-material refusals) with live `course-progress` broadcasts, disjoint
  `tools/list` results for `/mcp` vs `/mcp/courses`, and a different `instructions`
  string on each endpoint.
- Puzzle tests: Lichess CSV parsing and setup-move normalization, wrong/correct/
  solved attempts, stratified zstd import into SQLite, the streaming installer
  with an injected fetch, service install/next/attempt, in-order step
  enforcement for accounts and anonymous clients (including the "skip to the
  last move" attack), ELO exchange and K-factor switching, once-per-puzzle
  ledger behaviour, verified progress persistence and cascade, unrated-first
  puzzle selection with its fallback, degraded/disabled rating paths, the
  ledger's `score` column backfill, and REST status/rating/next/attempt/install
  routes.
- **`pnpm test` runs the whole Vitest suite and passes.** Counts move with every
  test added, so the runner is the source of truth rather than a number here.

The server was also smoke-tested over the wire with the official MCP client
(`tools/list`, `create_game`, `join_game`, UCI moves, `get_game`) and the UI was
checked in a headless browser, including a live WebSocket move update.

## Security and limitations

- Binds to `127.0.0.1` only; do not expose it publicly without adding auth and
  TLS. There is no remote access mode.
- Seat tokens are high-entropy and only their SHA-256 hashes are stored (in
  memory and in the SQLite game snapshots); public game state never includes them.
- Account passwords are salted and hashed with scrypt; session tokens are stored
  only as SHA-256 hashes and delivered in an `HttpOnly`, `SameSite=Lax` cookie.
  The SQLite database in the local data directory is not encrypted.
- Game deletion is available to anyone on the local machine.
- Saved games, reviews, accounts, and progress live in the current user's data
  directory (see [Saved games](#saved-games)); the server does not encrypt them.
- The first run downloads the official Stockfish release (~80 MB) into the data
  directory, the runtime piece themes (a few MB) in parallel under
  `<data-dir>/themes/`, the opening dataset (~410 KB) under
  `<data-dir>/openings/`, and the Lichess puzzle export (~311 MB) under
  `<data-dir>/puzzles/` before importing a sample into SQLite. The engine URL,
  byte size, and SHA-256 digest are pinned in `src/engine/releases.ts`; each
  opening TSV is pinned the same way in `src/openings/release.ts`. The puzzle
  export is replaced upstream daily, so its first download records its byte size
  and SHA-256 in `install.json`, and later boots check the recorded byte size.
  Downloads are verified before use, and archive paths are checked for traversal.
  Use `--no-engine-download` to disable all four downloads, or `--engine <path>`
  to replace the engine download.
- Bot engines and networks are installed automatically on startup unless
  `--no-bot-download` (or `CHESS_MCP_NO_BOT_DOWNLOAD=1`) or
  `--no-engine-download` is set. Maia-3 is ~300 MB; Lc0 adds its full BT4
  network (~365 MB) plus the platform build (Windows CUDA ~555 MB, Windows CPU
  ~23 MB, macOS ~5 MB); 4ku and Koivisto are small; Reckless, PlentyChess,
  pawnocchio, and Integral are ~65 MB each for the one build the host needs.
  Each asset is pinned by byte size and SHA-256 before it is used.
- Stockfish runs as a local child process. Only the configured path is executed;
  no part of an HTTP/MCP request can choose the binary.
- Outbound traffic goes through one HTTP client (`src/shared/http.ts`) that
  retries transient failures and honours `http_proxy`, `https_proxy`, and
  `no_proxy`. `read_url` fetches the URL an agent asks for: it accepts only
  http(s), reads at most 5 MB per page, refuses non-page content types, and
  stores extracted Markdown for a day under `<data-dir>/web-cache/`. It does
  not restrict hosts, so an agent can have the server read any URL this machine
  can reach.
- The MCP server has no resources or prompts; all state is returned by tools.

## Publishing to the MCP Registry (github.com/mcp)

`https://github.com/mcp` is GitHub's **curated** registry, served by
`https://api.mcp.github.com/v0.1/servers`. Publishing to it is a two-part flow,
and the second part is manual:

1. publish the package to npm and the server metadata to the **official** open
   registry at `registry.modelcontextprotocol.io`;
2. ask GitHub to include it in `https://github.com/mcp` (email
   `partnerships@github.com` with the server name and repository, as described in
   GitHub's
   [registry walkthrough](https://github.blog/ai-and-ml/generative-ai/how-to-find-install-and-manage-mcp-servers-with-the-github-mcp-registry/)).

The open registry is the self-serve half. GitHub pulls from it, but its own
listing is curated, so a record in `registry.modelcontextprotocol.io` is
necessary, not sufficient, for an entry at `github.com/mcp`.

### What the repository already ships

| File                                     | Purpose                                                                                                                                |
| ---------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `server.json`                            | Registry metadata: name `io.github.T145/chess-mcp` plus two npm package entries — `stdio` (`--stdio`) and `streamable-http` (`--port`) |
| `package.json` → `mcpName`               | Ownership proof, must equal the `server.json` name exactly                                                                             |
| `package.json` → `repository`            | Ties the record to `https://github.com/T145/chess-mcp` for the GitHub card                                                             |
| `scripts/set-version.ts`                 | Keeps `package.json`, `server.json`, and `src/version.ts` on the release tag's version (`pnpm registry:version <semver>`)              |
| `.github/workflows/publish-mcp.yml`      | Tag-driven publish of the npm package and the registry record                                                                          |
| `.github/workflows/publish-registry.yml` | Metadata-only registry publish (`workflow_dispatch`), no npm release                                                                   |

Installed from a registry, the **stdio** entry is the zero-setup path: the host
runs `npx -y @t145/chess-mcp --stdio`, npm fetches the package, the web app and
the MCP tools start in one process, and the Games page opens in the default browser.
The only prerequisite is Node.js 22+ on the user's machine; the first launch also
downloads Stockfish (~80 MB), the piece themes, and the opening book into the
data directory unless `CHESS_MCP_NO_ENGINE_DOWNLOAD=1` is set. Headless hosts can
set `CHESS_MCP_OPEN=0` to keep the browser closed.

Two rules drive the naming:

- `server.json.name` must be `io.github.<github-login>/<server>`. The registry
  keeps the login's canonical casing (for example `io.github.ChromeDevTools/...`),
  here `io.github.T145/chess-mcp`.
- the npm package must be public and carry a matching `mcpName`. Unscoped
  `chess-mcp` is already taken on npm, so the package is scoped to `@t145`.
  If your npm account is not `t145`, change `name` in `package.json` **and**
  every `packages[].identifier` in `server.json` together; `mcpName` stays the
  registry name.

### Publish once by hand (bootstrap)

Trusted publishing is configured on a package that already exists, so the very
first version (1.0.0 here) is published from your machine; the first CI release
after that is a new version, for example 1.0.1:

> npm refuses to **create or publish** a package unless the account has
> two-factor authentication enabled, or the publish uses a granular access token
> with _bypass 2FA_ enabled. Enable 2FA once at npmjs.com → **Account** →
> **Two-factor authentication** (auth-and-writes), then `npm publish` prompts for
> the second factor. Without it the registry answers `403 … Two-factor
> authentication or granular access token with bypass 2fa enabled is required`,
> which npm's terser error output can show as a bare `404`.

```bash
# 1. Build and publish the package (prepublishOnly runs the build again)
pnpm run validate
npm login                     # web login; 2FA is required to publish
npm publish --access public   # prompts for the 6-digit OTP, or pass --otp=<code>

# 2. Publish the registry metadata
#    Windows: download the archive from
#    https://github.com/modelcontextprotocol/registry/releases (mcp-publisher_windows_amd64.tar.gz)
#    then: tar xzf mcp-publisher_windows_amd64.tar.gz
./mcp-publisher validate       # schema check against the registry
./mcp-publisher login github   # device-code OAuth
./mcp-publisher publish        # reads server.json in the current directory
```

Use `npm publish` for this first publish: `pnpm publish` can miss the OTP prompt
and surface the registry's 403 ("two-factor authentication … is required") or a
bare 404 instead. The non-interactive equivalent is
`npm publish --access public --otp=<current 6-digit code>`.

Verify the record:

```bash
curl "https://registry.modelcontextprotocol.io/v0.1/servers?search=io.github.T145/chess-mcp"
```

Once it is there, email `partnerships@github.com` to request the GitHub registry
listing, and include the npm package name and repository URL.

### Trusted publishing (no NPM_TOKEN)

npm recommends OIDC trusted publishing for CI releases: the workflow exchanges
GitHub's short-lived identity token for a registry token, so there is no
long-lived secret to leak or rotate. `pnpm` implements the same exchange, so
`pnpm publish` works unchanged.

1. Open npmjs.com → **Packages** → `@t145/chess-mcp` → **Settings** →
   **Trusted publishing** → **Add trusted publisher** → **GitHub Actions**.
2. Fill in:
   - **Organization or user**: `T145`
   - **Repository**: `chess-mcp`
   - **Workflow filename**: `publish-mcp.yml` (filename only, must match)
   - **Environment name**: leave empty unless you add the same `environment:` to
     the job in the workflow
   - **Allowed actions**: also allow **`npm publish`**. Configurations created
     after 3 Sep 2026 default to staged publishing only, and this project
     publishes directly.
3. Make the next CI publish happen **within 2 days**; an unvalidated
   configuration expires and must be recreated.
4. After the first successful OIDC release, harden the package under
   **Settings** → **Publishing access** → _Require two-factor authentication and
   disallow tokens_.

The workflow already has the two requirements: `permissions: id-token: write`,
and no `NODE_AUTH_TOKEN`. It sets no `registry-url` either: `actions/setup-node`
v7 no longer writes a dummy token into `.npmrc`, and trusted publishing
exchanges GitHub's OIDC token for a short-lived registry token instead. Keep
pnpm at **11.1.3+** (this repo pins 12.31.0 through `packageManager`), because
older versions sent the literal `${NODE_AUTH_TOKEN}` placeholder into that file.
On a public repository publishing a public package, provenance attestations are
attached automatically — no `--provenance` flag is needed.

### Publish on every release tag

The workflow does all of the above:

```bash
git tag v1.0.1
git push origin v1.0.1
```

It runs `pnpm run validate`, syncs the version in `package.json`, `server.json`,
and `src/version.ts` from the tag, publishes
with npm trusted publishing, verifies the pinned `mcp-publisher` release with
cosign, authenticates to the registry with GitHub OIDC, and publishes
`server.json`. A published version is immutable, so a corrected `server.json`
needs a new version.

The registry verifies ownership by fetching that exact version from npm, so a
fresh release can return "version was not found" for a moment; the workflow
retries that case five times. To re-publish metadata without cutting a package
release — for example after a transient failure — run the **Publish MCP Registry
metadata** workflow (`workflow_dispatch`). It performs the same cosign check and
OIDC login and skips npm entirely.

### Transport caveat

`chess-mcp` is natively a Streamable HTTP server, so the registry record carries
both shapes and lets the host choose:

- the **stdio** entry runs `npx -y @t145/chess-mcp --stdio`, which starts the web
  app and the MCP tools in one process. This is the form every host supports;
- the **streamable-http** entry describes the npm package with
  `transport.type: "streamable-http"` and the URL
  `http://127.0.0.1:{--port}/mcp` (the `{--port}` token resolves from the
  `--port` package argument). Only hosts that can launch a process _and then_
  connect to its URL use it; others try to speak stdio to a process that is
  waiting on HTTP.

For a host that does neither, start the server yourself
(`npx @t145/chess-mcp --port 6464`) and copy the URL configuration from
[MCP client configuration](#mcp-client-configuration). The course-authoring
server on `/mcp/courses` is not in `server.json`; add it by hand when an agent
needs it.

## License

Apache-2.0. See [LICENSE](./LICENSE).
