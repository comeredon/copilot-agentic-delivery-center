using System.Data.Common;
using Microsoft.Extensions.Configuration;

var builder = DistributedApplication.CreateBuilder(args);

IResourceBuilder<IResourceWithConnectionString> deliveryDb;
IResourceBuilder<IResourceWithConnectionString> cache;

if (builder.Configuration.GetValue<bool>("UseExternalServices"))
{
    foreach (var name in new[] { "deliverydb", "cache" })
    {
        if (string.IsNullOrWhiteSpace(builder.Configuration.GetConnectionString(name)))
        {
            throw new InvalidOperationException(
                $"External services require ConnectionStrings:{name}. Configure AppHost user-secrets or environment variables.");
        }
    }

    // Native container addresses can change; retain the stored password when refreshing the host.
    if (builder.Configuration["ExternalServices:PostgresHost"] is { Length: > 0 } postgresHost)
    {
        var connectionString = new DbConnectionStringBuilder
        {
            ConnectionString = builder.Configuration.GetConnectionString("deliverydb")
        };
        connectionString["Host"] = postgresHost;
        connectionString["Port"] = 5432;
        builder.Configuration["ConnectionStrings:deliverydb"] = connectionString.ConnectionString;
    }

    deliveryDb = builder.AddConnectionString("deliverydb");
    cache = builder.AddConnectionString("cache");
}
else
{
    // A persistent volume requires a stable password; Aspire's generated default changes per run.
    // The secret lives in AppHost user-secrets, never in source or appsettings.
    var postgresPassword = builder.AddParameter("postgres-password", secret: true);

    var postgres = builder.AddPostgres("postgres", password: postgresPassword)
        .WithDataVolume("ninth-parallel-postgres-v1")
        .WithPgAdmin();

    deliveryDb = postgres.AddDatabase("deliverydb");

    cache = builder.AddRedis("cache")
        .WithRedisInsight();
}

// Migrations run to completion before anything else touches the schema.
var migrations = builder.AddProject<Projects.DeliveryControlCenter_MigrationService>("migrations")
    .WithReference(deliveryDb)
    .WithEnvironment(
        "DemoData__EnableSeranoCoffee",
        builder.Configuration.GetValue<bool>("DemoData:EnableSeranoCoffee").ToString())
    .WaitFor(deliveryDb);

var api = builder.AddProject<Projects.DeliveryControlCenter_Api>("api")
    .WithReference(deliveryDb)
    .WithReference(cache)
    .WaitFor(cache)
    .WaitForCompletion(migrations)
    .WithHttpHealthCheck("/health", endpointName: "http");

builder.AddProject<Projects.DeliveryControlCenter_Worker>("worker")
    .WithReference(deliveryDb)
    .WithReference(cache)
    .WaitForCompletion(migrations);

builder.AddProject<Projects.DeliveryControlCenter_Web>("web")
    .WithReference(api)
    .WithExternalHttpEndpoints();

await builder.Build().RunAsync();
