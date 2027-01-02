import { useState, type SubmitEvent } from 'react';

import {
  BOT_PRESETS,
  DEFAULT_BOT_PRESET,
  findBotPreset,
  isPresetSupported,
  type BotPlatform
} from '../../../src/shared/bots';
import { COACH_PERSONALITIES, DEFAULT_COACH_PERSONALITY } from '../../../src/shared/coach';
import type { Color, CreateGameColor, TimeControlCategory } from '../../../src/shared/protocol';
import { TIME_CONTROL_CATEGORIES, TIME_CONTROL_PRESETS } from '../../../src/shared/timeControl';
import { api } from '../lib/api';
import { errorMessage } from '../lib/errors';
import { mergeGame } from '../lib/live';
import { getPlayerName, saveIdentity, setPlayerName } from '../lib/player';
import { checkGameStartFen } from '../lib/startPosition';
import type { StoredAccount } from '../lib/account';
import { navigate } from '../lib/router';
import { Dialog } from './Dialog';

const COLORS: Array<{ value: CreateGameColor; label: string; hint: string }> = [
  { value: 'white', label: 'White', hint: 'You move first' },
  { value: 'black', label: 'Black', hint: 'Opponent moves first' },
  { value: 'random', label: 'Random', hint: 'Let the server decide' },
  { value: 'none', label: 'Open board', hint: 'No seat yet — invite two players' }
];

const CATEGORY_ICONS: Record<TimeControlCategory, string> = {
  bullet: '⚡',
  blitz: '🔥',
  rapid: '⏱',
  daily: '📅'
};

const DEFAULT_TIME_CONTROL = '10+0';

/** The platform whose builds this browser should offer. */
function browserBotPlatform(): BotPlatform {
  const userAgent = navigator.userAgent;
  if (/Macintosh|Mac OS|iPhone|iPad/iu.test(userAgent)) return 'darwin';
  if (/Linux|Android/iu.test(userAgent)) return 'linux';
  return 'win32';
}

/** Hide presets whose upstream project has no build for this platform. */
const AVAILABLE_BOTS = BOT_PRESETS.filter((preset) =>
  isPresetSupported(preset, browserBotPlatform())
);

/** Who fills the game: no bot, one bot, a bot with a coach, an agent against a bot, or two bots. */
type OpponentMode = 'human' | 'bot' | 'coach' | 'agent' | 'spectate';

const OPPONENTS: ReadonlyArray<{ value: OpponentMode; label: string; hint: string }> = [
  { value: 'human', label: 'Human', hint: 'Invite a person or an MCP agent' },
  { value: 'bot', label: 'Bot', hint: 'Plays on this machine' },
  { value: 'coach', label: 'Coach', hint: 'Play a bot with an LLM coach in chat' },
  { value: 'agent', label: 'LLM vs bot', hint: 'An MCP agent plays an engine — you watch' },
  { value: 'spectate', label: 'Bot vs bot', hint: 'Two engines — sit back and watch' }
];

function presetClass(active: boolean): string {
  return `rounded-lg border px-2 py-2 text-xs font-semibold transition-colors ${
    active
      ? 'border-accent/70 bg-accent/10 text-ink'
      : 'border-line bg-panel-2 text-muted hover:border-slate-500/60 hover:text-ink'
  }`;
}

/** Engine and rating picker for one bot seat, shared by the spectate dialog. */
function BotPicker({
  label,
  botId,
  rating,
  onPreset,
  onRating
}: Readonly<{
  label: string;
  botId: string;
  rating: number;
  onPreset: (id: string) => void;
  onRating: (rating: number) => void;
}>) {
  const preset = findBotPreset(botId) ?? DEFAULT_BOT_PRESET;
  return (
    <div className="space-y-2 rounded-xl border border-line bg-panel-2 p-2.5">
      <span className="block text-xs font-semibold uppercase tracking-wider text-muted">
        {label}
      </span>
      <select
        className="input"
        value={preset.id}
        aria-label={`${label} engine`}
        onChange={(event) => {
          onPreset(event.target.value);
        }}
      >
        {AVAILABLE_BOTS.map((entry) => (
          <option key={entry.id} value={entry.id}>
            {entry.name}
          </option>
        ))}
      </select>
      {preset.ratings.length > 0 && (
        <select
          className="input"
          value={rating}
          aria-label={`${label} rating`}
          onChange={(event) => {
            onRating(Number(event.target.value));
          }}
        >
          {preset.ratings.map((level) => (
            <option key={level} value={level}>
              {preset.name} {level}
            </option>
          ))}
        </select>
      )}
      <p className="text-[11px] leading-5 text-muted">{preset.ratingNote}</p>
    </div>
  );
}

export function NewGameDialog({
  open,
  account,
  onClose
}: Readonly<{ open: boolean; account: StoredAccount | null; onClose: () => void }>) {
  const [name, setName] = useState(() => account?.name ?? getPlayerName());
  const [color, setColor] = useState<CreateGameColor>('white');
  const [timeControl, setTimeControl] = useState<string | null>(DEFAULT_TIME_CONTROL);
  const [fenInput, setFenInput] = useState('');
  const [opponent, setOpponent] = useState<OpponentMode>('human');
  const [botId, setBotId] = useState(DEFAULT_BOT_PRESET.id);
  const [rating, setRating] = useState(DEFAULT_BOT_PRESET.defaultRating);
  const [coachId, setCoachId] = useState(DEFAULT_COACH_PERSONALITY.id);
  // Side the bot takes in LLM vs bot; the other seat stays open for the agent.
  const [botSeat, setBotSeat] = useState<Color>('black');
  // Two seats for the spectate mode: no human colour is claimed.
  const [whiteBotId, setWhiteBotId] = useState(DEFAULT_BOT_PRESET.id);
  const [whiteRating, setWhiteRating] = useState(DEFAULT_BOT_PRESET.defaultRating);
  const [blackBotId, setBlackBotId] = useState(DEFAULT_BOT_PRESET.id);
  const [blackRating, setBlackRating] = useState(DEFAULT_BOT_PRESET.defaultRating);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fenCheck = checkGameStartFen(fenInput);
  const botPreset = findBotPreset(botId) ?? DEFAULT_BOT_PRESET;
  const whiteBot = findBotPreset(whiteBotId) ?? DEFAULT_BOT_PRESET;
  const blackBot = findBotPreset(blackBotId) ?? DEFAULT_BOT_PRESET;
  // The creator holds a seat only when playing a person or a bot themselves.
  const seated = opponent === 'human' || opponent === 'bot' || opponent === 'coach';
  const playableColors =
    opponent === 'bot' || opponent === 'coach'
      ? COLORS.filter((option) => option.value !== 'none')
      : COLORS;

  const chooseOpponent = (next: OpponentMode): void => {
    setOpponent(next);
    // A bot needs an opposing seat, so an open board has to become a real side.
    if ((next === 'bot' || next === 'coach') && color === 'none') setColor('white');
  };

  const chooseBot = (id: string): void => {
    setBotId(id);
    setRating((findBotPreset(id) ?? DEFAULT_BOT_PRESET).defaultRating);
  };

  const chooseWhiteBot = (id: string): void => {
    setWhiteBotId(id);
    setWhiteRating((findBotPreset(id) ?? DEFAULT_BOT_PRESET).defaultRating);
  };

  const chooseBlackBot = (id: string): void => {
    setBlackBotId(id);
    setBlackRating((findBotPreset(id) ?? DEFAULT_BOT_PRESET).defaultRating);
  };

  const submit = async (event: SubmitEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const trimmed = name.trim() || 'Player';
      if (seated) setPlayerName(trimmed);

      const created = await api.createGame({
        name: account?.name ?? trimmed,
        color: seated ? color : 'none',
        // Coach sessions are untimed, whatever time control was picked before.
        timeControl: opponent === 'coach' ? null : timeControl,
        ...(fenCheck.fen === null ? {} : { fen: fenCheck.fen }),
        bot:
          opponent === 'bot' || opponent === 'coach'
            ? {
                presetId: botPreset.id,
                rating: botPreset.ratings.length > 0 ? rating : undefined
              }
            : null,
        bots:
          opponent === 'spectate'
            ? [
                {
                  presetId: whiteBot.id,
                  rating: whiteBot.ratings.length > 0 ? whiteRating : undefined,
                  seat: 'white'
                },
                {
                  presetId: blackBot.id,
                  rating: blackBot.ratings.length > 0 ? blackRating : undefined,
                  seat: 'black'
                }
              ]
            : opponent === 'agent'
              ? [
                  {
                    presetId: botPreset.id,
                    rating: botPreset.ratings.length > 0 ? rating : undefined,
                    seat: botSeat
                  }
                ]
              : null
      });
      if (created.seat && created.token) {
        saveIdentity(created.game.id, { seat: created.seat, token: created.token });
      }
      if (opponent === 'coach') {
        await api.attachCoach(created.game.id, {
          personalityId: coachId,
          ...(created.token ? { token: created.token } : {})
        });
      }
      mergeGame(created.game);
      onClose();
      navigate(`/game/${created.game.id}`);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onClose={onClose} title="New game">
      <form onSubmit={(event) => void submit(event)} className="space-y-4">
        {seated &&
          (account ? (
            <div className="rounded-xl border border-accent/40 bg-accent/10 px-3 py-2.5">
              <p className="text-sm font-semibold">
                Playing as {account.name}
                {account.username && (
                  <span className="ml-1 font-normal text-muted">@{account.username}</span>
                )}
              </p>
              <p className="mt-1 text-[11px] leading-4 text-muted">
                This game is linked to your account, so your seat identity is recognized in every
                future game.
              </p>
            </div>
          ) : (
            <>
              <label className="block">
                <span className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-muted">
                  Your name
                </span>
                <input
                  className="input"
                  value={name}
                  onChange={(event) => {
                    setName(event.target.value);
                  }}
                  maxLength={40}
                  placeholder="Player"
                />
              </label>
              <p className="rounded-lg border border-line bg-panel-2 px-3 py-2 text-[11px] leading-4 text-muted">
                Playing as a guest. Sign in from the sidebar to keep this identity across games and
                browser restarts.
              </p>
            </>
          ))}

        <fieldset>
          <legend className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-muted">
            Opponent
          </legend>
          <div className="grid gap-2 sm:grid-cols-2">
            {OPPONENTS.map((option) => (
              <button
                key={option.value}
                type="button"
                onClick={() => {
                  chooseOpponent(option.value);
                }}
                className={`rounded-xl border px-3 py-2.5 text-left transition-colors ${
                  opponent === option.value
                    ? 'border-accent/70 bg-accent/10'
                    : 'border-line bg-panel-2 hover:border-slate-500/60'
                }`}
              >
                <span className="block text-sm font-semibold">{option.label}</span>
                <span className="mt-0.5 block text-[11px] text-muted">{option.hint}</span>
              </button>
            ))}
          </div>
        </fieldset>

        {(opponent === 'bot' || opponent === 'coach' || opponent === 'agent') && (
          <div className="space-y-2">
            <label className="block">
              <span className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-muted">
                Bot
              </span>
              <select
                className="input"
                value={botPreset.id}
                onChange={(event) => {
                  chooseBot(event.target.value);
                }}
              >
                {AVAILABLE_BOTS.map((entry) => (
                  <option key={entry.id} value={entry.id}>
                    {entry.name}
                  </option>
                ))}
              </select>
            </label>

            {botPreset.ratings.length > 0 && (
              <label className="block">
                <span className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-muted">
                  Relative rating
                </span>
                <select
                  className="input"
                  value={rating}
                  onChange={(event) => {
                    setRating(Number(event.target.value));
                  }}
                >
                  {botPreset.ratings.map((level) => (
                    <option key={level} value={level}>
                      {botPreset.name} {level}
                    </option>
                  ))}
                </select>
              </label>
            )}

            <p className="rounded-lg border border-line bg-panel-2 px-3 py-2 text-[11px] leading-4 text-muted">
              {botPreset.ratingNote} {botPreset.style}.
            </p>

            {opponent === 'coach' && (
              <fieldset>
                <legend className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-muted">
                  Coach personality
                </legend>
                <div className="grid gap-1.5 sm:grid-cols-2">
                  {COACH_PERSONALITIES.map((personality) => (
                    <button
                      key={personality.id}
                      type="button"
                      aria-pressed={coachId === personality.id}
                      onClick={() => {
                        setCoachId(personality.id);
                      }}
                      className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-left transition-colors ${
                        coachId === personality.id
                          ? 'border-accent/70 bg-accent/10'
                          : 'border-line bg-panel-2 hover:border-slate-500/60'
                      }`}
                    >
                      <span aria-hidden>{personality.avatar}</span>
                      <span className="min-w-0">
                        <span className="block truncate text-xs font-semibold">
                          {personality.name}
                        </span>
                        <span className="block truncate text-[10px] text-muted">
                          {personality.tagline}
                        </span>
                      </span>
                    </button>
                  ))}
                </div>
                <p className="mt-2 rounded-lg border border-line bg-panel-2 px-3 py-2 text-[11px] leading-4 text-muted">
                  An LLM coach joins over MCP to comment on your moves and answer questions in the
                  game’s chat bar.
                </p>
              </fieldset>
            )}

            {opponent === 'agent' && (
              <fieldset>
                <legend className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-muted">
                  Bot plays
                </legend>
                <div className="grid grid-cols-2 gap-2">
                  {(['white', 'black'] as const).map((side) => (
                    <button
                      key={side}
                      type="button"
                      onClick={() => {
                        setBotSeat(side);
                      }}
                      aria-pressed={botSeat === side}
                      className={`rounded-xl border px-3 py-2.5 text-left transition-colors ${
                        botSeat === side
                          ? 'border-accent/70 bg-accent/10'
                          : 'border-line bg-panel-2 hover:border-slate-500/60'
                      }`}
                    >
                      <span className="block text-sm font-semibold">
                        {side === 'white' ? 'White' : 'Black'}
                      </span>
                      <span className="mt-0.5 block text-[11px] text-muted">
                        {side === 'white' ? 'Agent takes Black' : 'Agent takes White'}
                      </span>
                    </button>
                  ))}
                </div>
              </fieldset>
            )}
          </div>
        )}

        {opponent === 'spectate' && (
          <div className="space-y-2">
            <BotPicker
              label="White bot"
              botId={whiteBot.id}
              rating={whiteRating}
              onPreset={chooseWhiteBot}
              onRating={setWhiteRating}
            />
            <BotPicker
              label="Black bot"
              botId={blackBot.id}
              rating={blackRating}
              onPreset={chooseBlackBot}
              onRating={setBlackRating}
            />
            <p className="rounded-lg border border-line bg-panel-2 px-3 py-2 text-[11px] leading-4 text-muted">
              Both seats are engines. The server plays the whole game on this machine and you watch
              live; no seat token is issued, so nobody can move for either side.
            </p>
          </div>
        )}

        {seated && (
          <fieldset>
            <legend className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-muted">
              Play as
            </legend>
            <div className="grid gap-2 sm:grid-cols-2">
              {playableColors.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  onClick={() => {
                    setColor(option.value);
                  }}
                  className={`rounded-xl border px-3 py-2.5 text-left transition-colors ${
                    color === option.value
                      ? 'border-accent/70 bg-accent/10'
                      : 'border-line bg-panel-2 hover:border-slate-500/60'
                  }`}
                >
                  <span className="block text-sm font-semibold">{option.label}</span>
                  <span className="mt-0.5 block text-[11px] text-muted">{option.hint}</span>
                </button>
              ))}
            </div>
          </fieldset>
        )}

        <fieldset>
          <legend className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-muted">
            Starting position
          </legend>
          <div className="flex items-start gap-2">
            <input
              className="input font-mono text-[11px]"
              value={fenInput}
              onChange={(event) => {
                setFenInput(event.target.value);
              }}
              maxLength={200}
              placeholder="Standard start — or paste a FEN"
              aria-label="Starting FEN"
              aria-invalid={fenCheck.error !== null}
            />
            {fenInput.trim().length > 0 && (
              <button
                type="button"
                className="btn btn-ghost shrink-0 px-2.5 py-2 text-xs"
                onClick={() => {
                  setFenInput('');
                }}
              >
                Standard
              </button>
            )}
          </div>
          {fenCheck.error ? (
            <p className="mt-1.5 text-[11px] leading-4 text-danger">{fenCheck.error}</p>
          ) : (
            <p className="mt-1.5 text-[11px] leading-4 text-muted">
              Leave blank for the normal starting board, or enter a FEN to play from a custom
              position.
            </p>
          )}
        </fieldset>

        {opponent === 'coach' ? (
          <p className="rounded-lg border border-line bg-panel-2 px-3 py-2 text-xs leading-5 text-muted">
            Coach sessions are untimed — take as long as you like on each move.
          </p>
        ) : (
          <fieldset>
            <legend className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-muted">
              Time control
            </legend>
            <div className="space-y-2.5">
              {TIME_CONTROL_CATEGORIES.map((category) => (
                <div key={category.id}>
                  <div className="mb-1 flex items-center gap-1.5 text-[11px] font-semibold text-muted">
                    <span aria-hidden>{CATEGORY_ICONS[category.id]}</span>
                    {category.label}
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    {TIME_CONTROL_PRESETS.filter((preset) => preset.category === category.id).map(
                      (preset) => (
                        <button
                          key={preset.id}
                          type="button"
                          className={presetClass(timeControl === preset.id)}
                          onClick={() => {
                            setTimeControl(preset.id);
                          }}
                          aria-pressed={timeControl === preset.id}
                        >
                          {preset.label}
                        </button>
                      )
                    )}
                  </div>
                </div>
              ))}
              <button
                type="button"
                className={`w-full ${presetClass(timeControl === null)}`}
                onClick={() => {
                  setTimeControl(null);
                }}
                aria-pressed={timeControl === null}
              >
                No clock
              </button>
            </div>
            <p className="mt-2 text-[11px] leading-4 text-muted">
              {timeControl === null
                ? 'Untimed game — nobody is flagged.'
                : 'The side to move is flagged when the clock reaches zero.'}
            </p>
          </fieldset>
        )}

        <p className="rounded-lg border border-line bg-panel-2 px-3 py-2 text-xs leading-5 text-muted">
          {opponent === 'spectate'
            ? 'Both engines run on the server, so the game keeps moving even if you close the tab. When it ends it can be reviewed like any other game.'
            : opponent === 'agent'
              ? 'One seat is an engine; the other stays open for an MCP agent. Copy the agent prompt from the game page and the game starts when it joins.'
              : opponent === 'coach'
                ? 'You play the bot; an LLM coach watches the game and talks to you in the chat bar on the game page.'
                : 'After creating, you can copy an agent prompt (MCP over Streamable HTTP) or share the game link with another human. Everything stays on this machine.'}
        </p>

        {error && (
          <p className="rounded-lg border border-danger/40 bg-danger/10 px-3 py-2 text-xs text-red-200">
            {error}
          </p>
        )}

        <div className="flex justify-end gap-2 pt-1">
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button
            type="submit"
            className="btn btn-primary"
            disabled={busy || fenCheck.error !== null}
          >
            {busy ? 'Creating…' : opponent === 'spectate' ? 'Start watching' : 'Create game'}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
