# Calibrage des modes

Commande : `npm run simulate` (60 parties par mode et par profil).

Deux bots jouent ensemble. Chacun ne reçoit que `view(état, joueur)`, c'est-à-dire exactement ce
qu'un humain voit à l'écran : sa fiche, la grille commune, le journal public et, selon le mode,
l'emplacement des cases secrètes de l'autre.

- **Prudents** : ne déduisent que les cas simples (une seule valeur possible dans une case, ou
  une seule place possible pour un chiffre dans une ligne, une colonne ou une région).
- **Experts** : raisonnement complet (une valeur est jouée dès qu'aucune autre n'admet de
  solution) et paris choisis d'après la fréquence des valeurs dans des solutions tirées au hasard.

Les deux profils posent des questions avant un pari risqué, reviennent en arrière quand une
contradiction apparaît, et passent quand il ne leur reste que des cases de leur propre fiche.

| Mode | Cases de l'autre | Secrets / posés | Jetons / questions | Prudents | Experts | Tours (experts) |
|---|---|---|---|---|---|---|
| Découverte | visibles + raison du problème | 18 / 8 | 10 / 10 | 100 % | 100 % | 75 |
| Facile | visibles | 17 / 4 | 8 / 8 | 98 % | 98 % | 83 |
| Classique | cachées | 15 / 8 | 8 / 6 | 82 % | 87 % | 191 |
| Expert | cachées | 15 / 6 | 7 / 4 | 57 % | 63 % | 365 |
| Silence | cachées, sans bonus | 15 / 4 | 7 / 0 | 37 % | 57 % | 294 |

## Ce que les simulations ont appris

- La première version (cases cachées, aucun chiffre posé au départ) n'était gagnée que dans
  10 à 30 % des parties, même par les experts : un « OK » ne contrôle qu'une ligne de la fiche
  de l'autre, donc les premiers paris sont presque aveugles.
- Le levier le plus fort est le nombre de chiffres posés d'office (`open`) : passer de 0 à 8
  fait monter le mode Classique d'environ 10 % à plus de 80 %.
- Voir l'emplacement des cases secrètes de l'autre rend les questions très efficaces :
  un « oui » sur une ligne qui ne contient qu'une case secrète donne directement sa valeur.
- Les nombres de tours élevés en Expert et Silence viennent surtout des retours en arrière
  (effacer un pari démenti), qui ne coûtent pas de jeton.
