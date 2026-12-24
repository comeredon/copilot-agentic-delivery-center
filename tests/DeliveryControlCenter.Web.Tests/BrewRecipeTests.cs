using DeliveryControlCenter.Web.Brewing;

namespace DeliveryControlCenter.WebTests;

public sealed class BrewRecipeTests
{
    private const string ShortTargetTime = "2:45\u20133:15";
    private const string LongTargetTime = "3:15\u20133:45";

    [Fact]
    public void NewRecipe_StartsAtDefaultDoseWithDefaultOutputs()
    {
        var recipe = new BrewRecipe();

        recipe.Dose.ShouldBe(15);
        recipe.WaterGrams.ShouldBe(250);
        recipe.BloomGrams.ShouldBe(45);
        recipe.TargetTime.ShouldBe(ShortTargetTime);
    }

    [Fact]
    public void Bounds_MatchTheExistingRangeInput()
    {
        BrewRecipe.MinimumDose.ShouldBe(10);
        BrewRecipe.MaximumDose.ShouldBe(40);
        BrewRecipe.DefaultDose.ShouldBe(15);
    }

    [Theory]
    [InlineData(10, 167, 30, ShortTargetTime)]
    [InlineData(15, 250, 45, ShortTargetTime)]
    [InlineData(20, 333, 60, ShortTargetTime)]
    [InlineData(21, 350, 63, LongTargetTime)]
    [InlineData(22, 367, 66, LongTargetTime)]
    [InlineData(40, 667, 120, LongTargetTime)]
    public void Outputs_AtDose_MatchTheExistingFormulas(int dose, int water, int bloom, string targetTime)
    {
        var recipe = new BrewRecipe { Dose = dose };

        recipe.WaterGrams.ShouldBe(water);
        recipe.BloomGrams.ShouldBe(bloom);
        recipe.TargetTime.ShouldBe(targetTime);
    }

    [Theory]
    [InlineData(10)]
    [InlineData(22)]
    [InlineData(40)]
    public void Reset_FromAnyDose_ReturnsToDefaultAndRecomputesOutputs(int startingDose)
    {
        var recipe = new BrewRecipe { Dose = startingDose };
        recipe.Dose.ShouldBe(startingDose);
        recipe.WaterGrams.ShouldNotBe(250);
        recipe.BloomGrams.ShouldNotBe(45);

        recipe.Reset();

        recipe.Dose.ShouldBe(15);
        recipe.WaterGrams.ShouldBe(250);
        recipe.BloomGrams.ShouldBe(45);
        recipe.TargetTime.ShouldBe(ShortTargetTime);
    }

    [Fact]
    public void Reset_WhenAlreadyDefault_LeavesOutputsUnchanged()
    {
        var recipe = new BrewRecipe();

        recipe.Reset();

        recipe.Dose.ShouldBe(15);
        recipe.WaterGrams.ShouldBe(250);
        recipe.BloomGrams.ShouldBe(45);
        recipe.TargetTime.ShouldBe(ShortTargetTime);

        recipe.Reset();

        recipe.Dose.ShouldBe(15);
        recipe.WaterGrams.ShouldBe(250);
        recipe.BloomGrams.ShouldBe(45);
        recipe.TargetTime.ShouldBe(ShortTargetTime);
    }
}
