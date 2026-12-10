#!/bin/bash
# Runs a command against throwaway PostgreSQL and Redis containers on Apple's native container
# runtime, for macOS hosts without Docker. Testcontainers needs a Docker API, so the integration
# fixtures read DCC_INTEGRATION_POSTGRES and DCC_INTEGRATION_REDIS instead. The containers are
# separate from the storefront's, removed on exit, and never touch demo data.
#
# Usage:
#   bash tools/run-native-integration-tests.sh                      # integration tests
#   bash tools/run-native-integration-tests.sh <command> [args...]  # e.g. the quality gate
set -euo pipefail

fail() {
    printf 'Native integration services failed: %s\n' "$*" >&2
    exit 1
}

[[ "$(uname -s)" == Darwin && "$(uname -m)" == arm64 ]] ||
    fail "This script requires Apple Silicon macOS and Apple's container CLI."

for tool in container dotnet jq openssl; do
    command -v "$tool" >/dev/null || fail "Required command not found: $tool"
done

cd "$(dirname "$0")/.."
suffix=$(openssl rand -hex 4)
postgres="ninth-parallel-it-postgres-$suffix"
redis="ninth-parallel-it-cache-$suffix"
owner=dev.ninth-parallel.integration

if ! container system status >/dev/null 2>&1; then
    printf 'Starting Apple container services.\n'
    container system start --enable-kernel-install
fi

cleanup() {
    container stop "$postgres" "$redis" >/dev/null 2>&1 || true
}
trap cleanup EXIT

# A fresh random password per run keeps credentials out of the repository and process arguments.
POSTGRES_PASSWORD=$(openssl rand -hex 32)
export POSTGRES_PASSWORD

# Images match the Testcontainers pins in tests/DeliveryControlCenter.IntegrationTests.
container run --detach --rm --name "$postgres" --label "$owner=true" \
    --env POSTGRES_PASSWORD docker.io/library/postgres:17.6 >/dev/null
container run --detach --rm --name "$redis" --label "$owner=true" \
    docker.io/library/redis:8.2 >/dev/null

wait_ready() {
    local name=$1
    shift
    local attempt
    for ((attempt = 0; attempt < 60; attempt++)); do
        if container exec "$name" "$@" >/dev/null 2>&1; then
            return
        fi
        sleep 1
    done
    fail "$name did not become ready within 60 attempts. Inspect its container logs."
}

wait_ready "$postgres" pg_isready --host 127.0.0.1 --username postgres
wait_ready "$redis" redis-cli ping

container_ip() {
    local address
    address=$(container list --all --format json |
        jq -r --arg name "$1" '
            .[] | select(.configuration.id == $name) |
            .status.networks[0].ipv4Address // "" | split("/")[0]')
    [[ "$address" =~ ^([0-9]{1,3}\.){3}[0-9]{1,3}$ ]] ||
        fail "No native IPv4 address found for $1."
    printf '%s' "$address"
}

# Direct addressing avoids the localhost forwarding issue noted for the storefront launcher.
export DCC_INTEGRATION_POSTGRES="Host=$(container_ip "$postgres");Port=5432;Database=postgres;Username=postgres;Password=$POSTGRES_PASSWORD"
export DCC_INTEGRATION_REDIS="$(container_ip "$redis"):6379"
unset POSTGRES_PASSWORD

if [[ $# -eq 0 ]]; then
    set -- dotnet test tests/DeliveryControlCenter.IntegrationTests
fi

printf 'Native integration services ready; running: %s\n' "$*"
"$@"
