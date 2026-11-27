import type { Answers, Direction, PartyType, SafetyFilter, StopScore, StopView } from '../../shared/types';

export interface TripView {
  id: string;
  corridorId: string;
  direction: Direction;
  partyType: PartyType;
  womenSafety: boolean;
  filter: SafetyFilter;
  positionKm: number;
  pickedStopId: string | null;
  status: string;
  startedAt: number;
}

export interface SavedTrip {
  id: string;
  corridorId: string;
  direction: Direction;
  partyType: PartyType;
  womenSafety: boolean;
  label: string;
  createdAt: number;
}

export interface Me {
  now: number;
  user: {
    id: string;
    name: string | null;
    verified: boolean;
    phone: string | null;
    trust: number;
    persona: string | null;
    prefs: { partyType: PartyType; womenSafety: boolean } | null;
  };
  trip: TripView | null;
  openVisit: { stopId: string; arrivedAt: number } | null;
  savedTrips: SavedTrip[];
  stats: {
    checkins: number;
    routeUnlocked: boolean;
    helped: number;
    recent: { id: string; stopId: string; stopName: string; at: number }[];
  };
}

export interface CheckinResult {
  checkinId: string;
  before: StopScore;
  after: StopScore;
  stop: StopView;
  trust: { before: number; after: number; outcome: string };
  mismatch: string[];
  tagPulled: string | null;
  firstCheckin: boolean;
  queued: boolean;
  duplicateDelivery?: boolean;
}

export interface QueuedCheckin {
  key: string;
  userId: string;
  tripId: string;
  stopId: string;
  stopName: string;
  answers: Answers;
  wentAlone: boolean | null;
  clientTs: number;
  position: { lat: number; lng: number };
  arrivedAt: number | null;
}

export interface Persona {
  key: 'ria' | 'ananya' | 'new' | 'owner';
  id: string | null;
  label: string;
  blurb: string;
}
