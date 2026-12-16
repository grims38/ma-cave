// Lecture d'étiquette avec l'API Claude (SDK officiel, appelé depuis le navigateur).
import { settings } from './store.js';

const SDK = 'https://cdn.jsdelivr.net/npm/@anthropic-ai/sdk@1.16.0/+esm';

export const MODELS = [
  { id: 'claude-opus-5-5', label: 'Claude Opus 5.5 — le plus précis', fallback: true },
  { id: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5 — plus rapide', fallback: true },
  { id: 'claude-haiku-5-5', label: 'Claude Haiku 5.5 — le moins cher', fallback: false },
];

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
  const model = MODELS.find(m => m.id === body.model);
  if (model?.fallback) {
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
      model: settings.model,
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

const PAIR_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['picks', 'advice'],
  properties: {
    picks: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['bottle_id', 'reason', 'serving'],
        properties: {
          bottle_id: { type: 'string' },
          reason: { type: 'string' },
          serving: { type: 'string' },
        },
      },
    },
    advice: { type: 'string' },
  },
};

// wines : [{ id, vin, producteur, millesime, couleur, appellation, region, cepages, a_boire, quantite, emplacement }]
export async function suggestPairing(dish, wines) {
  const year = new Date().getFullYear();
  const prompt = `Tu es sommelier. Nous sommes en ${year}. Voici ce que je vais manger :
"""${dish}"""

Voici les vins disponibles dans ma cave (JSON) :
${JSON.stringify(wines)}

Choisis jusqu'à 3 bouteilles de CETTE liste, de la meilleure à la moins bonne, pour accompagner ce repas.
Tiens compte de l'accord avec le plat, mais aussi de la maturité (privilégie un vin dans sa fenêtre de dégustation ou qui arrive en fin de garde plutôt qu'un vin trop jeune).
- bottle_id : l'id exact du vin dans la liste.
- reason : 1 à 2 phrases en français, concrètes, sur pourquoi cet accord fonctionne.
- serving : conseil de service court (température, carafe ou non, quand l'ouvrir).
- advice : une phrase. Si aucun vin de la cave ne convient vraiment, dis-le et indique quel type de vin serait idéal ; sinon un conseil utile pour le repas.
Ne propose jamais un vin qui n'est pas dans la liste.`;
  try {
    const res = await call({
      model: settings.model,
      max_tokens: 8000,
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
    const res = await call({ model: settings.model, max_tokens: 300, output_config: { effort: 'low' }, messages: [{ role: 'user', content: 'Réponds juste : OK' }] });
    return res.model;
  } catch (e) {
    throw new Error(friendly(e));
  }
}
