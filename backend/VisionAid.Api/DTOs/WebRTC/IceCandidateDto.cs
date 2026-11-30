namespace VisionAid.Api.DTOs.WebRtc;
public class IceCandidateDto
{
    public int SessionId { get; set; }
    public Guid PairingId { get; set; }
    public string Candidate { get; set; } = string.Empty;
    public string? SdpMid { get; set; }
    public int? SdpMLineIndex { get; set; }
}