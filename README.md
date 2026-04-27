# JSON Editor — V1

A modern, local web app for editing complex JSON (designed for AWS App Config payloads, but generic).

## Features (V1)

- 🌳 **Tree view** (default) — expand/collapse, inline edit, rename keys, add/delete
- 🔀 **Split view** — tree + Monaco raw editor, live sync, live JSON validation
- 🔍 **Search** — finds keys & values, auto-expands to match, pulse-highlights, prev/next navigation
- ✏️ **Edit** — double-click a value to edit inline; double-click a key to rename
- ➕ **Add** — hover a container → `+` button → choose type (string/number/bool/null/object/array)
- 🗑️ **Delete** — hover any node → trash icon (with confirm)
- 🔄 **Reset** — discard all changes, back to original
- 🔀 **Diff** — side-by-side Monaco diff of original vs. current
- 📋 **Import** — paste JSON or upload a `.json` file
- 💾 **Export** — copy to clipboard or download as `.json`
- 🏷️ **Unsaved changes** indicator

## Run

```bash
cd ~/.openclaw/workspace/json-editor
npm install       # once
npm run dev       # http://localhost:3000
```

## Stack

- Vite + React 18
- Tailwind CSS
- Monaco Editor (`@monaco-editor/react`)
- Lucide icons

## V2 roadmap (not built yet)

- [ ] AWS App Config integration: list configs, pull hosted version, edit, push new version
- [ ] Schema validation (JSON Schema) with error highlighting
- [ ] Undo/redo stack
- [ ] Draft autosave to localStorage
- [ ] Dark/light theme toggle
- [ ] Keyboard shortcuts (Cmd+F for search, Cmd+Z for undo, etc.)
- [ ] Path breadcrumb / copy-path button

## Notes

- Runs **locally only**, no data leaves the machine.
- Empty state loads a sample config so you can play with it.
- Arrow-key navigation in search: `↑` prev, `↓` next match.
