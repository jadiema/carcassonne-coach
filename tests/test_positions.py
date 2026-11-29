"""Batterie de positions (positions_tests/) et cases mortes.   Lancer : python tests/test_positions.py

Chaque fichier de positions_tests/ est une position au format de l'extension (sans
pseudo), avec une section « test » :
  attendus  : coups (x, y, rotation) dont l'un doit être classé 1er par le coach ;
  interdits : coups qui ne doivent pas être classés 1ers.
Le coach est lancé comme dans l'extension (réseau NumPy, tête value), mais avec un
nombre de simulations fixe et une graine fixe : le résultat ne dépend pas du PC.
"""
import contextlib, io, json, os, random, sys, unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
os.chdir(ROOT)
import browser_coach as B
import carcassonne_engine as E

L = B.letter_tile_type
POSITIONS = sorted((ROOT / "positions_tests").glob("*.json"))
_net = None


def net():
    global _net
    if _net is None:
        with contextlib.redirect_stdout(io.StringIO()):
            _net = B.NumpyNeuralEvaluator(str(ROOT / "carcassonne_model.pt"), use_value=True)
    return _net


def coach_order(data: dict, sims: int = 1000):
    """Placements (x, y, rot) dans l'ordre du coach, sans doublon."""
    st = E.GameState.from_json(data)
    p = data["test"]["joueur"]
    random.seed(1)
    with contextlib.redirect_stdout(io.StringIO()):
        res = E.mcts_search(st, st.current_tile, p, simulations=sims, time_limit=600, neural_eval=net())
    order = []
    for r in res:
        k = [r["x"], r["y"], r["rotation"]]
        if k not in order:
            order.append(k)
    return order


class TestBatterie(unittest.TestCase):
    def test_positions(self):
        self.assertTrue(POSITIONS, "positions_tests/ est vide")
        for f in POSITIONS:
            with self.subTest(position=f.name):
                data = json.loads(f.read_text(encoding="utf-8-sig"))
                t = data["test"]
                order = coach_order(data)
                if t["attendus"]:
                    self.assertIn(order[0], t["attendus"],
                                  f"{f.name} : 1er = {order[0]}, attendus {t['attendus']} "
                                  f"(rang {[order.index(a) + 1 if a in order else None for a in t['attendus']]})")
                for k in t["interdits"]:
                    self.assertNotEqual(order[0], k, f"{f.name} : coup interdit {k} classé 1er")

    def test_sans_pseudo(self):
        """Les joueurs portent le nom de leur couleur, rien d'autre."""
        for f in POSITIONS:
            data = json.loads(f.read_text(encoding="utf-8-sig"))
            for p in data["players"]:
                self.assertEqual(p["name"], p["color"], f.name)
            self.assertNotIn("rawLog", data)
            self.assertNotIn("moveLog", data)
            self.assertNotIn("loggedInPlayer", data)


def ville_adverse(bag: dict):
    """Ville adverse (joueur 1) ouverte vers la case (0, 0) ; route en (1, -1) qui
    descend vers (1, 0). Tuile en main : virage V, qui peut amener une route sur le
    côté droit de (0, 0)."""
    st = E.GameState()
    e_rot = next(r for r in range(4) if E.rotate_edges("CFFF", r)[2] == "C")    # ville vers le bas
    st.place_tile(L("E"), 0, -1, e_rot, 1, f"city_{(0 + e_rot) % 4}")
    u_rot = next(r for r in range(4) if E.rotate_edges("RFRF", r)[2] == "R" and E.rotate_edges("RFRF", r)[3] == "F")
    st.place_tile(L("U"), 1, -1, u_rot)
    st.draw_pile = [L(k) for k, n in bag.items() for _ in range(n)]
    v_rot = next(r for r in range(4) if E.rotate_edges("FFRR", r)[0] == "R" and E.rotate_edges("FFRR", r)[3] == "R")
    return st, v_rot


class TestCasesMortes(unittest.TestCase):
    def test_meeple_bien_place(self):
        st, _ = ville_adverse({"E": 2})
        self.assertEqual(st.board[(0, -1)].meeple_player, 1)
        r = st._trace_structure(0, -1, 2, "city")
        self.assertEqual(r["meeples"], {1: 1})

    def test_condamne_ville_adverse(self):
        st, v_rot = ville_adverse({"E": 2, "U": 1})       # aucune tuile ville + route
        self.assertGreater(E.condemn_value(st, L("V"), 1, 0, v_rot, 0), 0.5)
        self.assertLess(E.condemn_value(st, L("V"), 1, 0, v_rot, 1), -0.5)    # vu du joueur 1

    def test_pas_condamnee_si_une_tuile_convient(self):
        st, v_rot = ville_adverse({"E": 2, "D": 1})       # D = ville + route : la case reste jouable
        self.assertEqual(E.condemn_value(st, L("V"), 1, 0, v_rot, 0), 0.0)

    def test_plancher_zero(self):
        st, v_rot = ville_adverse({"E": 2, "U": 1})
        st.place_tile(L("V"), 1, 0, v_rot)
        self.assertEqual(E._city_close_prob(st, {(0, -1)}), 0.0)

    def test_regle_coupee(self):
        st, v_rot = ville_adverse({"E": 2, "U": 1})
        old = E.CONDEMN_WEIGHT
        try:
            E.CONDEMN_WEIGHT = 0.0
            self.assertEqual(E._condemn_shift(0.4, 9.6), 0.4)
        finally:
            E.CONDEMN_WEIGHT = old


class TestSac(unittest.TestCase):
    """remainingTiles : la ville d'angle (N) et les deux villes séparées (I) ont les
    mêmes bords (CFFC) ; le sac relu doit les distinguer."""

    def relu(self, bag: dict):
        return E.GameState.from_json({"players": [{"name": "Rouge", "color": "Rouge", "score": 0,
                                                    "meeplesAvailable": 7}],
                                      "board": [], "remainingTiles": bag}).draw_pile

    def test_aller_retour_tous_les_types(self):
        for tt in E.TILE_TYPES:
            self.assertIs(self.relu({E.bag_key(tt): 1})[0], tt, E.bag_key(tt))

    def test_angle_et_separees(self):
        self.assertEqual(E.bag_key(L("I")), "CFFC|sep")
        self.assertEqual(E.bag_key(L("N")), "CFFC")
        pile = self.relu({"CFFC": 3, "CFFC|sep": 2})
        self.assertEqual(sum(t is L("N") for t in pile), 3)
        self.assertEqual(sum(t is L("I") for t in pile), 2)

    def test_sac_complet(self):
        from collections import Counter
        keys = Counter(E.bag_key(t) for t in E.TILE_TYPES for _ in range(t.count))
        self.assertEqual(sum(keys.values()), 72)
        self.assertEqual(Counter(id(t) for t in self.relu(dict(keys))),
                         Counter(id(t) for t in E.TILE_TYPES for _ in range(t.count)))


if __name__ == "__main__":
    unittest.main(verbosity=2)
