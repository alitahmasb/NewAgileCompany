using System.Text.Json;
using ProjectIntelligence.Api.Contracts;

namespace ProjectIntelligence.Api.Tests;

public sealed class ActionStatusContractTests
{
    private static readonly JsonSerializerOptions ApiJsonOptions = new(JsonSerializerDefaults.Web);

    [Fact]
    public void StatusPatchAcceptsCanonicalStringValues()
    {
        var request = JsonSerializer.Deserialize<UpdateActionStatusRequest>(
            """{"status":"InProgress","reason":"Started"}""",
            ApiJsonOptions);

        Assert.NotNull(request);
        Assert.Equal(ActionStatus.InProgress, request.Status);
        Assert.Equal("Started", request.Reason);
    }

    [Fact]
    public void StatusPatchRejectsUnknownValues()
    {
        Assert.Throws<JsonException>(() =>
            JsonSerializer.Deserialize<UpdateActionStatusRequest>(
                """{"status":"NeedsApproval"}""",
                ApiJsonOptions));
    }
}
