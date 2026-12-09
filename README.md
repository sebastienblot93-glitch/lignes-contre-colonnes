# Lignes contre colonnes

Un sudoku coopératif pour deux joueurs. Les chiffres de départ sont répartis en deux fiches
secrètes : le joueur A répond pour les **lignes** de sa fiche, le joueur B pour les **colonnes**.
Pour remplir la grille commune, il faut se comprendre avec presque rien : « OK » ou « problème ».

Le site s'ouvre sur un **sudoku classique** en 10 niveaux (0 à 9) : chrono, 3 erreurs maximum, notes, annulation, 3 indices, classements et scores par pseudo et par jour.

## Jouer

- **À deux, chacun chez soi** : un joueur crée un salon, l'autre le rejoint avec le code à
  4 caractères (ou le lien `#salon-CODE`). Chacun joue depuis son appareil.
- **Seul** (accueil) : sudoku classique, niveaux 0 à 9, chrono, notes, annulation, indices.

## Règles

À ton tour, une seule action :

- **Poser** un chiffre dans une case vide. Jamais un chiffre de ta propre fiche : c'est à
  l'autre de le trouver.
- **Question** : « y a-t-il un 7 dans cette ligne (ou colonne) sur ta fiche ? » → oui / non.
- **Effacer** un chiffre posé, ou **passer**.

Quand tu poses un chiffre, l'autre répond « problème » si ce chiffre figure déjà ailleurs dans
sa ligne (A) ou sa colonne (B), ou si sa fiche prévoit un autre chiffre dans cette case.
Chaque problème coûte un jeton d'erreur. Grille complète : victoire. Plus de jetons : défaite.

## Les cinq modes

| Mode | Cases de l'autre | Secrets / posés d'office | Jetons / questions | Région terminée |
|---|---|---|---|---|
| Découverte | visibles, raison du problème | 18 / 8 | 10 / 10 | +1 jeton |
| Facile | visibles | 17 / 4 | 8 / 8 | +1 jeton |
| Classique | cachées | 15 / 8 | 8 / 6 | +1 jeton |
| Expert | cachées | 15 / 6 | 7 / 4 | +1 jeton |
| Silence | cachées | 15 / 4 | 7 / 0 | rien |

Calibrage par simulation : voir [test/RESULTATS.md](test/RESULTATS.md).

## Sudoku solo : 10 niveaux

Les grilles sont générées à l'avance (`npm run build:solo`) puis mélangées à chaque partie
(chiffres, lignes et colonnes dans leurs bandes, bandes, symétrie), ce qui conserve la solution
unique et la difficulté. Les niveaux sont affichés de 0 à 9 ; dans la banque et la base, ils sont numérotés de 1 à 10. Chaque grille est classée par un résolveur « humain »
(`scripts/grader.js`) selon la technique la plus avancée dont elle a besoin. Aucune ne demande
de deviner.

| Niveau | Chiffres de départ | Technique la plus avancée |
|---|---|---|
| 0 · Débutant | 46–50 | singletons |
| 1 · Très facile | 40–45 | singletons |
| 2 · Facile | 35–39 | singletons |
| 3 · Moyen | 30–34 | singletons |
| 4 · Intermédiaire | 27–33 | candidats verrouillés |
| 5 · Difficile | 25–31 | paires |
| 6 · Très difficile | 23–30 | triplets |
| 7 · Expert | 22–29 | X-Wing |
| 8 · Maître | 21–28 | XY-Wing ou Swordfish (1 à 2 fois) |
| 9 · Extrême | 20–27 | XY-Wing ou Swordfish (3 fois ou plus) |

### Classements et historique par pseudo

Chaque partie solo est chronométrée par le serveur : au début, il remet un jeton signé
(niveau, grille, heure de départ) ; à la fin, il vérifie le jeton et la grille, puis calcule
le temps. Chaque indice ajoute 30 s. Le temps est enregistré au pseudo choisi, avec le jour
(heure de Paris). Un même pseudo, quelle que soit la casse, réunit tous ses temps.

- `GET /api/scores/top` : classement général, du niveau le plus difficile réussi au plus facile, puis par temps.
- `GET /api/scores/level/:niveau` : meilleurs temps du jour et de tous les temps (un temps par pseudo).
- `GET /api/scores/player/:pseudo` : historique jour par jour et record par niveau.

Variables d'environnement :

- `DATABASE_URL` : adresse Postgres (Neon, par exemple). Sans elle, les temps restent en
  mémoire et disparaissent au redémarrage.
- `SCORE_SECRET` : clé de signature des jetons de partie (une valeur aléatoire suffit).

## Lancer en local

```bash
npm install
npm start          # http://localhost:3000
npm test           # tests du moteur et de l'API des temps
npm run simulate   # calibrage des modes (60 parties par mode)
npm run build:solo # régénère la banque de grilles solo (public/solo.js)
npm run build:standalone   # dist/standalone.html : sudoku solo sans serveur
```

## Organisation

- `public/engine.js` : moteur de jeu partagé (génération des grilles, règles, vue de chaque joueur).
- `public/solo.js` : banque de grilles du sudoku solo (générée).
- `public/index.html`, `public/app.js` : interface.
- `scripts/grader.js` : résolveur par techniques, pour classer les grilles.
- `server.js` : serveur HTTP + WebSocket (`/ws`). L'état complet des parties reste sur le
  serveur ; chaque joueur ne reçoit que sa propre fiche.
- `scores.js` : chronométrage et enregistrement des temps solo (Postgres ou mémoire).
- `test/` : tests et simulation des modes.

## Déployer sur Render

Le fichier `render.yaml` décrit un service web Node gratuit (`npm install`, `npm start`,
contrôle de santé sur `/healthz`). Sur l'offre gratuite, le service s'endort après une
quinzaine de minutes sans visite : le premier chargement peut prendre une minute, et les
salons en cours sont perdus au redémarrage.
