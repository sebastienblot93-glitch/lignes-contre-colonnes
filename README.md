# Lignes contre colonnes

Un sudoku coopératif pour deux joueurs. Les chiffres de départ sont répartis en deux fiches
secrètes : le joueur A répond pour les **lignes** de sa fiche, le joueur B pour les **colonnes**.
Pour remplir la grille commune, il faut se comprendre avec presque rien : « OK » ou « problème ».

## Jouer

- **En ligne** : un joueur crée un salon, l'autre le rejoint avec le code à 4 caractères
  (ou le lien `#salon-CODE`). Chacun joue depuis son appareil.
- **Sur un même écran** : un écran de transition cache la fiche de l'autre entre deux tours.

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

## Lancer en local

```bash
npm install
npm start          # http://localhost:3000
npm test           # tests du moteur
npm run simulate   # calibrage des modes (60 parties par mode)
npm run build:standalone   # dist/standalone.html, jouable sans serveur sur un écran
```

## Organisation

- `public/engine.js` : moteur de jeu partagé (génération des grilles, règles, vue de chaque joueur).
- `public/index.html`, `public/app.js` : interface.
- `server.js` : serveur HTTP + WebSocket (`/ws`). L'état complet des parties reste sur le
  serveur ; chaque joueur ne reçoit que sa propre fiche.
- `test/` : tests et simulation des modes.

## Déployer sur Render

Le fichier `render.yaml` décrit un service web Node gratuit (`npm install`, `npm start`,
contrôle de santé sur `/healthz`). Sur l'offre gratuite, le service s'endort après une
quinzaine de minutes sans visite : le premier chargement peut prendre une minute, et les
salons en cours sont perdus au redémarrage.
