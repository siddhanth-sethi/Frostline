SHELL := /bin/bash
IN := scripts/in-docker.sh

.PHONY: setup engine-image test-engine test-asan test-tsan clean

setup: engine-image
	@if [ -f package.json ]; then npm ci && npx playwright install chromium firefox webkit; fi

engine-image:
	docker build --quiet --target dev -t frostline-engine-dev -f docker/engine.Dockerfile docker

test-engine: engine-image
	$(IN) scripts/engine-test.sh gcc
	$(IN) scripts/engine-test.sh clang

test-asan: engine-image
	$(IN) scripts/engine-test.sh asan

test-tsan: engine-image
	$(IN) scripts/engine-test.sh tsan

clean:
	-docker volume rm frostline-build

.PHONY: web-dev test-web

web-dev:
	npm run dev -w web

test-web: parity
	npm run coverage -w web
	npm run build -w web
	node scripts/size-check.mjs



.PHONY: check

# Everything CI runs. One after another, so the output stays readable.
check:
	$(MAKE) check-readme
	$(MAKE) security
	$(MAKE) test-engine
	$(MAKE) test-asan
	$(MAKE) test-tsan
	$(MAKE) coverage
	$(MAKE) fuzz
	$(MAKE) mutate-engine
	$(MAKE) crash-test
	$(MAKE) cluster-test
	$(MAKE) test-web
	$(MAKE) test-api
	$(MAKE) server-smoke
	$(MAKE) e2e
	$(MAKE) lighthouse
	$(MAKE) visual
	scripts/mark-checked.sh

.PHONY: security
security:
	scripts/security.sh

.PHONY: fuzz

FUZZ_SECONDS ?= 30

fuzz: engine-image
	$(IN) scripts/fuzz.sh $(FUZZ_SECONDS)

.PHONY: mutate-engine mutate-web mutate

# The engine's deliberate mistakes, then Stryker on the parser and web/src/lib.
mutate: mutate-engine mutate-web

mutate-web:
	npm run mutate -w web

mutate-engine: engine-image
	$(IN) scripts/mutate-engine.py

.PHONY: coverage

coverage: engine-image
	$(IN) scripts/engine-test.sh coverage

.PHONY: wasm

wasm:
	scripts/build-wasm.sh

.PHONY: parity

parity: engine-image
	$(IN) scripts/parity.sh

.PHONY: e2e e2e-all

e2e:
	npm run test -w e2e -- --project=chromium

e2e-all:
	npm run test -w e2e

.PHONY: lighthouse visual visual-update

lighthouse:
	npm run build -w web
	node e2e/lighthouse.mjs

visual:
	scripts/visual.sh

visual-update:
	scripts/visual.sh --update-snapshots=all

.PHONY: smoke

# make smoke URL=https://...
smoke:
	scripts/smoke.sh $(URL)

.PHONY: crash-test

ROUNDS ?= 20

crash-test: engine-image
	$(IN) scripts/crash-test.sh $(ROUNDS)

.PHONY: test-api

test-api:
	npm run typecheck -w api
	npm run coverage -w api

.PHONY: up up-cluster down server-smoke

up:
	docker compose up -d --build
	@echo "http://localhost:8787  (lab: http://localhost:8787/lab)"

up-cluster:
	ENGINE_ADDR=coordinator:50051 docker compose --profile cluster up -d --build
	@echo "http://localhost:8787  (four shards; lab: http://localhost:8787/lab)"

down:
	docker compose --profile cluster down

server-smoke:
	scripts/server-smoke.sh
	scripts/server-smoke.sh cluster

.PHONY: cluster-test

cluster-test: engine-image
	$(IN) scripts/cluster-test.sh

.PHONY: bench bench-trails

# Minutes of heavy work on an otherwise idle machine. Writes BENCHMARKS.md and benchmarks.json.
bench: engine-image
	$(IN) scripts/bench.sh
	$(IN) scripts/bench-trails.sh
	node scripts/bench-report.mjs all
	node scripts/check-readme.mjs --write

.PHONY: check-readme gif og pictures

check-readme:
	node scripts/check-readme.mjs --external

# The picture a shared link shows.
og:
	npm run build -w web
	node e2e/make-og.mjs

# The home page in both themes, for the readme.
pictures:
	npm run build -w web
	node e2e/make-pictures.mjs

# Records the demo as assets/demo.gif.
gif:
	npm run build -w web
	node e2e/make-gif.mjs

# Why the slow traces are slow, and the same speeds with 2 million accounts.
bench-trails: engine-image
	$(IN) scripts/bench-trails.sh
	node scripts/bench-report.mjs trails
	node scripts/check-readme.mjs --write
