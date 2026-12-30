# Workspace rules

- Use non-interactive Git commands.
- On Windows, use the winget package manager.
- Avoid meta-narrative prose in documentation.
- Never shy away from long horizon workloads.

<!-- markdownlint-disable MD025 -->

# Desloppify

<!-- markdownlint-enable MD025 -->

## Definition

**desloppify** _(verb, informal, software)_ `/diːˈslɒpɪfaɪ/` — from _de-_ ("remove") + _slop_ (AI-generated filler code/content) + _-ify_ ("make").

To reduce a codebase to the minimum correct, idiomatic, human-verifiable form: delete redundant, dead, and speculative code; split monolithic files into concept-named modules; merge duplicates; rename to match the concept; reformat with the canonical formatter. Behavior is preserved, and the preservation is proven by a named test.

The term is not standard English and is defined only here. Its purpose is stated by the maintainers of the reference projects:

> "You may use AI to contribute, but it must never waste a maintainer's time or make their work unpleasant."
> — hono, `docs/CONTRIBUTING.md`
>
> "A high bar is held for all contributions to this project. … This project requires a human in the loop who understands the work produced by AI."
> — ripgrep, `AI_POLICY.md`

Derived forms: _desloppification_ (n.), _desloppified_ (adj.), _desloppifier_ (n.).

## The one goal

**Minimize the total comprehension cost of the codebase.** Every rule below is downstream of this. A change is desloppification if and only if it lowers total comprehension cost while preserving named behavior.

## Scope

Everything that lowers comprehension cost is in scope: deleting, merging duplicates, renaming to match the concept, splitting monolithic files into concept-named modules, and reformatting via the canonical formatter.

Adding code is allowed when it pays for itself:

- A new named module that retires 200 interleaved lines spread over three concerns — **in scope**.
- A shared result/error type that retires 40 ad-hoc `try`/`catch` blocks — **in scope**.
- An interface with one implementation and one caller — **out**: adds a name, removes nothing.
- A factory, options bag, base class, or event bus introduced "for future flexibility" — **out**: speculative.
- Renaming for personal taste — **out**: no cost reduction, churns `git blame`.

Rule of thumb: **a name that replaces many call sites is a win; a name that wraps one call site is a loss.**

Reformatting is in scope but only via the canonical formatter, never by hand. Hand-wrapping produces diffs nobody can review and re-litigates style on every commit.

Out of scope: behavior changes wearing a cleanup label. If behavior changes, it is a feature or a fix, and it needs its own justification and its own tests.

## Three discriminating tests

A change counts as desloppification only if it passes all three.

1. **Comprehension-cost test.** Does the total cost to understand the affected code go down, counting every new concept as a cost? Formatting: yes, syntax noise is removed. Splitting one file into six named modules: yes, each unit is readable alone. Wrapping one call site in an interface: no.
2. **Diff-shape test.** Is the change mostly deletions, renames/moves, and mechanical whitespace? Slop grows diffs; desloppification shrinks or reshuffles them. `git diff --stat` should not be dominated by added lines.
3. **Single-behavior test.** Can you name the one behavior that must stay identical, and point at the test that proves it? If you cannot name it, the change is a rewrite, not a cleanup.

## Symptoms: the target list

- **Redundancy** — three helpers doing the same normalization; duplicated validation.
- **Speculative abstraction** — interfaces, factories, and options bags with one implementation and one caller.
- **Dead weight** — unused exports, unreachable branches, commented-out code, stale TODOs.
- **Narration comments** — `// increment i` above `i++`; comments restating the signature.
- **Over-defensive code** — `try`/`catch` that swallows; null checks for values the types forbid.
- **Placeholder logic** — stub branches, `any` casts that silence the compiler, `TODO: implement`.
- **Test theater** — tests asserting the mock, snapshotting trivia, tautologies.
- **Doc bloat** — prose restating the code, hedging filler, redundant examples.
- **Monoliths** — large files that can carry several unrelated concerns at once.

## Organizing rules

Drawn from four professionally maintained projects — hono, Vite, Zod, and ripgrep — which independently converge on the following.

1. **One concept per file**, named for the concept. No `utils.ts` catch-alls. (hono: `compose.ts`, `context.ts`, `router.ts`, `types.ts`; Vite: `logger.ts`, `watch.ts`, `preview.ts`, `publicDir.ts`, `deprecations.ts`.)
2. **Domain folders, shallow depth** — one or two levels, not five.
3. **Few, explicit entry points.** A ~30-line facade that re-exports is structure, not slop. (Vite: `index.ts` plus `internalIndex.ts`.)
4. **Parallel variants get sibling directories**, never runtime `if (version === …)` branches inside shared files. (Zod: `v3/`, `v4/`, `mini/`, `v4-mini/`.)
5. **Tests are colocated (`*.test.ts`, `__tests__/`) or in a mirrored tree.** Both are legitimate; hono and Vite colocate, ripgrep separates. Pick one per package and stay consistent. Converting between the two is taste, not desloppification.
6. **Formatting is enforced by tooling**, so it never appears as a manual decision in review. (ripgrep pins `rustfmt.toml`.)

## Established conventions: keep the shape, keep the tests in sync

- `test/` and `web/test/` **mirror** `src/` and `web/src/` by module name (`test/boards.test.ts` ↔ `src/boards/service.ts`). This is rule 5's mirrored-tree option: keep the layout, do not convert it to colocated tests. The mirror is a naming convention, not a freeze. When a module is split, renamed, or moved, **update its test in the same commit** — retarget the imports, move the cases to the test file that mirrors the new module, and keep every assertion. A test still importing a module that no longer exists is a broken gate, not a preserved convention.
- `src/mcp.ts` and `src/courseMcp.ts` are thin entry-point facades. This is rule 3: they re-export rather than reimplement. Leave the seam in place.
- `src/mcp/`, `src/courses/mcp/`, and `src/server/` are separate domains that each own a `schemas.ts`. Identically named files in different domains are not duplication.
- **Mechanical guardrails already in `.oxlintrc.json`:** `eslint/max-lines` 1100, `eslint/max-lines-per-function` 700 (blank and comment lines skipped), `typescript/no-explicit-any`, `typescript/no-non-null-assertion`, `import/no-cycle`, `typescript/strict-boolean-expressions`. Tightening a threshold that currently accommodates a known monolith is itself a legitimate desloppify action.
- **The gate is `oxlint` via `pnpm run lint`** (`--type-aware --deny-warnings --report-unused-disable-directives`). Oxlint is a **linter, not a formatter**. `categories.style` is `"off"` here, so `oxlint --fix` applies only correctness, suspicious, perf, and pedantic fixes — it will never re-wrap lines, normalize quotes, or reorder imports.
- **Markdown is linted by `markdownlint-cli2`** via `pnpm run lint:md`, configured in `.markdownlint-cli2.jsonc`: the default rules are on, except `MD013` (line length), which is off because `oxfmt` formats Markdown blocks but never re-wraps prose, and this file keeps each rule on one line. `pnpm run lint:md:fix` applies the fixable rules.
- **The canonical formatter is `oxfmt`** — `pnpm run fmt` writes, `pnpm run fmt:check` verifies. `.oxfmtrc.json` is tuned to the style the codebase already uses rather than inventing a new one: `singleQuote`, `printWidth` 100, `trailingComma: "none"`, `sortPackageJson: false`. Keep `sortImports` and `sortTailwindcss` disabled (both are off by default): import order here is deliberate, and `tailwindcss/enforce-canonical` already owns class ordering, so enabling oxfmt's sorter would create two competing orders and endless churn.
- **`pnpm run desloppify`** runs `lint:fix` → `lint:md:fix` → `fmt` → `validate`. Formatting lands first so the lint and test diffs stay readable.
- **Mutation testing is `stryker`** — `pnpm run mutate`, report at `reports/mutation/index.html`. It answers what a coverage number cannot: _would a test fail if this line were wrong?_ `stryker.config.json` mutates a curated set of pure modules — widen `mutate` deliberately, one module per change, and read survivors as claims about the tests, not the code. Two constraints: `typescript@7` no longer exposes `ts.parseConfigFileTextToJson`, so the `typescript` checker cannot load and survivors are **not** type-filtered (judge each by hand); and `inPlace: true` writes mutants into the working tree, so never run it alongside edits or `pnpm run validate`, and check `git status` after an interrupted run.
- **Formatting is enforced by the gate.** `pnpm run check` runs `fmt:check` first, ahead of `lint`, `lint:md`, `typecheck`, and `test`.

## Acceptance criteria

A desloppify pass is done when:

1. `pnpm run validate` is green — format check, lint, typecheck, test, and build.
2. Comprehension cost is measurably down: fewer concerns per file, fewer concepts overall, or both.
3. The diff is dominated by deletions, moves, and mechanical reformatting.
4. No test was deleted to make the gate pass. Mock-only and tautological tests are removed **and** the real behavior they shadowed is covered.
5. Every remaining line can be explained by a reviewer without asking "why is this here?"

## Precedence

If a rule here conflicts with the workspace rules at the top of this file, the workspace rules win. If two desloppify rules conflict, the comprehension-cost test wins.
