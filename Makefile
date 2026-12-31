SHELL := /bin/bash
IN := scripts/in-docker.sh

.PHONY: setup engine-image test-engine test-asan test-tsan clean

setup: engine-image
	@if [ -f package.json ]; then npm ci; fi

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
