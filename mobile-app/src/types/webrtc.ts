export interface OfferDto {
  sessionId: number;
  pairingId: string;
  sdp: string;
}

export interface AnswerDto {
  sessionId: number;
  pairingId: string;
  sdp: string;
}

export interface IceCandidateDto {
  sessionId: number;
  pairingId: string;
  candidate: string;
  sdpMid: string | null;
  sdpMLineIndex: number | null;
}
