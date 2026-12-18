# pgAdmin (outil optionnel)

Interface web pour inspecter PostgreSQL pendant le développement et la démo.
Lancée à la demande : `python market.py tools` → http://localhost:5050

- `servers.json` — connexion au conteneur `postgres` préconfigurée (aucun mot de passe stocké ici).
- **Technologie :** image `dpage/pgadmin4:8`
- Non nécessaire au fonctionnement de la plateforme : ce conteneur n'est pas démarré par `market.py up`.
