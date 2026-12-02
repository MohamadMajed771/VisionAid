using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.EntityFrameworkCore;
using Microsoft.AspNetCore.Mvc;
using Visionaid.Api.DTOs.Frames;
using VisionAid.Api.DTOs.Frames;



using VisionAid.Api.Services.Interfaces;
using VisionAid.Api.Data;

namespace Visionaid.Api.Controllers;

[Authorize(Roles = "User")]
[ApiController]
[Route("api/analyse/frame")]
public class FramesController : ControllerBase
{
    private readonly IAnalysisService _analysisService;
    private readonly AppDbContext _context;

    public FramesController(
        IAnalysisService analysisService,
        AppDbContext context)
    {
        _analysisService = analysisService;
        _context = context;
    }

    [HttpPost]
    [Consumes("multipart/form-data")]
    public async Task<IActionResult> UploadFrame(
        [FromForm] UploadFrameRequestDto request)
    {
        var userIdClaim = User.FindFirstValue(
            ClaimTypes.NameIdentifier);
        if (!int.TryParse(userIdClaim, out var userId))
            return Unauthorized();

        try
        {
            // 1. Get the user's preferred language.
            var preferredLanguage = await _context.Users
                .Where(u => u.UserId == userId)
                .Select(u => u.PreferredLanguage)
                .FirstOrDefaultAsync();

            // 2. Find the user's active session.
            var activeSession = await _context.StreamSessions
                .Where(s => s.UserId == userId
                         && s.Status == "Active")
                .FirstOrDefaultAsync();

            if (activeSession is null)
                return NotFound("No active session found.");

            // 3. Send the uploaded image for analysis.
            // The frame is not saved yet at this point.
            var answer = await _analysisService.AnalyzeFrameAsync(
                userId,
                activeSession.SessionId,
                request.Image,
                preferredLanguage,
                request.Question);

            // 4. Python rejected the frame.
            // No frame or files were created.
            if (answer is null)
                return NoContent();

            // 5. Analysis was accepted and saved.
            // Return the response DTO with the active session ID.
            return Ok(new UploadAndAnalyzeFrameResponseDto
            {
                SessionId = activeSession.SessionId,
                Answer = answer,
                Language = preferredLanguage ?? "en",
                CapturedAt = DateTime.UtcNow
            });
        }
        catch (KeyNotFoundException ex)
        {
            return NotFound(ex.Message);
        }
        catch (InvalidOperationException ex)
        {
            return Conflict(ex.Message);
        }
        catch (ArgumentException ex)
        {
            return BadRequest(ex.Message);
        }
    }
}
