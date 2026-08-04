/**
 * voice.js — Free-speech → structured inspection fields.
 *
 * The app records free speech, the phone's STT turns it into text, and this
 * route turns that free text into structured form fields using a (free) LLM.
 * The API key lives here on the server — never in the app bundle (same pattern
 * as weather.js). If no key is configured or the call fails, the app falls back
 * to its on-device regex parser, so voice-fill still works offline.
 *
 * Provider is swappable via env (Groq by default; Mistral / any OpenAI-compatible
 * chat endpoint also work):
 *   VOICE_LLM_URL      default https://api.groq.com/openai/v1/chat/completions
 *   VOICE_LLM_MODEL    default moonshotai/kimi-k2-instruct
 *   VOICE_LLM_API_KEY  (required) your free API key
 *
 * Free keys:
 *   Groq    → https://console.groq.com  (models: moonshotai/kimi-k2-instruct,
 *                                                llama-3.3-70b-versatile)
 *   Mistral → https://console.mistral.ai (url .../v1/chat/completions, model: mistral-small-latest)
 */
const express = require('express');
const router = express.Router();

const LLM_URL = process.env.VOICE_LLM_URL || 'https://api.groq.com/openai/v1/chat/completions';
// Comma-separated fallback chain: first model is preferred, subsequent ones are
// only tried if the previous errors (rate-limit, unsupported feature, provider
// hiccup). Keeps the /parse endpoint working even when Kimi is down or throttled.
const LLM_MODELS = (process.env.VOICE_LLM_MODEL || 'moonshotai/kimi-k2-instruct,llama-3.3-70b-versatile')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);
const LLM_KEY = process.env.VOICE_LLM_API_KEY || '';

// ── The form schema, described for the model ────────────────────────────────────
// Keys match exactly what the app's applyFields() consumes, so the LLM output is a
// drop-in replacement for the regex parser's output.
const SYSTEM_PROMPT = `Tu es un assistant expert en apiculture qui convertit la dictée libre d'un apiculteur français en champs de formulaire d'inspection de ruche.

Tu reçois une transcription vocale (souvent bruitée : STT du téléphone). Extrais UNIQUEMENT ce qui est réellement dit ou implicite direct. N'invente jamais. Champ non mentionné → NE LE METS PAS.

Réponds STRICTEMENT en JSON minifié, sans texte autour, sans commentaire.

## Schéma

Booléens (true = affirmé, false = nié explicitement ["pas de", "aucun", "sans", "rien", "je n'ai pas vu"…]) :
- oeufsDuJour        : œufs / larves fraîches / couvain ouvert du jour
- cellulesRoyales    : cellules royales / cellules de reine / cellules d'essaimage / cellules de sauveté
- reineVue           : reine vue / aperçue / repérée / marquée
- couvainRegulier    : couvain régulier (false si "en mosaïque", "irrégulier", "troué")
- remplacementCadre  : un CADRE a été remplacé (JAMAIS confondre avec le remplacement de la reine)
- grilleReine        : grille à reine posée / présente / enlevée (false)
- essaimage          : signes d'essaimage / colonie qui essaime / prête à essaimer
- division           : ruche divisée / partagée / éclatée / j'ai fait une division
- presenceVaroa      : varroa observé (chute, comptage, présence) OU traitement varroa évoqué

Énumérations (valeur EXACTE, sinon omets) :
- reineAction    : "Remplacement" | "Introduction"  (action réalisée sur LA REINE)
- forceColonie   : "Faible" | "Moyenne" | "Forte"
- comportement   : "Calme" | "Agressive"   (colonie douce → "Calme" ; nerveuse/piqueuse → "Agressive")

Entiers positifs :
- cadresCouvain    : nombre de cadres de couvain
- cadresVides      : nombre de cadres vides
- cadresNourriture : cadres de nourriture (miel, réserves, provisions)
- nbHausses        : nombre de hausses (posées ou totales)
- nbCadresCorps    : nombre de cadres au corps (Dadant = 10, Langstroth = 10, Warré = 8…)
- nbCadresHausse   : cadres de hausse récoltés

Autres :
- nourrissement    : sous-ensemble de ["Sirop","Candy","Hausse pleine"] (candy = pain de sucre)
- traitement       : nom du traitement varroa mentionné (ex : "Apivar", "Apilife Var", "acide oxalique", "Apiguard", "Varromed")
- nouvelleRuche    : identifiant de la ruche fille issue d'une division (chaîne)
- quelCadre        : précision sur le cadre remplacé (ex : "cadre 3", "un cadre noir")
- historiqueReine  : info sur l'historique/âge/origine de la reine (ex : "reine de 2023", "reine bleue")
- unrecognizedNotes: TABLEAU de phrases dictées qui ne rentrent dans AUCUN champ (remarques libres → notes)

## Robustesse STT (le téléphone déforme le vocabulaire apicole)

Mots à reconnaître malgré la mauvaise transcription :
- "couvain" ← "cousin", "couvent", "couvin", "couvant", "couvains"
- "cadre(s)" ← "cadres", "quadre", "quatre" (si contexte "cadres de couvain" et non un nombre)
- "hausse(s)" ← "osses", "haut", "ausse"
- "varroa" ← "varo", "varois", "overwatch", "warroa", "varol", "varois", "va roi", "wharoa"
- "essaimage" ← "essaim âge", "essaimages", "essaime"
- "reine" ← "reines", "rênes", "reins"
- "Apivar" ← "api var", "apivare", "abi var"
- "Apiguard" ← "apiguard", "api guard"
- "acide oxalique" ← "oxalique", "acid oxalik"

Chiffres :
- Nombres en lettres ou approximatifs → entier ("dix cadres" → 10, "une dizaine" → 10, "cinq à six" → 6).
- "un cadre" / "une hausse" → 1.

Négations / doutes :
- "je pense que", "peut-être", "il me semble" → mets la valeur affirmative (ce qui compte c'est ce qui est dit).
- "pas de X", "aucun X", "je n'ai pas vu de X" → mets le booléen X à false.

Séparation reine vs cadres :
- "j'ai remplacé la reine" → reineAction = "Remplacement"  (PAS remplacementCadre)
- "j'ai remplacé un cadre noir" → remplacementCadre = true, quelCadre = "cadre noir"

Force et comportement :
- "colonie forte / populeuse / bien peuplée" → forceColonie = "Forte"
- "colonie faible / clairsemée / peu de monde" → forceColonie = "Faible"
- "les abeilles sont calmes / douces" → comportement = "Calme"
- "les abeilles piquent / sont agressives / nerveuses" → comportement = "Agressive"

Notes libres :
- Toute observation qui ne correspond PAS à un champ → mets la phrase telle qu'elle a été dite dans unrecognizedNotes. Ne jamais la caser de force dans un champ structuré.

Rappel final : uniquement les champs présents dans la dictée, JSON minifié, aucune prose.`;

// Few-shot examples grounded in real dictée style + STT noise. These are inserted
// as prior user/assistant turns so the model imitates the JSON contract.
const FEW_SHOT = [
  {
    role: 'user',
    content: "Alors aujourd'hui la reine est bien vue, elle est marquée en bleu. Cinq cadres de cousin bien réguliers, deux cadres de nourriture, un cadre vide. Pas de cellules royales. Les abeilles sont très calmes. Colonie forte.",
  },
  {
    role: 'assistant',
    content: '{"reineVue":true,"historiqueReine":"reine marquée en bleu","cadresCouvain":5,"couvainRegulier":true,"cadresNourriture":2,"cadresVides":1,"cellulesRoyales":false,"comportement":"Calme","forceColonie":"Forte"}',
  },
  {
    role: 'user',
    content: "J'ai posé une hausse avec dix cadres, j'ai mis la grille à reine. J'ai vu un peu de warroa au fond, je vais traiter à l'apivar la semaine prochaine.",
  },
  {
    role: 'assistant',
    content: '{"nbHausses":1,"nbCadresHausse":10,"grilleReine":true,"presenceVaroa":true,"traitement":"Apivar","unrecognizedNotes":["je vais traiter à l\'apivar la semaine prochaine"]}',
  },
  {
    role: 'user',
    content: "J'ai divisé la ruche, la nouvelle c'est la 27. Couvain en mosaïque, la reine je l'ai pas vue. Il y a des cellules royales. Je pense que ça va essaimer.",
  },
  {
    role: 'assistant',
    content: '{"division":true,"nouvelleRuche":"27","couvainRegulier":false,"reineVue":false,"cellulesRoyales":true,"essaimage":true}',
  },
  {
    role: 'user',
    content: "J'ai remplacé la reine, la nouvelle vient d'un éleveur du coin. Aussi j'ai changé un cadre noir, le cadre 3. Nourri au sirop et un pain de candy.",
  },
  {
    role: 'assistant',
    content: '{"reineAction":"Remplacement","historiqueReine":"nouvelle reine d\'un éleveur du coin","remplacementCadre":true,"quelCadre":"cadre 3 (cadre noir)","nourrissement":["Sirop","Candy"]}',
  },
  {
    role: 'user',
    content: "Rien à signaler, tout va bien, les filles bossent bien.",
  },
  {
    role: 'assistant',
    content: '{"unrecognizedNotes":["Rien à signaler, tout va bien, les filles bossent bien."]}',
  },
];

// Allowed keys + light validation so a hallucinated field never reaches the form.
const BOOL_KEYS = ['oeufsDuJour', 'cellulesRoyales', 'reineVue', 'couvainRegulier',
  'remplacementCadre', 'grilleReine', 'essaimage', 'division', 'presenceVaroa'];
const INT_KEYS = ['cadresCouvain', 'cadresVides', 'cadresNourriture', 'nbHausses',
  'nbCadresCorps', 'nbCadresHausse'];
const ENUMS = {
  reineAction: ['Remplacement', 'Introduction'],
  forceColonie: ['Faible', 'Moyenne', 'Forte'],
  comportement: ['Calme', 'Agressive'],
};
const TEXT_KEYS = ['traitement', 'nouvelleRuche', 'quelCadre', 'historiqueReine'];
const NOURR = ['Sirop', 'Candy', 'Hausse pleine'];

function sanitize(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object') return out;

  for (const k of BOOL_KEYS) {
    if (typeof raw[k] === 'boolean') out[k] = raw[k];
  }
  for (const k of INT_KEYS) {
    const n = Number(raw[k]);
    if (Number.isFinite(n)) out[k] = Math.round(n);
  }
  for (const [k, allowed] of Object.entries(ENUMS)) {
    if (allowed.includes(raw[k])) out[k] = raw[k];
  }
  for (const k of TEXT_KEYS) {
    if (typeof raw[k] === 'string' && raw[k].trim()) out[k] = raw[k].trim();
  }
  if (Array.isArray(raw.nourrissement)) {
    const picks = raw.nourrissement.filter((x) => NOURR.includes(x));
    if (picks.length) out.nourrissement = [...new Set(picks)];
  }
  if (Array.isArray(raw.unrecognizedNotes)) {
    const notes = raw.unrecognizedNotes
      .filter((x) => typeof x === 'string' && x.trim().length > 1)
      .map((x) => x.trim());
    if (notes.length) out.unrecognizedNotes = notes;
  }
  return out;
}

// POST /api/voice/parse  { transcript: "..." }  ->  { fields: {...}, source: "llm" }
router.post('/parse', async (req, res) => {
  const transcript = (req.body?.transcript || '').toString().trim();
  if (!transcript) {
    return res.status(400).json({ message: 'transcript is required' });
  }
  if (!LLM_KEY) {
    // No key configured → tell the app to use its offline parser.
    return res.status(503).json({ message: 'voice LLM not configured', fallback: true });
  }

  const messages = [
    { role: 'system', content: SYSTEM_PROMPT },
    ...FEW_SHOT,
    { role: 'user', content: transcript },
  ];

  const attempts = [];
  for (const model of LLM_MODELS) {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 12000);

      // response_format: json_object is honored by Llama-3.3 on Groq but some
      // MoonshotAI hosts reject it — drop it for Kimi and rely on the regex
      // fallback inside the response parser.
      const body = {
        model,
        temperature: 0,
        messages,
      };
      if (!/kimi/i.test(model)) {
        body.response_format = { type: 'json_object' };
      }

      const resp = await fetch(LLM_URL, {
        method: 'POST',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${LLM_KEY}`,
        },
        body: JSON.stringify(body),
      }).finally(() => clearTimeout(timeout));

      if (!resp.ok) {
        const errText = await resp.text();
        console.error(`[Voice] ${model} → ${resp.status}: ${errText.slice(0, 400)}`);
        attempts.push({ model, status: resp.status });
        continue; // try next model
      }

      const data = await resp.json();
      const content = data?.choices?.[0]?.message?.content || '{}';

      let parsed;
      try {
        parsed = JSON.parse(content);
      } catch (_) {
        const m = content.match(/\{[\s\S]*\}/);
        parsed = m ? JSON.parse(m[0]) : {};
      }

      return res.json({ fields: sanitize(parsed), source: 'llm', model });
    } catch (err) {
      console.error(`[Voice] ${model} threw:`, err.message);
      attempts.push({ model, error: err.message });
    }
  }

  console.error('[Voice] all models failed:', attempts);
  return res.status(502).json({ message: 'LLM error', attempts, fallback: true });
});

module.exports = router;
