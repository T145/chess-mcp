import { useEffect, useState, type SubmitEvent } from 'react';

import {
  analysisFileName,
  analysisJson,
  analysisPgn,
  type SavedAnalysis
} from '../../../../src/shared/analysisLibrary';
import { api } from '../../lib/api';
import { downloadText } from '../../lib/download';
import { errorMessage } from '../../lib/errors';

interface LibraryTabProps {
  readonly onLoad: (analysis: Readonly<SavedAnalysis>) => void;
}

function exportPgn(analysis: Readonly<SavedAnalysis>): void {
  downloadText(
    analysisFileName(analysis.name, 'pgn'),
    analysisPgn(analysis, new Date(analysis.updatedAt)),
    'application/x-chess-pgn'
  );
}

function exportJson(analysis: Readonly<SavedAnalysis>): void {
  downloadText(analysisFileName(analysis.name, 'json'), analysisJson(analysis), 'application/json');
}

/** Saved analysis lines: load, rename, export as PGN or JSON, or delete. */
export function LibraryTab({ onLoad }: Readonly<LibraryTabProps>) {
  const [analyses, setAnalyses] = useState<readonly SavedAnalysis[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameText, setRenameText] = useState('');

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const { analyses: list } = await api.listAnalyses();
        if (active) {
          setAnalyses(list);
          setError(null);
        }
      } catch (failure) {
        if (active) setError(errorMessage(failure));
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const rename = async (event: SubmitEvent<HTMLFormElement>, id: string): Promise<void> => {
    event.preventDefault();
    setError(null);
    try {
      const { analysis } = await api.updateAnalysis(id, { name: renameText.trim() });
      setAnalyses((current) =>
        current === null
          ? current
          : current.map((entry) => (entry.id === analysis.id ? analysis : entry))
      );
      setRenamingId(null);
    } catch (failure) {
      setError(errorMessage(failure));
    }
  };

  const remove = async (id: string): Promise<void> => {
    setError(null);
    try {
      await api.deleteAnalysis(id);
      setAnalyses((current) =>
        current === null ? current : current.filter((entry) => entry.id !== id)
      );
    } catch (failure) {
      setError(errorMessage(failure));
    }
  };

  return (
    <div className="scroll-thin min-h-0 flex-1 overflow-y-auto p-3">
      <h2 className="mb-2 text-[11px] font-bold uppercase tracking-wider text-muted">
        Saved analyses
      </h2>
      {error !== null && <p className="mb-2 text-[11px] text-danger">{error}</p>}
      {analyses === null ? (
        error === null && <p className="text-xs text-muted">Loading saved analyses…</p>
      ) : analyses.length === 0 ? (
        <p className="text-xs text-muted">
          No saved analyses yet. Save a line from the Analysis tab and it will appear here.
        </p>
      ) : (
        <ul className="space-y-1.5">
          {analyses.map((analysis) => (
            <li
              key={analysis.id}
              className="rounded-lg border border-line bg-panel-2 px-2.5 py-2 text-xs"
            >
              <div className="flex items-start gap-2">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold text-ink">{analysis.name}</p>
                  <p className="mt-0.5 text-[10px] text-muted">
                    {analysis.moves.length} {analysis.moves.length === 1 ? 'move' : 'moves'} ·{' '}
                    {new Date(analysis.updatedAt).toISOString().slice(0, 10)}
                  </p>
                </div>
                <button
                  type="button"
                  className="btn btn-secondary shrink-0 px-2 py-1 text-[10px]"
                  aria-label={`Load ${analysis.name}`}
                  onClick={() => {
                    onLoad(analysis);
                  }}
                >
                  Load
                </button>
              </div>

              {renamingId === analysis.id ? (
                <form
                  className="mt-1.5 flex gap-1"
                  onSubmit={(event) => {
                    void rename(event, analysis.id);
                  }}
                >
                  <input
                    className="input min-w-0 flex-1 py-1 text-xs"
                    aria-label="Analysis name"
                    value={renameText}
                    maxLength={80}
                    onChange={(event) => {
                      setRenameText(event.target.value);
                    }}
                  />
                  <button type="submit" className="btn btn-primary px-2 py-1 text-[10px]">
                    Save name
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost px-2 py-1 text-[10px]"
                    onClick={() => {
                      setRenamingId(null);
                    }}
                  >
                    Cancel
                  </button>
                </form>
              ) : (
                <div className="mt-1.5 flex flex-wrap gap-1">
                  <button
                    type="button"
                    className="btn btn-ghost px-2 py-1 text-[10px]"
                    aria-label={`Rename ${analysis.name}`}
                    onClick={() => {
                      setRenamingId(analysis.id);
                      setRenameText(analysis.name);
                    }}
                  >
                    Rename
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost px-2 py-1 text-[10px]"
                    aria-label={`Export ${analysis.name} as PGN`}
                    onClick={() => {
                      exportPgn(analysis);
                    }}
                  >
                    Export PGN
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost px-2 py-1 text-[10px]"
                    aria-label={`Export ${analysis.name} as JSON`}
                    onClick={() => {
                      exportJson(analysis);
                    }}
                  >
                    Export JSON
                  </button>
                  <button
                    type="button"
                    className="btn btn-danger px-2 py-1 text-[10px]"
                    aria-label={`Delete ${analysis.name}`}
                    onClick={() => {
                      void remove(analysis.id);
                    }}
                  >
                    Delete
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
