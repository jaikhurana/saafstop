// Demo data. Every stop name is invented: the scores are made up, so they must
// not be attached to real businesses. Place names are only used as landmarks.
import type { Access, Side, StopKind, ToiletType, Waypoint } from '../shared/types';

export interface CorridorSeed {
  id: string;
  name: string;
  highway: string;
  fromName: string;
  toName: string;
  avgSpeedKmh: number;
  waypoints: Waypoint[];
}

export const CORRIDORS: CorridorSeed[] = [
  {
    id: 'nh44',
    name: 'Delhi – Chandigarh',
    highway: 'NH-44',
    fromName: 'Delhi',
    toName: 'Chandigarh',
    avgSpeedKmh: 60,
    waypoints: [
      { name: 'Delhi (Mukarba Chowk)', km: 0, lat: 28.7366, lng: 77.155 },
      { name: 'Singhu Border', km: 14, lat: 28.853, lng: 77.096 },
      { name: 'Kundli', km: 18, lat: 28.88, lng: 77.096 },
      { name: 'Murthal', km: 32, lat: 29.031, lng: 77.065 },
      { name: 'Ganaur', km: 45, lat: 29.136, lng: 77.023 },
      { name: 'Samalkha', km: 57, lat: 29.238, lng: 77.012 },
      { name: 'Panipat', km: 72, lat: 29.39, lng: 76.97 },
      { name: 'Gharaunda', km: 92, lat: 29.54, lng: 76.97 },
      { name: 'Karnal', km: 108, lat: 29.686, lng: 76.99 },
      { name: 'Nilokheri', km: 128, lat: 29.837, lng: 76.93 },
      { name: 'Pipli (Kurukshetra)', km: 146, lat: 30.0, lng: 76.879 },
      { name: 'Shahabad', km: 162, lat: 30.168, lng: 76.871 },
      { name: 'Ambala', km: 186, lat: 30.355, lng: 76.82 },
      { name: 'Lalru', km: 204, lat: 30.485, lng: 76.8 },
      { name: 'Dera Bassi', km: 216, lat: 30.587, lng: 76.843 },
      { name: 'Zirakpur', km: 226, lat: 30.643, lng: 76.818 },
      { name: 'Chandigarh', km: 236, lat: 30.711, lng: 76.79 },
    ],
  },
  {
    id: 'chd-manali',
    name: 'Chandigarh – Manali',
    highway: 'NH-205 & NH-3',
    fromName: 'Chandigarh',
    toName: 'Manali',
    avgSpeedKmh: 38,
    waypoints: [
      { name: 'Chandigarh', km: 0, lat: 30.7333, lng: 76.7794 },
      { name: 'Kharar', km: 14, lat: 30.746, lng: 76.645 },
      { name: 'Kurali', km: 30, lat: 30.835, lng: 76.575 },
      { name: 'Ropar', km: 44, lat: 30.966, lng: 76.533 },
      { name: 'Kiratpur Sahib', km: 72, lat: 31.182, lng: 76.573 },
      { name: 'Swarghat', km: 92, lat: 31.217, lng: 76.683 },
      { name: 'Bilaspur', km: 112, lat: 31.335, lng: 76.76 },
      { name: 'Sundernagar', km: 150, lat: 31.532, lng: 76.892 },
      { name: 'Ner Chowk', km: 160, lat: 31.602, lng: 76.919 },
      { name: 'Mandi', km: 172, lat: 31.708, lng: 76.932 },
      { name: 'Pandoh', km: 190, lat: 31.67, lng: 77.06 },
      { name: 'Aut', km: 210, lat: 31.75, lng: 77.2 },
      { name: 'Bhuntar', km: 228, lat: 31.88, lng: 77.15 },
      { name: 'Kullu', km: 238, lat: 31.958, lng: 77.11 },
      { name: 'Patlikuhal', km: 258, lat: 32.105, lng: 77.145 },
      { name: 'Manali', km: 278, lat: 32.243, lng: 77.189 },
    ],
  },
];

/** Probability that each answer is "good" (water yes, lock works, bright, clean). */
export type Quality = [water: number, lock: number, light: number, clean: number];

export interface StopSeed {
  id: string;
  corridorId: string;
  name: string;
  kind: StopKind;
  foodType: string;
  landmark: string;
  km: number;
  side: Side;
  toiletType: ToiletType;
  listedAccess: Access;
  paidFee?: number;
  hasAttendant: boolean;
  hasWomensWashroom: boolean;
  womenSafeVerified: boolean;
  openHours: string;
  /** what the demo uses this stop to show */
  role?: string;
  profile: {
    day: Quality;
    night?: Quality;
    access: Partial<Record<Access, number>>;
    /** exact check-in times in the last 24 h, in minutes before the demo start */
    recentMin: number[];
    /** older check-ins per day, spread from 24 h to 96 h before the demo start */
    olderPerDay: number;
    /** older check-ins start this many hours back (to make a stop stale) */
    olderFromH?: number;
    /** share of older check-ins forced into 7 PM - 11 PM */
    nightShare?: number;
    /** override answers of the newest check-in */
    latest?: Partial<Record<'water' | 'lock' | 'light' | 'clean', number>>;
  };
}

export const STOPS: StopSeed[] = [
  // ---------------------------------------------------------------- NH-44
  {
    id: 'd01', corridorId: 'nh44', name: 'Paratha Point Dhaba', kind: 'dhaba', foodType: 'Veg · stuffed parathas, lassi',
    landmark: 'Murthal stretch', km: 27, side: 'both', toiletType: 'both', listedAccess: 'customers',
    hasAttendant: true, hasWomensWashroom: true, womenSafeVerified: false, openHours: '24 hours',
    role: 'Famous and busy, but customers-only and the lock is unreliable',
    profile: { day: [0.92, 0.5, 0.85, 0.45], access: { customers: 0.92, free: 0.08 }, recentMin: [18, 75, 160, 300, 520], olderPerDay: 5 },
  },
  {
    id: 'd02', corridorId: 'nh44', name: 'Gulmohar Food Plaza', kind: 'food_plaza', foodType: 'Veg & non-veg · thali, coffee',
    landmark: 'Murthal, opposite the toll board', km: 33, side: 'both', toiletType: 'both', listedAccess: 'free',
    hasAttendant: true, hasWomensWashroom: true, womenSafeVerified: true, openHours: '24 hours',
    role: 'Hero stop: clean, lockable, lit, women-safe. Medium confidence until you check in',
    profile: { day: [0.97, 0.96, 0.97, 0.9], access: { free: 1 }, recentMin: [40, 545], olderPerDay: 4, latest: { clean: 0.5 } },
  },
  {
    id: 'd03', corridorId: 'nh44', name: 'Kisan Highway Fuels', kind: 'fuel', foodType: 'Tea & packaged snacks',
    landmark: 'Ganaur, Delhi-bound side closed', km: 45, side: 'up', toiletType: 'indian', listedAccess: 'free',
    hasAttendant: false, hasWomensWashroom: false, womenSafeVerified: false, openHours: '24 hours',
    role: 'Stale data: last checked about 3 days ago',
    profile: { day: [0.6, 0.5, 0.6, 0.35], access: { free: 1 }, recentMin: [], olderPerDay: 1.5, olderFromH: 70 },
  },
  {
    id: 'd04', corridorId: 'nh44', name: 'Samalkha Chai Adda', kind: 'cafe', foodType: 'Tea, Maggi, pakoras',
    landmark: 'Samalkha flyover exit', km: 61, side: 'both', toiletType: 'indian', listedAccess: 'paid', paidFee: 5,
    hasAttendant: true, hasWomensWashroom: false, womenSafeVerified: false, openHours: '6 AM – 11 PM',
    role: 'Paid washroom (Rs 5)',
    profile: { day: [0.85, 0.8, 0.7, 0.6], access: { paid: 0.9, free: 0.1 }, recentMin: [95, 700], olderPerDay: 3 },
  },
  {
    id: 'd05', corridorId: 'nh44', name: 'Highway Brew Café', kind: 'cafe', foodType: 'Coffee, sandwiches · veg',
    landmark: 'Panipat, Delhi-bound carriageway', km: 70, side: 'down', toiletType: 'western', listedAccess: 'free',
    hasAttendant: true, hasWomensWashroom: true, womenSafeVerified: true, openHours: '7 AM – 11 PM',
    role: 'Only reachable when driving towards Delhi',
    profile: { day: [0.96, 0.95, 0.95, 0.9], access: { free: 1 }, recentMin: [30, 200, 610], olderPerDay: 3 },
  },
  {
    id: 'd06', corridorId: 'nh44', name: 'Shiv Shakti Vaishno Dhaba', kind: 'dhaba', foodType: 'Pure veg · dal, tandoori roti',
    landmark: 'Gharaunda', km: 88, side: 'both', toiletType: 'indian', listedAccess: 'free',
    hasAttendant: false, hasWomensWashroom: false, womenSafeVerified: false, openHours: '24 hours',
    role: 'Average, one check 10 h ago (Low confidence)',
    profile: { day: [0.7, 0.45, 0.5, 0.45], access: { free: 1 }, recentMin: [600], olderPerDay: 2 },
  },
  {
    id: 'd07', corridorId: 'nh44', name: 'Karnal Lakeside Food Court', kind: 'food_plaza', foodType: 'Multi-cuisine food court',
    landmark: 'Karnal bypass', km: 104, side: 'both', toiletType: 'both', listedAccess: 'free',
    hasAttendant: true, hasWomensWashroom: true, womenSafeVerified: true, openHours: '24 hours',
    role: 'Good by day, poor after dark (attendant leaves, lights off)',
    profile: {
      day: [0.96, 0.92, 0.96, 0.9], night: [0.65, 0.15, 0.05, 0.2], access: { free: 1 },
      recentMin: [70, 250, 1200, 1260], olderPerDay: 4, nightShare: 0.4,
    },
  },
  {
    id: 'd08', corridorId: 'nh44', name: 'Nilokheri Truckers Point', kind: 'dhaba', foodType: 'Non-veg · tandoori, chai',
    landmark: 'Nilokheri', km: 128, side: 'both', toiletType: 'indian', listedAccess: 'free',
    hasAttendant: false, hasWomensWashroom: false, womenSafeVerified: false, openHours: '24 hours',
    role: 'Poor washroom',
    profile: { day: [0.5, 0.2, 0.3, 0.15], access: { free: 1 }, recentMin: [130, 800], olderPerDay: 2 },
  },
  {
    id: 'd09', corridorId: 'nh44', name: 'Green Valley Dhaba', kind: 'dhaba', foodType: 'Veg & non-veg · Punjabi',
    landmark: 'Pipli, near Kurukshetra turn', km: 146, side: 'both', toiletType: 'both', listedAccess: 'free',
    hasAttendant: true, hasWomensWashroom: true, womenSafeVerified: false, openHours: '24 hours',
    profile: { day: [0.92, 0.85, 0.85, 0.75], access: { free: 0.85, customers: 0.15 }, recentMin: [55, 300, 640, 1000], olderPerDay: 4 },
  },
  {
    id: 'd10', corridorId: 'nh44', name: 'Kesar Fuels & Mart', kind: 'fuel', foodType: 'Fuel + convenience store',
    landmark: 'Shahabad, Chandigarh-bound side', km: 170, side: 'up', toiletType: 'western', listedAccess: 'free',
    hasAttendant: true, hasWomensWashroom: true, womenSafeVerified: true, openHours: '24 hours',
    profile: { day: [0.92, 0.95, 0.9, 0.85], access: { free: 1 }, recentMin: [150, 900], olderPerDay: 2 },
  },
  {
    id: 'd11', corridorId: 'nh44', name: 'Ambala Mithai Corner', kind: 'cafe', foodType: 'Sweets, chole bhature',
    landmark: 'Ambala Cantt bypass', km: 196, side: 'both', toiletType: 'both', listedAccess: 'paid', paidFee: 10,
    hasAttendant: true, hasWomensWashroom: true, womenSafeVerified: false, openHours: '7 AM – 10 PM',
    profile: { day: [0.95, 0.9, 0.9, 0.9], access: { paid: 0.95, free: 0.05 }, recentMin: [480, 1300], olderPerDay: 2, latest: { clean: 0.5 } },
  },
  {
    id: 'd12', corridorId: 'nh44', name: 'Highway Rasoi', kind: 'dhaba', foodType: 'Veg thali',
    landmark: 'Dera Bassi', km: 218, side: 'both', toiletType: 'indian', listedAccess: 'free',
    hasAttendant: false, hasWomensWashroom: false, womenSafeVerified: false, openHours: '8 AM – 11 PM',
    profile: { day: [0.8, 0.6, 0.7, 0.6], access: { free: 1 }, recentMin: [1100], olderPerDay: 1.5 },
  },

  // ---------------------------------------------------------- Chandigarh – Manali
  {
    id: 'm01', corridorId: 'chd-manali', name: 'Kharar Bypass Fuel Station', kind: 'fuel', foodType: 'Tea & snacks',
    landmark: 'Kharar bypass', km: 18, side: 'both', toiletType: 'both', listedAccess: 'free',
    hasAttendant: true, hasWomensWashroom: true, womenSafeVerified: false, openHours: '24 hours',
    profile: { day: [0.9, 0.85, 0.85, 0.7], access: { free: 1 }, recentMin: [35, 400, 820], olderPerDay: 3 },
  },
  {
    id: 'm02', corridorId: 'chd-manali', name: 'Riverside Dhaba Ropar', kind: 'dhaba', foodType: 'Veg & non-veg · fish curry',
    landmark: 'Ropar, by the canal bridge', km: 46, side: 'both', toiletType: 'both', listedAccess: 'customers',
    hasAttendant: false, hasWomensWashroom: true, womenSafeVerified: false, openHours: '7 AM – 11 PM',
    role: 'Customers-only',
    profile: { day: [0.85, 0.75, 0.8, 0.7], access: { customers: 0.9, free: 0.1 }, recentMin: [120, 700], olderPerDay: 3 },
  },
  {
    id: 'm03', corridorId: 'chd-manali', name: 'Junction Food Plaza', kind: 'food_plaza', foodType: 'Multi-cuisine · North Indian, South Indian',
    landmark: 'Kiratpur Sahib, four-lane start', km: 74, side: 'both', toiletType: 'both', listedAccess: 'free',
    hasAttendant: true, hasWomensWashroom: true, womenSafeVerified: true, openHours: '24 hours',
    profile: { day: [0.96, 0.95, 0.95, 0.9], access: { free: 1 }, recentMin: [45, 210, 500], olderPerDay: 4 },
  },
  {
    id: 'm04', corridorId: 'chd-manali', name: 'Hilltop Café', kind: 'cafe', foodType: 'Coffee, momos, Maggi',
    landmark: 'Swarghat', km: 96, side: 'both', toiletType: 'western', listedAccess: 'paid', paidFee: 10,
    hasAttendant: true, hasWomensWashroom: true, womenSafeVerified: false, openHours: '7 AM – 10 PM',
    profile: { day: [0.9, 0.9, 0.85, 0.85], access: { paid: 0.9, customers: 0.1 }, recentMin: [300], olderPerDay: 2, latest: { clean: 0.5 } },
  },
  {
    id: 'm05', corridorId: 'chd-manali', name: 'Lake View Dhaba', kind: 'dhaba', foodType: 'Veg · rajma chawal, kadhi',
    landmark: 'Bilaspur, above the reservoir', km: 118, side: 'both', toiletType: 'both', listedAccess: 'free',
    hasAttendant: false, hasWomensWashroom: false, womenSafeVerified: false, openHours: '7 AM – 11 PM',
    role: 'Owned by the demo owner persona (owners cannot rate their own stop)',
    profile: { day: [0.75, 0.6, 0.65, 0.5], access: { free: 1 }, recentMin: [180, 1000], olderPerDay: 2 },
  },
  {
    id: 'm06', corridorId: 'chd-manali', name: 'Pine Grove Dhaba', kind: 'dhaba', foodType: 'Himachali dham · veg',
    landmark: 'Sundernagar', km: 148, side: 'both', toiletType: 'indian', listedAccess: 'free',
    hasAttendant: false, hasWomensWashroom: false, womenSafeVerified: false, openHours: '8 AM – 10 PM',
    role: 'Stale data: last checked about 3 days ago',
    profile: { day: [0.7, 0.55, 0.55, 0.5], access: { free: 1 }, recentMin: [], olderPerDay: 1.5, olderFromH: 76 },
  },
  {
    id: 'm07', corridorId: 'chd-manali', name: 'Ner Chowk Highway Plaza', kind: 'food_plaza', foodType: 'Food court · fuel next door',
    landmark: 'Ner Chowk', km: 162, side: 'both', toiletType: 'both', listedAccess: 'free',
    hasAttendant: true, hasWomensWashroom: true, womenSafeVerified: true, openHours: '24 hours',
    profile: { day: [0.95, 0.92, 0.92, 0.9], access: { free: 1 }, recentMin: [25, 160, 420, 900], olderPerDay: 3, latest: { clean: 0.5 } },
  },
  {
    id: 'm08', corridorId: 'chd-manali', name: 'Bypass Chai Point', kind: 'cafe', foodType: 'Tea, aloo parathas',
    landmark: 'Mandi bypass', km: 175, side: 'both', toiletType: 'indian', listedAccess: 'paid', paidFee: 5,
    hasAttendant: true, hasWomensWashroom: false, womenSafeVerified: false, openHours: '6 AM – 10 PM',
    profile: { day: [0.8, 0.7, 0.7, 0.6], access: { paid: 0.85, free: 0.15 }, recentMin: [90, 600], olderPerDay: 2 },
  },
  {
    id: 'm09', corridorId: 'chd-manali', name: 'Dam View Dhaba', kind: 'dhaba', foodType: 'Veg & non-veg · trout',
    landmark: 'Pandoh', km: 192, side: 'both', toiletType: 'indian', listedAccess: 'free',
    hasAttendant: false, hasWomensWashroom: false, womenSafeVerified: false, openHours: '7 AM – 10 PM',
    profile: { day: [0.6, 0.5, 0.45, 0.5], access: { free: 0.7, customers: 0.3 }, recentMin: [260], olderPerDay: 1.5 },
  },
  {
    id: 'm10', corridorId: 'chd-manali', name: 'Tunnel Halt', kind: 'dhaba', foodType: 'Tea, Maggi, omelette',
    landmark: 'Aut, before the tunnel', km: 212, side: 'both', toiletType: 'indian', listedAccess: 'free',
    hasAttendant: false, hasWomensWashroom: false, womenSafeVerified: false, openHours: '24 hours',
    role: 'Poor washroom',
    profile: { day: [0.5, 0.3, 0.3, 0.25], access: { free: 1 }, recentMin: [700], olderPerDay: 1.5 },
  },
  {
    id: 'm11', corridorId: 'chd-manali', name: 'Riverside Café Bhuntar', kind: 'cafe', foodType: 'Coffee, Himachali & continental',
    landmark: 'Bhuntar, near the airport road', km: 231, side: 'both', toiletType: 'western', listedAccess: 'customers',
    hasAttendant: false, hasWomensWashroom: true, womenSafeVerified: false, openHours: '8 AM – 10 PM',
    profile: { day: [0.9, 0.45, 0.7, 0.8], access: { customers: 0.85, free: 0.15 }, recentMin: [140, 500], olderPerDay: 2 },
  },
  {
    id: 'm12', corridorId: 'chd-manali', name: 'Orchard Café', kind: 'cafe', foodType: 'Apple pie, coffee · veg',
    landmark: 'Patlikuhal', km: 262, side: 'both', toiletType: 'both', listedAccess: 'free',
    hasAttendant: true, hasWomensWashroom: false, womenSafeVerified: false, openHours: '8 AM – 9 PM',
    profile: { day: [0.95, 0.9, 0.9, 0.9], access: { free: 1 }, recentMin: [75, 380, 700], olderPerDay: 2, latest: { clean: 0.5 } },
  },
];

export const PERSONAS = {
  ria: { id: 'u_ria', name: 'Ria', phone: '+919810000001' },
  ananya: { id: 'u_ananya', name: 'Ananya', phone: null },
  owner: { id: 'u_owner', name: 'Vikram (owner, Lake View Dhaba)', phone: '+919810000099' },
} as const;

export const DEMO_OTP = '2468';
/** Demo clock starts at this IST time on every reset. */
export const DEMO_START_IST = { hour: 16, minute: 30 };
