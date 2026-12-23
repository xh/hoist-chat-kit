# Documentation Conventions

How to write and maintain the documentation for Hoist Chat Kit.

Docs are part of the product. Developers read them, and AI coding agents read them on disk and
through [Hoist Docs](https://github.com/xh/hoist-docs). Both act on a doc as written, so a wrong
sample becomes wrong app code. Accuracy comes first, then clarity, then how long the text stays
true.

The [Principles](#principles) apply to every Hoist library. The sections after them describe how
this kit applies them.

## Principles

1. **Docs change with the code.** A change to public behavior is not done until its docs match.
   That covers the package README, the doc comments, and any concept doc that describes the
   behavior.
2. **Every statement matches the source.** Before you write or change a statement or a sample,
   read the implementation, not only the signature. Do not rely on another doc or on memory.
3. **The source is the reference.** Doc comments are the API reference. A README explains how the
   parts fit together and how to use them. It does not restate every property.
4. **Point to the source, do not copy it.** Do not copy a list of members, a count or a value
   from the source. Name the type or the file that holds it, for example "See `GridConfig` for
   the full list".
5. **Write text that stays true.** Describe the code as it is. Leave out counts, line numbers,
   version floors, and words such as "new", "currently" and "now". The changelog and the upgrade
   notes hold the history.
6. **Show only the current API.** If the source marks an API as deprecated, or keeps it only as
   an alias, do not show it. That it still works is not a reason to keep it.
7. **State a rule as a rule.** A convention says what code should do. If some code does not
   follow it, fix the code or raise it with the team. Do not weaken the rule or add an exception
   so that the doc matches the code.

## What to Write

| Doc | Where | Covers |
|-----|-------|--------|
| Package README | `<package>/README.md` | What the package does, how its parts fit together, and how to use them |
| Concept doc | `docs/<topic>.md` | A topic that spans packages, such as protocols or the flow of a turn |
| Doc comments | In the source | The API reference, on every exported class, interface, config property and public method |
| Documentation index | `docs/README.md` | Every doc, with a description and key topics, plus a "Quick Reference by Task" table |
| Doc registry | `docs/doc-registry.json` | The same catalog, in the format that Hoist Docs reads |
| Root README | `README.md` | What the kit is, how to install it in an app, and where the docs start |
| Changelog | `changelog.d/` fragments | See [Changelog Format](./changelog-format.md) |

## Package READMEs

A package README says what the package is, how to use it, and what to avoid. Use these sections
where they have something to say:

- **Overview** - what the package does and why it exists.
- **Architecture** - the key classes and how they relate. Describe the relationships. Do not list
  members, because the doc comments already hold them.
- **Usage** - the main part of the README. Give each task its own section, with a sample.
- **Extension Points** - where an app can plug in its own code, and what each point is for. Link to
  the task that shows how.
- **Common Pitfalls** - the mistakes that matter, each under its own `###` heading.
- **Related Packages** - relative links to connected packages.

Name the task in each heading. Hoist Docs search returns sections and weighs their headings, so
"Persist the selected tab" finds its reader and "Usage" does not. A heading is also a link
anchor. Rename one only for a reason, and fix the links to it when you do.

Use a table for options that the reader must choose between or is likely to misuse, and say what
each one does in use. Do not add a table that lists every option. State a default only where the
reader needs it to choose, and put it in the description, not in its own column.

## Code Samples

- Every sample works against the current API. Check that each identifier and option exists. Then
  trace each value through the implementation, because an option can exist and its value can
  still be wrong.
- A fragment has no imports. Show an import only where the path is the point, for example for a
  desktop or mobile component. An import block that a sample does show is complete and correct.
- Follow hoist-react's
  [Coding Conventions](https://github.com/xh/hoist-react/blob/develop/docs/coding-conventions.md),
  as library code does. That includes element factories in place of JSX.
- Name things as a real app would. Take models, fields and URLs from a business domain such as
  orders, trades or positions, not placeholders such as `foo` and `bar`.
- Show the Toolbox example when one exists.
- Mark right and wrong code with `// ✅ Do:` and `// ❌ Don't:` comments. Put a short `**Avoid:**`
  note next to the content it applies to.

## Prose

- Follow the `xh:clear-writing` skill, and lint each doc with its script.
- Explain why, not only what.
- Say `config` for the arguments to a model or class constructor. Keep `props` for React
  component props.
- Link to other docs with relative paths.

## Index and Registry

When you add, move or remove a doc, update the index and the registry in the same change.

- **`docs/README.md`** - add a row to the right table. Paths are relative to `docs/`:

    ```markdown
    | [`/package/`](../package/README.md) | One-sentence description | Key, Topics, Here |
    ```

- **`docs/doc-registry.json`** - add an entry. The `id` is the path of the doc from the repo root.
  Take the `mcpCategory` and `viewerCategory` from a similar entry:

    ```json
    {
      "id": "package/README.md",
      "title": "Package Title",
      "mcpCategory": "package",
      "viewerCategory": "components",
      "description": "One-sentence description, the same as in the index.",
      "keywords": ["ClassName", "concept", "related term"]
    }
    ```

    Put the class names and terms that a developer would search for in `keywords`.

If you add a top-level source package, also add it to the `files` list in `package.json`, so it
ships.

## How Agents Read These Docs

At publish, the `prepack` script builds the kit's Hoist Docs index from the registry, the docs it
lists, and the kit's source, and the package ships it. `package.json` declares it:

```json
"hoistDocs": {"id": "chat-kit", "index": "hoist-docs/index.json.gz", "exclude": ["test"]}
```

When an app installs the kit, [Hoist Docs](https://github.com/xh/hoist-docs) finds the index and
serves the kit's docs and symbols next to Hoist's own. Doc ids take a `chat-kit:` prefix, so
`core/README.md` becomes `chat-kit:core/README.md`. The registry's `mcpInstructions` reach the
agent as the kit's guidance. The hoist-react doc `docs/companion-library-docs.md` holds the full
contract.

Write each doc with that reader in mind:

- **Register every doc that an app developer reads.** Agents in an app see only registered docs,
  even when the package ships others.
- **Link with relative paths.** The same link works on GitHub and in the installed package. Hoist
  Docs serves the link as written, so name the doc or the package in the link text.
- **Mark maintainer docs.** Give a doc for kit maintainers, such as this one,
  `"mcpAudience": "maintainers"`. The builder then leaves it out of the index. Link to it only
  from text for maintainers.

### Agent Guidance

`mcpInstructions` in the registry holds short rules for agents. The MCP server adds them to its
instructions, so they reach an agent that never searches the docs.

- **Write rules, not features.** Name the hand-rolled approach or Hoist API to avoid, and the kit
  API to use instead. The index already says what the kit provides.
- **Keep the list under 1,500 characters.** The builder cuts longer guidance.
- **Update a rule when its subject changes.** For example, remove "The kit has desktop components
  only." when the first mobile component ships.

## Before You Commit

1. Check that each statement you added says no more than the source supports. Words such as
   "always", "never", "every" and "only" need proof.
2. Search this doc and the other docs for text that repeats what you changed, such as an overview
   table or a pitfalls list. Change it there too.
3. Check that code fences are closed, tables are intact, and links and anchors resolve.
4. Update the index and the registry if you added, moved or removed a doc.
5. Lint the prose with the script from the `xh:clear-writing` skill.
