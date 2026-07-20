---
name: voice-dictation-rn
description: >
  Voice-to-form dictation system for React Native inspection forms using
  expo-speech-recognition. Covers the segment-based accumulation architecture,
  the useVoiceInspection hook contract, STT state machine, offline/on-device
  NLP field-detection rules, French (fr-FR) locale handling, and STT
  mishearing correction tables. Trigger on tasks involving voice input, speech
  recognition, form auto-fill, natural-language field extraction, French
  number parsing, or the InterventionFormModal component.
---

# Voice Dictation for React Native — BeeSafe Inspection Forms

## Overview

The system lets beekeepers speak freely in French while inspecting a hive:

> *"On a vu la reine, 10 cadres de couvain, pas de varroa, colonie forte…"*

When the user taps **Stop**, the entire accumulated transcript is parsed
on-device (no API calls, no LLM) and 20+ form fields are filled at once.

### Key Files

| File | Path | Role |
|---|---|---|
| `useVoiceInspection.js` | `hooks/useVoiceInspection.js` | All logic: STT lifecycle, text accumulation, NLP parser, field application |
| `InterventionFormModal.js` | `components/interventions/InterventionFormModal.js` | UI: voice banner, pulsing mic, all 20+ form state variables |
| `InterventionFormModal.js` | `components/InterventionFormModal.js` | Older/simpler copy (same pattern, fewer features) |

### Dependency

```
expo-speech-recognition  →  ExpoSpeechRecognitionModule, useSpeechRecognitionEvent
```

---

## Architecture: Segment-Based Dictation

The system does **NOT** parse field-by-field while the user speaks. Instead:

1. **Accumulate** all speech into a single running text string (`accumulatedTextRef`).
2. **On Stop** → parse the entire text at once via `extractFieldsFromText()`.
3. **Apply** all detected values to the form in one batch.

This design avoids mid-speech misclassification and allows cross-clause
context (e.g. *"10 cadres de couvain sur les 12"* sets both `cadresCouvain=10`
and `nbCadresCorps=12`).

### Accumulation Flow

```
STT result (interim)  →  interimBufferRef  (volatile, display-only)
STT result (final)    →  accumulatedTextRef += ". " + transcript
STT end event         →  flush interimBuffer into accumulated; restart STT
User taps Stop        →  parseAndApply(accumulatedTextRef.current)
```

**Filler filtering**: Segments matching `FILLER_ONLY_RE` (e.g. "euh", "hm",
"bah", "voilà", "alors", "bon") are silently discarded — never added to the
accumulated text.

---

## `useVoiceInspection` Hook Contract

### Input (setters object)

The hook receives an object containing React state setters from the parent
form. It never reads form state — only writes.

```js
useVoiceInspection({
  // Numeric fields (receive string values)
  setCadresNourriture, setCadresVides, setCadresCouvain,
  setNbHausses, setNbCadresCorps, setNbCadresHausse,

  // Boolean fields (receive true/false)
  setRemplacementCadre, setOeufsDuJour, setCellulesRoyales,
  setReineVue, setCouvainRegulier, setGrilleReine,
  setEssaimage, setDivision, setPresenceVaroa,

  // Enum fields (receive string values)
  setReineAction,    // "Remplacement" | "Introduction"
  setForceColonie,   // "Faible" | "Moyenne" | "Forte"
  setComportement,   // "Calme" | "Agressive"

  // Multi-select (called per-option)
  toggleNourrissement,  // "Sirop" | "Candy" | "Hausse pleine"

  // Free-text fields (receive string)
  setNouvelleRuche, setTraitement, setNotes,
})
```

### Output

```js
const { isRunning, currentFieldLabel, currentTranscript, startFlow, stopFlow }
  = useVoiceInspection(setters);
```

| Return value | Type | Description |
|---|---|---|
| `isRunning` | `boolean` | Whether the STT engine is actively listening |
| `currentFieldLabel` | `string` | Summary of filled fields, or listening prompt |
| `currentTranscript` | `string` | Live preview of accumulated + interim text |
| `startFlow` | `() => void` | Requests mic permission, starts STT, starts watchdog |
| `stopFlow` | `() => void` | Aborts STT, parses text, fills form, resets state |

---

## State Machine

The hook operates as a 3-state machine driven by `stoppedRef` and `isRunning`:

```
                 startFlow()
    ┌──────────┐ ──────────► ┌───────────────┐
    │  IDLE    │             │  LISTENING    │
    │          │ ◄────────── │               │
    └──────────┘  stopFlow() │  STT active   │
                             │  accumulating │
                             └──────┬────────┘
                                    │ OS silence / error
                                    ▼
                             ┌───────────────┐
                             │  RESTARTING   │
                             │  50-300ms gap │
                             │  then → LISTENING
                             └───────────────┘
```

### State: IDLE (`stoppedRef = true`, `isRunning = false`)
- Banner shows "Dicter l'inspection" button.
- No STT engine running. No timers active.

### State: LISTENING (`stoppedRef = false`, `isRunning = true`)
- Banner shows pulsing mic + live transcript + "Arrêter" button.
- STT engine actively sending `result` events.
- `accumulatedTextRef` grows with each final segment.
- Watchdog interval (every 2s) monitors for engine death.

### State: RESTARTING (transient, `stoppedRef = false`, `isRunning = true`)
- OS has ended the STT session (silence cutoff).
- `interimBufferRef` flushed into `accumulatedTextRef`.
- `setTimeout` of 50ms (normal) or 300ms (after error) before calling
  `startRecognition()` again.
- User-visible state is identical to LISTENING (seamless).

### Watchdog

Every 2 seconds, checks `Date.now() - lastActivityRef`. If > 4 seconds with
no `start` or `result` event, the engine is considered dead:
- Force-abort via `ExpoSpeechRecognitionModule.abort()`.
- Retry `startRecognition()` after 200ms.

---

## Entry Points (How Voice Starts)

1. **Manual tap**: Amber banner button → `startFlow()`.
2. **Auto-start prop**: `autoStartVoice={true}` on `InterventionFormModal` →
   `startFlow()` called after 300ms delay when modal becomes visible.
3. **Hardware shortcut**: `DeviceEventEmitter` listener for
   `onHardwareButtonDoublePress` with `button === 'volume_down'` →
   toggles `startFlow()` / `stopFlow()`.

---

## Offline NLP: Field Detection Rules

All parsing runs 100% on-device via `extractFieldsFromText()`. No network
calls, no LLM — pure regex pattern matching.

### Pipeline

```
rawText
  → normalize()          Strip accents + lowercase
  → splitClauses()       Break into atomic assertions
  → per-clause matching  Regex + negation + number extraction
  → result object        { fieldName: value, ... }
```

### `normalize(str)`

```js
str.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim()
// "Œufs du Jour" → "oeufs du jour"
// "très forte"   → "tres forte"
```

### `splitClauses(text)`

Breaks unpunctuated STT output into independent assertions using 10+ rules:

| Rule | Pattern | Example |
|---|---|---|
| Punctuation | `[.,;!?]` → `,` | Standard sentence breaks |
| Negation intro | `pas d'`/`pas de` | "pas de varroa" starts new clause |
| Contraction negation | `n'avons`, `n'ont`, `on n'` | "on n'a pas vu" |
| Adversatives | `mais`, `cependant`, `par contre` | Topic change |
| New observation | `avec un/une`, `ainsi que`, `de plus` | "de plus on a vu" |
| Spoken transitions | `ensuite`, `donc`, `puis`, `d'abord` | Enumeration |
| Action markers | `on a ajouté`, `nous ajoutons` | Action verbs |
| Digit + field keyword | `7 cadres` | Number before field word |
| Comparatives | `moins développé`, `plus forte` | Comparison phrases |
| Subject transitions | `on a`, `on note`, `nous observons` | New speaker clause |

### Detection Rules Table

#### Boolean Fields

| Field | Positive match | Negative → `false` |
|---|---|---|
| `oeufsDuJour` | `/\boeufs?\b/` or `couvain du jour` | `hasNeg(clause)` |
| `cellulesRoyales` | `/\bcellules?\s*royales?\b/` | `hasNeg(clause)` |
| `reineVue` | `reine` + sight verb (`vu`, `aperçu`, `trouvé`…) | `hasNeg(clause)` |
| `couvainRegulier` | `COUVAIN_RE` + `régulier` | `irrégulier` or `hasNeg` |
| `remplacementCadre` | `remplac` + `cadre` (NOT `reine`) | `hasNeg(clause)` |
| `grilleReine` | `grille` + `reine` | `hasNeg(clause)` |
| `essaimage` | `/\bessaim/` | `hasNeg(clause)` |
| `division` | `/\bdivisi/` | `hasNeg(clause)` |
| `presenceVaroa` | `VARROA_RE` | `hasNeg(clause)` |

#### Enum Fields

| Field | Values | Detection |
|---|---|---|
| `forceColonie` | `"Forte"` | `forte`, `très forte`, `bonne forme`, `en forme` |
| | `"Moyenne"` | `moyenne` |
| | `"Faible"` | `faible` |
| `comportement` | `"Calme"` | `calme` |
| | `"Agressive"` | `agressive`, `agressif`, `énervé` |
| `reineAction` | `"Remplacement"` | `remplac` + `reine` context |
| | `"Introduction"` | `introduc` + `reine` context |

#### Numeric Fields

| Field | Strategy | Key detail |
|---|---|---|
| `cadresCouvain` | Prefix regex: `NUM + cadres + de? + COUVAIN_RE` | Number must precede "cadres de couvain" |
| `cadresVides` | `extractNum()` when clause has `vides?` | First number in clause |
| `cadresNourriture` | `extractNum()` when clause has `nourriture` | First number in clause |
| `nbHausses` | `extractNumNear(clause, 'hausse')` | Closest number to "hausse" keyword |
| `nbCadresCorps` | `extractNumNear(clause, 'corps')` when `cadre` present | Also set by "sur les N" pattern |
| `nbCadresHausse` | `extractNumNear(clause, 'hausse')` when `cadres de hausse` | Requires explicit "cadres de hausse" |

**`extractNumNear(clause, keyword)`**: Finds all numbers (digits + French words),
locates the keyword position, returns the number with minimum word-distance.
Prevents *"10 cadres de couvain sur 12 cadres corps"* from assigning 10 to corps.

#### Multi-select Field

| Field | Options | Detection |
|---|---|---|
| `nourrissement` | `"Sirop"` | `sirop` + !hasNeg |
| | `"Candy"` | `candy` or `candi` + !hasNeg |
| | `"Hausse pleine"` | `hausse pleine` + !hasNeg |

#### Free-text Fields

| Field | Detection | Value extraction |
|---|---|---|
| `traitement` | `traite` keyword + !hasNeg | Text after `traitement/traite/traiter + à/au/avec/par` |
| `nouvelleRuche` | `nouvelle ruche` | First number in clause; also sets `division = true` |
| `notes` | Clauses matching NO known field | Appended as `• bullet` lines; deduplicated via `notesSetRef` |

#### Special Hausse Logic

The `nbHausses` rule has special handling for "adding" vs "not adding":

```
"on a ajouté une hausse" + !hasNeg  →  nbHausses = 1
"nous n'ajoutons pas de hausse"     →  (skipped, don't overwrite)
"pas de hausse"                     →  nbHausses = 0 (only if not already set)
```

---

## French Locale Handling

### STT Configuration

```js
ExpoSpeechRecognitionModule.start({
  lang: 'fr-FR',
  addsPunctuation: true,    // OS-dependent, helps splitClauses
  continuous: true,         // OS-dependent, reduces silence cutoffs
  requiresOnDeviceRecognition: false,  // allows cloud STT for accuracy
})
```

### Accent Normalization

All matching runs on `normalize(text)` — accents are stripped via NFD
decomposition before any regex test:

```
"très"    → "tres"
"régulier" → "regulier"
"élevé"   → "eleve"
"œufs"    → "oeufs"  (via NFD)
```

### French Number Words

The parser handles numbers 0–30 as spoken French words:

| Word | Value | Word | Value |
|---|---|---|---|
| `zéro` | 0 | `onze` | 11 |
| `un/une` | 1 | `douze` | 12 |
| `deux` | 2 | `treize` | 13 |
| `trois` | 3 | `quatorze` | 14 |
| `quatre` | 4 | `quinze` | 15 |
| `cinq` | 5 | `seize` | 16 |
| `six` | 6 | `dix-sept` | 17 |
| `sept` | 7 | `dix-huit` | 18 |
| `huit` | 8 | `dix-neuf` | 19 |
| `neuf` | 9 | `vingt` | 20 |
| `dix` | 10 | `trente` | 30 |

Compound numbers are sorted longest-first to prevent `"dix"` from matching
inside `"dix-sept"`. Hyphens are matched optionally (`[-\s]?`).

### French Negation

`hasNeg()` detects: `pas`, `non`, `aucun`, `aucune`, `sans`, `jamais`, `ni`.

### French Filler Sounds

`FILLER_ONLY_RE` discards: `euh`, `hm`, `hum`, `ah`, `oh`, `bah`, `ben`,
`hein`, `voilà`, `alors`, `bon`, `donc`, `pff`, `bof`, `oups`.

---

## STT Mishearing Corrections

Domain-specific terms that STT engines consistently mis-transcribe:

### "Couvain" (brood) → `COUVAIN_RE`

```regex
/\b(couvain|couvent|cousin|couvin|couvant)\b/
```

| STT output | Actual word | Phonetic reason |
|---|---|---|
| `cousin` | couvain | /kuzɛ̃/ ≈ /kuvɛ̃/ |
| `couvent` | couvain | /kuvɑ̃/ ≈ /kuvɛ̃/ |
| `couvin` | couvain | Direct phonetic variant |
| `couvant` | couvain | Present participle of "couver" |

### "Varroa" (mite) → `VARROA_RE`

```regex
/\b(varr?o[ia]s?|varo|overwatchs?|overwats?|overwashs?)\b/i
```

| STT output | Actual word | Notes |
|---|---|---|
| `varo`, `varoi` | varroa | Missing letters |
| `overwatch` | varroa | English STT fallback mishearing |
| `overwash` | varroa | Phonetic similarity |

### "Reine" (queen)

STT sometimes produces `"ruche"` (hive) when the beekeeper says `"reine"`.
The parser accepts both when combined with a sight verb.

---

## UI Integration Notes

### Voice Banner States

The `InterventionFormModal` renders two banner modes:

**Idle**: Amber button (`#FEF3C7` background) with mic icon + "Dicter
l'inspection" + subtitle hint.

**Active**: Amber status bar (`#FDE68A`) with:
- Pulsing mic icon (Animated.loop, scale 1→1.25→1 every 600ms)
- `currentFieldLabel`: summary of detected fields
- `currentTranscript`: live preview of accumulated speech
- "Arrêter" stop button

### Setters Wiring

The modal owns all 20+ `useState` calls and passes their setters into the
hook. The hook stores setters in a ref (`settersRef`) that is updated on every
render to avoid stale closures.

```js
const settersRef = useRef(setters);
settersRef.current = setters; // always fresh
```

### Unrecognized Notes

Clauses that match no known field pattern are:
1. Filtered to remove filler fragments (single words, orphan prepositions,
   relative pronoun starters, stutter fragments).
2. Capitalized and appended to the Notes field as `• bullet` lines.
3. Deduplicated across multiple parse passes via `notesSetRef` (a `Set`).

---

## Adding New Fields

To add a new voice-detectable field:

1. **Add state** in `InterventionFormModal`: `const [myField, setMyField] = useState(null);`
2. **Pass setter** into `useVoiceInspection({ ..., setMyField })`.
3. **Add detection rule** in `extractFieldsFromText()`:
   ```js
   if (/\bmy_keyword\b/.test(c)) {
     result.myField = !hasNeg(c);
   }
   ```
4. **Add to `applyFields()`**:
   ```js
   if (detected.myField !== undefined) {
     s.setMyField(detected.myField);
     filled.set('myField', detected.myField);
   }
   ```
5. **Add to `FIELD_LABELS`** for summary display:
   ```js
   myField: (v) => `Mon champ: ${v ? 'Oui' : 'Non'}`,
   ```
6. **Add to the "matched" check** in the notes-collection loop to prevent the
   clause from also being dumped into Notes.

---

## Testing

`extractFieldsFromText` is a pure function exported from the hook file.
It can be unit-tested directly without any React or STT dependency:

```js
import { extractFieldsFromText } from '../hooks/useVoiceInspection';

expect(extractFieldsFromText("on a vu la reine, 10 cadres de couvain"))
  .toEqual({ reineVue: true, cadresCouvain: 10 });

expect(extractFieldsFromText("pas de varroa, colonie forte, calme"))
  .toEqual({ presenceVaroa: false, forceColonie: 'Forte', comportement: 'Calme' });
```
