# Grafana Tempo — stockage des traces

Tempo garde les traces envoyées par le [collecteur](../otel-collector/README.md) et les sert à
Grafana. **Aucun port n'est publié** sur la machine : on regarde les traces dans Grafana
(*Explore* → source de données **Tempo**), qui sert de fenêtre.

- Stockage **local**, dans le volume Docker `tempo-data`.
- Rétention **48 heures** : de quoi relire la démonstration de la veille. Au-delà, les traces d'un
  poste de développement n'intéressent personne.
- Blocs fermés toutes les minutes (`max_block_duration: 1m`) pour qu'une trace soit lisible tout de
  suite pendant une démonstration, et non cinq minutes plus tard.

## Retrouver une trace

| Ce qu'on cherche | Comment |
|---|---|
| La dernière commande passée | Grafana → Explore → Tempo → *Search* → `Service Name = orders-service` |
| Une requête précise | coller son `trace_id` (les logs des services le portent) dans *TraceQL* : `{}` puis l'identifiant |
| Automatiquement, pour une preuve | `python market.py observability --traces` |

Tempo n'est pas une sauvegarde : si le volume disparaît, les traces aussi. C'est voulu — une trace
est un outil de diagnostic du moment, pas une archive.
