import { useEffect, useMemo, useState, type SubmitEvent } from 'react';

import {
  analysisFileName,
  analysisJson,
  analysisPgn,
  MAX_COLLECTION_NAME,
  UNCOLLECTED_FILTER,
  type AnalysisCollection,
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

function FilterButton({
  label,
  count,
  active,
  onSelect
}: Readonly<{
  label: string;
  count: number;
  active: boolean;
  onSelect: () => void;
}>) {
  return (
    <button
      type="button"
      aria-pressed={active}
      className={`rounded-lg border px-2 py-1 text-[10px] transition-colors ${
        active
          ? 'border-accent/70 bg-accent/10 text-ink'
          : 'border-line bg-panel-2 text-muted hover:text-ink'
      }`}
      onClick={onSelect}
    >
      {label} <span className="tabular-nums">{count}</span>
    </button>
  );
}

/**
 * Saved analysis lines grouped into collections: filter by collection, create
 * and manage collections, assign analyses, load a line, rename, export, delete.
 */
export function LibraryTab({ onLoad }: Readonly<LibraryTabProps>) {
  const [analyses, setAnalyses] = useState<readonly SavedAnalysis[] | null>(null);
  const [collections, setCollections] = useState<readonly AnalysisCollection[]>([]);
  const [error, setError] = useState<string | null>(null);
  // '' shows everything; UNCOLLECTED_FILTER shows unfiled analyses; else a collection id.
  const [selectedCollection, setSelectedCollection] = useState('');
  const [newCollectionName, setNewCollectionName] = useState('');
  const [renamingCollectionId, setRenamingCollectionId] = useState<string | null>(null);
  const [renameCollectionText, setRenameCollectionText] = useState('');
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameText, setRenameText] = useState('');

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const [analysisList, collectionList] = await Promise.all([
          api.listAnalyses(),
          api.listCollections()
        ]);
        if (active) {
          setAnalyses(analysisList.analyses);
          setCollections(collectionList.collections);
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

  const sortedCollections = useMemo(
    () =>
      [...collections].toSorted(
        (left, right) =>
          left.name.localeCompare(right.name, 'en', { sensitivity: 'base' }) ||
          left.id.localeCompare(right.id)
      ),
    [collections]
  );

  const list = analyses ?? [];
  const visible = list.filter((analysis) => {
    if (selectedCollection === '') return true;
    if (selectedCollection === UNCOLLECTED_FILTER) return analysis.collectionId === null;
    return analysis.collectionId === selectedCollection;
  });
  const selected = collections.find((collection) => collection.id === selectedCollection) ?? null;
  const countFor = (collectionId: string): number =>
    list.filter((analysis) => analysis.collectionId === collectionId).length;

  const setErrorFrom = (failure: unknown): void => {
    setError(errorMessage(failure));
  };

  const createCollection = async (event: SubmitEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    const name = newCollectionName.trim();
    if (name.length === 0) return;
    setError(null);
    try {
      const { collection } = await api.createCollection(name);
      setCollections((current) => [...current, collection]);
      setNewCollectionName('');
    } catch (failure) {
      setErrorFrom(failure);
    }
  };

  const renameCollection = async (
    event: SubmitEvent<HTMLFormElement>,
    id: string
  ): Promise<void> => {
    event.preventDefault();
    setError(null);
    try {
      const { collection } = await api.renameCollection(id, renameCollectionText.trim());
      setCollections((current) =>
        current.map((entry) => (entry.id === collection.id ? collection : entry))
      );
      setRenamingCollectionId(null);
    } catch (failure) {
      setErrorFrom(failure);
    }
  };

  const deleteCollection = async (id: string): Promise<void> => {
    setError(null);
    try {
      await api.deleteCollection(id);
      setCollections((current) => current.filter((entry) => entry.id !== id));
      setAnalyses((current) =>
        current === null
          ? current
          : current.map((entry) =>
              entry.collectionId === id ? { ...entry, collectionId: null } : entry
            )
      );
      setSelectedCollection('');
      setRenamingCollectionId(null);
    } catch (failure) {
      setErrorFrom(failure);
    }
  };

  const assignCollection = async (id: string, collectionId: string): Promise<void> => {
    setError(null);
    try {
      const { analysis } = await api.updateAnalysis(id, {
        collectionId: collectionId.length === 0 ? null : collectionId
      });
      setAnalyses((current) =>
        current === null
          ? current
          : current.map((entry) => (entry.id === analysis.id ? analysis : entry))
      );
    } catch (failure) {
      setErrorFrom(failure);
    }
  };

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
      setErrorFrom(failure);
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
      setErrorFrom(failure);
    }
  };

  return (
    <div className="scroll-thin min-h-0 flex-1 overflow-y-auto p-3">
      <h2 className="mb-2 text-[11px] font-bold uppercase tracking-wider text-muted">
        Saved analyses
      </h2>

      <form
        className="mb-2 flex gap-1"
        onSubmit={(event) => {
          void createCollection(event);
        }}
      >
        <input
          className="input min-w-0 flex-1 py-1 text-xs"
          aria-label="New collection name"
          placeholder="New collection"
          value={newCollectionName}
          maxLength={MAX_COLLECTION_NAME}
          onChange={(event) => {
            setNewCollectionName(event.target.value);
          }}
        />
        <button
          type="submit"
          className="btn btn-secondary px-2 py-1 text-[10px]"
          disabled={newCollectionName.trim().length === 0}
        >
          New collection
        </button>
      </form>

      <div className="mb-2 flex flex-wrap gap-1">
        <FilterButton
          label="All"
          count={list.length}
          active={selectedCollection === ''}
          onSelect={() => {
            setSelectedCollection('');
          }}
        />
        {sortedCollections.map((collection) => (
          <FilterButton
            key={collection.id}
            label={collection.name}
            count={countFor(collection.id)}
            active={selectedCollection === collection.id}
            onSelect={() => {
              setSelectedCollection(collection.id);
            }}
          />
        ))}
        <FilterButton
          label="Uncollected"
          count={list.filter((analysis) => analysis.collectionId === null).length}
          active={selectedCollection === UNCOLLECTED_FILTER}
          onSelect={() => {
            setSelectedCollection(UNCOLLECTED_FILTER);
          }}
        />
      </div>

      {selected !== null && (
        <div className="mb-2">
          {renamingCollectionId === selected.id ? (
            <form
              className="flex gap-1"
              onSubmit={(event) => {
                void renameCollection(event, selected.id);
              }}
            >
              <input
                className="input min-w-0 flex-1 py-1 text-xs"
                aria-label="Collection name"
                value={renameCollectionText}
                maxLength={MAX_COLLECTION_NAME}
                onChange={(event) => {
                  setRenameCollectionText(event.target.value);
                }}
              />
              <button type="submit" className="btn btn-primary px-2 py-1 text-[10px]">
                Save collection
              </button>
              <button
                type="button"
                className="btn btn-ghost px-2 py-1 text-[10px]"
                onClick={() => {
                  setRenamingCollectionId(null);
                }}
              >
                Cancel
              </button>
            </form>
          ) : (
            <div className="flex gap-1">
              <button
                type="button"
                className="btn btn-ghost px-2 py-1 text-[10px]"
                onClick={() => {
                  setRenamingCollectionId(selected.id);
                  setRenameCollectionText(selected.name);
                }}
              >
                Rename collection
              </button>
              <button
                type="button"
                className="btn btn-danger px-2 py-1 text-[10px]"
                onClick={() => {
                  void deleteCollection(selected.id);
                }}
              >
                Delete collection
              </button>
            </div>
          )}
        </div>
      )}

      {error !== null && <p className="mb-2 text-[11px] text-danger">{error}</p>}
      {analyses === null ? (
        error === null && <p className="text-xs text-muted">Loading saved analyses…</p>
      ) : visible.length === 0 ? (
        <p className="text-xs text-muted">
          {list.length === 0
            ? 'No saved analyses yet. Save a line from the Analysis tab and it will appear here.'
            : 'No analyses in this collection.'}
        </p>
      ) : (
        <ul className="space-y-1.5">
          {visible.map((analysis) => (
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
                <div className="mt-1.5 space-y-1">
                  <label className="flex items-center gap-1 text-[10px] text-muted">
                    Collection
                    <select
                      className="input min-w-0 flex-1 py-0.5 text-[10px]"
                      aria-label={`Collection for ${analysis.name}`}
                      value={analysis.collectionId ?? ''}
                      onChange={(event) => {
                        void assignCollection(analysis.id, event.target.value);
                      }}
                    >
                      <option value="">Uncollected</option>
                      {sortedCollections.map((collection) => (
                        <option key={collection.id} value={collection.id}>
                          {collection.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <div className="flex flex-wrap gap-1">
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
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
