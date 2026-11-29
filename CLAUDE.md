# carcassonne-coach — contexte pour Claude

Coach d'IA pour **Carcassonne** (jeu de base, 2 joueurs) sur **Board Game Arena** (BGA).
Auteur : Jérémie (pseudo BGA **Jadiema**, membre de l'équipe de France). Le coach
accompagne son livre « Carcassonne, le jeu autrement – Du hasard à l'intelligence
artificielle » (Éditions Jadiema).
Langue du projet : **français** (code commenté en français, messages et docs en français).

## Architecture

- **Extension Firefox** (Manifest V3, identifiant `jgrisolia@free.fr`, version 3.1.3, signée
  par Mozilla en mode non répertorié et publiée), mise à jour automatique via `updates.json`) :
  - `content-script.js` : lit la position sur BGA, panneau du coach (onglets Probabilités et
    Analyse), bouton DISCLAIMER.
  - `probabilites.js` : calculs de l'onglet Probabilités (chapitres 1 à 3 du livre).
  - `telechargement.js` : bouton 💾 (lien de téléchargement jamais inséré dans la page : le
    routeur de BGA interceptait le clic ; cadre intérieur → page principale via le script
    d'arrière-plan ; sinon presse-papiers) ; testé par `tests/telechargement.test.js`.
  - `tuiles.js` : reconnaissance des tuiles (planches 1re et 2e édition, rotation, tuiles tirées
    visibles ou cachées), sans DOM ; testé par `tests/tuiles.test.js`.
  - `background.js` : utilise le serveur local s'il tourne (port 5555), sinon le moteur
    intégré au navigateur.
  - `engine_worker.js` + `pyodide/` : Python (Pyodide 0.26.4) + NumPy dans un Web Worker.
  - `browser_coach.py` : même analyse que le serveur, réseau calculé en NumPy.
- **Moteur** `carcassonne_engine.py` : règles, décompte, MCTS (`mcts_search`). Fin de partie
  (≤ 5 tuiles dans le sac) : `_endgame_search` fait le décompte final **juste après le coup**,
  sans tirer les tuiles restantes ni envisager les réponses : ce n'est **pas** une recherche
  exacte. Cases mortes (case qu'aucune tuile du sac ne peut remplir, calcul exact) :
  `condemn_value`, utilisé par le générateur de coups, le MCTS, `expectimax_rerank` et la fin de
  partie (`CONDEMN_WEIGHT`, variable `CARCASSONNE_CONDEMN`, 0 = coupé). Poids **0,5** : choisi
  sur les 15 parties de validation (meilleur accord avec les joueurs forts que 1 ou 0), **à
  confirmer sur des parties nouvelles**. `expectimax_rerank` (réponse de l'adversaire) est
  **désactivé** dans l'extension et le serveur (`REPLY_SEARCH = False`) : trop lent (5 à 9 s
  par coup examiné), sans gain mesuré en arène ; à reconstruire avant de le réactiver.
  Avec la tête value, le MCTS garde la valeur de chaque coup déjà évalué (aucun hasard :
  mêmes visites, plus rapide). L'extension fait **1000 simulations** (`ANALYSIS_SIMS`, plus de
  sélecteur de temps ; 60 s = simple limite de sécurité) : 1000 bat 5000 de +81 Elo [+34 ; +132],
  300 contre 1000 : -24 Elo [-73 ; +23] (arène, 200 parties chacune). Sac au format de l'extension (`remainingTiles`) :
  clés de `bag_key` (bords + ★ ; « CFFC|sep » = deux villes séparées, ≠ ville d'angle), sans
  la tuile à jouer, comme `replay_bga.py`. Validé : rejoue à l'identique les parties BGA.
- **Réseau** `neural_evaluator.py` (PyTorch) : encodeur 24 canaux, tête policy (case ×
  4 rotations) utilisée par le MCTS ; tête value **utilisée par la recherche depuis la v3.0.3** (réseau v33 entraîné sur l'auto-jeu :
  +74 Elo contre la v33 sans value, +69 Elo contre la v28 de la 3.0.2, matchs de 200 parties).
  `torch_free.py` : même calcul en NumPy (vérifié identique à 3,6e-7 près).
- **Serveur local** `server.py` (Flask, optionnel, plus rapide) : n'accepte que les requêtes
  venant de l'extension.
- **Données** : `replay_bga.py` rejoue exactement une partie exportée (JSON avec `rawLog`) ;
  `selfplay.py` fait jouer le coach contre lui-même → `parties/selfplay/`.

## Règles à respecter

1. **Jamais** de parties de joueurs dans Git (`parties/` est ignoré) : ce sont les données
   personnelles de tiers.
2. L'analyse reste **bloquée pendant une partie en cours** (seulement parties terminées et
   replays, y compris les adresses `/tablereplay`). Ne pas assouplir.
3. Après toute modification du moteur : `python replay_bga.py parties` doit afficher
   « N/N parties rejouées à l'identique ». Une optimisation doit donner **exactement** les
   mêmes coups et visites MCTS qu'avant (comparer avec l'ancienne version, même graine).
4. Après toute modification de l'encodeur ou du réseau : `python verify_torch_free.py parties`.
5. Nouvelle version de l'extension : augmenter `version` dans `manifest.json`, construire
   le `.xpi` avec `python build_xpi.py` (fichiers de l'extension uniquement) et le faire signer
   sur addons.mozilla.org ; notes pour les vérificateurs : `NOTES-VERIFICATEURS-MOZILLA.txt`.

## Commandes utiles

```powershell
python replay_bga.py parties                       # vérifie toutes les parties exportées
python selfplay.py --workers 4                     # auto-jeu (la nuit ; Ctrl+C pour arrêter)
python neural_evaluator.py train parties 30        # entraînement (humain + auto-jeu)
python evaluate_model.py parties --step 2          # banc de test : top1/top3 vs joueurs forts
python verify_torch_free.py parties                # réseau NumPy = réseau PyTorch
node --test tests/probabilites.test.js tests/tuiles.test.js tests/telechargement.test.js   # tests de l'extension
python tests/test_holes.py                         # trous du plateau
python tests/test_positions.py                     # batterie positions_tests/ + cases mortes
python extraire_position.py partie.json 54 positions_tests/x.json --attendus 7,1,3   # nouvelle position (sans pseudo)
```

## État actuel (3.1.3, signée et publiée)

- 3.1.3 : cases mortes (`condemn_value`, poids 0,5), sac du moteur corrigé (CFFC, tuile à jouer
  retirée), 1000 simulations fixes sans sélecteur de temps, réponse de l'adversaire coupée,
  bouton 💾 corrigé (`telechargement.js`), batterie `positions_tests/`.
  Signée par Mozilla, release GitHub v3.1.3 (seule release ; v3.1.2 supprimée), `updates.json`
  pointe sur v3.1.3 (sha256 `39b92465…b8e8` du fichier signé).

- Reconnaissance des tuiles (3.1.2) : `tuiles.js`. Plateau lu par l'id `tile_N` (indépendant du
  graphisme) ; tuile en main lue par la position de l'image, planche 2e édition (`BG_POS_TO_ID`)
  ou 1re édition (`ED1_POS_TO_LETTER`, copie figée de `ed1_art_table.json`, vérifiée par un test).
  Dans un replay, le graphisme est celui des préférences du joueur dont on prend le point de vue.
  BGA montre deux tuiles tirées (bandeau = joueur actif, panneau = prochaine tuile de l'autre) ;
  du point de vue du joueur actif, celle de l'adversaire est cachée. En-tête « restantes » = pioche
  = compteur de BGA ; les probabilités de type portent sur les tuiles non vues (cachée comprise).
  Erreurs du moteur avec un `code` traduit FR/EN dans le panneau.
- Extension 3.1.1 : réseau **v33** (tête policy + tête value), entraîné sur les parties de
  joueurs forts et l'auto-jeu. Validation (15 parties, 989 positions), case seule :
  top1 41,2 %, top3 71,0 % (heuristique : 35,6 % / 57,0 %).
- Analyse **réservée aux parties terminées et aux replays** (3.0.4) : interdite par défaut,
  autorisée seulement avec une preuve de fin (`finishedProof()`), vérifiée à chaque point
  d'entrée (bouton, export JSON, serveur local, worker).
- Renvois vers le livre (3.1.1) : `livre.js` (liens, titres FR/EN, pastilles « 📖 ch. N »), bouton
  du livre en bas du panneau, section À propos de la fenêtre de l'icône, page de bienvenue
  (`welcome.html`) ouverte seulement à l'installation ; liens vers les sections Le livre / The book
  des README (README.md en anglais, README.fr.md en français). Onglet Probabilités à gauche.
- Onglet **Probabilités** (3.1.0) : sac, familles de tuiles, chances de tirage, entropie,
  trous du plateau ; lit la position uniquement via `extractFinishedState()` et suit le replay.
  En-tête du panneau et onglet lisent la même position.
- v32 : le MCTS classe les coups par **nombre de visites**, et la valeur d'un meeple en
  réserve suit le **prix du meeple** du chapitre 8 du livre (λ = 0,4 à 2,4 point par tour
  bloqué selon la réserve).
- Les parties d'auto-jeu générées avec la v31 sont à écarter de l'entraînement
  (`parties/selfplay_v31/`, non lu par `train`).
- `bench_mcts.py` : banc de test du MCTS (top1/top3 contre les coups des joueurs forts).
- Aucun pseudo de joueur dans le dépôt : `python verifier_pseudos.py` avant chaque publication.
- Publication : créer la release GitHub **avant** de pousser `updates.json`.

PC de développement : Intel i7-7700 (4 cœurs), 32 Go de RAM, NVIDIA Quadro P2000, Windows.
