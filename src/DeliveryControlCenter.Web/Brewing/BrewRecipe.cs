namespace DeliveryControlCenter.Web.Brewing;

public sealed class BrewRecipe
{
    public const int DefaultDose = 15;
    public const int MinimumDose = 10;
    public const int MaximumDose = 40;

    public int Dose { get; set; } = DefaultDose;

    public int WaterGrams => (int)Math.Round(Dose * 16.67m, MidpointRounding.AwayFromZero);

    public int BloomGrams => Dose * 3;

    public string TargetTime => Dose <= 20 ? "2:45–3:15" : "3:15–3:45";

    public void Reset() => Dose = DefaultDose;
}
