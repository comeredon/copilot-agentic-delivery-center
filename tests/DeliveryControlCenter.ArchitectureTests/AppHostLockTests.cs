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

        foreach (var reference in project.Descendants("PackageReference"))
        {
            var name = (string)reference.Attribute("Include")!;
            var package = packages.GetProperty(name);
            package.GetProperty("requested").GetString().ShouldBe($"[{versions[name]}, )", $"{platform}: {name}");
        }

        // GHSA-r5w3-c3gf-w53h affects YamlDotNet before 18.1.2.
        var yamlVersion = Version.Parse(packages.GetProperty("YamlDotNet").GetProperty("resolved").GetString()!);
        yamlVersion.ShouldBeGreaterThanOrEqualTo(new Version(18, 1, 2), platform);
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
