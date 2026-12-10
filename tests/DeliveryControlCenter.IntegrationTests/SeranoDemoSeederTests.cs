using System.Text.Json;
using DeliveryControlCenter.Domain.Catalog;
using DeliveryControlCenter.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace DeliveryControlCenter.IntegrationTests;

public sealed class SeranoDemoSeederTests
{
    [Fact]
    public async Task SeedSeranoDemoAsync_AddsPublishedCoffeeWithoutChangingExistingCatalogRecords()
    {
        var cancellationToken = TestContext.Current.CancellationToken;
        await using var postgres = new IntegrationPostgres("serano_integration_tests");
        await postgres.StartAsync(cancellationToken);

        var options = new DbContextOptionsBuilder<DeliveryDbContext>()
            .UseNpgsql(postgres.ConnectionString)
            .Options;

        await using var db = new DeliveryDbContext(options);
        await db.Database.MigrateAsync(cancellationToken);
        await StoreDataSeeder.SeedAsync(db, cancellationToken);

        var originalCoffeeCount = await db.Coffees.CountAsync(cancellationToken);
        originalCoffeeCount.ShouldBe(12);

        // Snapshot persisted state, not the seeder's tracked entities, so both sides of the
        // comparison carry the database's numeric scale.
        db.ChangeTracker.Clear();
        var originalRecords = await CaptureCatalogRecordsAsync(db, cancellationToken);

        await StoreDataSeeder.SeedSeranoDemoAsync(db, cancellationToken);

        db.ChangeTracker.Clear();
        var coffees = await db.Coffees
            .Include(coffee => coffee.Variants)
            .ToListAsync(cancellationToken);
        var serano = coffees.Single(coffee => coffee.Slug == "serano");

        serano.Status.ShouldBe(CoffeeStatus.Active);
        serano.Variants.Count.ShouldBe(1);
        var variant = serano.Variants.Single();
        variant.BagSizeGrams.ShouldBe(250);
        variant.Grind.ShouldBe(GrindOption.WholeBean);
        variant.PriceUsd.ShouldBe(10m);
        variant.StockOnHand.ShouldBeGreaterThan(0);

        coffees.Count.ShouldBe(originalCoffeeCount + 1);
        var resultingRecords = await CaptureCatalogRecordsAsync(db, cancellationToken);
        foreach (var (recordKey, originalState) in originalRecords)
        {
            resultingRecords.ShouldContainKey(recordKey);
            resultingRecords[recordKey].ShouldBe(originalState);
        }
    }

    private static async Task<Dictionary<string, string>> CaptureCatalogRecordsAsync(
        DeliveryDbContext db,
        CancellationToken cancellationToken)
    {
        await db.Producers.ToListAsync(cancellationToken);
        await db.Coffees
            .Include(coffee => coffee.Descriptors)
            .Include(coffee => coffee.BrewRecommendations)
            .Include(coffee => coffee.Images)
            .Include(coffee => coffee.Variants)
            .AsSplitQuery()
            .ToListAsync(cancellationToken);

        return db.ChangeTracker.Entries()
            .ToDictionary(
                entry => $"{entry.Metadata.ClrType.FullName}/{entry.Property("Id").CurrentValue}",
                entry => JsonSerializer.Serialize(
                    entry.Properties
                        .OrderBy(property => property.Metadata.Name)
                        .Select(property => new
                        {
                            property.Metadata.Name,
                            Value = property.CurrentValue,
                        })));
    }
}
