using Microsoft.AspNetCore.Http;

namespace VisionAid.Api.Services.Interfaces;

public interface IAnalysisService
{
    Task<string?> AnalyzeFrameAsync(
        int userId,
        int sessionId,
        IFormFile image,
        string language,
        IFormFile? audio);
}