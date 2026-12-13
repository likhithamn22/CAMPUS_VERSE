export type FacilityCategory = 'all' | 'academic' | 'dining' | 'sports' | 'dorm' | 'parking' | 'parks';

export type FacilityStatus = 'LIVE' | 'OPEN' | 'BUSY';

export interface Facility {
  id: string;
  name: string;
  category: Exclude<FacilityCategory, 'all'>;
  sector: string;
  status: FacilityStatus;
  occupancy: string;
  desc: string;
  x: number;
  y: number;
  w: number;
  d: number;
  h: number;
  hasClockTower?: boolean;
  isAuditorium?: boolean;
  isSportsComplex?: boolean;
  isPark?: boolean;
  isPond?: boolean;
  isDroneLab?: boolean;
  isAmphitheater?: boolean;
  parkingRole?: 'student' | 'faculty';
  colorTop: string;
  colorLeft: string;
  colorRight: string;
  accent: string;
  hasInterior: boolean;
  roomName?: string;
  rooms?: string[];
}

export interface CameraState {
  x: number;
  y: number;
  zoom: number;
  targetX: number;
  targetY: number;
  targetZoom: number;
}

export interface WalkAnimation {
  sx: number;
  sy: number;
  ex: number;
  ey: number;
  t: number;
}

export interface WorldPoint {
  x: number;
  y: number;
}

export interface DistanceInfo {
  meters: number;
  mins: number;
}
