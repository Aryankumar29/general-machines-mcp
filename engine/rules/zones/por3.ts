/**
 * Every regulatory NUMBER used anywhere in the engine for zone พ.3, in one place,
 * each traceable to one clause in one primary-source file under
 * `claudebase/projects/job-applications/general-machines-mcp/primary-sources/`.
 * Other rule modules import from here instead of hardcoding numbers inline.
 *
 * Source files (verified directly, line-by-line, against the extracted text):
 *   plan   = comprehensive_plan_2556_full_gazette.txt (Royal Gazette, Comprehensive Plan B.E. 2556)
 *   mr55   = mr55_clauses_from_lawplayer.md (MR55 B.E. 2543 + MR39, lawplayer.com / Office of the Council of State, CC0)
 *   mr33   = mr33.txt (Ministerial Regulation No.33, B.E. 2535, as amended by No.50 B.E.2540)
 *   bma84  = bma_ordinance_2544.txt (Building Control Act parking clauses 83-86 — this file is the
 *            actual source of clause 84/85, despite "ordinance" in its filename being colloquial)
 *   eia    = eia_2024_ocr.txt (MONRE notification B.E. 2567/2024, the current consolidated EIA trigger list)
 */

// ---------------------------------------------------------------------------
// FAR — plan cl.20(1), bonuses cl.51-57
// ---------------------------------------------------------------------------

/** plan cl.20(1): "มีอัตราส่วนพื้นที่อาคารรวมต่อพื้นที่ดินไม่เกิน ๗ : ๑" */
export const FAR_BASE = 7;

/** plan cl.57: all of cl.51-56's bonuses combined, capped at +20% (not additive past that). */
export const FAR_BONUS_CAP_TOTAL = 0.2;

/** plan cl.52: low-income/existing-resident housing bonus. Increase itself capped at +20%
 * (cl.52's own words), AND increased floor area must not exceed 4x the designated area. */
export const FAR_BONUS_LOW_INCOME_AREA_MULTIPLIER = 4;
export const FAR_BONUS_LOW_INCOME_CAP = 0.2;

/**
 * plan cl.53: public open space / park bonus, explicitly scoped to ย.8-10 and พ.2-พ.5
 * (พ.3 is in range) — but the clause text restricts this to "การใช้ประโยชน์ที่ดินประเภท
 * อาคารสาธารณะ" (land use of the "public building" category under the Building Control Act),
 * not every building type. The plan's own summary line omits this use-type qualifier — flagged
 * as a discrepancy in the report; implemented per the general formula here, scope qualifier
 * left to the checklist orchestrator / UI copy to surface.
 * Increase capped at +20%; increased floor area <= 5x the public open space area provided.
 */
export const FAR_BONUS_PUBLIC_OPEN_SPACE_AREA_MULTIPLIER = 5;
export const FAR_BONUS_PUBLIC_OPEN_SPACE_CAP = 0.2;

/** plan cl.54: transit-area parking bonus, within 500m of 8 named BTS/MRT stations.
 * Increase capped at +20%; increased floor area <= 30m^2 per additional parking space provided. */
export const FAR_BONUS_TRANSIT_PARKING_M2_PER_SPACE = 30;
export const FAR_BONUS_TRANSIT_PARKING_CAP = 0.2;
export const FAR_BONUS_TRANSIT_STATIONS = [
  "ศูนย์วัฒนธรรมแห่งประเทศไทย",
  "อ่อนนุช",
  "ลาดกระบัง",
  "หัวหมาก",
  "บางบำหรุ",
  "ตลิ่งชัน",
  "อุดมสุข",
  "แบริ่ง",
] as const;

/** plan cl.55: water retention bonus. >=1 m^3 retained per 50 m^2 land -> +5%; scales
 * proportionally above that baseline, capped at +20%. */
export const FAR_BONUS_WATER_RETENTION_LAND_M2_PER_M3 = 50;
export const FAR_BONUS_WATER_RETENTION_BASE_PCT = 0.05;
export const FAR_BONUS_WATER_RETENTION_CAP = 0.2;

/** plan cl.56: green building certification, 4 tiers. */
export const FAR_BONUS_GREEN_BUILDING_TIERS: Record<1 | 2 | 3 | 4, number> = {
  1: 0.05,
  2: 0.1,
  3: 0.15,
  4: 0.2,
};

/** mr33 cl.5: high-rise/XL buildings have a hard FAR cap of 10:1 regardless of zone FAR. */
export const MR33_FAR_HARD_CAP = 10;

// ---------------------------------------------------------------------------
// Open space — TWO independent rules (plan cl.20(2) vs mr55 cl.33)
// ---------------------------------------------------------------------------

/** plan cl.20(2): open space / total floor area ratio >= 4.5%. */
export const OPEN_SPACE_PLAN_MIN_RATIO = 0.045;
/** plan cl.20(2): of that open space, >= 50% must be permeable (for planting). */
export const OPEN_SPACE_PLAN_PERMEABLE_MIN_RATIO = 0.5;

/** mr55 cl.33: open space / LARGEST SINGLE FLOOR ratio, non-residential (commercial etc). */
export const OPEN_SPACE_ORDINANCE_COMMERCIAL_RATIO = 0.1;
/** mr55 cl.33: same rule, 30% if residential use (or residential-in-mixed reverts to this). */
export const OPEN_SPACE_ORDINANCE_RESIDENTIAL_RATIO = 0.3;

// ---------------------------------------------------------------------------
// Size/road gates — plan cl.20(8)-(11), exact
// ---------------------------------------------------------------------------

export const GATE_TRANSIT_PROXIMITY_M = 500;

/** plan cl.20(8): hotel >80 rooms needs road >=16m or transit <=500m. */
export const GATE_HOTEL_ROOMS_THRESHOLD = 80;
export const GATE_HOTEL_ROAD_M = 16;

/** plan cl.20(9): condo (อาคารอยู่อาศัยรวม) >5,000m^2 needs road >=16m or transit;
 * >10,000m^2 needs road >=30m or transit. */
export const GATE_CONDO_TIER1_GFA_M2 = 5000;
export const GATE_CONDO_TIER1_ROAD_M = 16;
export const GATE_CONDO_TIER2_GFA_M2 = 10000;
export const GATE_CONDO_TIER2_ROAD_M = 30;

/** plan cl.20(10): commercial (พาณิชยกรรม) >5,000m^2 needs road >=12m or transit;
 * >10,000m^2 needs road >=30m or transit. */
export const GATE_COMMERCIAL_TIER1_GFA_M2 = 5000;
export const GATE_COMMERCIAL_TIER1_ROAD_M = 12;
export const GATE_COMMERCIAL_TIER2_GFA_M2 = 10000;
export const GATE_COMMERCIAL_TIER2_ROAD_M = 30;

/** plan cl.20(11): office (สำนักงาน) >5,000m^2 needs road >=16m or transit;
 * >10,000m^2 needs road >=30m or transit. */
export const GATE_OFFICE_TIER1_GFA_M2 = 5000;
export const GATE_OFFICE_TIER1_ROAD_M = 16;
export const GATE_OFFICE_TIER2_GFA_M2 = 10000;
export const GATE_OFFICE_TIER2_ROAD_M = 30;

// ---------------------------------------------------------------------------
// Setback — mr55 cl.41 (front, road-width based) and cl.50 (side/rear wall openings)
// ---------------------------------------------------------------------------

/** mr55 cl.41: road <6m -> 3m from centerline. */
export const SETBACK_TIER1_ROAD_MAX_M = 6;
export const SETBACK_TIER1_DIST_M = 3;
/** mr55 cl.41: road <10m -> 6m from centerline. */
export const SETBACK_TIER2_ROAD_MAX_M = 10;
export const SETBACK_TIER2_DIST_M = 6;
/** mr55 cl.41: road 10-20m -> 1/10 of road width, from the road BOUNDARY. */
export const SETBACK_TIER3_ROAD_MAX_M = 20;
export const SETBACK_TIER3_FRACTION = 0.1;
/** mr55 cl.41: road >20m -> flat 2m from the road BOUNDARY. */
export const SETBACK_TIER4_DIST_M = 2;

/** mr55 cl.50: building <=9m tall -> wall openings >=2m from boundary. */
export const WALL_OPENING_SETBACK_LOW_HEIGHT_MAX_M = 9;
export const WALL_OPENING_SETBACK_LOW_DIST_M = 2;
/** mr55 cl.50: building 9-23m tall -> wall openings >=3m from boundary.
 * cl.50 has no tier at/above 23m — MR33 cl.4's flat 6m takes over there (see classification.ts). */
export const WALL_OPENING_SETBACK_HIGH_HEIGHT_MAX_M = 23;
export const WALL_OPENING_SETBACK_HIGH_DIST_M = 3;

// ---------------------------------------------------------------------------
// MR33 — high-rise (>=23m) / extra-large (>=10,000m^2) overrides
// ---------------------------------------------------------------------------

/** mr33 cl.1: "อาคารสูง" = height >= 23.00m. */
export const MR33_HIGHRISE_HEIGHT_M = 23;
/** mr33 cl.1: "อาคารขนาดใหญ่พิเศษ" = total (or any single) floor area >= 10,000 m^2. */
export const MR33_XL_GFA_M2 = 10000;

/** mr33 cl.4: flat 6m setback from all boundaries/public roads, replacing cl.50's tiers. */
export const MR33_FLAT_SETBACK_M = 6;

/** mr33 cl.3: 6m-wide clear fire-engine access road around the building. */
export const MR33_FIRE_LANE_WIDTH_M = 6;

/** mr33 cl.2: frontage >=12m on a road >=10m wide (<=30,000m^2 total floor area);
 * >=12m frontage on a road >=18m wide instead, if >30,000m^2. */
export const MR33_FRONTAGE_MIN_M = 12;
export const MR33_ROAD_MIN_M_STANDARD = 10;
export const MR33_ROAD_MIN_M_LARGE = 18;
export const MR33_LARGE_GFA_THRESHOLD_M2 = 30000;

// ---------------------------------------------------------------------------
// Parking — bma84 cl.84/85 (confirmed against the actual ข้อ 84/85 text)
// ---------------------------------------------------------------------------

/** bma84 cl.84(3): condo/อาคารชุด — 1 space per unit. */
export const PARKING_CONDO_SPACES_PER_UNIT = 1;
/** bma84 cl.84(6): office/สำนักงาน — 1 space per 60 m^2. */
export const PARKING_OFFICE_M2_PER_SPACE = 60;
/** bma84 cl.84(5): department store/retail/อาคารสรรพสินค้า — 1 space per 20 m^2. */
export const PARKING_RETAIL_M2_PER_SPACE = 20;
/** bma84 cl.84(16): generic large building — 1 space per 120 m^2 OR the sum of
 * each use-type's own rate, whichever is greater (cl.85: "ให้ถือที่จอดรถจำนวนที่มากกว่าเป็นเกณฑ์"). */
export const PARKING_GENERIC_LARGE_M2_PER_SPACE = 120;

/** bma84 cl.84(2): hotel, <=100 rooms — min 10 spaces for the first 30 rooms,
 * then 1 space per 5 rooms for rooms 31-100; >100 rooms — the first-100 formula,
 * then 1 space per 10 rooms beyond 100. */
export const PARKING_HOTEL_BASE_ROOMS = 30;
export const PARKING_HOTEL_BASE_SPACES = 10;
export const PARKING_HOTEL_TIER1_ROOM_CAP = 100;
export const PARKING_HOTEL_ROOMS_PER_SPACE_TIER1 = 5;
export const PARKING_HOTEL_ROOMS_PER_SPACE_TIER2 = 10;

// ---------------------------------------------------------------------------
// Room-level — MR39 cl.12-13 (ventilation) and MR55 cl.22 (floor-to-ceiling)
// Per explicit instruction from the orchestrator, every roomLevel.ts check is
// marked confidence: "estimated" even though both numbers below are directly
// sourced from mr55_clauses_from_lawplayer.md (a primary-source file in this
// project, not a guess) — see this module's report note for the nuance.
// ---------------------------------------------------------------------------

/** mr39 cl.13: natural ventilation openings >= 10% of room floor area (or mechanical alternative). */
export const VENTILATION_MIN_OPENING_RATIO = 0.1;

/** mr55 cl.22: floor-to-ceiling height by use. */
export const FLOOR_TO_CEILING_MIN_M: Record<"residential" | "office" | "retail", number> = {
  residential: 2.6,
  office: 3.0,
  retail: 3.5,
};

// ---------------------------------------------------------------------------
// EIA trigger — eia_2024_ocr.txt (current consolidated notification; corrects
// both the 2018 notification and a published competitor figure of 80 rooms/4,000m^2)
// ---------------------------------------------------------------------------

/** eia item 30 (hotel) and item 31 (condo/อาคารอยู่อาศัยรวม): >=50 units/rooms
 * OR >=5,000 m^2 usable area triggers the EIA requirement. */
export const EIA_UNITS_OR_ROOMS_THRESHOLD = 50;
export const EIA_USABLE_AREA_THRESHOLD_M2 = 5000;
