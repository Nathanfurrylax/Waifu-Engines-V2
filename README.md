# Waifu Recommendation Engine

Moteur hybride de recommandation de personnages : il apprend **pourquoi** tu aimes certains personnages
(traits, notes, favoris, refus) et propose des suggestions pertinentes, variées et explicables.
Une seule API sert le site web et le bot Discord.

## Démarrage rapide (sans base, sans réseau)
```bash
python demo.py                                   # démo du moteur dans le terminal
python -m unittest discover -s tests -t .        # 48 tests (ou : pytest)
```

## Lancer l'API
```bash
pip install -r requirements.txt
cp .env.example .env
uvicorn backend.main:app --reload                # http://localhost:8000/docs
python -m http.server 8080 -d frontend           # http://localhost:8080 (saisis un pseudo : mode dev)
```
Sans `SUPABASE_URL`, l'API tourne en mémoire avec 30 personnages fictifs (données perdues au redémarrage).

## Passer sur Supabase
1. Crée un projet, active l'extension `vector`, exécute `database/schema.sql` (ou `database/migrations/0001_init.sql`).
2. Renseigne `SUPABASE_URL`, `SUPABASE_SERVICE_KEY`, et `SUPABASE_JWT_SECRET` (ou `SUPABASE_JWKS_URL`), puis `AUTH_MODE=supabase`.
3. `python -m database.seed` pour le catalogue de démonstration, ou `python -m database.seed --anilist "kuudere"` pour importer depuis AniList.
4. Dans le frontend, mets `AUTH: "token"` dans `frontend/config.js` (colle un JWT Supabase ; intègre supabase-js pour un vrai login).

## Bot Discord
Renseigne `DISCORD_TOKEN`, `API_URL`, `BOT_API_KEY` (même valeur que côté API), puis `python -m discord_bot.bot`.
Commandes : `/reco`, `/favori`, `/note`, `/profil`. Chaque compte Discord est relié à un utilisateur Supabase (table `discord_links`).

## Comment ça marche
- **Journal d'événements** : favoris, notes, J'aime/Neutre/Je n'aime pas, « pas intéressé ». L'état courant est rejoué depuis le journal ; un changement d'avis n'est jamais compté deux fois.
- **Profil** : poids par trait (0–3, 1 = neutre) + confiance, recalculés depuis zéro à chaque interaction.
- **Score** `S = 0.35·C + 0.20·E + 0.30·P + 0.15·D` : C traits, E embeddings, P profil appris, D découverte. Un composant inconnu est retiré et les autres sont renormalisés : *inconnu ≠ différent*.
- **Compatibilité ≠ confiance** : les deux sont renvoyées.
- **Seuil dynamique** : ~55 % (profil débutant) → ~82 % (avancé), relevé si les candidats abondent, abaissé s'ils manquent (plancher 40).
- **Exploration** : sélection de 20 = 8 directes / 7 découvertes voisines / 5 exploration libre, ajustée selon tes réactions, avec diversification **MMR** et anti-doublons.
- **Ranking supervisé** (LightGBM ou scikit-learn) : entraîné seulement avec ≥ 50 retours, adopté seulement s'il bat le score pondéré sur une validation chronologique.

## API
`GET /characters`, `GET /characters/{id}`, `POST /characters` (admin), `GET|POST|DELETE /favorites[/{id}]`,
`POST|PUT /ratings/{id}`, `POST /feedback/{id}`, `GET /recommendations`, `POST /recommendations/refresh`,
`GET /recommendations/{id}/explanation`, `GET /recommendations/history`, `GET /preferences/profile`, `PUT /preferences/weights`.

## Sécurité
JWT Supabase vérifié (signature, expiration, audience), RLS sur toutes les tables, clé de service côté serveur uniquement,
entrées validées (Pydantic), clé bot comparée à temps constant, démarrage refusé en production avec `AUTH_MODE=dev` ou CORS `*`.
Il n'y a pas encore de limitation de débit : à ajouter (reverse proxy ou middleware) avant une mise en ligne publique.

## Limites connues
- `backend/services/supabase_repository.py`, l'API FastAPI, le bot Discord et le frontend n'ont pas été exécutés de bout en bout (pas de réseau ni de Supabase dans l'environnement de développement) : teste-les sur un projet de test. Le moteur et le service métier sont couverts par les tests.
- L'embedding par défaut (`hashing`) est lexical ; pour de vrais embeddings sémantiques : `EMBEDDER=paraphrase-multilingual-MiniLM-L12-v2`.
- Avec un petit catalogue, le seuil descend à son plancher et la sélection peut être inférieure à la limite demandée.
- La qualité dépend de celle des traits : les traits extraits automatiquement (AniList) sont approximatifs.




Vercel deployment test
