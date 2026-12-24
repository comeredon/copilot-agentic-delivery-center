using System.Text.Json;
using System.Xml.Linq;

namespace DeliveryControlCenter.ArchitectureTests;

public sealed class AppHostLockTests
{
    [Theory]
    [InlineData("linux-x64")]
    [InlineData("osx-arm64")]
    [InlineData("win-x64")]
    public async Task AppHostLocks_MatchDirectPackageVersionsAndExcludeReportedYamlAdvisory(string platform)
    {
        var root = RepositoryRoot();
        var appHost = Path.Combine(root, "src", "DeliveryControlCenter.AppHost");
        var cancellationToken = TestContext.Current.CancellationToken;
        var project = XDocument.Parse(await File.ReadAllTextAsync(
            Path.Combine(appHost, "DeliveryControlCenter.AppHost.csproj"), cancellationToken));
        var centralPackages = XDocument.Parse(await File.ReadAllTextAsync(
            Path.Combine(root, "Directory.Packages.props"), cancellationToken));
        using var lockFile = JsonDocument.Parse(await File.ReadAllTextAsync(
            Path.Combine(appHost, $"packages.{platform}.lock.json"), cancellationToken));

        var packages = lockFile.RootElement.GetProperty("dependencies").GetProperty("net10.0");
        var versions = centralPackages.Descendants("PackageVersion")
            .ToDictionary(element => (string)element.Attribute("Include")!, element => (string)element.Attribute("Version")!);
        var sdkVersion = (string)project.Descendants("Sdk")
            .Single(element => (string?)element.Attribute("Name") == "Aspire.AppHost.Sdk")
            .Attribute("Version")!;

        sdkVersion.ShouldBe("13.6.5");
        foreach (var name in new[] { "Aspire.Hosting.AppHost", "Aspire.Hosting.PostgreSQL", "Aspire.Hosting.Redis" })
        {
            versions[name].ShouldBe(sdkVersion, name);
        }

        foreach (var reference in project.Descendants("PackageReference"))
        {
            var name = (string)reference.Attribute("Include")!;
            AssertDirectPackageVersion(packages, name, versions[name], platform);
        }

        foreach (var prefix in new[] { "Aspire.Dashboard.Sdk.", "Aspire.Hosting.Orchestration." })
        {
            var name = prefix + platform;
            packages.EnumerateObject()
                .Where(package => package.Name.StartsWith(prefix, StringComparison.Ordinal))
                .Select(package => package.Name)
                .ShouldBe(new[] { name }, platform);
            AssertDirectPackageVersion(packages, name, sdkVersion, platform);
        }

        packages.GetProperty("Aspire.Hosting").GetProperty("resolved").GetString()
            .ShouldBe(sdkVersion, $"{platform}: Aspire.Hosting");

        // GHSA-r5w3-c3gf-w53h affects YamlDotNet before 18.1.2.
        var yamlVersion = Version.Parse(packages.GetProperty("YamlDotNet").GetProperty("resolved").GetString()!);
        yamlVersion.ShouldBeGreaterThanOrEqualTo(new Version(18, 1, 2), platform);
    }

    private static void AssertDirectPackageVersion(JsonElement packages, string name, string version, string platform)
    {
        var package = packages.GetProperty(name);
        var context = $"{platform}: {name}";
        package.GetProperty("type").GetString().ShouldBe("Direct", context);
        package.GetProperty("requested").GetString().ShouldBe($"[{version}, )", context);
        package.GetProperty("resolved").GetString().ShouldBe(version, context);
    }

    private static string RepositoryRoot()
    {
        var directory = new DirectoryInfo(AppContext.BaseDirectory);
        while (directory is not null && !File.Exists(Path.Combine(directory.FullName, "global.json")))
        {
            directory = directory.Parent;
        }

        return directory?.FullName ?? throw new InvalidOperationException("Repository root not found.");
    }
}
