using Npgsql;
using Testcontainers.PostgreSql;

namespace DeliveryControlCenter.IntegrationTests;

/// <summary>
/// An isolated PostgreSQL database for one fixture: a Testcontainers instance by default, or a
/// uniquely named database on the server named by <see cref="ServerVariable"/>.
/// </summary>
/// <remarks>
/// Testcontainers needs a Docker-compatible API, which Apple's native <c>container</c> runtime does
/// not provide. <c>tools/run-native-integration-tests.sh</c> starts throwaway native services and
/// supplies <see cref="ServerVariable"/> and <see cref="RedisVariable"/>. Each fixture still gets an
/// empty database of its own, and drops it on disposal, so isolation matches the container path.
/// </remarks>
internal sealed class IntegrationPostgres : IAsyncDisposable
{
    public const string ServerVariable = "DCC_INTEGRATION_POSTGRES";
    public const string RedisVariable = "DCC_INTEGRATION_REDIS";

    private readonly string _databasePrefix;
    private readonly string? _server;
    private readonly PostgreSqlContainer? _container;
    private string? _databaseName;
    private string? _connectionString;

    public IntegrationPostgres(string databasePrefix)
    {
        _databasePrefix = databasePrefix;
        _server = ExternalServer;
        if (_server is null)
        {
            _container = new PostgreSqlBuilder("postgres:17.6")
                .WithDatabase(databasePrefix)
                .WithUsername("dcc")
                .WithPassword("dcc-integration-tests")
                .Build();
        }
    }

    public static string? ExternalServer => ReadExternal(ServerVariable);

    public static string? ExternalRedis => ReadExternal(RedisVariable);

    public string ConnectionString =>
        _connectionString ?? throw new InvalidOperationException("The database has not been started.");

    public async Task StartAsync(CancellationToken cancellationToken)
    {
        if (_container is not null)
        {
            await _container.StartAsync(cancellationToken);
            _connectionString = _container.GetConnectionString();
            return;
        }

        // The name is built only from a constant prefix and a GUID, so quoting it is safe.
        _databaseName = $"{_databasePrefix}_{Guid.NewGuid():N}";
        await ExecuteOnServerAsync($"CREATE DATABASE \"{_databaseName}\"", cancellationToken);
        _connectionString = new NpgsqlConnectionStringBuilder(_server) { Database = _databaseName }.ConnectionString;
    }

    public async ValueTask DisposeAsync()
    {
        if (_container is not null)
        {
            await _container.DisposeAsync();
            return;
        }

        if (_databaseName is not null)
        {
            NpgsqlConnection.ClearAllPools();
            await ExecuteOnServerAsync($"DROP DATABASE IF EXISTS \"{_databaseName}\" WITH (FORCE)", CancellationToken.None);
        }
    }

    // Both variables are required; one without the other falls back to Testcontainers entirely.
    private static string? ReadExternal(string variable)
    {
        var server = Environment.GetEnvironmentVariable(ServerVariable);
        var redis = Environment.GetEnvironmentVariable(RedisVariable);
        if (string.IsNullOrWhiteSpace(server) || string.IsNullOrWhiteSpace(redis))
        {
            return null;
        }

        return variable == ServerVariable ? server : redis;
    }

    private async Task ExecuteOnServerAsync(string sql, CancellationToken cancellationToken)
    {
        await using var connection = new NpgsqlConnection(_server);
        await connection.OpenAsync(cancellationToken);
        await using var command = new NpgsqlCommand(sql, connection);
        await command.ExecuteNonQueryAsync(cancellationToken);
    }
}
