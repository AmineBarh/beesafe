/**
 * useVoiceInspection — Natural-language voice form-filling for BeeSafe inspections.
 *
 * The beekeeper speaks freely, e.g.:
 *   "On a vu la reine, 10 cadres de couvain, pas de varroa, colonie forte..."
 * and the form fills itself when the user taps Stop.
 *
 * Architecture:
 *   1. Start continuous speech recognition (fr-FR)
 *   2. On each final transcript segment → accumulate the full text
 *   3. Show a running live transcript in the banner
 *   4. On recognition 'end' → restart (keeps listening until user taps Stop)
 *   5. On Stop → parse the ENTIRE accumulated text and fill all form fields at once
 *
 * Exports: { isRunning, currentFieldLabel, currentTranscript, startFlow, stopFlow }
 */

import { useState, useRef, useCallback, useEffect } from 'react';
import { Platform } from 'react-native';
import {
  ExpoSpeechRecognitionModule,
  useSpeechRecognitionEvent,
} from 'expo-speech-recognition';

// ─────────────────────────────────────────────────────────────────────────────
// French number words
// ─────────────────────────────────────────────────────────────────────────────

const FRENCH_NUMBERS = {
  'zero': 0, 'zero': 0,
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
  'treize': 13,
  'quatorze': 14,
  'quinze': 15,
  'seize': 16,
  'dix-sept': 17,
  'dix-huit': 18,
  'dix-neuf': 19,
  'vingt': 20,
  'trente': 30,
};

/**
 * STT commonly mishears "couvain" (French: brood) as phonetically similar words.
 * In a beekeeping context these are always mishearings of "couvain":
 *   "cousin"  (/kuzɛ̃/) — sounds like /kuvɛ̃/
 *   "couvent" (/kuvɑ̃/) — almost identical pronunciation
 *   "couvin"  — another common STT output
 *   "couvant" — present participle of "couver"
 */
const COUVAIN_RE = /\b(couvain|couvent|cousin|couvin|couvant)\b/;

/**
 * Phonetic variants and common STT mishearings of the French word "varroa" (e.g. "overwatch", "overwash", "overwat")
 */
const VARROA_RE = /\b(varr?o[ia]s?|varo|overwatchs?|overwats?|overwashs?)\b/i;

/**
 * Filler sounds or thinking phrases that commonly cause STT to finish a segment
 * when the user is just pausing to think. We detect these to restart the silence
 * timer without adding them to the accumulated transcript.
 */
const FILLER_ONLY_RE = /^\s*(h?eu+h*|h?e+h*|hm+|hum+|uh+|ah+|oh+|bah|ben|hein|voila|alors|bon|donc|pfff*|mh+|bof|oups)\s*$/i;


// ─────────────────────────────────────────────────────────────────────────────
// Text helpers
// ─────────────────────────────────────────────────────────────────────────────

/** Strip accents + lowercase for fuzzy matching */
const normalize = (str) =>
  str
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();

/** Does this clause contain a negation word? */
const hasNeg = (clause) =>
  /\b(pas|non|aucun|aucune|sans|jamais|ni)\b/.test(clause);

/** Extract the first number (digit or French word) from a clause */
function extractNum(clause) {
  // Digits first — "10", "3"
  const d = clause.match(/\b(\d+)\b/);
  if (d) return parseInt(d[1], 10);

  // French word numbers — longest match first to avoid "dix" matching inside "dix-sept"
  const sorted = Object.entries(FRENCH_NUMBERS).sort((a, b) => b[0].length - a[0].length);
  for (const [word, val] of sorted) {
    if (new RegExp(`\\b${word.replace('-', '[-\\s]?')}\\b`).test(clause)) return val;
  }
  return undefined;
}

/**
 * Extract the number CLOSEST (in word distance) to a given keyword in the clause.
 * Prevents "dix cadres de couvain ... une hausse" from assigning 10 to hausse.
 */
function extractNumNear(clause, keyword) {
  // Find all numbers (digit or French word) with their positions
  const candidates = [];

  // Digit matches
  for (const m of clause.matchAll(/\b(\d+)\b/g)) {
    candidates.push({ val: parseInt(m[1], 10), pos: m.index });
  }

  // French word number matches
  const sorted = Object.entries(FRENCH_NUMBERS).sort((a, b) => b[0].length - a[0].length);
  for (const [word, val] of sorted) {
    const re = new RegExp(`\\b${word.replace('-', '[-\\s]?')}\\b`, 'g');
    for (const m of clause.matchAll(re)) {
      // Don't re-add if already found as digit at same position
      if (!candidates.some((c) => Math.abs(c.pos - m.index) < 3)) {
        candidates.push({ val, pos: m.index });
      }
    }
  }

  if (candidates.length === 0) return undefined;

  // Find keyword position
  const kwMatch = clause.search(new RegExp(`\\b${keyword}\\b`));
  if (kwMatch === -1) return candidates[0].val; // fallback: first number

  // Return value of candidate with smallest distance to keyword
  candidates.sort((a, b) => Math.abs(a.pos - kwMatch) - Math.abs(b.pos - kwMatch));
  return candidates[0].val;
}

// ─────────────────────────────────────────────────────────────────────────────
// Natural-language field extractor
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Split text into independent clauses so negation / numbers don't bleed across.
 * Works even when STT returns NO punctuation — splits on spoken transitions too.
 *
 * Key insight: "pas de X" almost always starts a NEW negative assertion.
 * "mais", "avec", "n'avons" etc. separate topics in conversational French.
 */
function splitClauses(text) {
  return text
    // 1. Standard punctuation → comma
    .replace(/[.,;!?]/g, ',')
    // 2. Negation introductions — "pas de/d'" always starts a new (negative) clause
    .replace(/(?<![a-z])pas\s+d['\u2019e]/g, ', pas d')
    // 3. Contraction negations: "nous n'", "on n'", "il n'y a pas", "n'avons"
    .replace(/\b(nous\s+n['\u2019]|on\s+n['\u2019]|il\s+n['\u2019]y\s+a\s+(?:pas|plus)|n['\u2019]avons|n['\u2019]ont|n['\u2019]a\s+pas)\b/g, ', $1')
    // 4. Adversative / topic-change words
    .replace(/\b(mais(?:\s+il\s+y\s+a|\s+on|\s+nous)?|cependant|pourtant|par\s+contre|toutefois)\b/g, ',')
    // 5. New observation markers: "avec un/une", "ainsi que", "de plus"
    .replace(/\b(avec\s+un[e]?\s+couvain|avec\s+(?:aussi|en\s+plus)|de\s+plus|ainsi\s+que|et\s+(?:aussi|on\s+a|nous\s+avons|on\s+note|on\s+observe))\b/g, ',')
    // 6. Known spoken transition words
    .replace(/\b(ensuite|d'apres|apres\s+ca|voila|donc|egalement|puis(?:\s+on)?|alors\s+on|premierement|deuxiemement|d'abord)\b/g, ',')
    // 7. Action markers (ajout de hausse, etc.)
    .replace(/\b((?:nous|on)\s+(?:n['\u2019])?ajoutons|(?:nous|on)\s+(?:n['\u2019])?ajoute(?:rons)?|on\s+(?:n['\u2019])?a\s+(?:ajoute|mis|pose)|nous\s+n['\u2019]ajoutons)\b/g, ', $1')
    // 8. Digit followed by field keyword → start of a new structured clause
    //    e.g. "moins développé que les deux premières 7 cadre de couvain" → split before "7"
    .replace(/([a-z])\s+(\d+)\s+(cadres?|hausses?|corps)\b/g, '$1, $2 $3')
    // 9. Comparative observations — always start a new clause
    //    "moins développé(e) que", "plus développé(e) que", "moins peuplée", "moins forte", etc.
    .replace(/\b(moins\s+(?:developp|forte|important|active|peupl|bonne|nombreus)|plus\s+(?:developp|forte|important|active|peupl|bonne|nombreus))/g, ', $1')
    // 10. Spoken description boundaries / new observations / subject transitions
    .replace(/\b(on\s+(?:a|note|observe|apercoit|voit)|nous\s+(?:avons|notons|observons|apercevons|voyons))\b/gi, ', $1')
    .replace(/\b(moins\s+de|plus\s+de)\b/gi, ', $1')
    .replace(/\b(tres\s+bien|bien\s+construit|assez\s+bien)\b/gi, ', $1')
    .replace(/\b((?:couvain|couvent|cousin|couvin|couvant)\s+(?:du\s+|le\s+|de\s+)?jour)\b/gi, ', $1')
    .replace(/\b((?:tres\s+)?(?:calme|agressive|agressif|enerve|douce))\b/gi, ', $1')
    .replace(/\b(des\s+abeilles|les\s+abeilles|beaucoup\s+de\s+cellules|des\s+cellules|surement|parce\s+qu[e\u2019']|car)\b/gi, ', $1')
    .split(/\s*,+\s*/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * Extracts all detectable form-field values from free-form French text.
 *
 * @param {string} rawText – raw transcript from speech recognition
 * @returns {object} partial form state, e.g. { oeufsDuJour: true, cadresCouvain: 10 }
 */
export function extractFieldsFromText(rawText) {
  if (!rawText?.trim()) return {};

  const full = normalize(rawText);
  const clauses = splitClauses(full);
  const result = {};

  for (const c of clauses) {
    // ── Œufs du jour ──────────────────────────────────────────────
    // "oeufs du jour", "oeufs", AND "couvain du jour" (beekeepers use both)
    // Also catches STT variants: "cousin du jour", "couvent du jour"
    if (/\boeufs?\b/.test(c) || /\b(couvain|couvent|cousin|couvin|couvant)\s+(du\s+|le\s+|de\s+)?jour\b/.test(c)) {
      result.oeufsDuJour = !hasNeg(c);
    }

    // ── Cellules royales ──────────────────────────────────────────
    if (/\bcellules?\s*royales?\b/.test(c)) {
      result.cellulesRoyales = !hasNeg(c);
    }

    // ── Reine vue / aperçue ───────────────────────────────────────
    // Note: STT sometimes mishears "reine" (queen) as "ruche" (hive) — we accept both
    if (/\b(reine|ruche)\b/.test(c) && /\b(vu|vue|apercu|apercue|observe|observee|repere|reperee|trouve|trouvee|voir|voit)\b/.test(c)) {
      result.reineVue = !hasNeg(c);
    }
    // "on n'a pas vu la reine" or "pas vu la reine"
    if (/\b(vu|vue|apercu|apercue|voir)\b/.test(c) && /\b(reine|ruche)\b/.test(c) && hasNeg(c)) {
      result.reineVue = false;
    }

    // ── Reine action (Remplacement / Introduction) ────────────────
    // Only if "reine" context (to avoid collision with "remplacement de cadre")
    if (/\breine\b/.test(c)) {
      if (/\bremplac/.test(c)) result.reineAction = 'Remplacement';
      if (/\bintroduc/.test(c)) result.reineAction = 'Introduction';
    }

    // ── Couvain régulier ────────────────────────────────────────────
    // Accept STT variants of "couvain": couvent, cousin, couvin, couvant
    if (COUVAIN_RE.test(c) && /\b(regulier|reguliere|reguliers)\b/.test(c)) {
      result.couvainRegulier = !hasNeg(c);
    }
    if (COUVAIN_RE.test(c) && /\b(irregulier|irreguliere)\b/.test(c)) {
      result.couvainRegulier = false;
    }

    // ── Remplacement de cadre ─────────────────────────────────────
    // Make sure "reine" is NOT in the clause (to avoid collision)
    if (/\bremplac/.test(c) && /\bcadre\b/.test(c) && !/\breine\b/.test(c)) {
      result.remplacementCadre = !hasNeg(c);
    }

    // ── Force de la colonie ───────────────────────────────────────
    if (/\b(forte|tres\s*(forte|bonne))\b/.test(c) && !/\bodeur\b/.test(c)) {
      result.forceColonie = 'Forte';
    }
    // "bonne forme", "bonne santé", "en forme", "très bonne forme"
    if (/\b(bonne\s*(forme|sante)|en\s+forme)\b/.test(c) && !/\bodeur\b/.test(c)) {
      result.forceColonie = 'Forte';
    }
    if (/\bmoyenne\b/.test(c)) {
      result.forceColonie = 'Moyenne';
    }
    if (/\bfaible\b/.test(c)) {
      result.forceColonie = 'Faible';
    }

    // ── Comportement ──────────────────────────────────────────────
    if (/\bcalme\b/.test(c)) {
      result.comportement = 'Calme';
    }
    if (/\b(agressive|agressif|aggressive|agressives|enerve|enervee)\b/.test(c)) {
      result.comportement = 'Agressive';
    }

    // ── Grille à reine ────────────────────────────────────────────
    if (/\bgrille\b/.test(c) && /\breine\b/.test(c)) {
      result.grilleReine = !hasNeg(c);
    }

    // ── Essaimage ─────────────────────────────────────────────────
    if (/\bessaim/.test(c)) {
      result.essaimage = !hasNeg(c);
    }

    // ── Division ──────────────────────────────────────────────────
    if (/\bdivisi/.test(c)) {
      result.division = !hasNeg(c);
    }

    // ── Présence de varroa ────────────────────────────────────────
    // STT often outputs "varroi", "varo", "varoi", "varois" etc.
    if (VARROA_RE.test(c)) {
      result.presenceVaroa = !hasNeg(c);
    }

    // ── Cellules mâles ───────────────────────────────────────────
    // STT often drops the final 's': "cellules mal" instead of "cellules mâles"
    if (/\bcellules?\s*m[ao][ls]e?s?\b/.test(c)) {
      if (/\b(beaucoup|trop|plein|enormement|nombreux|nombreuses)\b/.test(c)) {
        result.cellulesMales = 'Beaucoup';
      } else if (/\b(moins|peu|quelques|rare)\b/.test(c) || hasNeg(c)) {
        result.cellulesMales = 'Peu';
      } else {
        result.cellulesMales = 'Présent';
      }
    }

    // ── Nourrissement (multiselect — accumulate) ──────────────────
    if (/\bsirop\b/.test(c) && !hasNeg(c)) {
      result.nourrissement = result.nourrissement || [];
      if (!result.nourrissement.includes('Sirop')) result.nourrissement.push('Sirop');
    }
    if (/\b(candy|candi)\b/.test(c) && !hasNeg(c)) {
      result.nourrissement = result.nourrissement || [];
      if (!result.nourrissement.includes('Candy')) result.nourrissement.push('Candy');
    }
    if (/\bhausse\s+pleine\b/.test(c) && !hasNeg(c)) {
      result.nourrissement = result.nourrissement || [];
      if (!result.nourrissement.includes('Hausse pleine')) result.nourrissement.push('Hausse pleine');
    }

    // ── Number fields — extract number near keyword ───────────────

    // Cadres de couvain — require the NUMBER to appear BEFORE "cadres de couvain".
    // This prevents "un cadre d'embassy" from stealing the count via proximity.
    // Also accept STT variants of "couvain": couvent, cousin, couvin, couvant
    {
      const NUM_PAT = '(?:\\d+|zero|un|une|deux|trois|quatre|cinq|six|sept|huit|neuf|dix|onze|douze|treize|quatorze|quinze|seize|vingt|trente)';
      const COUVAIN_PAT = '(?:couvain|couvent|cousin|couvin|couvant)';
      const prefixRe = new RegExp('\\b(' + NUM_PAT + ')\\s+cadres?\\s+(?:de\\s+|avec\\s+du\\s+|avec\\s+|contenant\\s+du\\s+)?' + COUVAIN_PAT + '\\b');
      const prefixMatch = c.match(prefixRe);
      if (prefixMatch) {
        const raw = prefixMatch[1];
        const n = /\d/.test(raw) ? parseInt(raw, 10) : FRENCH_NUMBERS[raw];
        if (n !== undefined) {
          result.cadresCouvain = n;

          // Check for "sur les Y" / "sur Y" to get total corps frames
          const surRe = new RegExp('\\bsur\\s+(?:les\\s+)?(' + NUM_PAT + ')\\b');
          const surMatch = c.match(surRe);
          if (surMatch) {
            const rawSur = surMatch[1];
            const surVal = /\d/.test(rawSur) ? parseInt(rawSur, 10) : FRENCH_NUMBERS[rawSur];
            if (surVal !== undefined) result.nbCadresCorps = surVal;
          }
        }
      }
    }

    // Cadres vides
    if (/\bvides?\b/.test(c)) {
      const n = extractNum(c);
      if (n !== undefined) result.cadresVides = n;
    }

    // Cadres de nourriture
    if (/\bnourriture\b/.test(c)) {
      const n = extractNum(c);
      if (n !== undefined) result.cadresNourriture = n;
    }

    // Nombre de hausses (but NOT "hausse pleine" which is nourrissement)
    if (/\bhausses?\b/.test(c) && !/\bpleine\b/.test(c)) {
      // If the clause mentions ADDING a hausse without negation → set 1
      // IMPORTANT: check hasNeg so "nous n'ajoutons pas de hausse" is NOT counted
      if (/\b(ajout|ajoute|ajoutons|ajoutant|ajouter|mis|mise|mets|pose|posee|poser|posons)\b/.test(c) && !hasNeg(c)) {
        result.nbHausses = 1;
      } else if (/\b(ajout|ajoute|ajoutons|ajoutant|ajouter|mis|mise|mets|pose|posee|poser|posons)\b/.test(c) && hasNeg(c)) {
        // "nous n'ajoutons pas de hausse" → explicitly no hausse
        // don't overwrite if already set
      } else if (hasNeg(c)) {
        // "pas de hausse", "n'avons pas de hausse" → STT mishearing of "n'ajoutons pas"
        // Only set 0 if nobody has set nbHausses yet
        if (result.nbHausses === undefined) result.nbHausses = 0;
      } else {
        const n = extractNumNear(c, 'hausse');
        if (n !== undefined) result.nbHausses = n;
      }
    }

    // Cadres de corps
    if (/\bcorps\b/.test(c) && /\bcadre/.test(c)) {
      const n = extractNumNear(c, 'corps');
      if (n !== undefined) result.nbCadresCorps = n;
    }

    // Cadres de hausse (récolte) — only match if EXPLICITLY "cadres de hausse"
    // NOT just any clause with both "cadre" and "hausse" (too prone to false positives)
    if (/\bcadres?\s*(de\s+)?hausse\b/.test(c)) {
      const n = extractNumNear(c, 'hausse');
      if (n !== undefined) result.nbCadresHausse = n;
    }

    // ── Traitement (free text after keyword) ──────────────────────
    if (/\btraite/.test(c) && !hasNeg(c)) {
      result.presenceVaroa = true; // implies varroa if mentioning treatment
      const match = c.match(/(?:traitement|traite|traiter)\s+(?:a\s+|au\s+|avec\s+|par\s+)?(.+)/);
      if (match && match[1].trim().length > 1) {
        result.traitement = match[1].trim();
      }
    }

    // ── Nouvelle ruche (number after keyword) ─────────────────────
    if (/\bnouvelle\s+ruche\b/.test(c)) {
      result.division = true; // implies division
      const n = extractNum(c);
      if (n !== undefined) result.nouvelleRuche = String(n);
    }
  }

  // ── Collect clauses that didn't match any known field (→ Notes) ──────────
  //
  // A clause is "unmatched" if none of the field-detection patterns fired on it.
  // We then filter out pure navigation/filler phrases to only keep meaningful ones.
  const notesClauses = [];
  for (const c of clauses) {
    const matched =
      /\boeufs?\b/.test(c) ||
      /\b(couvain|couvent|cousin|couvin|couvant)\s+(du\s+|le\s+|de\s+)?jour\b/.test(c) ||
      /\bcellules?\s*royales?\b/.test(c) ||
      // reine/ruche ONLY counts as matched when paired with a sight verb
      (/\b(reine|ruche)\b/.test(c) && /\b(vu|vue|apercu|apercue|voir|repere|trouve|observe)\b/.test(c)) ||
      // reine alone (for action/grille context) but NOT ruche alone
      (/\breine\b/.test(c) && !/\b(reine|ruche)\b/.test(c.replace(/reine/g, ''))) ||
      (COUVAIN_RE.test(c) && /\b(regulier|irregulier|reguliere|irreguliere)\b/.test(c)) ||
      /\b(forte|tres\s*(forte|bonne)|bonne\s*(forme|sante)|en\s+forme|moyenne|faible)\b/.test(c) ||
      /\bcalme\b/.test(c) ||
      /\b(agressive|agressif|enerve)\b/.test(c) ||
      /\bgrille\b/.test(c) ||
      /\bessaim/.test(c) ||
      /\bdivisi/.test(c) ||
      VARROA_RE.test(c) ||
      /\bcellules?\s*m[ao][ls]e?s?\b/.test(c) ||
      /\bsirop\b/.test(c) ||
      /\b(candy|candi)\b/.test(c) ||
      /\bhausse\s+pleine\b/.test(c) ||
      /\bcadres?\s+(?:de\s+|avec\s+du\s+|avec\s+|contenant\s+du\s+)?(?:couvain|couvent|cousin|couvin|couvant)\b/.test(c) ||
      /\bvides?\b/.test(c) ||
      /\bnourriture\b/.test(c) ||
      /\bhausses?\b/.test(c) ||
      /\bcorps\b/.test(c) ||
      /\bcadres?\s*(de\s+)?hausse\b/.test(c) ||
      /\btraite/.test(c) ||
      /\bnouvelle\s+ruche\b/.test(c) ||
      // Orphan qualifiers split from their couvain context
      /\b(tres\s+regulier|tres\s+irregulier|regulier|irregulier)\b/.test(c);

    if (!matched) {
      let cleaned = c
        .replace(/^(?:et|mais|ou|alors|donc|euh|ah|oh)\s+/, '')
        .replace(/\s+(?:et|mais|ou|euh|ah|oh)$/, '')
        .trim();

      const words = cleaned.split(/\s+/).length;
      const isFiller =
        words <= 1 ||  // single word — not meaningful without context
        // Orphan negation fragments left after "pas de" splitting:
        /^(nous\s+n['']|on\s+n['']|il\s+n['']|je\s+n['']|elle\s+n['']|ils\s+n['']|elles\s+n['']|n['']avons|n['']ont|n['']ajoute|n['']ajoutons)/.test(cleaned) ||
        // Orphan adjective phrases from splitting (e.g. "tres regulier" split from "couvain tres regulier")
        /^(tres\s+\w+|bien\s+\w+|tres\s+bien)$/.test(cleaned) ||
        /^(ouverture|pour cette fois|nous verrons|la fois|ruche numero|d apres|cette fois|et de|un cadre d|cadre d|en cours de construction|la prochaine fois|c est tout)/.test(cleaned) ||
        /^(rue\s|la rue|le |la |les |des |de |du |un |une |et |mais |avec |pour |par |sur )$/.test(cleaned) ||
        // relative pronoun starters
        /^(qui|que|qu['\u2019]|dont)\b/.test(cleaned) ||
        // day/date fragments
        /^(du\s+|le\s+|de\s+)?jour$/.test(cleaned) ||
        // Broken stutter fragments that end in prepositions, conjunctions, or articles:
        /\b(et|mais|de|pour|avec|en|des|du|un|une|le|la|les|ce|cet|cette|sur|dans|qui|que|qu|d|l|s|c|m|t)\s*$/i.test(cleaned);

      if (!isFiller) {
        // Capitalize first letter
        const note = cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
        notesClauses.push(note);
      }
    }
  }

  if (notesClauses.length > 0) {
    result.unrecognizedNotes = notesClauses;
  }

  return result;
}

// ─────────────────────────────────────────────────────────────────────────────
// Human-readable summary of detected fields
// ─────────────────────────────────────────────────────────────────────────────

const FIELD_LABELS = {
  oeufsDuJour: (v) => `Œufs: ${v ? 'Oui' : 'Non'}`,
  cellulesRoyales: (v) => `Cell. royales: ${v ? 'Oui' : 'Non'}`,
  reineVue: (v) => `Reine: ${v ? 'Vue' : 'Pas vue'}`,
  reineAction: (v) => v,
  couvainRegulier: (v) => `Couv. ${v ? 'régulier' : 'irrégulier'}`,
  remplacementCadre: (v) => `Rempl. cadre: ${v ? 'Oui' : 'Non'}`,
  forceColonie: (v) => `Force: ${v}`,
  comportement: (v) => v,
  grilleReine: (v) => `Grille: ${v ? 'Oui' : 'Non'}`,
  essaimage: (v) => `Essaimage: ${v ? 'Oui' : 'Non'}`,
  division: (v) => `Division: ${v ? 'Oui' : 'Non'}`,
  presenceVaroa: (v) => `Varroa: ${v ? 'Oui' : 'Non'}`,
  cadresCouvain: (v) => `Couvain: ${v}`,
  cadresVides: (v) => `Vides: ${v}`,
  cadresNourriture: (v) => `Nourrit.: ${v}`,
  nbHausses: (v) => `Hausses: ${v}`,
  nbCadresCorps: (v) => `Corps: ${v}`,
  nbCadresHausse: (v) => `C. hausse: ${v}`,
  nourrissement: (v) => v?.join(', '),
  traitement: (v) => `Trait.: ${v}`,
  nouvelleRuche: (v) => `Nouv. ruche: ${v}`,
  cellulesMales: (v) => `Cell. mâles: ${v}`,
};

function buildSummary(filledMap) {
  if (filledMap.size === 0) return 'Décrivez votre inspection…';
  const parts = [];
  for (const [key, value] of filledMap) {
    const fmt = FIELD_LABELS[key];
    if (fmt) parts.push(fmt(value));
  }
  return '✓ ' + parts.join(' · ');
}

// ─────────────────────────────────────────────────────────────────────────────
// Hook — Segment-based burst-mode voice dictation
// ─────────────────────────────────────────────────────────────────────────────

export function useVoiceInspection(setters) {
  // ── Platform ───────────────────────────────────────────────────────────────
  const isWeb = Platform.OS === 'web';

  // ── React state (drives UI) ────────────────────────────────────────────────
  const [status, setStatus] = useState('idle');            // idle | listening | processing | error
  const [segments, setSegments] = useState([]);
  const [currentTranscript, setCurrentTranscript] = useState('');
  const [offlineWarning, setOfflineWarning] = useState(null);
  const [isOffline, setIsOffline] = useState(false);

  // ── Refs (event handlers read from refs, not state) ────────────────────────
  const listeningRef = useRef(false);
  const settersRef = useRef(setters);
  settersRef.current = setters; // always fresh

  const filledRef = useRef(new Map());
  const notesSetRef = useRef(new Set());

  // Per-burst accumulation
  const burstTextRef = useRef('');
  const interimBufferRef = useRef('');
  const currentSectionHintRef = useRef(null);
  const silenceTimerRef = useRef(null);
  const shouldRestartRef = useRef(false); // true = OS ended mid-pause; auto-relaunch
  const SILENCE_MS = 5000; // stop after 5s of no new speech

  // Stop the mic if the modal/screen using this hook unmounts (form closed,
  // navigated away, app backgrounded → parent unmounts).
  useEffect(() => {
    return () => {
      shouldRestartRef.current = false;
      if (silenceTimerRef.current) { clearTimeout(silenceTimerRef.current); silenceTimerRef.current = null; }
      if (listeningRef.current) {
        try { ExpoSpeechRecognitionModule.abort(); } catch (_) {}
        listeningRef.current = false;
      }
    };
  }, []);

  // ── Offline detection ──────────────────────────────────────────────────────
  //
  // Native (primary signal): getSupportedLocales({ onDevice: true })
  //   → check if fr-FR is in installedLocales.
  // Web (coarse signal): navigator.onLine — only trust the false case.
  // Reactive: STT 'error' events with code 'network' or 'service-not-allowed'
  //   → surface offlineWarning dynamically (see error handler below).
  //
  useEffect(() => {
    if (isWeb) {
      // Web: only trust navigator.onLine === false
      const handleOffline = () => {
        setIsOffline(true);
        setOfflineWarning('Dictée hors ligne indisponible en français');
      };
      const handleOnline = () => {
        setIsOffline(false);
        setOfflineWarning(null);
      };
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        handleOffline();
      }
      if (typeof window !== 'undefined') {
        window.addEventListener('online', handleOnline);
        window.addEventListener('offline', handleOffline);
        return () => {
          window.removeEventListener('online', handleOnline);
          window.removeEventListener('offline', handleOffline);
        };
      }
      return;
    }

    // Native: check if fr-FR is available for on-device (offline) recognition
    if (Platform.OS !== 'web' && ExpoSpeechRecognitionModule?.getSupportedLocales) {
      try {
        ExpoSpeechRecognitionModule.getSupportedLocales({ onDevice: true })
          .then((result) => {
            const installed = result?.installedLocales || [];
            const hasFrOffline = installed.some((l) => l.startsWith('fr'));
            if (!hasFrOffline) {
              setOfflineWarning(
                'Dictée hors ligne indisponible en français — téléchargez le pack vocal français dans les paramètres système'
              );
            }
          })
          .catch((err) => {
            console.warn('[Voice] getSupportedLocales promise rejected:', err);
          });
      } catch (e) {
        console.warn('[Voice] getSupportedLocales sync throw:', e);
      }
    }
  }, [isWeb]);

  // ── Apply detected fields to the form ──────────────────────────────────────

  const applyFields = useCallback((detected) => {
    const s = settersRef.current;
    const filled = filledRef.current;

    if (detected.oeufsDuJour !== undefined) {
      s.setOeufsDuJour(detected.oeufsDuJour);
      filled.set('oeufsDuJour', detected.oeufsDuJour);
    }
    if (detected.cellulesRoyales !== undefined) {
      s.setCellulesRoyales(detected.cellulesRoyales);
      filled.set('cellulesRoyales', detected.cellulesRoyales);
    }
    if (detected.reineVue !== undefined) {
      s.setReineVue(detected.reineVue);
      filled.set('reineVue', detected.reineVue);
    }
    if (detected.reineAction !== undefined) {
      s.setReineAction(detected.reineAction);
      filled.set('reineAction', detected.reineAction);
    }
    if (detected.couvainRegulier !== undefined) {
      s.setCouvainRegulier(detected.couvainRegulier);
      filled.set('couvainRegulier', detected.couvainRegulier);
    }
    if (detected.remplacementCadre !== undefined) {
      s.setRemplacementCadre(detected.remplacementCadre);
      filled.set('remplacementCadre', detected.remplacementCadre);
    }
    if (detected.forceColonie !== undefined) {
      s.setForceColonie(detected.forceColonie);
      filled.set('forceColonie', detected.forceColonie);
    }
    if (detected.comportement !== undefined) {
      s.setComportement(detected.comportement);
      filled.set('comportement', detected.comportement);
    }
    if (detected.grilleReine !== undefined) {
      s.setGrilleReine(detected.grilleReine);
      filled.set('grilleReine', detected.grilleReine);
    }
    if (detected.essaimage !== undefined) {
      s.setEssaimage(detected.essaimage);
      filled.set('essaimage', detected.essaimage);
    }
    if (detected.division !== undefined) {
      s.setDivision(detected.division);
      filled.set('division', detected.division);
    }
    if (detected.presenceVaroa !== undefined) {
      s.setPresenceVaroa(detected.presenceVaroa);
      filled.set('presenceVaroa', detected.presenceVaroa);
    }
    if (detected.cadresCouvain !== undefined) {
      s.setCadresCouvain(String(detected.cadresCouvain));
      filled.set('cadresCouvain', detected.cadresCouvain);
    }
    if (detected.cadresVides !== undefined) {
      s.setCadresVides(String(detected.cadresVides));
      filled.set('cadresVides', detected.cadresVides);
    }
    if (detected.cadresNourriture !== undefined) {
      s.setCadresNourriture(String(detected.cadresNourriture));
      filled.set('cadresNourriture', detected.cadresNourriture);
    }
    if (detected.nbHausses !== undefined) {
      s.setNbHausses(String(detected.nbHausses));
      filled.set('nbHausses', detected.nbHausses);
    }
    if (detected.nbCadresCorps !== undefined) {
      s.setNbCadresCorps(String(detected.nbCadresCorps));
      filled.set('nbCadresCorps', detected.nbCadresCorps);
    }
    if (detected.nbCadresHausse !== undefined) {
      s.setNbCadresHausse(String(detected.nbCadresHausse));
      filled.set('nbCadresHausse', detected.nbCadresHausse);
    }
    if (detected.nourrissement?.length) {
      detected.nourrissement.forEach((opt) => s.toggleNourrissement(opt));
      filled.set('nourrissement', detected.nourrissement);
    }
    if (detected.traitement !== undefined) {
      s.setTraitement(detected.traitement);
      filled.set('traitement', detected.traitement);
    }
    if (detected.nouvelleRuche !== undefined) {
      s.setNouvelleRuche(detected.nouvelleRuche);
      filled.set('nouvelleRuche', detected.nouvelleRuche);
    }

    // ── Unrecognized clauses → append to Notes as bullet points ───────────────
    if (detected.unrecognizedNotes?.length) {
      const newBullets = detected.unrecognizedNotes.filter(
        (note) => !notesSetRef.current.has(note)
      );
      if (newBullets.length > 0) {
        newBullets.forEach((note) => notesSetRef.current.add(note));
        s.setNotes((prev) => {
          const existing = prev?.trim() || '';
          const bullets = newBullets.map((n) => `• ${n}`).join('\n');
          return existing ? existing + '\n' + bullets : bullets;
        });
        filled.set('notes', newBullets);
      }
    }
  }, []);

  // ── Speech recognition event handlers ──────────────────────────────────────

  useSpeechRecognitionEvent('start', () => {
    // Session started successfully — no action needed
  });

  useSpeechRecognitionEvent('result', (event) => {
    if (!listeningRef.current) return;

    const transcript = event?.results?.[0]?.transcript ?? '';
    const isFinal = event?.isFinal === true || event?.results?.[0]?.isFinal === true;

    const norm = normalize(transcript);
    const isFillerOnly = transcript ? FILLER_ONLY_RE.test(norm) : false;

    if (transcript && !isFillerOnly) {
      interimBufferRef.current = transcript;
      // Any real speech resets the silence countdown. While the timer is
      // armed we WANT to auto-restart if the OS ends the session mid-pause.
      shouldRestartRef.current = true;
      if (silenceTimerRef.current) clearTimeout(silenceTimerRef.current);
      silenceTimerRef.current = setTimeout(() => {
        shouldRestartRef.current = false;
        silenceTimerRef.current = null;
        if (listeningRef.current) {
          try { ExpoSpeechRecognitionModule.stop(); } catch (_) {}
        }
      }, SILENCE_MS);
    }

    // Update live preview
    if (transcript) {
      if (isFinal && isFillerOnly) {
        setCurrentTranscript(burstTextRef.current);
      } else {
        const preview = burstTextRef.current
          ? burstTextRef.current + ' ' + transcript
          : transcript;
        setCurrentTranscript(preview);
      }
    }

    // Accumulate final results within this burst
    if (isFinal && transcript && !isFillerOnly) {
      burstTextRef.current = burstTextRef.current
        ? burstTextRef.current + '. ' + transcript
        : transcript;
      interimBufferRef.current = '';
    }
  });

  useSpeechRecognitionEvent('end', () => {
    if (!listeningRef.current) return;

    // Flush any remaining interim buffer into the burst text
    const leftover = interimBufferRef.current.trim();
    if (leftover) {
      const norm = normalize(leftover);
      if (!FILLER_ONLY_RE.test(norm)) {
        burstTextRef.current = burstTextRef.current
          ? burstTextRef.current + '. ' + leftover
          : leftover;
      }
      interimBufferRef.current = '';
    }

    // ── Auto-restart path ─────────────────────────────────────────────────────
    // On iOS (and some Android OEMs) the OS ends the recognizer after every
    // pause, even in continuous mode. If our silence timer hasn't fired yet,
    // the user still intends to keep dictating — so relaunch a session and
    // keep accumulating into the same burst. Any audio spoken during the
    // hand-off gap is unrecoverable (STT stack isn't listening), so we make
    // the gap as small as possible (a microtask, not a timer).
    if (shouldRestartRef.current && silenceTimerRef.current) {
      // Do NOT flip shouldRestartRef here — keep it true so another premature
      // OS end during the fresh session is also caught. It only turns false
      // when the silence timer legitimately fires.
      Promise.resolve().then(() => {
        if (!listeningRef.current) return;
        try {
          ExpoSpeechRecognitionModule.start({
            lang: 'fr-FR',
            interimResults: true,
            continuous: true,
            maxAlternatives: 1,
            requiresOnDeviceRecognition: false,
            addsPunctuation: true,
            androidIntentOptions: {
              EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS: 30000,
              EXTRA_SPEECH_INPUT_POSSIBLY_COMPLETE_SILENCE_LENGTH_MILLIS: 30000,
              EXTRA_SPEECH_INPUT_MINIMUM_LENGTH_MILLIS: 1500,
            },
          });
        } catch (e) {
          console.warn('[Voice] auto-restart failed:', e?.message);
          listeningRef.current = false;
          setStatus('idle');
        }
      });
      return; // don't commit segment yet — we're still listening
    }

    // ── Final stop path: commit the burst as one segment ─────────────────────
    const text = burstTextRef.current.trim();
    if (text) {
      const newSegment = {
        id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
        text,
        timestamp: Date.now(),
        sectionHint: currentSectionHintRef.current,
      };
      setSegments((prev) => [...prev, newSegment]);
    }

    burstTextRef.current = '';
    interimBufferRef.current = '';
    currentSectionHintRef.current = null;
    listeningRef.current = false;
    shouldRestartRef.current = false;
    if (silenceTimerRef.current) { clearTimeout(silenceTimerRef.current); silenceTimerRef.current = null; }
    setStatus('idle');
    setCurrentTranscript('');
  });

  useSpeechRecognitionEvent('error', (event) => {
    const err = event?.error;
    console.warn('[Voice] STT error:', err, event?.message);

    // ── Reactive offline warning on network / service errors ─────────────────
    if (err === 'network' || err === 'service-not-allowed') {
      setOfflineWarning('Reconnaissance vocale indisponible — vérifiez votre connexion');
      setIsOffline(true);
    }

    try { ExpoSpeechRecognitionModule.abort(); } catch (_) {}
    if (silenceTimerRef.current) { clearTimeout(silenceTimerRef.current); silenceTimerRef.current = null; }
    listeningRef.current = false;
    setStatus('error');

    // Reset to idle after brief delay so the user can retry
    setTimeout(() => setStatus('idle'), 2000);
  });

  // ── Public API ─────────────────────────────────────────────────────────────

  /** Start a single speech burst. Auto-stops on silence. */
  const startBurst = useCallback(async (sectionHint = null) => {
    if (listeningRef.current) return;

    let granted = true;
    if (!isWeb) {
      const resp = await ExpoSpeechRecognitionModule.requestPermissionsAsync();
      granted = resp.granted;
    }
    if (!granted) return;

    burstTextRef.current = '';
    interimBufferRef.current = '';
    currentSectionHintRef.current = sectionHint;
    listeningRef.current = true;
    // Signal to the `end` handler that any early OS stop is spurious and it
    // should relaunch the recognizer instead of committing the segment. The
    // silence timer below is what actually decides when to end the session.
    shouldRestartRef.current = true;
    setStatus('listening');
    setCurrentTranscript('');
    // Silence timer: after SILENCE_MS with no real speech we truly stop.
    // Setting shouldRestartRef=false means the next `end` event commits.
    if (silenceTimerRef.current) clearTimeout(silenceTimerRef.current);
    silenceTimerRef.current = setTimeout(() => {
      shouldRestartRef.current = false;
      silenceTimerRef.current = null;
      if (listeningRef.current) {
        try { ExpoSpeechRecognitionModule.stop(); } catch (_) {}
      }
    }, SILENCE_MS);
    try {
      ExpoSpeechRecognitionModule.start({
        lang: 'fr-FR',
        interimResults: true,
        // Continuous mode: keep listening until the user stays silent for
        // SILENCE_MS (our own timer, reset on every result), or Stop is
        // pressed, or the modal closes. The Android silence-length knobs are
        // pushed above SILENCE_MS so the OS never cuts us off first.
        continuous: true,
        maxAlternatives: 1,
        requiresOnDeviceRecognition: false,
        addsPunctuation: true,
        androidIntentOptions: {
          EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS: 30000,
          EXTRA_SPEECH_INPUT_POSSIBLY_COMPLETE_SILENCE_LENGTH_MILLIS: 30000,
          EXTRA_SPEECH_INPUT_MINIMUM_LENGTH_MILLIS: 1500,
        }
      });
    } catch (e) {
      console.warn('[Voice] start() threw:', e);
      listeningRef.current = false;
      setStatus('error');
      setTimeout(() => setStatus('idle'), 2000);
    }
  }, [isWeb]);

  /** Manually abort the current burst (e.g. from a Stop button). */
  const stopBurst = useCallback(() => {
    if (!listeningRef.current) return;
    shouldRestartRef.current = false;
    if (silenceTimerRef.current) { clearTimeout(silenceTimerRef.current); silenceTimerRef.current = null; }
    // stop() drains pending results; abort() drops them. We want the last words
    // saved, so use stop() — it still triggers the 'end' handler.
    try { ExpoSpeechRecognitionModule.stop(); } catch (_) {}
  }, []);

  /** Edit a segment's text by ID. */
  const editSegment = useCallback((id, newText) => {
    setSegments((prev) =>
      prev.map((seg) => (seg.id === id ? { ...seg, text: newText } : seg))
    );
  }, []);

  /** Delete a segment by ID. */
  const deleteSegment = useCallback((id) => {
    setSegments((prev) => prev.filter((seg) => seg.id !== id));
  }, []);

  /** Clear all segments. */
  const clearSegments = useCallback(() => {
    setSegments([]);
  }, []);

  /**
   * Join all segments → understand them → fill the form.
   *
   * Primary path: the backend LLM (/api/voice/parse) turns FREE speech into
   * structured fields — robust to any phrasing. Fallback path: the on-device
   * regex parser (extractFieldsFromText), used when offline or if the LLM is
   * unavailable, so voice-fill always works.
   *
   * Returns the detected fields object for UI feedback.
   */
  const applyToForm = useCallback(async () => {
    const joined = segments.map((seg) => seg.text).join('. ');
    if (!joined.trim()) return {};

    setStatus('processing');
    filledRef.current = new Map();
    notesSetRef.current = new Set();

    let detected = null;

    // 1) Try the backend LLM (free-speech understanding).
    try {
      const { apiFetch } = require('../src/api');
      const resp = await apiFetch('/voice/parse', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ transcript: joined }),
      });
      if (resp.ok) {
        const data = await resp.json();
        if (data && data.fields && Object.keys(data.fields).length > 0) {
          detected = data.fields;
        } else if (data && data.fields) {
          detected = {}; // LLM ran but found nothing → don't fall back and double-parse
        }
      }
      // Non-ok (503 not configured / 502 error) → detected stays null → fallback.
    } catch (err) {
      console.warn('[Voice] LLM parse failed, using on-device parser:', err.message);
    }

    // 2) Fallback: on-device regex parser (offline / LLM unavailable).
    if (detected === null) {
      detected = extractFieldsFromText(joined);
    }

    if (Object.keys(detected).length > 0) {
      applyFields(detected);
    }

    setStatus('idle');
    return detected;
  }, [segments, applyFields]);

  return {
    status,
    segments,
    currentTranscript,
    isWeb,
    isOffline,
    offlineWarning,
    startBurst,
    stopBurst,
    editSegment,
    deleteSegment,
    clearSegments,
    applyToForm,
  };
}

