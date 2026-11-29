"""
🧩 Extrait une position d'une partie BGA pour la batterie de tests (positions_tests/)
===================================================================================
La position est rejouée exactement (replay_bga.py), puis enregistrée au format
du JSON envoyé par l'extension (GameState.from_json la relit), SANS AUCUN PSEUDO :
les joueurs s'appellent par leur couleur. Le sac = tuiles non encore posées.

Usage :
    python extraire_position.py partie.json 54 positions_tests/ville_condamnee_54.json \
        --attendus 7,1,3 [--interdits 4,-4,3] [--commentaire "..."]
    (54 = 54e tuile posée par les joueurs, sans compter la tuile de départ)

Les coups s'écrivent x,y,rotation (rotation du moteur, 0 à 3), comme dans le panneau.
"""
import argparse, json, sys
from collections import Counter
from pathlib import Path

import carcassonne_engine as E
import replay_bga as R


def position_json(G, state, mover: int) -> dict:
    sd = E._state_to_dict(state, mover)
    colors = G["colors"]
    for i, p in enumerate(sd["players"]):
        p["name"] = colors[i]            # aucun pseudo : la couleur sert de nom
        p["color"] = colors[i]
    for t in sd["board"]:
        if t["meeple"]:
            t["meeple"]["color"] = colors[["Rouge", "Bleu", "Vert", "Jaune", "Noir"].index(t["meeple"]["color"])]
    sd.pop("_state", None)
    sd["remainingTiles"] = dict(sorted(Counter(E.bag_key(t) for t in state.draw_pile).items()))
    sd["remainingCount"] = len(state.draw_pile)
    sd["activePlayer"] = {"name": colors[mover], "color": colors[mover]}
    return sd


def check_roundtrip(state, data: dict):
    """La position relue doit être identique à la position rejouée."""
    g = E.GameState.from_json(data)

    def spot(s, k, t):
        """Emplacement du meeple, au nom près (city_0 et city_3 = même ville d'une tuile)."""
        sp = t.meeple_spot
        if sp and sp.startswith("city"):
            return ("city", s._get_city_group(k[0], k[1], int(sp.split("_")[1])))
        if sp and sp.startswith("field"):
            return ("field", frozenset(E._farmer_segment(t) or ()))
        return sp

    a = {k: (t.edges, t.meeple_player, spot(state, k, t)) for k, t in state.board.items()}
    b = {k: (t.edges, t.meeple_player, spot(g, k, t)) for k, t in g.board.items()}
    if a != b or g.scores != state.scores or g.meeples != state.meeples:
        raise SystemExit("❌ la position relue diffère de la position rejouée")
    # sac comparé type par type (ville d'angle et villes séparées distinguées)
    bag = lambda s: Counter(id(t) for t in s.draw_pile)
    if bag(g) != bag(state):
        raise SystemExit("❌ le sac relu diffère du sac rejoué")
    if g.current_tile is not state.current_tile:
        raise SystemExit("❌ tuile en main relue différente")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("partie"); ap.add_argument("tuile", type=int); ap.add_argument("sortie")
    ap.add_argument("--attendus", nargs="*", default=[], help="coups attendus en 1re place (x,y,rot)")
    ap.add_argument("--interdits", nargs="*", default=[], help="coups qui ne doivent pas être 1ers")
    ap.add_argument("--commentaire", default="")
    a = ap.parse_args()
    data = json.load(open(a.partie, encoding="utf-8-sig"))
    G, states, _ = R.replay(data)
    state, played, mover = states[a.tuile - 1]          # tuile de départ non comptée
    out = position_json(G, state, mover)
    check_roundtrip(state, out)
    coup = lambda s: [int(v) for v in s.split(",")]
    out["test"] = {
        "joueur": mover,
        "tuile": a.tuile,
        "attendus": [coup(s) for s in a.attendus],
        "interdits": [coup(s) for s in a.interdits],
        "coup_joue": list(played[:3]),
        "commentaire": a.commentaire,
    }
    Path(a.sortie).parent.mkdir(parents=True, exist_ok=True)
    json.dump(out, open(a.sortie, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    print(f"✅ {a.sortie} : tuile {a.tuile}, {out['activePlayer']['name']} joue "
          f"{state.current_tile.edges}, sac {len(state.draw_pile)}, coup joué {played[:3]}")


if __name__ == "__main__":
    sys.exit(main())
