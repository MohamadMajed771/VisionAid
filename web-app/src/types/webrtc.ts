export interface OfferDto {
  sessionId: number;
  sdp: string;
}

export interface AnswerDto {
  sessionId: number;
  sdp: string;
}

export interface IceCandidateDto {
  sessionId: number;
  candidate: string;
  sdpMid: string | null;
  sdpMLineIndex: number | null;
}