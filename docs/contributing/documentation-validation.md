# Documentation Validation

Documentation commands compose current owners and account for committed path changes. They also check that every public page has one owner and can be reached from the documentation index. They do not yet enforce the whole documentation architecture: description and page floors, general marker validation and shrink-only corpus debt remain separate TRL-1283 work. Broad documentation moves remain gated on that complete foundation.

## Generate current owner outputs

From the repository root, run:

```bash
bun run docs:generate
```

Error taxonomy owns its existing delimited tables. The Warden manifest owns the generated guide block in root `AGENTS.md`. The canonical ADR implementation owns its numbered index, accepted map, draft map and draft index. ADR artifacts render last because their inbound-reference facts consume other documentation. The umbrella calls those owners without re-deriving their facts.

The exact-reference pages come from `scripts/sync-reference-docs.ts`; the next section lists what it owns. Scaffold-version TypeScript generation and Skillset source and generated outputs remain with their separate owners and checks. A generator must preserve authored content outside its owned region.

### Reference pages: generated or written by hand

Run `bun run reference:sync` after you change an export, a doc comment on an export, or the topo store schema. `bun run reference:check` fails when a page differs, or when an export has no doc comment. It runs in `docs:check`, so CI fails too.

| Reference | Kind | Owner of the facts |
| --- | --- | --- |
| [`docs/reference/api/`](../reference/api/core.md), one page per published package | Generated page | Each package's `exports` map, its TypeScript source, and the doc comment on each export |
| Package table in the [API reference](../reference/api-reference.md) | Generated block | The same `exports` maps |
| Notes in the [API reference](../reference/api-reference.md) | Written by hand | The author. They explain behavior a list of names cannot show |
| SQL in the [topo store reference](../reference/topo-store-reference.md) | Generated blocks | The tables `createTopoSnapshot()` builds, read back from SQLite. Indexes are left out |
| Record types and query patterns in the [topo store reference](../reference/topo-store-reference.md) | Written by hand | The author, against `packages/topography/src/internal/topo-store-read.ts` |
| Error taxonomy tables | Generated blocks | `errorCategories` and the surface maps in `@ontrails/core` |
| Warden guide in root `AGENTS.md`, and the ADR indexes | Generated | The Warden manifest and the ADR tooling |
| Package, adapter and app README snippets | Checked, not generated | `docs:snippets` type-checks them |

`docs/reference/api/` holds generated pages only. The command removes a generated page when its package is no longer published, and stops if it finds any other file there. To change a description, edit the first sentence of the doc comment on the export. A comment with a blank line under it describes the file, so the page skips it. The scripts read packages and render text; they define no exports of their own, and they read no page they write except to keep the authored text around a block.

These stay written by hand for now:

- **Full types in the API pages.** The pages show parameter names and short return types. Printed types would depend on the compiler version, and each name already links to its source.
- **Topo store record types.** They are TypeScript interfaces that extend one another, and the page shows a shortened form. Generating them needs the same type printing.
- **CLI commands and flags.** The Trails operator topo owns these, and `trails schema` prints them for one command. The [Trails CLI reference](../../apps/trails/README.md) is written by hand.

## Check a committed candidate

Pass an explicit available base revision:

```bash
bun run docs:check -- --base-ref <base-ref-or-SHA>
```

The history check resolves the base and `HEAD`, computes their merge base, and reports all three immutable inputs. It does not fetch history or choose a fallback. Relevant dirty or untracked documentation, workspace ownership input or migration-map changes fail with an instruction to commit them; use the existing focused link, snippet and wrap checks while editing.

A pull request run checks out the merge of the branch into main, so CI also passes `--branch-ref` with the branch's own tip. Without it, the walk back from that merge would follow main and miss every page the branch moved or removed. Local runs do not need the option, because `HEAD` is already the branch.

CI fetches and pins canonical main for pull requests, merge groups and manual runs. This is the stack-wide acceptance comparison required by `AGENTS.md`. A push to main uses the event's previous head to account for that push. Local callers can explicitly select an immediate layer base for diagnosis, but that narrower result is not CI acceptance. Missing refs or incomplete ancestry fail closed; the caller must provide available history.

After migration accounting, the aggregate runs the current link/anchor, page-ownership, snippet, hard-wrap, error-taxonomy, reference-page, root Warden-guide and ADR checks. Snippet validation creates and removes an ephemeral typecheck harness; it does not modify tracked source. Snippets compile against the real package sources, so a call with the wrong argument types fails. The check finds every package, app and adapter README by itself. When you add or rename one, update `README_SNIPPET_CONFIGS` in `scripts/check-readme-snippets.ts`. If a snippet uses a name it does not define, such as an app's own `graph`, list it under `names` for a shared sample or `declarations` for a type of its own. Use `localFiles` for local modules that snippets import, and `allowNoSnippets: true` for a README without TypeScript. Prefer fixing the README over declaring a loose type. These are the existing owners' current scan scopes, not a claim that all metadata is already validated.

### Current link and anchor coverage

The existing `scripts/check-markdown-links.ts` owner recursively scans regular `.md` and `.mdx` files under `docs/`, `packages/`, `apps/`, `adapters/` and `.skillset/`. It skips `CHANGELOG.md` and directories named `node_modules`, `dist` or `.turbo`, and does not follow symlink entries. Root `README.md`, root `AGENTS.md`, `examples/`, private `.agents/` records and the generated `plugin/`, `plugin-dev/` and `plugins/` trees are outside its source scan. The migration population below is broader in some places; passing the aggregate does not establish link coverage for those unscanned sources.

For scanned sources, the owner checks local link-target existence and referenced Markdown heading anchors, including targets outside those scan roots. That target check does not recursively validate an unscanned page's outgoing links. External URLs are skipped; no network availability is tested. Fenced code is excluded, and MDX is treated as Markdown rather than executed. Anchor collection recognizes ATX headings (`#` through `######`), not arbitrary rendered HTML or MDX anchors. Broader public coverage remains an open foundation requirement; this slice composes the existing owner without extending its parser or scan roots.

## Give every page one owner

Run this while you edit. It reads the working tree, so you do not need to commit first, and `docs:check` runs it too:

```bash
bun run docs:pages
```

A section index owns a page by linking to it from a list under its `## Pages` heading. The section indexes are `docs/index.md` and each `README.md` under `docs/`. Every link in that list is a claim, including one to a package, adapter or example README, so keep a related link out of the list. Links in prose, tables and other sections are cross-references and claim nothing. `###` headings can group the list.

[`docs/reference/api-reference.md`](../reference/api-reference.md) owns the generated pages in `docs/reference/api/` through its generated package table, so nobody lists those pages by hand.

The check fails when:

- a public page has no owner, or is claimed more than once;
- a page has an owner, but following claims from `docs/index.md` never reaches it;
- an index claims a page that does not exist, is excluded, or is a navigation root.

The expected pages come from Git's file list, not from links, so a page nobody links to still fails. They are every `.md` and `.mdx` file under `docs/` and every README in the repository, including new files that Git does not ignore. The root `README.md` and `docs/index.md` are where readers start, so they have no owner. These files are left out:

| Left out | Reason |
| --- | --- |
| Numbered decisions and dated drafts under `docs/adr/` | The generated ADR indexes list them. The two indexes themselves are public pages |
| `docs/adr/proposals/` | Proposal packets are working evidence for the ADR tooling |
| `.agents/` | Plans and reports are private working records |
| `.skillset/` | Skillset owns the source of agent guidance |
| `plugin/`, `plugin-dev/` and `plugins/` | Generated distribution copies |

The list lives in `scripts/docs/page-population.ts` with a reason for each entry. Old release notes and qualification records are not left out. Their index lists them under a heading that says they are records. To add a page, add one line to the index for its section that says what the reader gets from it.

The check does not read `description` frontmatter, judge the wording of an index, or notice a package that has no README.

## Account for removed paths

When the first eligible path is removed, add `docs/migration-map.json`. An empty ledger is unnecessary before any removal. The authored schema is:

```json
{
  "version": 1,
  "entries": [
    {
      "from": "docs/old-guide.md",
      "disposition": "moved",
      "to": ["docs/guides/new-guide.md"]
    }
  ]
}
```

Each removed source needs one normalized repository-relative Markdown path and one disposition. `moved`, `merged` and `archived` have one surviving destination; `split` has at least two distinct destinations; `deleted` has none and requires a nonempty `reason`. Destinations must be regular public Markdown sources in the committed candidate. Retain prior source entries; if a destination moves later, update older entries to surviving final targets rather than leaving a chain of missing paths. New entries must correspond to an actual removal in the comparison. Every qualifying rename, deletion or type change in its commit range requires accounting, including intermediate public paths absent from both endpoint trees. Ownership is checked against each change's parent tree, including that parent's workspace declarations. A recorded source cannot remain or return as a regular public page while the entry claims its retirement.

The bounded migration population is root `README.md`, Markdown/MDX under `docs/` outside the separately owned ADR subtree, and direct READMEs of workspaces discovered from the package manifest at both comparison trees. Successors follow that same population; moving content into ADR lifecycle ownership needs its separate workflow. Removing an entire workspace cannot hide its former README. Dirty workspace manifests matching either tree's declared patterns fail, including an untracked new workspace. Root `README.md` and `docs/index.md` are fixed architectural roots and cannot have migration entries, including after an intermediate deletion and restoration.

ADR/reset lifecycle, private agent records, changesets, generated distribution copies, build outputs and changelogs retain their separate owners. Release narratives are not excluded merely because their names look historical. This population is migration scope, not the navigation population described in [Give every page one owner](#give-every-page-one-owner). Heading/anchor migration and baseline enforcement remain part of the open foundation work; this command does not authorize moves that need those unfinished controls.
