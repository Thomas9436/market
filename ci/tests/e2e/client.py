"""Client HTTP minuscule pour les tests de bout en bout.

Bibliothèque standard uniquement (`urllib`) : une démonstration locale ne doit
pas dépendre d'un téléchargement, et un test qui s'installe en une ligne se
lance aussi sur le poste d'un correcteur.

Ce qu'il apporte par rapport à `urllib.request.urlopen` nu :

- il **ne lève pas** sur 4xx/5xx — un 403 est un résultat attendu dans ces
  tests, pas un incident ;
- il garde les **cookies** d'une requête à l'autre (la boutique s'appuie sur un
  cookie `httpOnly` pour la session et pour les références de commande) ;
- il décode `application/problem+json` comme du JSON ordinaire.
"""
from __future__ import annotations

import json
import urllib.error
import urllib.request
from dataclasses import dataclass, field
from http.cookiejar import CookieJar
from typing import Any


@dataclass
class Reponse:
    status: int
    corps: Any
    entetes: dict[str, str]
    texte: str

    def json(self) -> Any:
        if self.corps is None:
            raise AssertionError(f"Réponse non JSON (HTTP {self.status}) : {self.texte[:200]}")
        return self.corps


@dataclass
class Client:
    """Un appelant HTTP, avec son propre bocal à cookies (donc sa propre session)."""

    base: str
    jeton: str | None = None
    cookies: CookieJar = field(default_factory=CookieJar)

    def __post_init__(self) -> None:
        self.base = self.base.rstrip("/")
        self._opener = urllib.request.build_opener(
            urllib.request.HTTPCookieProcessor(self.cookies)
        )

    def requete(
        self,
        methode: str,
        chemin: str,
        corps: Any = None,
        entetes: dict[str, str] | None = None,
        jeton: str | None = None,
    ) -> Reponse:
        donnees = None if corps is None else json.dumps(corps).encode()
        tous = {"accept": "application/json", **(entetes or {})}
        if donnees is not None:
            tous.setdefault("content-type", "application/json")
        porteur = jeton if jeton is not None else self.jeton
        if porteur:
            tous["authorization"] = f"Bearer {porteur}"

        requete = urllib.request.Request(
            self.base + chemin, data=donnees, headers=tous, method=methode
        )
        try:
            with self._opener.open(requete, timeout=30) as reponse:
                return self._lire(reponse.status, reponse.read(), dict(reponse.headers))
        except urllib.error.HTTPError as erreur:
            # C'est ici que tout se joue : un 401 ou un 403 est une RÉPONSE,
            # pas une exception. Les laisser remonter obligerait chaque test à
            # écrire un try/except autour de l'assertion la plus importante.
            return self._lire(erreur.code, erreur.read(), dict(erreur.headers))

    @staticmethod
    def _lire(status: int, brut: bytes, entetes: dict[str, str]) -> Reponse:
        texte = brut.decode("utf-8", errors="replace")
        # Les noms d'en-tête HTTP ne sont pas sensibles à la casse : on les
        # range en minuscules une fois pour toutes, pour que les tests
        # puissent écrire `entetes["content-type"]` sans se demander ce que la
        # bibliothèque a renvoyé.
        entetes = {cle.lower(): valeur for cle, valeur in entetes.items()}
        try:
            corps = json.loads(texte) if texte else None
        except json.JSONDecodeError:
            corps = None
        return Reponse(status=status, corps=corps, entetes=entetes, texte=texte)

    def get(self, chemin: str, **kwargs: Any) -> Reponse:
        return self.requete("GET", chemin, **kwargs)

    def post(self, chemin: str, corps: Any = None, **kwargs: Any) -> Reponse:
        return self.requete("POST", chemin, corps, **kwargs)

    def put(self, chemin: str, corps: Any = None, **kwargs: Any) -> Reponse:
        return self.requete("PUT", chemin, corps, **kwargs)

    def graphql(self, requete: str, variables: dict[str, Any] | None = None) -> Reponse:
        return self.post("/graphql", {"query": requete, "variables": variables or {}})
