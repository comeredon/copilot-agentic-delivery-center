#!/bin/bash
set -euo pipefail

fail() {
    printf 'Native startup failed: %s\n' "$*" >&2
    exit 1
}

[[ "$(uname -s)" == Darwin && "$(uname -m)" == arm64 ]] ||
    fail "This launcher requires Apple Silicon macOS and Apple's container CLI."

for tool in container dotnet jq openssl nc; do
    command -v "$tool" >/dev/null || fail "Required command not found: $tool"
done

cd "$(dirname "$0")/.."
apphost=src/DeliveryControlCenter.AppHost
postgres=ninth-parallel-native-postgres
redis=ninth-parallel-native-cache
volume=ninth-parallel-native-postgres-v1
owner=dev.ninth-parallel.native

dotnet restore --locked-mode
dotnet build DeliveryControlCenter.slnx
dotnet dev-certs https --check

if ! container system status >/dev/null 2>&1; then
    printf 'Starting Apple container services.\n'
    container system start --enable-kernel-install
fi

container_state() {
    container list --all --format json |
        jq -r --arg name "$1" --arg owner "$owner" '
            .[] | select(.configuration.id == $name) |
            if .configuration.labels[$owner] == "true"
            then .status.state else "foreign" end'
}

postgres_state=$(container_state "$postgres")
redis_state=$(container_state "$redis")
configure_connection=false
for state in "$postgres_state" "$redis_state"; do
    [[ "$state" != foreign ]] || fail "A container name is already owned by another application."
done

if [[ -z "$postgres_state" ]]; then
    volumes=$(container volume list --quiet)
    if printf '%s\n' "$volumes" | grep -Fxq "$volume"; then
        container volume inspect "$volume" |
            jq --exit-status --arg owner "$owner" '.[0].configuration.labels[$owner] == "true"' >/dev/null ||
            fail "Existing PostgreSQL volume is not owned by this launcher."
        [[ -n "${POSTGRES_PASSWORD:-}" ]] ||
            fail "Existing PostgreSQL volume found without its container. Supply its ORIGINAL POSTGRES_PASSWORD; no credentials or data were reset."
    else
        container volume create --label "$owner=true" "$volume"
    fi

    if [[ -z "${POSTGRES_PASSWORD:-}" ]]; then
        POSTGRES_PASSWORD=$(openssl rand -hex 32)
    fi
    [[ "$POSTGRES_PASSWORD" =~ ^[[:xdigit:]]{64}$ ]] ||
        fail "POSTGRES_PASSWORD must be the original 64-character hexadecimal password, or unset for a fresh database."
    export POSTGRES_PASSWORD

    container run --detach --name "$postgres" --label "$owner=true" \
        --volume "$volume:/var/lib/postgresql" \
        --env POSTGRES_PASSWORD --env POSTGRES_DB=deliverydb \
        docker.io/library/postgres:18.3
    configure_connection=true
elif [[ "$postgres_state" == stopped ]]; then
    container start "$postgres"
elif [[ "$postgres_state" != running ]]; then
    fail "PostgreSQL container is in unexpected state: $postgres_state"
fi

if [[ -z "$redis_state" ]]; then
    container run --detach --name "$redis" --label "$owner=true" \
        docker.io/library/redis:8.6
elif [[ "$redis_state" == stopped ]]; then
    container start "$redis"
elif [[ "$redis_state" != running ]]; then
    fail "Redis container is in unexpected state: $redis_state"
fi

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

wait_ready "$postgres" pg_isready --host 127.0.0.1 --username postgres --dbname deliverydb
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

postgres_ip=$(container_ip "$postgres")
redis_ip=$(container_ip "$redis")
[[ "$(printf 'PING\r\n' | nc -w 3 "$redis_ip" 6379 | tr -d '\r\n')" == +PONG ]] ||
    fail "Redis did not return PONG over the host-to-container network."

if [[ "$configure_connection" == true ]]; then
    export PGPASSWORD="$POSTGRES_PASSWORD"
    container exec --env PGPASSWORD "$postgres" psql --host "$postgres_ip" \
        --username postgres --dbname deliverydb --no-password --command 'SELECT 1' >/dev/null ||
        fail "PostgreSQL password verification failed; existing user-secrets were not replaced."

    # Keep credentials out of process arguments, logs, and repository files.
    printf '{"ConnectionStrings":{"deliverydb":"Host=%s;Port=5432;Database=deliverydb;Username=postgres;Password=%s","cache":"%s:6379"}}' \
        "$postgres_ip" "$POSTGRES_PASSWORD" "$redis_ip" | dotnet user-secrets set --project "$apphost"
    unset POSTGRES_PASSWORD PGPASSWORD
fi

export ExternalServices__PostgresHost="$postgres_ip"
export ConnectionStrings__cache="$redis_ip:6379"

printf 'Native services ready. PostgreSQL data persists in %s.\n' "$volume"
printf 'Stop Aspire with Ctrl+C; stop containers separately with:\n'
printf '  container stop %s %s\n' "$postgres" "$redis"
exec dotnet run --project "$apphost" --no-build -- --UseExternalServices=true
