# MODE selects one consistent project/overlay for operations.
MODE ?= prod
DEV_PORT ?= 8789
ifeq ($(MODE),dev)
DC = docker compose -p $(or $(PROJECT),anden-dev) -f compose.yaml -f compose.dev.yaml
export ANDEN_PORT := $(DEV_PORT)
else ifeq ($(MODE),prod)
DC = docker compose $(if $(PROJECT),-p $(PROJECT)) -f compose.yaml -f compose.prod.yaml
else ifeq ($(MODE),base)
DC = docker compose $(if $(PROJECT),-p $(PROJECT)) -f compose.yaml
else
$(error MODE must be base, dev or prod)
endif
# Check the effective name, including .env, environment and explicit -p.
# This check is read-only and precedes any container operation.
.PHONY: portable-project
portable-project:
	@$(DC) config --format json | python3 -c 'import json,sys; p=json.load(sys.stdin)["name"]; sys.exit("Refusing reserved production project: anden") if p=="anden" else None'
.DEFAULT_GOAL := up
up down logs update backup restore admin doctor: portable-project
export ARCHIVE BACKUP_DIR
.PHONY: up down dev test logs update backup restore admin doctor deploy
up:
	$(DC) up -d --wait
down:
	$(DC) --profile '*' down
dev:
	$(MAKE) MODE=dev up
test:
	bash scripts/test.sh
logs:
	$(DC) logs -f --tail=100
deploy:
	$(MAKE) MODE=prod up
update:
	$(DC) pull --policy always
	$(DC) up -d --no-build --wait
backup:
	bash scripts/state.sh backup $(filter-out docker compose,$(DC))
restore:
	bash scripts/state.sh restore $(filter-out docker compose,$(DC))
admin:
	@$(DC) exec -T api python admin_control.py issue
doctor:
	@docker compose version
	@$(DC) config -q
	@$(DC) ps
	@set -e; for s in $($(DC) config --services); do case "$s" in api|maintenance) \
	  id=$($(DC) ps -q "$s"); test -n "$id" && [ "$(docker inspect -f '{{.State.Health.Status}}' "$id")" = healthy ] || { echo "$s: missing or unhealthy"; exit 1; }; esac; done
	@$(DC) exec -T api python - < scripts/doctor.py
