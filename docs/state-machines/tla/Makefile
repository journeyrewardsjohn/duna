# Reruns every TLC check for the Duna state-machine specifications.
#   make tools   download the official tla2tools.jar (TLA+ project release) into ~/.cache/duna-tla
#   make check   run every row of checks.tsv and rewrite RESULTS.md
#   make check MODULE=Premium   run one module (RESULTS.md is left alone)
# Needs a Java runtime 11 or newer: JAVA=/path/to/java make check
JAVA ?= java
TLA_VERSION ?= v1.8.0
TLA2TOOLS ?= $(HOME)/.cache/duna-tla/tla2tools.jar
MODULE ?=

.PHONY: tools check

tools:
	mkdir -p $(dir $(TLA2TOOLS))
	curl -fsSL -o $(TLA2TOOLS) https://github.com/tlaplus/tlaplus/releases/download/$(TLA_VERSION)/tla2tools.jar

check:
	JAVA="$(JAVA)" TLA2TOOLS="$(TLA2TOOLS)" ./check.sh $(MODULE)
	-pnpm exec prettier --write RESULTS.md
