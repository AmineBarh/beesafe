/**
 * useVoiceInspection — Sequential voice form-filling hook for BeeSafe inspection forms.
 *
 * Flow per field:
 *   1. Speak the field label aloud (TTS, fr-FR)
 *   2. Start speech recognition after TTS finishes
 *   3. Parse the transcript with parseVoiceAnswer()
 *   4. Call the field's setter
 *   5. Advance to next field (skip if condition() === false)
 *   6. On last field, speak "Inspection terminée."
 *
 * Exports: { isRunning, currentFieldLabel, currentTranscript, startFlow, stopFlow }
 */

import { useState, useRef, useCallback } from 'react';
import { Platform } from 'react-native';
import * as Speech from 'expo-speech';
import {
  ExpoSpeechRecognitionModule,
  useSpeechRecognitionEvent,
} from 'expo-speech-recognition';

// ─────────────────────────────────────────────────────────────────────────────
// Pure parser
// ─────────────────────────────────────────────────────────────────────────────

const FRENCH_NUMBERS = {
  'zéro': 0, 'zero': 0,
  'un': 1, 'une': 1,
  'deux': 2,
  'trois': 3,
  'quatre': 4,
  'cinq': 5,
  'six': 6,
  'sept': 7,
  'huit': 8,
  'neuf': 9,
  'dix': 10,
  'onze': 11,
  'douze': 12,
};

/**
 * Strips accents from a string for fuzzy matching.
 * e.g. "Pré-essaimage" → "pre-essaimage"
 */
const normalize = (str) =>
  str
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();

/**
 * Pure function — converts a voice transcript to a typed value.
 *
 * @param {'number'|'yesno'|'option'|'multiselect'|'text'|'skip'} type
 * @param {string[]} [options]      - For option / multiselect types
 * @param {string}   transcript     - Raw transcript from STT
 * @returns {number|boolean|string|string[]|null}
 */
export function parseVoiceAnswer(type, options = [], transcript) {
  if (!transcript) return type === 'multiselect' ? [] : null;
  const raw = transcript.trim();
  const lower = raw.toLowerCase();

  switch (type) {
    case 'number': {
      // Try direct integer parse first ("3", "10")
      const direct = parseInt(raw, 10);
      if (!isNaN(direct)) return direct;
      // Try French word match
      for (const [word, val] of Object.entries(FRENCH_NUMBERS)) {
        if (lower === word || lower.includes(word)) return val;
      }
      return 0;
    }

    case 'yesno': {
      const YES = ['oui', 'yes', 'ouais', 'ok', 'bien', "d'accord", 'correct', 'affirmatif'];
      const NO  = ['non', 'no', 'nope', 'pas', 'négatif', 'negatif'];
      if (YES.some(w => lower.includes(w))) return true;
      if (NO.some(w => lower.includes(w))) return false;
      return null; // unrecognized — don't change field
    }

    case 'option': {
      const normRaw = normalize(raw);
      for (const opt of options) {
        if (normRaw.includes(normalize(opt))) return opt;
      }
      return null;
    }

    case 'multiselect': {
      const normRaw = normalize(raw);
      return options.filter(opt => normRaw.includes(normalize(opt)));
    }

    case 'text':
    default:
      return raw;
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Hook
// ─────────────────────────────────────────────────────────────────────────────

/**
 * @typedef {object} FieldDescriptor
 * @property {string}    label     - Spoken prompt (also shown in status bar)
 * @property {'number'|'yesno'|'option'|'multiselect'|'text'|'skip'} type
 * @property {string[]}  [options] - For option / multiselect
 * @property {Function}  setter    - React state setter (or special toggle fn for multiselect)
 * @property {Function}  [condition] - () => bool — skip field if false
 */

/**
 * @param {object} setters - All form field setters from InterventionFormModal
 * @returns {{ isRunning, currentFieldLabel, currentTranscript, startFlow, stopFlow }}
 */
export function useVoiceInspection({
  setCadresNourriture,
  setCadresVides,
  setCadresCouvain,
  setRemplacementCadre,
  setOeufsDuJour,
  setCellulesRoyales,
  setReineVue,
  setReineAction,
  setForceColonie,
  setCouvainRegulier,
  setComportement,
  setNbHausses,
  setNbCadresCorps,
  setGrilleReine,
  toggleNourrissement,  // array toggle, NOT setNourrissement
  setEssaimage,
  setDivision,
  setNouvelleRuche,
  setPresenceVaroa,
  setTraitement,
  setNbCadresHausse,
  setNotes,
}) {
  const [isRunning, setIsRunning] = useState(false);
  const [currentFieldLabel, setCurrentFieldLabel] = useState('');
  const [currentTranscript, setCurrentTranscript] = useState('');

  // Refs used by conditions to read the value *just set* within the same run
  const reineVueRef        = useRef(null);
  const divisionRef        = useRef(null);
  const presenceVaroaRef   = useRef(null);

  // Refs for flow control
  const indexRef    = useRef(0);
  const stoppedRef  = useRef(false);

  // ── Field queue ────────────────────────────────────────────────────────────
  // Built lazily inside startFlow so refs always reflect current run values.
  const buildQueue = useCallback(() => [
    {
      label: 'Nourriture ?',
      prompt: 'Nombre de cadres de nourriture ?',
      type: 'number',
      setter: (v) => setCadresNourriture(String(v)),
    },
    {
      label: 'Vides ?',
      prompt: 'Nombre de cadres vides ?',
      type: 'number',
      setter: (v) => setCadresVides(String(v)),
    },
    {
      label: 'Couvain ?',
      prompt: 'Nombre de cadres de couvain ?',
      type: 'number',
      setter: (v) => setCadresCouvain(String(v)),
    },
    {
      label: 'Remplacement de cadre ?',
      prompt: 'Remplacement de cadre ?',
      type: 'yesno',
      setter: setRemplacementCadre,
    },
    {
      label: 'Œufs du jour ?',
      prompt: 'Y a-t-il des œufs du jour ?',
      type: 'yesno',
      setter: setOeufsDuJour,
    },
    {
      label: 'Cellules royales ?',
      prompt: 'Présence de cellules royales ?',
      type: 'yesno',
      setter: setCellulesRoyales,
    },
    {
      label: 'Reine vue ?',
      prompt: 'La reine a-t-elle été vue ?',
      type: 'yesno',
      setter: (v) => {
        reineVueRef.current = v;
        setReineVue(v);
      },
    },
    {
      label: 'Action sur la reine ?',
      prompt: 'Quelle action sur la reine ?',
      type: 'option',
      options: ['Remplacement', 'Introduction'],
      setter: setReineAction,
      condition: () => reineVueRef.current === true,
    },
    {
      label: 'Force de la colonie ?',
      prompt: 'Quelle est la force de la colonie ?',
      type: 'option',
      options: ['Faible', 'Moyenne', 'Forte'],
      setter: setForceColonie,
    },
    {
      label: 'Couvain régulier ?',
      prompt: 'Le couvain est-il régulier ?',
      type: 'yesno',
      setter: setCouvainRegulier,
    },
    {
      label: 'Comportement ?',
      prompt: 'Quel est le comportement de la colonie ?',
      type: 'option',
      options: ['Calme', 'Agressive'],
      setter: setComportement,
    },
    {
      label: 'Hausses ?',
      prompt: 'Nombre de hausses ?',
      type: 'number',
      setter: (v) => setNbHausses(String(v)),
    },
    {
      label: 'Cadres corps ?',
      prompt: 'Nombre de cadres de corps ?',
      type: 'number',
      setter: (v) => setNbCadresCorps(String(v)),
    },
    {
      label: 'Grille à reine ?',
      prompt: 'Grille à reine présente ?',
      type: 'yesno',
      setter: setGrilleReine,
    },
    {
      label: 'Nourrissement ?',
      prompt: 'Type de nourrissement ?',
      type: 'multiselect',
      options: ['Sirop', 'Candy', 'Hausse pleine'],
      // multiselect: call toggleNourrissement for each matched option
      setter: (matched) => {
        matched.forEach(opt => toggleNourrissement(opt));
      },
    },
    {
      label: 'Essaimage ?',
      prompt: 'Signe d\'essaimage ?',
      type: 'yesno',
      setter: setEssaimage,
    },
    {
      label: 'Division ?',
      prompt: 'Y a-t-il eu division ?',
      type: 'yesno',
      setter: (v) => {
        divisionRef.current = v;
        setDivision(v);
      },
    },
    {
      label: 'Numéro nouvelle ruche ?',
      prompt: 'Quel est le numéro de la nouvelle ruche ?',
      type: 'number',
      setter: (v) => setNouvelleRuche(String(v)),
      condition: () => divisionRef.current === true,
    },
    {
      label: 'Présence de varroa ?',
      prompt: 'Présence de varroa ?',
      type: 'yesno',
      setter: (v) => {
        presenceVaroaRef.current = v;
        setPresenceVaroa(v);
      },
    },
    {
      label: 'Traitement ?',
      prompt: 'Quel traitement pour le varroa ?',
      type: 'text',
      setter: setTraitement,
      condition: () => presenceVaroaRef.current === true,
    },
    {
      label: 'Cadres de hausse ?',
      prompt: 'Nombre de cadres de hausse ?',
      type: 'number',
      setter: (v) => setNbCadresHausse(String(v)),
    },
    {
      label: 'Notes ?',
      prompt: 'Notes de fin d\'inspection ?',
      type: 'text',
      setter: setNotes,
    },
  // eslint-disable-next-line react-hooks/exhaustive-deps
  ], []);

  // ── STT result handler (wired via useSpeechRecognitionEvent) ────────────────
  // We store a mutable callback ref so we can always reference the latest queue/index
  const onResultRef = useRef(null);

  useSpeechRecognitionEvent('result', (event) => {
    if (onResultRef.current) onResultRef.current(event);
  });

  useSpeechRecognitionEvent('error', (event) => {
    console.warn('[Voice] STT error:', event.error, event.message);
    // Advance to next field even on error so the flow doesn't get stuck
    if (onResultRef.current) onResultRef.current({ results: [{ transcript: '' }] });
  });

  // ── Core field runner ──────────────────────────────────────────────────────
  const runField = useCallback((queue, idx) => {
    if (stoppedRef.current || idx >= queue.length) {
      // Flow finished
      Speech.speak('Inspection terminée.', { language: 'fr-FR' });
      setIsRunning(false);
      setCurrentFieldLabel('');
      setCurrentTranscript('');
      onResultRef.current = null;
      return;
    }

    const field = queue[idx];

    // Check condition — skip if condition returns false
    if (field.condition && field.condition() === false) {
      runField(queue, idx + 1);
      return;
    }

    setCurrentFieldLabel(field.label);
    setCurrentTranscript('');

    // 1. Speak the prompt (with full contextual prompt if provided, falling back to label)
    Speech.speak(field.prompt || field.label, {
      language: 'fr-FR',
      onDone: () => {
        if (stoppedRef.current) return;

        // 2. Start listening
        ExpoSpeechRecognitionModule.start({
          lang: 'fr-FR',
          interimResults: true,
          continuous: false,
          requiresOnDeviceRecognition: false,
        });

        // 3. Wire result handler
        onResultRef.current = (event) => {
          const transcript =
            event?.results?.[0]?.transcript ?? '';

          // Update live partial transcript display
          setCurrentTranscript(transcript);

          // Only finalise when the event is a final result (isFinal or last segment)
          const isFinal = event?.results?.[0]?.isFinal !== false;
          if (!isFinal) return;

          // Check if user wants to skip this field
          const lower = transcript.toLowerCase().trim();
          const norm = normalize(lower);
          const SKIP_WORDS = ['skip', 'passer', 'passe', 'suivant', 'suivante'];
          const isSkip = SKIP_WORDS.includes(lower) || SKIP_WORDS.includes(norm) ||
            (field.type !== 'text' && SKIP_WORDS.some(w => lower.includes(w) || norm.includes(w)));

          if (isSkip) {
            // Stop listening and advance immediately without modifying field
            ExpoSpeechRecognitionModule.stop();
            onResultRef.current = null;

            setTimeout(() => {
              if (!stoppedRef.current) {
                runField(queue, idx + 1);
              }
            }, 400);
            return;
          }

          // 4. Parse + set
          const value = parseVoiceAnswer(field.type, field.options ?? [], transcript);
          if (value !== null) {
            field.setter(value);
          }

          // 5. Stop listening and advance
          ExpoSpeechRecognitionModule.stop();
          onResultRef.current = null;

          // Small pause between fields for a natural feel (400 ms)
          setTimeout(() => {
            if (!stoppedRef.current) {
              runField(queue, idx + 1);
            }
          }, 400);
        };
      },
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ── Public API ─────────────────────────────────────────────────────────────
  const startFlow = useCallback(async () => {
    if (isRunning) return;

    // Reset condition refs for a fresh run
    reineVueRef.current      = null;
    divisionRef.current      = null;
    presenceVaroaRef.current = null;
    stoppedRef.current       = false;
    indexRef.current         = 0;

    // Request mic permission
    let granted = true;
    if (Platform.OS !== 'web') {
      const resp = await ExpoSpeechRecognitionModule.requestPermissionsAsync();
      granted = resp.granted;
    }
    if (!granted) {
      Speech.speak("Permission microphone refusée.", { language: 'fr-FR' });
      return;
    }

    setIsRunning(true);
    const queue = buildQueue();
    runField(queue, 0);
  }, [isRunning, buildQueue, runField]);

  const stopFlow = useCallback(() => {
    stoppedRef.current = true;
    onResultRef.current = null;
    Speech.stop();
    ExpoSpeechRecognitionModule.abort();
    setIsRunning(false);
    setCurrentFieldLabel('');
    setCurrentTranscript('');
  }, []);

  return { isRunning, currentFieldLabel, currentTranscript, startFlow, stopFlow };
}
