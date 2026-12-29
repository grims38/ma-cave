// Lecture d'étiquette avec l'API Claude (SDK officiel, appelé depuis le navigateur).
import { settings } from './store.js';

const SDK = 'https://cdn.jsdelivr.net/npm/@anthropic-ai/sdk@1.16.0/+esm';

// Toujours Claude Sonnet 5.5.
export const MODEL = 'claude-sonnet-5-5';

const str = { type: ['string', 'null'] };
const year = { type: ['integer', 'null'] };
const SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['is_wine', 'name', 'producer', 'vintage', 'vintage_status', 'color', 'appellation', 'region', 'country', 'grapes', 'drink_from', 'drink_until', 'summary'],
  properties: {
    is_wine: { type: 'boolean' },
    name: str,
    producer: str,
    vintage: year,
    vintage_status: { type: 'string', enum: ['lu', 'non_visible', 'non_millesime'] },
    color: { type: 'string', enum: ['rouge', 'blanc', 'rose', 'effervescent', 'liquoreux', 'autre'] },
    appellation: str,
    region: str,
    country: str,
    grapes: str,
    drink_from: year,
    drink_until: year,
    summary: str,
  },
};

const PROMPT = `Tu es sommelier. Voici une ou plusieurs photos de LA MÊME bouteille de vin (étiquette de devant, contre-étiquette au dos, collerette…). Examine toutes les photos et combine leurs informations en une seule fiche.
- name : nom de la cuvée. S'il n'y a pas de cuvée distincte, reprends le nom du château ou du domaine.
- producer : domaine, château ou maison.
- vintage : le millésime (année de récolte). C'est une information essentielle : cherche-le activement sur chaque photo, y compris en petits caractères, au dos, sur la collerette, la capsule ou le bouchon, même si la photo est de travers. Ne le confonds pas avec une année de fondation (« depuis 1855 »), de classement, de médaille, de mise en bouteille, ni avec un numéro de lot. N'invente jamais : null si tu ne le lis pas.
- vintage_status : « lu » si tu as lu le millésime ; « non_millesime » si le vin est réellement sans année (ex. champagne brut sans année) ; « non_visible » s'il devrait y en avoir un mais qu'il n'apparaît sur aucune photo.
- color : rouge, blanc, rose, effervescent, liquoreux ou autre (déduis-le de l'appellation si besoin).
- appellation : ex. « Saint-Julien », « Chablis Premier Cru ».
- region : ex. « Bordeaux », « Bourgogne », « Vallée du Rhône ».
- country : en français.
- grapes : cépages principaux séparés par des virgules (déduits de l'appellation si l'étiquette ne les donne pas).
- drink_from / drink_until : fenêtre de dégustation estimée (années), selon ton expertise et le millésime ; null si vintage_status est « non_visible ».
- summary : une phrase courte en français sur ce vin (style, potentiel de garde).
Mets null pour toute information inconnue. Si aucune photo ne montre une bouteille de vin, mets is_wine à false et explique-le dans summary.`;

let clientPromise, clientKey;
async function client() {
  if (!settings.apiKey) throw new Error('Ajoute ta clé API Claude dans Réglages.');
  if (!clientPromise || clientKey !== settings.apiKey) {
    clientKey = settings.apiKey;
    clientPromise = import(SDK).then(m => new m.default({ apiKey: settings.apiKey, dangerouslyAllowBrowser: true }));
  }
  return clientPromise;
}

async function call(body, opts) {
  const c = await client();
  {
    try {
      // Si le modèle refuse (filtre de sécurité), l'API relance automatiquement sur un autre modèle.
      return await c.beta.messages.create({ ...body, betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' }, opts);
    } catch (e) {
      if (!(e?.status === 400 && /fallback/i.test(e.message || ''))) throw e;
    }
  }
  return c.messages.create(body, opts);
}

function friendly(e) {
  const s = e?.status;
  if (s === 401) return 'Clé API invalide.';
  if (s === 403) return 'Cette clé n’a pas accès à ce modèle.';
  if (s === 429) return 'Trop de requêtes, réessaie dans un instant.';
  if (s === 529 || s >= 500) return 'Claude est surchargé, réessaie dans un instant.';
  if (e?.name === 'TypeError' || /fetch|network/i.test(e?.message || '')) return 'Pas de connexion internet.';
  return e?.message || String(e);
}

function readJson(res, refusal) {
  if (res.stop_reason === 'refusal') throw new Error(refusal);
  if (res.stop_reason === 'max_tokens') throw new Error('Réponse incomplète, réessaie.');
  return JSON.parse(res.content.filter(b => b.type === 'text').map(b => b.text).join(''));
}

// photos : JPEG en base64, toutes de la même bouteille. known : ce que l'utilisateur a déjà saisi.
export async function analyzeLabel(photos, known = {}, signal) {
  const facts = Object.keys(known).length
    ? `\n\nInformations déjà confirmées par l'utilisateur, à considérer comme exactes (y compris pour estimer la garde) :\n${JSON.stringify(known)}` : '';
  try {
    const res = await call({
      model: MODEL,
      max_tokens: 8000,
      output_config: { effort: 'medium', format: { type: 'json_schema', schema: SCHEMA } },
      messages: [{
        role: 'user',
        content: [
          ...photos.flatMap((data, i) => [
            { type: 'text', text: `Photo ${i + 1} :` },
            { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data } },
          ]),
          { type: 'text', text: PROMPT + facts },
        ],
      }],
    }, { signal });
    return readJson(res, 'Claude n\u2019a pas pu analyser ces photos.');
  } catch (e) {
    throw new Error(friendly(e));
  }
}

const WINDOW_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['drink_from', 'drink_until'],
  properties: { drink_from: year, drink_until: year },
};
// Fenêtre de garde à partir de la fiche seule (sans photo), ex. millésime saisi à la main.
export async function estimateWindow(wine, signal) {
  try {
    const res = await call({
      model: MODEL,
      max_tokens: 3000,
      output_config: { effort: 'low', format: { type: 'json_schema', schema: WINDOW_SCHEMA } },
      messages: [{ role: 'user', content: `Tu es sommelier. Estime la fenêtre de dégustation idéale de ce vin (années de début et de fin), selon le producteur, l'appellation, le style et la qualité du millésime. Mets null seulement si tu ne peux vraiment pas estimer.\n${JSON.stringify(wine)}` }],
    }, { signal });
    return readJson(res, 'Estimation impossible.');
  } catch (e) {
    throw new Error(friendly(e));
  }
}

const PICK = {
  type: 'object',
  additionalProperties: false,
  required: ['bottle_id', 'reason'],
  properties: { bottle_id: { type: 'string' }, reason: { type: 'string' } },
};
const PAIR_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['favorite', 'serving', 'good', 'advice'],
  properties: {
    favorite: { anyOf: [PICK, { type: 'null' }] },
    serving: { type: 'string' },
    good: { type: 'array', items: PICK },
    advice: { type: 'string' },
  },
};

// wines : [{ id, vin, producteur, millesime, couleur, appellation, region, cepages, a_boire, quantite, notes }]
export async function suggestPairing(dish, wines) {
  const year = new Date().getFullYear();
  const prompt = `Tu es sommelier. Nous sommes en ${year}. Voici ce que je vais manger :
"""${dish}"""

Voici les vins disponibles dans ma cave (JSON). "a_boire" est la fenêtre de dégustation (années) :
${JSON.stringify(wines)}

1. favorite : ton coup de cœur, LA bouteille de cette liste à ouvrir pour ce repas. À qualité d'accord égale, privilégie un vin dans sa fenêtre de dégustation (ou en fin de garde) plutôt qu'un vin trop jeune. reason : 2 phrases concrètes sur pourquoi cet accord fonctionne. null seulement si aucun vin ne convient.
2. serving : conseil de service pour le coup de cœur (température, carafe ou non, quand l'ouvrir), une phrase.
3. good : TOUTES les autres bouteilles de la liste qui iraient bien avec ce repas (pas seulement les meilleures), de la meilleure à la moins bonne, sans répéter le coup de cœur. Écarte celles qui iraient mal. reason : une phrase courte.
4. advice : une phrase. Si aucun vin ne convient vraiment, indique quel type de vin serait idéal ; sinon un conseil utile pour le repas.
Utilise l'id exact de chaque vin. Ne propose jamais un vin absent de la liste.`;
  try {
    const res = await call({
      model: MODEL,
      max_tokens: 16000,
      output_config: { effort: 'medium', format: { type: 'json_schema', schema: PAIR_SCHEMA } },
      messages: [{ role: 'user', content: prompt }],
    });
    if (res.stop_reason === 'refusal') throw new Error('Claude n’a pas pu répondre à cette demande.');
    if (res.stop_reason === 'max_tokens') throw new Error('Réponse incomplète, réessaie.');
    const text = res.content.filter(b => b.type === 'text').map(b => b.text).join('');
    return JSON.parse(text);
  } catch (e) {
    throw new Error(friendly(e));
  }
}

export async function testKey() {
  try {
    const res = await call({ model: MODEL, max_tokens: 300, output_config: { effort: 'low' }, messages: [{ role: 'user', content: 'Réponds juste : OK' }] });
    return res.model;
  } catch (e) {
    throw new Error(friendly(e));
  }
}
