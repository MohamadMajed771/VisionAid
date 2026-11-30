namespace VisionAid.Api.DTOs.WebRtc;
public class AnswerDto
{
    public int SessionId { get; set; }

    public Guid PairingId { get; set; }
    public string Sdp { get; set; } = string.Empty;
}