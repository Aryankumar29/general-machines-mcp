import type { RuleCheck } from "./types";
import {
  PARKING_CONDO_SPACES_PER_UNIT,
  PARKING_GENERIC_LARGE_M2_PER_SPACE,
  PARKING_HOTEL_BASE_ROOMS,
  PARKING_HOTEL_BASE_SPACES,
  PARKING_HOTEL_ROOMS_PER_SPACE_TIER1,
  PARKING_HOTEL_ROOMS_PER_SPACE_TIER2,
  PARKING_HOTEL_TIER1_ROOM_CAP,
  PARKING_OFFICE_M2_PER_SPACE,
  PARKING_RETAIL_M2_PER_SPACE,
} from "./zones/por3";

/** bma84 cl.84(3): condo — 1 space per unit. */
export function condoParkingRequired(units: number): number {
  return units * PARKING_CONDO_SPACES_PER_UNIT;
}

/** bma84 cl.84(6): office — 1 space per 60 m^2 (cl.85: round any remainder up). */
export function officeParkingRequired(gfaM2: number): number {
  return Math.ceil(gfaM2 / PARKING_OFFICE_M2_PER_SPACE);
}

/** bma84 cl.84(5): retail/department-store — 1 space per 20 m^2. */
export function retailParkingRequired(gfaM2: number): number {
  return Math.ceil(gfaM2 / PARKING_RETAIL_M2_PER_SPACE);
}

/**
 * bma84 cl.84(2): hotel, tiered — min 10 spaces for the first 30 rooms (a flat
 * baseline, even for hotels with fewer than 30 rooms), then 1 space per 5 rooms
 * for rooms 31-100, then 1 space per 10 rooms beyond 100.
 */
export function hotelParkingRequired(rooms: number): number {
  if (rooms <= PARKING_HOTEL_BASE_ROOMS) {
    return PARKING_HOTEL_BASE_SPACES;
  }
  const tier1Spaces =
    PARKING_HOTEL_BASE_SPACES +
    Math.ceil((Math.min(rooms, PARKING_HOTEL_TIER1_ROOM_CAP) - PARKING_HOTEL_BASE_ROOMS) / PARKING_HOTEL_ROOMS_PER_SPACE_TIER1);
  if (rooms <= PARKING_HOTEL_TIER1_ROOM_CAP) {
    return tier1Spaces;
  }
  return tier1Spaces + Math.ceil((rooms - PARKING_HOTEL_TIER1_ROOM_CAP) / PARKING_HOTEL_ROOMS_PER_SPACE_TIER2);
}

/**
 * bma84 cl.84(16) + cl.85: generic large-building rate (1 per 120 m^2) OR the sum
 * of each use-type's own rate, whichever is greater.
 */
export function largeBuildingParkingRequired(input: { gfaM2: number; sumOfTypeRates: number }): number {
  const generic = Math.ceil(input.gfaM2 / PARKING_GENERIC_LARGE_M2_PER_SPACE);
  return Math.max(generic, input.sumOfTypeRates);
}

export function evaluateParking(input: {
  requiredSpaces: number;
  providedSpaces: number;
  clauseRef?: string;
}): RuleCheck {
  return {
    id: "parking",
    clauseRef: input.clauseRef ?? "BMA Ordinance B.E. 2544 cl.84",
    status: input.providedSpaces >= input.requiredSpaces ? "PASS" : "FAIL",
    confidence: "confirmed",
    actual: input.providedSpaces,
    required: input.requiredSpaces,
  };
}
