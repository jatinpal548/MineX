export const dispatchStatus: Record<string, string> = {
  unoffered: 'Ready to offer',
  pending: 'Awaiting response',
  accepted: 'Accepted',
  declined: 'Declined',
  expired: 'Expired',
  withdrawn: 'Withdrawn',
};

export type DispatchShift = 'any' | 'day' | 'night';

export interface DispatchBoardRow {
  id: string;
  title: string;
  mine: string;
  status: string;
  expires_at: string | null;
  recipients: number;
  accepted_by: string | null;
}

export interface DispatchDetail {
  canOffer: boolean;
  skill: string;
  shift: DispatchShift;
  timeoutMinutes: number;
  roster: { id: string; name: string; shift: DispatchShift; skills: string[]; available: boolean }[];
  rounds: {
    id: number;
    openedAt: string;
    expiresAt: string;
    closedAt: string | null;
    status: string;
    recipients: { id: string; name: string; status: string; respondedAt: string | null }[];
  }[];
}
