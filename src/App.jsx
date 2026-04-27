import React, { useState, useMemo, useRef, useEffect, useCallback } from 'react'
import Editor, { DiffEditor } from '@monaco-editor/react'
import {
  Search, Download, Upload, Copy, Check, X, Plus, Trash2, ChevronRight, ChevronDown,
  RotateCcw, Columns2, TreePine, AlertCircle, GitCompareArrows, FileJson, Braces,
  Eye, Pencil, Filter,
} from 'lucide-react'

// ---------- Utilities ----------

const SAMPLE_JSON = {
  featureFlags: {
    newCheckout: { enabled: true, rolloutPercentage: 25, regions: ['us-east-1', 'us-west-2'] },
    darkMode: { enabled: true, rolloutPercentage: 100 },
    experimentalSearch: { enabled: false, rolloutPercentage: 0 },
  },
  rules: [
    { id: 'rule-1', name: 'Premium users', condition: { userTier: 'premium' }, action: { allow: true } },
    { id: 'rule-2', name: 'Block region', condition: { region: 'restricted' }, action: { allow: false } },
  ],
  limits: { maxRequestsPerMinute: 1000, maxPayloadKB: 512, timeoutSeconds: 30 },
  metadata: { version: '1.2.3', lastUpdated: '2026-04-23', environment: 'production' },
}

const getValueType = (v) => {
  if (v === null) return 'null'
  if (Array.isArray(v)) return 'array'
  return typeof v
}

const typeColors = {
  string: 'text-emerald-400',
  number: 'text-amber-400',
  boolean: 'text-pink-400',
  null: 'text-slate-500',
  object: 'text-sky-400',
  array: 'text-violet-400',
}

// Deep clone a JSON-safe value
const clone = (v) => JSON.parse(JSON.stringify(v))

// Walk a path: ['featureFlags', 'newCheckout', 'enabled'] -> get/set
const getAtPath = (obj, path) => path.reduce((acc, k) => (acc == null ? acc : acc[k]), obj)
const setAtPath = (obj, path, value) => {
  const copy = clone(obj)
  if (path.length === 0) return value
  let cur = copy
  for (let i = 0; i < path.length - 1; i++) cur = cur[path[i]]
  cur[path[path.length - 1]] = value
  return copy
}
const deleteAtPath = (obj, path) => {
  const copy = clone(obj)
  if (path.length === 0) return copy
  let cur = copy
  for (let i = 0; i < path.length - 1; i++) cur = cur[path[i]]
  const last = path[path.length - 1]
  if (Array.isArray(cur)) cur.splice(last, 1)
  else delete cur[last]
  return copy
}
const addKeyAtPath = (obj, path, key, value) => {
  const copy = clone(obj)
  const target = path.length === 0 ? copy : getAtPath(copy, path)
  if (Array.isArray(target)) target.push(value)
  else target[key] = value
  return copy
}
const renameKeyAtPath = (obj, path, oldKey, newKey) => {
  if (oldKey === newKey) return obj
  const copy = clone(obj)
  const parent = path.length === 0 ? copy : getAtPath(copy, path)
  if (Array.isArray(parent)) return obj
  if (newKey in parent) return obj // refuse to overwrite
  // preserve order by rebuilding the object
  const rebuilt = {}
  for (const k of Object.keys(parent)) {
    if (k === oldKey) rebuilt[newKey] = parent[oldKey]
    else rebuilt[k] = parent[k]
  }
  if (path.length === 0) return rebuilt
  let cur = copy
  for (let i = 0; i < path.length - 1; i++) cur = cur[path[i]]
  cur[path[path.length - 1]] = rebuilt
  return copy
}

// Recursive search. Returns list of { path, matchType: 'key'|'value' }
const searchJson = (obj, query, path = [], results = []) => {
  if (!query) return results
  const q = query.toLowerCase()
  if (obj !== null && typeof obj === 'object') {
    const entries = Array.isArray(obj) ? obj.map((v, i) => [i, v]) : Object.entries(obj)
    for (const [k, v] of entries) {
      if (String(k).toLowerCase().includes(q)) results.push({ path: [...path, k], matchType: 'key' })
      searchJson(v, query, [...path, k], results)
    }
  } else if (obj !== undefined) {
    const s = String(obj).toLowerCase()
    if (s.includes(q)) results.push({ path, matchType: 'value' })
  }
  return results
}

const pathToString = (path) => path.map((p) => (typeof p === 'number' ? `[${p}]` : p)).join('.')

// Build the visibility set for focus mode.
// For every match, include:
//   - all ancestor path strings (so the path renders down to the match)
//   - the match path itself
//   - everything *underneath* the match (children stay visible so you can read context)
const computeFocusVisibility = (data, matches) => {
  const visible = new Set()
  const subtreeRoots = []

  for (const m of matches) {
    // ancestors + self
    for (let i = 0; i <= m.path.length; i++) {
      visible.add(pathToString(m.path.slice(0, i)))
    }
    subtreeRoots.push(m.path)
  }

  // Add every descendant of each match root
  const walk = (v, path) => {
    visible.add(pathToString(path))
    if (v !== null && typeof v === 'object') {
      const entries = Array.isArray(v) ? v.map((x, i) => [i, x]) : Object.entries(v)
      for (const [k, vv] of entries) walk(vv, [...path, k])
    }
  }
  for (const root of subtreeRoots) {
    const node = root.length === 0 ? data : getAtPath(data, root)
    walk(node, root)
  }
  // Root is always visible so the tree has something to mount on
  visible.add('')
  return visible
}

// ---------- Inline value editor ----------
const ValueEditor = ({ value, onChange, onCancel }) => {
  const type = getValueType(value)
  const [draft, setDraft] = useState(() => {
    if (type === 'string') return value
    if (type === 'null') return 'null'
    return JSON.stringify(value)
  })
  const inputRef = useRef(null)
  useEffect(() => {
    inputRef.current?.focus()
    inputRef.current?.select()
  }, [])
  const commit = () => {
    if (type === 'string') { onChange(draft); return }
    if (draft === 'null') { onChange(null); return }
    try {
      const parsed = JSON.parse(draft)
      onChange(parsed)
    } catch {
      // fall back to string if parse fails (for numbers/booleans, user typed wrong)
      onChange(draft)
    }
  }
  return (
    <input
      ref={inputRef}
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') { e.preventDefault(); commit() }
        else if (e.key === 'Escape') { e.preventDefault(); onCancel() }
      }}
      className="bg-slate-800 text-emerald-300 border border-indigo-500 rounded px-2 py-0.5 text-sm font-mono outline-none min-w-0 flex-1"
    />
  )
}

// ---------- Tree Node ----------
const TreeNode = ({
  nodeKey, value, path, depth, expanded, setExpanded,
  onEdit, onDelete, onAddChild, onRenameKey, highlightPath, searchHighlight,
  readOnly, visibleSet,
}) => {
  const type = getValueType(value)
  const isContainer = type === 'object' || type === 'array'
  const pathKey = pathToString(path)
  const isExpanded = expanded[pathKey] ?? depth < 2
  const [editingValue, setEditingValue] = useState(false)
  const [editingKey, setEditingKey] = useState(false)
  const [keyDraft, setKeyDraft] = useState(String(nodeKey))
  const nodeRef = useRef(null)
  const isHighlighted = highlightPath && pathToString(highlightPath) === pathKey

  useEffect(() => {
    if (isHighlighted) {
      nodeRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    }
  }, [isHighlighted, searchHighlight])

  // Focus mode: skip nodes that are not in the visibility set
  if (visibleSet && !visibleSet.has(pathKey)) return null

  const toggle = () => setExpanded({ ...expanded, [pathKey]: !isExpanded })

  const entries = isContainer
    ? (Array.isArray(value) ? value.map((v, i) => [i, v]) : Object.entries(value))
    : []

  const countLabel = isContainer
    ? (Array.isArray(value) ? `[${value.length}]` : `{${Object.keys(value).length}}`)
    : null

  const canRenameKey = !readOnly && path.length > 0 && typeof nodeKey === 'string'
  const parentPath = path.slice(0, -1)

  return (
    <div ref={nodeRef} className={`group ${isHighlighted ? 'search-highlight rounded' : ''}`}>
      <div
        className="flex items-center gap-1 py-0.5 px-1 rounded hover:bg-slate-800/50 transition-colors"
        style={{ paddingLeft: `${depth * 16 + 4}px` }}
      >
        {isContainer ? (
          <button onClick={toggle} className="text-slate-400 hover:text-slate-200 flex-shrink-0">
            {isExpanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
          </button>
        ) : (
          <span className="w-[14px] flex-shrink-0" />
        )}

        {/* Key */}
        {path.length > 0 && (
          <>
            {editingKey && canRenameKey ? (
              <input
                value={keyDraft}
                autoFocus
                onChange={(e) => setKeyDraft(e.target.value)}
                onBlur={() => {
                  if (keyDraft.trim() && keyDraft !== nodeKey) onRenameKey(parentPath, nodeKey, keyDraft.trim())
                  setEditingKey(false)
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') e.currentTarget.blur()
                  if (e.key === 'Escape') { setKeyDraft(String(nodeKey)); setEditingKey(false) }
                }}
                className="bg-slate-800 text-sky-300 border border-indigo-500 rounded px-2 py-0.5 text-sm font-mono outline-none"
              />
            ) : (
              <span
                onDoubleClick={() => canRenameKey && setEditingKey(true)}
                className={`font-mono text-sm ${typeof nodeKey === 'number' ? 'text-slate-500' : 'text-sky-300'} ${canRenameKey ? 'cursor-text' : ''}`}
                title={canRenameKey ? 'Double-click to rename key' : (readOnly ? 'View mode — editing disabled' : '')}
              >
                {typeof nodeKey === 'number' ? nodeKey : `"${nodeKey}"`}
              </span>
            )}
            <span className="text-slate-500 text-sm">:</span>
          </>
        )}

        {/* Value */}
        {isContainer ? (
          <>
            <span className={`${typeColors[type]} font-mono text-sm`}>
              {type === 'array' ? '[' : '{'}
            </span>
            {!isExpanded && <span className="text-slate-600 text-xs font-mono">{countLabel}</span>}
            {!isExpanded && (
              <span className={`${typeColors[type]} font-mono text-sm`}>
                {type === 'array' ? ']' : '}'}
              </span>
            )}
          </>
        ) : editingValue && !readOnly ? (
          <ValueEditor
            value={value}
            onChange={(v) => { onEdit(path, v); setEditingValue(false) }}
            onCancel={() => setEditingValue(false)}
          />
        ) : (
          <span
            onDoubleClick={() => !readOnly && setEditingValue(true)}
            className={`${typeColors[type]} font-mono text-sm ${readOnly ? 'cursor-default' : 'cursor-text'} truncate`}
            title={readOnly ? 'View mode — editing disabled' : 'Double-click to edit'}
          >
            {type === 'string' ? `"${value}"` : String(value)}
          </span>
        )}

        {/* Action buttons (hidden in read-only mode) */}
        {!readOnly && (
          <div className="ml-auto opacity-0 group-hover:opacity-100 flex items-center gap-1 transition-opacity flex-shrink-0">
            {isContainer && (
              <button
                onClick={() => onAddChild(path, value)}
                className="text-emerald-400 hover:text-emerald-300 p-1"
                title="Add child"
              >
                <Plus size={13} />
              </button>
            )}
            {path.length > 0 && (
              <button
                onClick={() => onDelete(path)}
                className="text-rose-400 hover:text-rose-300 p-1"
                title="Delete"
              >
                <Trash2 size={13} />
              </button>
            )}
          </div>
        )}
      </div>

      {isContainer && isExpanded && (
        <>
          {entries.map(([k, v]) => (
            <TreeNode
              key={`${pathKey}/${k}`}
              nodeKey={k}
              value={v}
              path={[...path, k]}
              depth={depth + 1}
              expanded={expanded}
              setExpanded={setExpanded}
              onEdit={onEdit}
              onDelete={onDelete}
              onAddChild={onAddChild}
              onRenameKey={onRenameKey}
              highlightPath={highlightPath}
              searchHighlight={searchHighlight}
              readOnly={readOnly}
              visibleSet={visibleSet}
            />
          ))}
          <div
            className={`font-mono text-sm ${typeColors[type]}`}
            style={{ paddingLeft: `${depth * 16 + 18}px` }}
          >
            {type === 'array' ? ']' : '}'}
          </div>
        </>
      )}
    </div>
  )
}

// ---------- Add-child modal ----------
// Supports string / number / boolean / null and also object/array with a
// full JSON paste area + validation. When the user picks object or array they
// can either start from an empty value or paste real JSON to seed it.
const AddChildDialog = ({ parentValue, onCancel, onAdd }) => {
  const isArray = Array.isArray(parentValue)
  const [key, setKey] = useState('')
  const [type, setType] = useState('string')
  const [rawValue, setRawValue] = useState('')
  const [jsonPaste, setJsonPaste] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    if (!isArray) document.getElementById('new-key-input')?.focus()
    else document.getElementById('new-val-input')?.focus()
  }, [isArray])

  // Reset paste/error state when type changes so old errors don't linger
  useEffect(() => {
    setError('')
    if (type === 'object' && !jsonPaste) setJsonPaste('{\n  \n}')
    if (type === 'array' && !jsonPaste) setJsonPaste('[\n  \n]')
  }, [type]) // eslint-disable-line react-hooks/exhaustive-deps

  const expectedShape = (v) => {
    if (type === 'object') return v !== null && typeof v === 'object' && !Array.isArray(v)
    if (type === 'array') return Array.isArray(v)
    return true
  }

  const parseValue = () => {
    switch (type) {
      case 'string':
        return { ok: true, value: rawValue }
      case 'number': {
        if (rawValue.trim() === '') return { ok: false, error: 'Number value is required.' }
        const n = Number(rawValue)
        if (!Number.isFinite(n)) return { ok: false, error: `"${rawValue}" is not a valid number.` }
        return { ok: true, value: n }
      }
      case 'boolean':
        return { ok: true, value: rawValue === 'true' }
      case 'null':
        return { ok: true, value: null }
      case 'object':
      case 'array': {
        const text = jsonPaste.trim()
        if (!text) return { ok: true, value: type === 'array' ? [] : {} }
        try {
          const parsed = JSON.parse(text)
          if (!expectedShape(parsed)) {
            return {
              ok: false,
              error: `Pasted JSON is ${getValueType(parsed)}, expected ${type}.`,
            }
          }
          return { ok: true, value: parsed }
        } catch (e) {
          return { ok: false, error: `Invalid JSON: ${e.message}` }
        }
      }
      default:
        return { ok: true, value: rawValue }
    }
  }

  const submit = (e) => {
    e?.preventDefault()
    if (!isArray && !key.trim()) {
      setError('Key is required.')
      return
    }
    const result = parseValue()
    if (!result.ok) {
      setError(result.error)
      return
    }
    setError('')
    onAdd(isArray ? null : key.trim(), result.value)
  }

  const handlePasteFromClipboard = async () => {
    try {
      const text = await navigator.clipboard.readText()
      setJsonPaste(text)
      setError('')
    } catch {
      setError('Clipboard access denied.')
    }
  }

  const formatPaste = () => {
    try {
      const parsed = JSON.parse(jsonPaste)
      setJsonPaste(JSON.stringify(parsed, null, 2))
      setError('')
    } catch (e) {
      setError(`Invalid JSON: ${e.message}`)
    }
  }

  const isComplex = type === 'object' || type === 'array'

  return (
    <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-8" onClick={onCancel}>
      <form
        onClick={(e) => e.stopPropagation()}
        onSubmit={submit}
        className={`bg-slate-900 border border-slate-700 rounded-lg p-6 ${isComplex ? 'w-[640px]' : 'w-[420px]'} max-w-full shadow-2xl`}
      >
        <h3 className="text-lg font-semibold mb-4 flex items-center gap-2">
          <Plus size={18} className="text-emerald-400" />
          Add {isArray ? 'array item' : 'key'}
        </h3>

        {!isArray && (
          <label className="block mb-3">
            <span className="text-xs uppercase tracking-wider text-slate-400">Key</span>
            <input
              id="new-key-input"
              value={key}
              onChange={(e) => { setKey(e.target.value); setError('') }}
              className="mt-1 w-full bg-slate-800 border border-slate-700 rounded px-3 py-2 text-sm font-mono focus:border-indigo-500 outline-none"
              placeholder="newKey"
            />
          </label>
        )}

        <label className="block mb-3">
          <span className="text-xs uppercase tracking-wider text-slate-400">Type</span>
          <select
            value={type}
            onChange={(e) => setType(e.target.value)}
            className="mt-1 w-full bg-slate-800 border border-slate-700 rounded px-3 py-2 text-sm focus:border-indigo-500 outline-none"
          >
            <option value="string">string</option>
            <option value="number">number</option>
            <option value="boolean">boolean</option>
            <option value="null">null</option>
            <option value="object">object {'{ ... }'}</option>
            <option value="array">array [ ... ]</option>
          </select>
        </label>

        {['string', 'number'].includes(type) && (
          <label className="block mb-4">
            <span className="text-xs uppercase tracking-wider text-slate-400">Value</span>
            <input
              id="new-val-input"
              value={rawValue}
              onChange={(e) => { setRawValue(e.target.value); setError('') }}
              className="mt-1 w-full bg-slate-800 border border-slate-700 rounded px-3 py-2 text-sm font-mono focus:border-indigo-500 outline-none"
            />
          </label>
        )}

        {type === 'boolean' && (
          <label className="block mb-4">
            <span className="text-xs uppercase tracking-wider text-slate-400">Value</span>
            <select
              value={rawValue || 'true'}
              onChange={(e) => setRawValue(e.target.value)}
              className="mt-1 w-full bg-slate-800 border border-slate-700 rounded px-3 py-2 text-sm focus:border-indigo-500 outline-none"
            >
              <option value="true">true</option>
              <option value="false">false</option>
            </select>
          </label>
        )}

        {isComplex && (
          <div className="mb-4">
            <div className="flex items-center justify-between mb-1">
              <span className="text-xs uppercase tracking-wider text-slate-400">
                JSON {type === 'array' ? 'array' : 'object'}
              </span>
              <div className="flex items-center gap-3 text-xs">
                <button
                  type="button"
                  onClick={handlePasteFromClipboard}
                  className="text-indigo-300 hover:text-indigo-200"
                >
                  Paste from clipboard
                </button>
                <button
                  type="button"
                  onClick={formatPaste}
                  className="text-slate-400 hover:text-white"
                >
                  Format
                </button>
              </div>
            </div>
            <textarea
              value={jsonPaste}
              onChange={(e) => { setJsonPaste(e.target.value); setError('') }}
              spellCheck={false}
              className="w-full h-56 bg-slate-800 border border-slate-700 rounded px-3 py-2 text-sm font-mono focus:border-indigo-500 outline-none resize-vertical"
              placeholder={type === 'array' ? '[\n  "item"\n]' : '{\n  "key": "value"\n}'}
            />
            <div className="mt-1 text-xs text-slate-500">
              Paste a full JSON {type}. Leave empty to start with {type === 'array' ? '[]' : '{}'}.
            </div>
          </div>
        )}

        {error && (
          <div className="mb-3 text-rose-400 text-xs flex items-start gap-1.5">
            <AlertCircle size={13} className="flex-shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        <div className="flex items-center justify-end gap-2">
          <button type="button" onClick={onCancel} className="px-4 py-2 text-sm text-slate-300 hover:text-white rounded">
            Cancel
          </button>
          <button
            type="submit"
            className="px-4 py-2 text-sm bg-indigo-600 hover:bg-indigo-500 rounded font-medium"
          >
            Add
          </button>
        </div>
      </form>
    </div>
  )
}

// ---------- Paste/Import modal ----------
const PasteDialog = ({ onCancel, onImport }) => {
  const [text, setText] = useState('')
  const [err, setErr] = useState('')
  const submit = () => {
    try {
      const parsed = JSON.parse(text)
      onImport(parsed)
    } catch (e) { setErr(e.message) }
  }
  return (
    <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-8" onClick={onCancel}>
      <div
        onClick={(e) => e.stopPropagation()}
        className="bg-slate-900 border border-slate-700 rounded-lg p-6 w-[640px] max-w-full shadow-2xl"
      >
        <h3 className="text-lg font-semibold mb-4 flex items-center gap-2">
          <FileJson size={18} className="text-indigo-400" />
          Paste JSON
        </h3>
        <textarea
          autoFocus
          value={text}
          onChange={(e) => { setText(e.target.value); setErr('') }}
          placeholder='{ "key": "value" }'
          className="w-full h-64 bg-slate-800 border border-slate-700 rounded px-3 py-2 text-sm font-mono focus:border-indigo-500 outline-none"
        />
        {err && (
          <div className="mt-2 text-rose-400 text-xs flex items-center gap-1">
            <AlertCircle size={12} /> {err}
          </div>
        )}
        <div className="mt-4 flex items-center justify-end gap-2">
          <button onClick={onCancel} className="px-4 py-2 text-sm text-slate-300 hover:text-white rounded">
            Cancel
          </button>
          <button
            onClick={submit}
            className="px-4 py-2 text-sm bg-indigo-600 hover:bg-indigo-500 rounded font-medium"
          >
            Load
          </button>
        </div>
      </div>
    </div>
  )
}

// ---------- Diff dialog ----------
function DiffDialogReal({ original, current, onClose }) {
  return (
    <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4" onClick={onClose}>
      <div onClick={(e) => e.stopPropagation()} className="bg-slate-900 border border-slate-700 rounded-lg p-4 w-[1100px] max-w-full h-[80vh] flex flex-col shadow-2xl">
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-lg font-semibold flex items-center gap-2">
            <GitCompareArrows size={18} className="text-amber-400" /> Diff: original ↔ current
          </h3>
          <button onClick={onClose} className="text-slate-400 hover:text-white"><X size={18} /></button>
        </div>
        <div className="flex-1 border border-slate-800 rounded overflow-hidden">
          <DiffEditor
            height="100%"
            language="json"
            theme="vs-dark"
            original={JSON.stringify(original, null, 2)}
            modified={JSON.stringify(current, null, 2)}
            options={{ readOnly: true, renderSideBySide: true, minimap: { enabled: false }, fontSize: 13 }}
          />
        </div>
      </div>
    </div>
  )
}

// ---------- Main App ----------
export default function App() {
  const [original, setOriginal] = useState(SAMPLE_JSON)
  const [data, setData] = useState(SAMPLE_JSON)
  const [expanded, setExpanded] = useState({})
  const [viewMode, setViewMode] = useState('tree') // 'tree' | 'split'
  const [mode, setMode] = useState('view') // 'view' | 'edit'  ← new
  const [focusMode, setFocusMode] = useState(false) // ← new
  const [rawText, setRawText] = useState(JSON.stringify(SAMPLE_JSON, null, 2))
  const [rawError, setRawError] = useState('')
  const [query, setQuery] = useState('')
  const [showPaste, setShowPaste] = useState(false)
  const [showDiff, setShowDiff] = useState(false)
  const [addDialog, setAddDialog] = useState(null) // { parentPath, parentValue }
  const [copied, setCopied] = useState(false)
  const [highlightPath, setHighlightPath] = useState(null)
  const [currentMatchIdx, setCurrentMatchIdx] = useState(0)
  const [searchPulse, setSearchPulse] = useState(0)

  const readOnly = mode === 'view'

  const matches = useMemo(() => searchJson(data, query), [data, query])
  const hasChanges = useMemo(() => JSON.stringify(original) !== JSON.stringify(data), [original, data])

  // Focus mode visibility set — only computed when focus + query are active
  const visibleSet = useMemo(() => {
    if (!focusMode || !query || matches.length === 0) return null
    return computeFocusVisibility(data, matches)
  }, [focusMode, query, matches, data])

  // When switching to split view or data changes, sync raw text
  useEffect(() => {
    setRawText(JSON.stringify(data, null, 2))
    setRawError('')
  }, [data])

  // Expand ancestors of the highlighted search match
  useEffect(() => {
    if (!matches.length) { setHighlightPath(null); return }
    const safeIdx = Math.min(currentMatchIdx, matches.length - 1)
    const m = matches[safeIdx]
    setHighlightPath(m.path)
    const newExpanded = { ...expanded }
    for (let i = 0; i < m.path.length; i++) {
      newExpanded[pathToString(m.path.slice(0, i + 1))] = true
    }
    for (let i = 0; i < m.path.length; i++) {
      newExpanded[pathToString(m.path.slice(0, i))] = true
    }
    setExpanded(newExpanded)
    setSearchPulse((n) => n + 1)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentMatchIdx, matches.length])

  // When focus mode turns on, auto-expand everything in the visibility set so
  // the user sees the full filtered path without manual clicks.
  useEffect(() => {
    if (!visibleSet) return
    const next = {}
    for (const p of visibleSet) next[p] = true
    setExpanded((prev) => ({ ...prev, ...next }))
  }, [visibleSet])

  // Handlers — mutations are blocked when readOnly is true
  const guard = (fn) => (...args) => { if (readOnly) return; fn(...args) }

  const handleEdit = useCallback(guard((path, value) => {
    setData((d) => setAtPath(d, path, value))
  }), [readOnly])
  const handleDelete = useCallback(guard((path) => {
    if (!confirm(`Delete ${pathToString(path)}?`)) return
    setData((d) => deleteAtPath(d, path))
  }), [readOnly])
  const handleAddChildRequest = useCallback(guard((parentPath, parentValue) => {
    setAddDialog({ parentPath, parentValue })
  }), [readOnly])
  const handleAddChildSubmit = (key, value) => {
    if (readOnly) return
    setData((d) => addKeyAtPath(d, addDialog.parentPath, key, value))
    setAddDialog(null)
  }
  const handleRenameKey = useCallback(guard((parentPath, oldKey, newKey) => {
    setData((d) => renameKeyAtPath(d, parentPath, oldKey, newKey))
  }), [readOnly])

  const handleRawChange = (text) => {
    setRawText(text)
    if (readOnly) return
    try {
      const parsed = JSON.parse(text)
      setData(parsed)
      setRawError('')
    } catch (e) {
      setRawError(e.message)
    }
  }

  const handleImport = (parsed) => {
    setOriginal(parsed)
    setData(parsed)
    setExpanded({})
    setShowPaste(false)
  }

  const handleFileUpload = (e) => {
    const file = e.target.files?.[0]
    if (!file) return
    const reader = new FileReader()
    reader.onload = (ev) => {
      try {
        const parsed = JSON.parse(ev.target.result)
        handleImport(parsed)
      } catch (err) {
        alert('Invalid JSON: ' + err.message)
      }
    }
    reader.readAsText(file)
    e.target.value = ''
  }

  const handleDownload = () => {
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = 'config.json'
    a.click()
    URL.revokeObjectURL(url)
  }
  const handleCopy = async () => {
    await navigator.clipboard.writeText(JSON.stringify(data, null, 2))
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }
  const handleReset = () => {
    if (readOnly) return
    if (hasChanges && !confirm('Discard all changes?')) return
    setData(original)
  }

  const nextMatch = () => matches.length && setCurrentMatchIdx((i) => (i + 1) % matches.length)
  const prevMatch = () => matches.length && setCurrentMatchIdx((i) => (i - 1 + matches.length) % matches.length)
  const expandAll = () => {
    const exp = {}
    const walk = (v, path = []) => {
      if (v !== null && typeof v === 'object') {
        exp[pathToString(path)] = true
        const entries = Array.isArray(v) ? v.map((x, i) => [i, x]) : Object.entries(v)
        for (const [k, vv] of entries) walk(vv, [...path, k])
      }
    }
    walk(data)
    setExpanded(exp)
  }
  const collapseAll = () => setExpanded({ '': true })

  const toggleMode = () => {
    if (mode === 'edit' && hasChanges) {
      if (!confirm('Switch to View mode? Your unsaved changes will be preserved but further edits will be blocked.')) return
    }
    setMode(mode === 'edit' ? 'view' : 'edit')
  }

  return (
    <div className="h-full flex flex-col bg-slate-950 text-slate-100">
      {/* Header */}
      <header className="flex-shrink-0 border-b border-slate-800 px-4 py-3 flex items-center gap-3">
        <div className="flex items-center gap-2 font-semibold">
          <Braces className="text-indigo-400" size={20} />
          <span>JSON Editor</span>
          <span className="text-xs text-slate-500 font-normal ml-1">v1 · local</span>
        </div>

        <div className="flex-1 flex items-center gap-2 max-w-2xl mx-auto">
          <div className="relative flex-1">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
            <input
              value={query}
              onChange={(e) => { setQuery(e.target.value); setCurrentMatchIdx(0) }}
              placeholder="Search keys or values..."
              className="w-full bg-slate-900 border border-slate-800 rounded-lg pl-9 pr-3 py-1.5 text-sm focus:border-indigo-500 outline-none"
            />
            {query && (
              <div className="absolute right-2 top-1/2 -translate-y-1/2 flex items-center gap-1 text-xs text-slate-500">
                {matches.length > 0
                  ? <span>{currentMatchIdx + 1} / {matches.length}</span>
                  : <span>no matches</span>}
                <button onClick={prevMatch} disabled={!matches.length} className="px-1 hover:text-white disabled:opacity-30">↑</button>
                <button onClick={nextMatch} disabled={!matches.length} className="px-1 hover:text-white disabled:opacity-30">↓</button>
                <button onClick={() => setQuery('')} className="px-1 hover:text-white"><X size={12} /></button>
              </div>
            )}
          </div>
          <button
            onClick={() => setFocusMode((f) => !f)}
            disabled={!query}
            className={`flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-lg border transition-colors ${
              focusMode
                ? 'bg-indigo-600/20 border-indigo-500 text-indigo-200'
                : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-white'
            } disabled:opacity-40 disabled:cursor-not-allowed`}
            title={query ? (focusMode ? 'Focus mode on — click to show full tree' : 'Show only matching keys + children') : 'Search something first'}
          >
            <Filter size={13} />
            Focus
          </button>
        </div>

        <div className="flex items-center gap-1">
          {/* View / Edit mode toggle */}
          <button
            onClick={toggleMode}
            className={`flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-lg border transition-colors mr-1 ${
              mode === 'edit'
                ? 'bg-emerald-600/20 border-emerald-500 text-emerald-200'
                : 'bg-slate-900 border-slate-800 text-slate-300 hover:text-white'
            }`}
            title={mode === 'edit' ? 'Switch to View mode (read-only)' : 'Switch to Edit mode'}
          >
            {mode === 'edit' ? <Pencil size={13} /> : <Eye size={13} />}
            {mode === 'edit' ? 'Edit' : 'View'}
          </button>

          <button
            onClick={() => setViewMode(viewMode === 'tree' ? 'split' : 'tree')}
            className="p-2 text-slate-400 hover:text-white rounded hover:bg-slate-800"
            title={viewMode === 'tree' ? 'Split view' : 'Tree only'}
          >
            {viewMode === 'tree' ? <Columns2 size={16} /> : <TreePine size={16} />}
          </button>
          <label className="p-2 text-slate-400 hover:text-white rounded hover:bg-slate-800 cursor-pointer" title="Import file">
            <Upload size={16} />
            <input type="file" accept="application/json,.json" onChange={handleFileUpload} className="hidden" />
          </label>
          <button onClick={() => setShowPaste(true)} className="p-2 text-slate-400 hover:text-white rounded hover:bg-slate-800" title="Paste JSON">
            <FileJson size={16} />
          </button>
          <button onClick={() => setShowDiff(true)} disabled={!hasChanges} className="p-2 text-slate-400 hover:text-amber-300 rounded hover:bg-slate-800 disabled:opacity-30 disabled:hover:bg-transparent" title="View diff">
            <GitCompareArrows size={16} />
          </button>
          <button onClick={handleReset} disabled={!hasChanges || readOnly} className="p-2 text-slate-400 hover:text-rose-300 rounded hover:bg-slate-800 disabled:opacity-30 disabled:hover:bg-transparent" title={readOnly ? 'Switch to Edit mode to reset' : 'Reset to original'}>
            <RotateCcw size={16} />
          </button>
          <div className="w-px h-5 bg-slate-800 mx-1" />
          <button onClick={handleCopy} className="p-2 text-slate-400 hover:text-white rounded hover:bg-slate-800" title="Copy JSON">
            {copied ? <Check size={16} className="text-emerald-400" /> : <Copy size={16} />}
          </button>
          <button onClick={handleDownload} className="p-2 text-slate-400 hover:text-white rounded hover:bg-slate-800" title="Download">
            <Download size={16} />
          </button>
        </div>
      </header>

      {/* Sub-toolbar */}
      <div className="flex-shrink-0 border-b border-slate-800 px-4 py-2 flex items-center gap-3 text-xs">
        <button onClick={expandAll} className="text-slate-400 hover:text-white">Expand all</button>
        <button onClick={collapseAll} className="text-slate-400 hover:text-white">Collapse all</button>
        {focusMode && query && (
          <span className="flex items-center gap-1 text-indigo-300">
            <Filter size={11} /> Focus on "{query}" — {matches.length} match{matches.length === 1 ? '' : 'es'}
          </span>
        )}
        {readOnly && (
          <span className="flex items-center gap-1 text-slate-400">
            <Eye size={11} /> View mode · editing disabled
          </span>
        )}
        <div className="flex-1" />
        {hasChanges && (
          <span className="text-amber-400 flex items-center gap-1">
            <span className="w-1.5 h-1.5 rounded-full bg-amber-400" /> Unsaved changes
          </span>
        )}
        <span className="text-slate-500">
          {Array.isArray(data) ? `${data.length} items` : typeof data === 'object' && data !== null ? `${Object.keys(data).length} keys` : getValueType(data)}
        </span>
      </div>

      {/* Body */}
      <main className={`flex-1 min-h-0 grid ${viewMode === 'split' ? 'grid-cols-2' : 'grid-cols-1'}`}>
        <div className="overflow-auto bg-slate-950 py-2">
          {visibleSet && matches.length === 0 ? (
            <div className="p-6 text-sm text-slate-500">No matches for "{query}".</div>
          ) : (
            <TreeNode
              nodeKey={''}
              value={data}
              path={[]}
              depth={0}
              expanded={expanded}
              setExpanded={setExpanded}
              onEdit={handleEdit}
              onDelete={handleDelete}
              onAddChild={handleAddChildRequest}
              onRenameKey={handleRenameKey}
              highlightPath={highlightPath}
              searchHighlight={searchPulse}
              readOnly={readOnly}
              visibleSet={visibleSet}
            />
          )}
        </div>
        {viewMode === 'split' && (
          <div className="border-l border-slate-800 flex flex-col min-h-0">
            {rawError && (
              <div className="flex-shrink-0 bg-rose-950/50 border-b border-rose-900 px-3 py-1.5 text-xs text-rose-300 flex items-center gap-2">
                <AlertCircle size={12} /> {rawError}
              </div>
            )}
            <Editor
              height="100%"
              language="json"
              theme="vs-dark"
              value={rawText}
              onChange={(v) => handleRawChange(v ?? '')}
              options={{ readOnly, minimap: { enabled: false }, fontSize: 13, tabSize: 2, wordWrap: 'on' }}
            />
          </div>
        )}
      </main>

      {/* Modals */}
      {showPaste && <PasteDialog onCancel={() => setShowPaste(false)} onImport={handleImport} />}
      {showDiff && <DiffDialogReal original={original} current={data} onClose={() => setShowDiff(false)} />}
      {addDialog && !readOnly && (
        <AddChildDialog
          parentValue={addDialog.parentValue}
          onCancel={() => setAddDialog(null)}
          onAdd={handleAddChildSubmit}
        />
      )}
    </div>
  )
}
