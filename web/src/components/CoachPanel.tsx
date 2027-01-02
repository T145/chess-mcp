import { useEffect, useState, type SubmitEvent } from 'react';

import {
  COACH_PERSONALITIES,
  DEFAULT_COACH_PERSONALITY,
  isCoachAvatarImage,
  type CoachMessage,
  type CoachState
} from '../../../src/shared/coach';
import type { PublicGame } from '../../../src/shared/protocol';
import { api } from '../lib/api';
import { errorMessage } from '../lib/errors';
import { mergeCoach, useLive } from '../lib/live';
import { useCopyToClipboard } from '../lib/useCopyToClipboard';
import { CopyButton } from './CopyButton';

interface CoachPanelProps {
  readonly game: PublicGame;
  /** Seat token of the player in this browser; empty/undefined signs in by cookie or hotseat. */
  readonly token?: string | undefined;
}

function CoachAvatar({ avatar, small = false }: Readonly<{ avatar: string; small?: boolean }>) {
  const size = small ? 'h-6 w-6 text-sm' : 'h-8 w-8 text-lg';
  if (isCoachAvatarImage(avatar)) {
    return (
      <img
        src={avatar}
        alt=""
        className={`${size} shrink-0 rounded-lg border border-line object-cover`}
      />
    );
  }
  return (
    <span
      className={`${size} flex shrink-0 items-center justify-center rounded-lg border border-line bg-panel-2`}
      aria-hidden
    >
      {avatar}
    </span>
  );
}

function agentPrompt(
  game: Readonly<PublicGame>,
  origin: string,
  token: string | undefined
): string {
  const auth = token ? ` seat_token="${token}"` : '';
  return [
    `Use the chess MCP server at ${origin}/mcp (Streamable HTTP).`,
    `Coach game ${game.id}: call coach_game(game_id="${game.id}"${auth}) to read your personality, the current board, and the chat.`,
    `Then loop: call wait_for_coach_event(game_id="${game.id}", since_ply=<last ply you saw>, since_message_id="<last message id>"${auth}),`,
    `and reply in the player's chat bar with coach_say(game_id="${game.id}", message="<short coaching reply>", ply=<ply you are commenting on>${auth}).`,
    `Comment on the player's moves, answer their questions, and keep each reply short.`,
    `Game link: ${origin}/game/${game.id}`
  ].join(' ');
}

function Transcript({
  messages,
  avatar
}: Readonly<{ messages: readonly CoachMessage[]; avatar: string }>) {
  if (messages.length === 0) {
    return (
      <p className="text-[11px] leading-4 text-muted">
        No messages yet. Ask a question below, or connect an LLM coach with the agent prompt.
      </p>
    );
  }
  return (
    <>
      {messages.map((message) =>
        message.role === 'coach' ? (
          <div key={message.id} className="flex items-start gap-2">
            <CoachAvatar avatar={avatar} small />
            <div className="min-w-0 rounded-lg border border-line bg-panel-2 px-2.5 py-1.5 text-xs leading-5">
              <p className="whitespace-pre-wrap">{message.text}</p>
              {message.ply !== null && (
                <span className="mt-0.5 block text-[10px] text-muted">after ply {message.ply}</span>
              )}
            </div>
          </div>
        ) : (
          <div
            key={message.id}
            className="ml-8 self-end rounded-lg border border-accent/40 bg-accent/10 px-2.5 py-1.5 text-xs leading-5"
          >
            <p className="whitespace-pre-wrap">{message.text}</p>
          </div>
        )
      )}
    </>
  );
}

/**
 * The player's side of a live-game coach: attach a personality, copy the
 * prompt that connects an LLM coach over MCP, and chat with it while the game
 * runs. Coach replies and player messages arrive over WebSocket.
 */
export function CoachPanel({ game, token }: Readonly<CoachPanelProps>) {
  const { coaches, connected } = useLive();
  const live = coaches[game.id];
  const [fetched, setFetched] = useState<CoachState | null | undefined>();
  const [selected, setSelected] = useState(DEFAULT_COACH_PERSONALITY.id);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { copiedKey, copy } = useCopyToClipboard();
  const origin = window.location.origin;

  const coach = live === undefined ? (fetched ?? null) : live;

  useEffect(() => {
    let active = true;
    void api
      .getCoach(game.id, token)
      .then(({ coach: current }) => {
        if (!active) return true;
        setFetched(current);
        // While connected, the fetched state is the authoritative snapshot, so
        // it replaces any cached transcript that a dropped socket may have missed.
        if (connected) mergeCoach(game.id, current);
        return true;
      })
      .catch(() => {
        if (active) setFetched((current) => current ?? null);
      });
    return () => {
      active = false;
    };
  }, [game.id, connected, token]);

  const apply = (next: CoachState | null): void => {
    setFetched(next);
    mergeCoach(game.id, next);
  };

  const attach = async (personalityId: string): Promise<void> => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const { coach: next } = await api.attachCoach(game.id, {
        personalityId,
        ...(token ? { token } : {})
      });
      apply(next);
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  };

  const remove = async (): Promise<void> => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await api.removeCoach(game.id, token);
      apply(null);
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  };

  const send = async (event: SubmitEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    const text = draft.trim();
    if (text.length === 0 || busy) return;
    setBusy(true);
    setError(null);
    try {
      const { coach: next } = await api.sendCoachMessage(game.id, {
        text,
        ...(token ? { token } : {})
      });
      setDraft('');
      apply(next);
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  };

  const prompt = agentPrompt(game, origin, token);
  const promptBlock = (
    <details className="shrink-0 border-t border-line px-3 py-1.5">
      <summary className="cursor-pointer select-none text-[11px] font-semibold text-muted">
        Coach agent prompt
      </summary>
      <p className="mt-1 text-[11px] leading-4 text-muted">{prompt}</p>
      <CopyButton
        copied={copiedKey === 'coach-prompt'}
        onClick={() => void copy(prompt, 'coach-prompt')}
        className="btn btn-ghost mt-1.5 px-2 py-1 text-[11px]"
        iconClassName="h-3 w-3"
      >
        Copy prompt
      </CopyButton>
    </details>
  );

  if (coach === null) {
    return (
      <section className="panel flex min-h-0 flex-col overflow-hidden" aria-label="Coach">
        <div className="space-y-2.5 p-3">
          <div>
            <h2 className="text-[13px] font-semibold">Play coach</h2>
            <p className="mt-0.5 text-[11px] leading-4 text-muted">
              Attach an LLM coach to comment on your moves and answer questions in chat.
            </p>
          </div>
          <div className="grid gap-1.5 sm:grid-cols-2">
            {COACH_PERSONALITIES.map((personality) => (
              <button
                key={personality.id}
                type="button"
                aria-pressed={selected === personality.id}
                onClick={() => {
                  setSelected(personality.id);
                }}
                className={`flex items-center gap-2 rounded-lg border px-2 py-1.5 text-left transition-colors ${
                  selected === personality.id
                    ? 'border-accent/70 bg-accent/10'
                    : 'border-line bg-panel-2 hover:border-slate-500/60'
                }`}
              >
                <CoachAvatar avatar={personality.avatar} small />
                <span className="min-w-0">
                  <span className="block truncate text-xs font-semibold">{personality.name}</span>
                  <span className="block truncate text-[10px] text-muted">
                    {personality.tagline}
                  </span>
                </span>
              </button>
            ))}
          </div>
          <button
            type="button"
            className="btn btn-primary w-full py-1.5 text-xs"
            disabled={busy}
            onClick={() => {
              void attach(selected);
            }}
          >
            {busy ? 'Attaching…' : 'Attach coach'}
          </button>
          {error && <p className="text-[11px] text-danger">{error}</p>}
        </div>
        {promptBlock}
      </section>
    );
  }

  return (
    <section className="panel flex min-h-0 flex-col overflow-hidden" aria-label="Coach">
      <header className="flex shrink-0 items-center gap-2 border-b border-line px-3 py-2">
        <CoachAvatar avatar={coach.config.avatar} />
        <div className="min-w-0">
          <p className="truncate text-[13px] font-semibold">{coach.config.name}</p>
          <p className="truncate text-[11px] text-muted">{coach.config.tagline}</p>
        </div>
        <button
          type="button"
          className="btn btn-ghost ml-auto shrink-0 px-2 py-1 text-[11px]"
          disabled={busy}
          onClick={() => {
            void remove();
          }}
        >
          Remove
        </button>
      </header>
      <div
        className="scroll-thin flex max-h-56 min-h-16 flex-col gap-2 overflow-y-auto px-3 py-2"
        aria-live="polite"
      >
        <Transcript messages={coach.messages} avatar={coach.config.avatar} />
      </div>
      <form
        className="flex shrink-0 items-end gap-2 border-t border-line px-3 py-2"
        onSubmit={(event) => {
          void send(event);
        }}
      >
        <input
          className="input text-xs"
          value={draft}
          onChange={(event) => {
            setDraft(event.target.value);
          }}
          maxLength={2_000}
          placeholder="Ask your coach…"
          aria-label="Message the coach"
        />
        <button
          type="submit"
          className="btn btn-primary shrink-0 px-3 py-1.5 text-xs"
          disabled={busy || draft.trim().length === 0}
        >
          Send
        </button>
      </form>
      {error && <p className="px-3 pb-2 text-[11px] text-danger">{error}</p>}
      {promptBlock}
    </section>
  );
}
