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
  required: ['is_wine', 'name', 'producer', 'vintage', 'color', 'appellation', 'region', 'country', 'grapes', 'drink_from', 'drink_until', 'summary'],
  properties: {
    is_wine: { type: 'boolean' },
    name: str,
    producer: str,
    vintage: year,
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

const PROMPT = `Tu es sommelier. Voici la photo d'une étiquette de bouteille de vin. Extrais les informations.
- name : nom de la cuvée. S'il n'y a pas de cuvée distincte, reprends le nom du château ou du domaine.
- producer : domaine, château ou maison.
- vintage : millésime (année) ; null si non millésimé ou illisible.
- color : rouge, blanc, rose, effervescent, liquoreux ou autre (déduis-le de l'appellation si besoin).
- appellation : ex. « Saint-Julien », « Chablis Premier Cru ».
- region : ex. « Bordeaux », « Bourgogne », « Vallée du Rhône ».
- country : en français.
- grapes : cépages principaux séparés par des virgules (déduits de l'appellation si l'étiquette ne les donne pas).
- drink_from / drink_until : fenêtre de dégustation estimée (années), selon ton expertise ; null si tu ne peux pas estimer.
- summary : une phrase courte en français sur ce vin (style, potentiel de garde).
Mets null pour toute information inconnue. Si la photo ne montre pas une étiquette de vin, mets is_wine à false et explique-le dans summary.`;

let clientPromise, clientKey;
async function client() {
  if (!settings.apiKey) throw new Error('Ajoute ta clé API Claude dans Réglages.');
  if (!clientPromise || clientKey !== settings.apiKey) {
    clientKey = settings.apiKey;
    clientPromise = import(SDK).then(m => new m.default({ apiKey: settings.apiKey, dangerouslyAllowBrowser: true }));
  }
  return clientPromise;
}

async function call(body) {
  const c = await client();
  {
    try {
      // Si le modèle refuse (filtre de sécurité), l'API relance automatiquement sur un autre modèle.
      return await c.beta.messages.create({ ...body, betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' });
    } catch (e) {
      if (!(e?.status === 400 && /fallback/i.test(e.message || ''))) throw e;
    }
  }
  return c.messages.create(body);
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

export async function analyzeLabel(base64Jpeg) {
  try {
    const res = await call({
      model: MODEL,
      max_tokens: 4000,
      output_config: { effort: 'low', format: { type: 'json_schema', schema: SCHEMA } },
      messages: [{
        role: 'user',
        content: [
          { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: base64Jpeg } },
          { type: 'text', text: PROMPT },
        ],
      }],
    });
    if (res.stop_reason === 'refusal') throw new Error('Claude n’a pas pu analyser cette photo.');
    if (res.stop_reason === 'max_tokens') throw new Error('Réponse incomplète, réessaie.');
    const text = res.content.filter(b => b.type === 'text').map(b => b.text).join('');
    return JSON.parse(text);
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
