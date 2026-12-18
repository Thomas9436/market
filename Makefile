# Raccourcis (macOS / Linux). Sous Windows, utilisez directement : python market.py <commande>
PY ?= python3

.PHONY: up down reset status seed verify rbac-demo explain backup restore-test purge-logs tools psql lake-run catalog time-travel live stream-stock stream-orders stream-clics clics fraude trafic demo observability e2e circuit bulkhead debit charge test-integration
up:            ; $(PY) market.py up
down:          ; $(PY) market.py down
reset:         ; $(PY) market.py reset
status:        ; $(PY) market.py status
seed:          ; $(PY) market.py seed --force
verify:        ; $(PY) market.py verify
e2e:           ; $(PY) market.py e2e
lake-run:      ; $(PY) market.py lake-run
catalog:       ; $(PY) market.py catalog
time-travel:   ; $(PY) market.py time-travel
observability: ; $(PY) market.py observability
live:          ; $(PY) market.py live
stream-stock:  ; $(PY) market.py stream-stock
stream-orders: ; $(PY) market.py stream-orders
stream-clics:  ; $(PY) market.py stream-clics
clics:         ; $(PY) market.py clics
fraude:        ; $(PY) market.py fraude
trafic:        ; $(PY) market.py trafic
demo:          ; $(PY) market.py demo
circuit:       ; $(PY) market.py circuit
bulkhead:      ; $(PY) market.py bulkhead
debit:         ; $(PY) market.py debit
charge:        ; $(PY) market.py charge
test-integration: ; $(PY) market.py test-integration
rbac-demo:     ; $(PY) market.py rbac-demo
explain:       ; $(PY) market.py explain
backup:        ; $(PY) market.py backup
restore-test:  ; $(PY) market.py restore-test
purge-logs:    ; $(PY) market.py purge-logs
tools:         ; $(PY) market.py tools
psql:          ; $(PY) market.py psql
mongosh:       ; $(PY) market.py mongosh
token:         ; $(PY) market.py token
verify-catalog:; $(PY) market.py verify-catalog
jwt-keys:      ; $(PY) market.py jwt-keys
