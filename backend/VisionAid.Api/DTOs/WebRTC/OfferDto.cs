namespace VisionAid.Api.DTOs.WebRtc;
public class OfferDto
{
    public int SessionId { get; set; }
    public string Sdp { get; set; } = string.Empty;
    public Guid PairingId { get; set; }
}