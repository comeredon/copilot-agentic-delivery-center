#pragma warning disable BL0006 // This test renderer dispatches component events without adding a UI test framework.

using System.Globalization;
using System.Net;
using DeliveryControlCenter.Web.Components.Pages;
using Microsoft.AspNetCore.Components;
using Microsoft.AspNetCore.Components.HtmlRendering.Infrastructure;
using Microsoft.AspNetCore.Components.RenderTree;
using Microsoft.AspNetCore.Components.Web;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;

namespace DeliveryControlCenter.WebTests;

public sealed class BrewLabTests
{
    [Theory]
    [InlineData(10)]
    [InlineData(40)]
    [InlineData(15)]
    public async Task ResetDose_FromAnyDose_RestoresDefaultRecipe(int startingDose)
    {
        await using var services = new ServiceCollection()
            .AddLogging()
            .BuildServiceProvider();
        await using var renderer = new BrewLabRenderer(services);
        await renderer.RenderAsync();
        await renderer.DispatchAsync(
            await renderer.EventHandlerIdAsync("onchange"),
            new ChangeEventArgs { Value = startingDose.ToString(CultureInfo.InvariantCulture) });

        await renderer.DispatchAsync(
            await renderer.ResetButtonEventHandlerIdAsync("Reset dose to 15 g"),
            new MouseEventArgs());

        var html = WebUtility.HtmlDecode(await renderer.MarkupAsync());
        html.ShouldContain("""<output>15 g</output>""");
        html.ShouldContain("""<strong>250 g</strong>""");
        html.ShouldContain("""<strong>45 g</strong>""");
        html.ShouldContain("""<strong>2:45–3:15</strong>""");
    }

    [Fact]
    public async Task DoseControl_RendersWithPreservedRange()
    {
        await using var services = new ServiceCollection()
            .AddLogging()
            .BuildServiceProvider();
        await using var renderer = new BrewLabRenderer(services);
        await renderer.RenderAsync();

        var html = WebUtility.HtmlDecode(await renderer.MarkupAsync());
        html.ShouldContain("id=\"dose-input\"");
        html.ShouldContain("type=\"range\"");
        html.ShouldContain("min=\"10\"");
        html.ShouldContain("max=\"40\"");
        html.ShouldContain("step=\"1\"");
    }

    [Theory]
    [InlineData(10, 167, 30, "2:45–3:15")]
    [InlineData(40, 667, 120, "3:15–3:45")]
    public async Task DoseChange_AtRangeEndpoint_UsesExistingRecipeCalculation(
        int dose,
        int water,
        int bloom,
        string targetTime)
    {
        await using var services = new ServiceCollection()
            .AddLogging()
            .BuildServiceProvider();
        await using var renderer = new BrewLabRenderer(services);
        await renderer.RenderAsync();

        await renderer.DispatchAsync(
            await renderer.EventHandlerIdAsync("onchange"),
            new ChangeEventArgs { Value = dose.ToString(CultureInfo.InvariantCulture) });

        var html = WebUtility.HtmlDecode(await renderer.MarkupAsync());
        html.ShouldContain($"""<output>{dose} g</output>""");
        html.ShouldContain($"""<strong>{water} g</strong>""");
        html.ShouldContain($"""<strong>{bloom} g</strong>""");
        html.ShouldContain($"""<strong>{targetTime}</strong>""");
    }

    private sealed class BrewLabRenderer : StaticHtmlRenderer
    {
        private int _componentId;

        public BrewLabRenderer(IServiceProvider services)
            : base(services, services.GetRequiredService<ILoggerFactory>())
        {
        }

        public Task RenderAsync() =>
            Dispatcher.InvokeAsync(async () =>
            {
                _componentId = AssignRootComponentId(new BrewLab());
                await RenderRootComponentAsync(_componentId);
            });

        public Task DispatchAsync(ulong eventHandlerId, EventArgs eventArgs) =>
            Dispatcher.InvokeAsync(() =>
                DispatchEventAsync(eventHandlerId, null, eventArgs));

        public Task<ulong> EventHandlerIdAsync(string eventName) =>
            Dispatcher.InvokeAsync(() =>
            {
                var frames = GetCurrentRenderTreeFrames(_componentId);
                for (var index = 0; index < frames.Count; index++)
                {
                    ref var frame = ref frames.Array[index];
                    if (frame.FrameType == RenderTreeFrameType.Attribute &&
                        frame.AttributeName == eventName &&
                        frame.AttributeEventHandlerId != 0)
                    {
                        return frame.AttributeEventHandlerId;
                    }
                }

                throw new InvalidOperationException($"Expected a {eventName} handler in the rendered Brew lab.");
            });

        public Task<ulong> ResetButtonEventHandlerIdAsync(string expectedAccessibleName) =>
            Dispatcher.InvokeAsync(() =>
            {
                var frames = GetCurrentRenderTreeFrames(_componentId);
                var resetControlIndexes = new List<int>();

                for (var index = 0; index < frames.Count; index++)
                {
                    ref var frame = ref frames.Array[index];
                    if (frame.FrameType != RenderTreeFrameType.Element)
                    {
                        continue;
                    }

                    var accessibleName = AccessibleName(frames.Array, frames.Count, index);
                    var elementEnd = Math.Min(
                        index + frame.ElementSubtreeLength,
                        frames.Count);
                    var clickHandlerId = EventHandlerId(
                        frames.Array,
                        index,
                        elementEnd,
                        "onclick");
                    if (clickHandlerId != 0 &&
                        accessibleName.Contains("Reset", StringComparison.OrdinalIgnoreCase))
                    {
                        resetControlIndexes.Add(index);
                    }
                }

                resetControlIndexes.Count.ShouldBe(1);
                var resetControlIndex = resetControlIndexes[0];
                var resetControlEnd = resetControlIndex +
                    frames.Array[resetControlIndex].ElementSubtreeLength;

                frames.Array[resetControlIndex].ElementName.ShouldBe("button");
                AccessibleName(frames.Array, frames.Count, resetControlIndex)
                    .ShouldBe(expectedAccessibleName);
                AttributeValue(frames.Array, resetControlIndex, resetControlEnd, "type")
                    .ShouldBe("button");

                return EventHandlerId(
                    frames.Array,
                    resetControlIndex,
                    resetControlEnd,
                    "onclick");
            });

        public Task<string> MarkupAsync() =>
            Dispatcher.InvokeAsync(() =>
            {
                using var output = new StringWriter(CultureInfo.InvariantCulture);
                WriteComponentHtml(_componentId, output);
                return output.ToString();
            });

        private static string AccessibleName(
            RenderTreeFrame[] frames,
            int frameCount,
            int elementIndex)
        {
            var elementEnd = Math.Min(
                elementIndex + frames[elementIndex].ElementSubtreeLength,
                frameCount);
            var ariaLabel = AttributeValue(frames, elementIndex, elementEnd, "aria-label");
            if (ariaLabel is not null)
            {
                return ariaLabel.Trim();
            }

            var text = new List<string>();
            for (var index = elementIndex + 1; index < elementEnd; index++)
            {
                if (frames[index].FrameType == RenderTreeFrameType.Text)
                {
                    text.Add(frames[index].TextContent);
                }
            }

            return string.Concat(text).Trim();
        }

        private static string? AttributeValue(
            RenderTreeFrame[] frames,
            int elementIndex,
            int elementEnd,
            string attributeName)
        {
            for (var index = elementIndex + 1; index < elementEnd; index++)
            {
                if (frames[index].FrameType != RenderTreeFrameType.Attribute)
                {
                    break;
                }

                if (frames[index].AttributeName == attributeName)
                {
                    return frames[index].AttributeValue?.ToString();
                }
            }

            return null;
        }

        private static ulong EventHandlerId(
            RenderTreeFrame[] frames,
            int elementIndex,
            int elementEnd,
            string eventName)
        {
            for (var index = elementIndex + 1; index < elementEnd; index++)
            {
                if (frames[index].FrameType != RenderTreeFrameType.Attribute)
                {
                    break;
                }

                if (frames[index].AttributeName == eventName)
                {
                    return frames[index].AttributeEventHandlerId;
                }
            }

            return 0;
        }
    }
}
