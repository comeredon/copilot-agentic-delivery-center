using DeliveryControlCenter.Infrastructure.Persistence;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Testcontainers.Redis;

namespace DeliveryControlCenter.IntegrationTests;

/// <summary>
/// Boots the real API pipeline against throwaway Postgres and Redis instances. Nothing here
/// stubs the data layer, so these tests exercise the actual EF model and the actual cache.
/// </summary>
public sealed class ApiFixture : WebApplicationFactory<Program>, IAsyncLifetime
{
    private readonly IntegrationPostgres _postgres = new("deliverydb");
    private readonly string? _externalRedis = IntegrationPostgres.ExternalRedis;
    private readonly RedisContainer? _redis;

    public ApiFixture()
    {
        if (_externalRedis is null)
        {
            _redis = new RedisBuilder("redis:8.2").Build();
        }
    }

    public async ValueTask InitializeAsync()
    {
        var cancellationToken = TestContext.Current.CancellationToken;
        await _postgres.StartAsync(cancellationToken);
        if (_redis is not null)
        {
            await _redis.StartAsync(cancellationToken);
        }

        using var scope = Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<DeliveryDbContext>();
        await db.Database.MigrateAsync(cancellationToken);
        await StoreDataSeeder.SeedAsync(db, cancellationToken);
    }

    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        builder.UseSetting("ConnectionStrings:deliverydb", _postgres.ConnectionString);
        builder.UseSetting("ConnectionStrings:cache", _externalRedis ?? _redis?.GetConnectionString());
        builder.UseSetting("GitHub:Enabled", "false");
        builder.UseSetting("Delivery:RepositoryOwner", "comeredon");
        builder.UseSetting("Delivery:RepositoryName", "copilot-agentic-delivery-center");
        builder.UseEnvironment("Development");
    }

    public override async ValueTask DisposeAsync()
    {
        await base.DisposeAsync();
        if (_redis is not null)
        {
            await _redis.DisposeAsync();
        }

        await _postgres.DisposeAsync();
    }

    async ValueTask IAsyncDisposable.DisposeAsync() => await DisposeAsync();
}

[CollectionDefinition(nameof(ApiSuite))]
public sealed class ApiSuite : ICollectionFixture<ApiFixture>;
