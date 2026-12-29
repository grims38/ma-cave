# Ma Cave 🍷

Application mobile (web-app installable) pour ranger sa cave à vin :

- **Ma cave** : toutes les bouteilles, filtrables par emplacement (caves, cellier, casiers… configurables dans Réglages, partagés entre appareils), étagère et couleur. Tri par emplacement, millésime, région, couleur ou « à boire ». Recherche.
- **Ajout par scan** : on prend jusqu'à 6 photos (devant, dos, collerette…), Claude les lit ensemble et remplit la fiche (vin, producteur, millésime, appellation, région, cépages, fenêtre de dégustation). Si le millésime est saisi ou corrigé à la main, la garde est recalculée. On indique l'emplacement, l'étagère, une précision et le nombre de bouteilles.
- **Sortie de cave** : on dit si la bouteille a été bue (note, occasion, commentaires) ou non (offerte, vendue, cassée…).
- **Bues** : historique des bouteilles bues, par mois, avec statistiques. Option pour y inclure les dégustations.
- **Qu'est-ce qu'on mange ?** : on décrit son repas, Claude donne son coup de cœur (avec conseil de service), puis toutes les autres bouteilles de la cave qui conviennent, celles à boire maintenant mises en avant.
- **Dégustations** : vins bus ailleurs, sans les ajouter à la cave. Bouton « J'en achète » pour les ajouter à la cave ensuite.
- **Cloud & partage** : la cave est stockée dans Supabase. Elle est la même sur tous tes appareils, les changements arrivent en direct, et l'app marche hors-ligne (synchro au retour du réseau). On partage une cave avec un code d'invitation.

---

## 1. Créer la base cloud (Supabase, gratuit) — 5 min

1. Crée un compte sur https://supabase.com puis **New project** (note le mot de passe, il ne servira pas dans l'app).
2. Ouvre **SQL Editor → New query**, colle tout le contenu de `supabase.sql` et clique **Run**.
3. Va dans **Project Settings → API** et copie :
   - **Project URL** (`https://xxxx.supabase.co`)
   - la clé **anon public**
4. Colle ces deux valeurs dans `config.js`.
   (La clé « anon » peut être publique : la sécurité est assurée par les règles du fichier SQL, qui limitent chaque personne aux caves dont elle est membre.)
5. **Connexion** : l'app utilise email + mot de passe. Pour éviter l'email de confirmation, va dans
   **Authentication → Sign In / Providers → Email** et désactive **Confirm email**.
   (Sinon, chaque nouveau compte doit cliquer sur le lien reçu par email avant sa première connexion.)
6. Dans **Authentication → URL Configuration**, mets l'adresse où l'app est hébergée (étape 2) dans **Site URL**.

## 2. Mettre l'app en ligne (gratuit)

Il faut une adresse en `https://` pour l'installer sur un téléphone. Le plus simple :

- **Netlify Drop** : va sur https://app.netlify.com/drop et glisse le dossier `cave`. Tu obtiens une adresse du type `https://ma-cave-xyz.netlify.app`.
- ou **GitHub Pages**, **Vercel**, **Cloudflare Pages** : le dossier est statique, aucun build n'est nécessaire.

Pour tester sur l'ordinateur : `python3 -m http.server 8123 --directory cave`, puis ouvre http://localhost:8123.

## 3. Sur chaque téléphone / tablette

1. Ouvre l'adresse de l'app.
   - iPhone : Safari → Partager → **Sur l'écran d'accueil**
   - Android : Chrome → menu ⋮ → **Installer l'application**
2. **Réglages → Cloud & partage** : « Créer un compte » la première fois, puis « J'ai un compte » sur les autres appareils.
3. La première fois : **Créer ma cave**. Sur tes autres appareils, connecte-toi avec le même email : la cave apparaît directement.
4. Pour partager avec quelqu'un : **Réglages → Partager** envoie le lien et le code d'invitation. La personne crée *son propre* compte puis **Rejoindre la cave** avec le code.
5. **Scan** : colle ta clé API Anthropic (https://console.anthropic.com → API Keys) dans **Réglages → Scan des étiquettes**. La clé est enregistrée sur chaque appareil séparément ; elle n'est pas envoyée dans la base partagée.

## Coût

L'app utilise Claude Sonnet 5.5. Un scan coûte moins d'un centime ; une recherche d'accord mets-vin quelques centimes selon la taille de la cave.

## Fichiers

| Fichier | Rôle |
|---|---|
| `index.html`, `style.css` | Structure et design |
| `app.js` | Écrans et interactions |
| `store.js` | Stockage local + synchronisation Supabase |
| `claude.js` | Lecture des étiquettes avec Claude |
| `config.js` | URL et clé Supabase |
| `supabase.sql` | Tables et règles de sécurité à créer dans Supabase |
| `sw.js`, `manifest.webmanifest` | Installation sur l'écran d'accueil et ouverture hors-ligne |

## Sauvegarde

**Réglages → Exporter** télécharge un fichier JSON de toute la cave (photos comprises). **Importer** le recharge.
