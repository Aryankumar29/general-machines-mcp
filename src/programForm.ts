import type { BuildingProgram, BuildingUse } from "../engine/designs/designTypes";
import type { GreenBuildingTier } from "../engine/rules/far";
import type { ProgramFormState } from "./state";

/** Converts the UI's flat, checkbox-driven form state into the engine's
 * BuildingProgram. The public-open-space FAR bonus pathway (plan cl.53) has no
 * field anywhere in this form by design — see designTypes.ts's own note — so
 * there is nothing to wire up for it here, not an omission. */
export function toBuildingProgram(form: ProgramFormState): BuildingProgram {
  return {
    id: "draft",
    use: form.use,
    units: form.use === "condo" ? form.units : undefined,
    rooms: form.use === "hotel" ? form.rooms : undefined,
    usesResidential: form.usesResidential,
    roadWidthM: form.roadWidthM,
    transitDistanceM: form.nearTransit ? form.transitDistanceM : null,
    roadWidthConfidence: "confirmed",
    providedParkingSpaces: form.providedParkingSpaces,
    openSpaceM2: form.openSpaceM2,
    permeableOpenSpaceM2: form.permeableOpenSpaceM2,
    farBonuses: {
      lowIncome: form.lowIncomeEnabled
        ? { designatedAreaM2: form.lowIncomeDesignatedAreaM2 }
        : undefined,
      transitParking: form.transitParkingEnabled
        ? {
            additionalSpaces: form.transitParkingAdditionalSpaces,
            withinTransitArea: form.transitParkingWithinArea,
          }
        : undefined,
      waterRetention: form.waterRetentionEnabled
        ? { retentionM3: form.waterRetentionM3 }
        : undefined,
      greenBuildingTier: form.greenBuildingTier,
    },
    roomLevel: {
      typicalRoomFloorAreaM2: form.typicalRoomFloorAreaM2,
      typicalOpeningAreaM2: form.typicalOpeningAreaM2,
      usesMechanicalVentilation: form.usesMechanicalVentilation,
    },
  };
}

const USE_OPTIONS: { value: BuildingUse; label: string }[] = [
  { value: "condo", label: "Condo" },
  { value: "office", label: "Office" },
  { value: "retail", label: "Retail" },
  { value: "hotel", label: "Hotel" },
];

export function programFormHtml(form: ProgramFormState): string {
  const greenTierOptions: { value: string; label: string }[] = [
    { value: "", label: "None" },
    { value: "1", label: "Tier 1" },
    { value: "2", label: "Tier 2" },
    { value: "3", label: "Tier 3" },
    { value: "4", label: "Tier 4" },
  ];

  return `
    <div class="field-group use-selector-group">
      <div class="use-selector" role="group" aria-label="Building type">
        ${USE_OPTIONS.map(
          (o) =>
            `<button type="button" class="use-option ${form.use === o.value ? "active" : ""}" data-use-option="${o.value}">${o.label}</button>`,
        ).join("")}
      </div>
      <input type="hidden" data-field="use" value="${form.use}">
    </div>

    <div class="field-group essentials-group">
      ${
        form.use === "condo"
          ? `<label>Units<input type="number" min="0" data-field="units" value="${form.units}"></label>
             <p class="field-hint">Roughly how many units this building will have.</p>`
          : ""
      }
      ${
        form.use === "hotel"
          ? `<label>Rooms<input type="number" min="0" data-field="rooms" value="${form.rooms}"></label>
             <p class="field-hint">Roughly how many guest rooms this building will have.</p>`
          : ""
      }
      <label>Target building height (m)<input type="number" min="0" step="0.5" data-field="buildingHeightM" value="${form.buildingHeightM}"></label>
      <p class="field-hint">e.g. 15&ndash;25m for a mid-rise.</p>

      <label>Declared GFA (m&sup2;)<input type="number" min="0" data-field="declaredGfaM2" value="${form.declaredGfaM2}"></label>
      <p class="field-hint">Total floor area you're aiming for, across all floors.</p>
    </div>

    <details class="advanced-disclosure">
      <summary>Advanced</summary>
      <div class="advanced-content">

        <div class="advanced-field">
          <label class="checkbox"><input type="checkbox" data-field="usesResidential" ${form.usesResidential ? "checked" : ""}> Residential use</label>
          <p class="field-hint">Affects the open-space rule: 30% of GFA required if residential, 10% otherwise. Defaults by building type.</p>
        </div>

        <div class="advanced-field">
          <label>Road width for the minimum-road-width rule (m)<input type="number" min="0" step="0.5" data-field="roadWidthM" value="${form.roadWidthM}"></label>
          <p class="field-hint">Defaults to your widest marked road frontage.</p>
        </div>

        <div class="advanced-field">
          <label class="checkbox"><input type="checkbox" data-field="nearTransit" ${form.nearTransit ? "checked" : ""}> Within 500m of a named transit station</label>
          <p class="field-hint">Unlocks a road-width exemption (<span class="clause-ref">cl.20(8)-(11)</span>) and a FAR bonus (<span class="clause-ref">cl.54</span>).</p>
          ${
            form.nearTransit
              ? `<label>Transit distance (m)<input type="number" min="0" data-field="transitDistanceM" value="${form.transitDistanceM}"></label>`
              : ""
          }
        </div>

        <div class="advanced-field">
          <label>Provided parking spaces<input type="number" min="0" data-field="providedParkingSpaces" value="${form.providedParkingSpaces}"></label>
          <p class="field-hint">Defaults to what the parking rule requires for this building type and size.</p>
        </div>

        <div class="advanced-field">
          <label>Open space provided (m&sup2;)<input type="number" min="0" data-field="openSpaceM2" value="${form.openSpaceM2}"></label>
          <p class="field-hint">Defaults to about 10% of your declared GFA.</p>
          <label>...of which permeable (m&sup2;)<input type="number" min="0" data-field="permeableOpenSpaceM2" value="${form.permeableOpenSpaceM2}"></label>
          <p class="field-hint">Defaults to half of your open space.</p>
        </div>

        <div class="advanced-field">
          <div class="advanced-field-label">Room-level ventilation</div>
          <p class="field-hint">Defaults already pass the natural-ventilation rule &mdash; only adjust if you know a typical room's real dimensions.</p>
          <label class="checkbox"><input type="checkbox" data-field="usesMechanicalVentilation" ${form.usesMechanicalVentilation ? "checked" : ""}> Mechanical ventilation (skips the natural-opening ratio)</label>
          <label>Typical room floor area (m&sup2;)<input type="number" min="0" step="0.1" data-field="typicalRoomFloorAreaM2" value="${form.typicalRoomFloorAreaM2}"></label>
          ${
            !form.usesMechanicalVentilation
              ? `<label>Typical opening area (m&sup2;)<input type="number" min="0" step="0.1" data-field="typicalOpeningAreaM2" value="${form.typicalOpeningAreaM2}"></label>`
              : ""
          }
        </div>

        <details class="far-bonus-disclosure">
          <summary>FAR bonus pathways</summary>
          <div class="advanced-content">
            <p class="field-hint">Optional &mdash; only if this project qualifies for one of these. The "public open space" pathway (<span class="clause-ref">cl.53</span>) is intentionally never offered here &mdash; it's scoped to a use category none of these building types clearly satisfies.</p>

            <label class="checkbox"><input type="checkbox" data-field="lowIncomeEnabled" ${form.lowIncomeEnabled ? "checked" : ""}> Low-income / existing-resident housing (<span class="clause-ref">cl.52</span>)</label>
            ${
              form.lowIncomeEnabled
                ? `<label>Designated area (m&sup2;)<input type="number" min="0" data-field="lowIncomeDesignatedAreaM2" value="${form.lowIncomeDesignatedAreaM2}"></label>`
                : ""
            }

            <label class="checkbox"><input type="checkbox" data-field="transitParkingEnabled" ${form.transitParkingEnabled ? "checked" : ""}> Transit-area parking (<span class="clause-ref">cl.54</span>)</label>
            ${
              form.transitParkingEnabled
                ? `<label>Additional spaces<input type="number" min="0" data-field="transitParkingAdditionalSpaces" value="${form.transitParkingAdditionalSpaces}"></label>
                   <label class="checkbox"><input type="checkbox" data-field="transitParkingWithinArea" ${form.transitParkingWithinArea ? "checked" : ""}> Within one of the 8 named transit areas</label>`
                : ""
            }

            <label class="checkbox"><input type="checkbox" data-field="waterRetentionEnabled" ${form.waterRetentionEnabled ? "checked" : ""}> Water retention (<span class="clause-ref">cl.55</span>)</label>
            ${
              form.waterRetentionEnabled
                ? `<label>Retention volume (m&sup3;)<input type="number" min="0" data-field="waterRetentionM3" value="${form.waterRetentionM3}"></label>`
                : ""
            }

            <label>Green building certification (<span class="clause-ref">cl.56</span>)
              <select data-field="greenBuildingTier">
                ${greenTierOptions
                  .map(
                    (o) =>
                      `<option value="${o.value}" ${String(form.greenBuildingTier ?? "") === o.value ? "selected" : ""}>${o.label}</option>`,
                  )
                  .join("")}
              </select>
            </label>
          </div>
        </details>

      </div>
    </details>
  `;
}

/** Reads every data-field input currently in the DOM back into a fresh ProgramFormState. */
export function readProgramFormFromDom(container: HTMLElement, previous: ProgramFormState): ProgramFormState {
  const next: ProgramFormState = { ...previous };

  function text(field: string): string | null {
    const el = container.querySelector<HTMLInputElement | HTMLSelectElement>(`[data-field="${field}"]`);
    return el ? el.value : null;
  }
  function checked(field: string): boolean | null {
    const el = container.querySelector<HTMLInputElement>(`[data-field="${field}"]`);
    return el ? el.checked : null;
  }
  function num(field: string, fallback: number): number {
    const v = text(field);
    const n = v === null ? NaN : parseFloat(v);
    return Number.isFinite(n) ? n : fallback;
  }

  const use = text("use");
  if (use === "condo" || use === "office" || use === "retail" || use === "hotel") next.use = use;
  next.units = num("units", next.units);
  next.rooms = num("rooms", next.rooms);
  next.usesResidential = checked("usesResidential") ?? next.usesResidential;
  next.roadWidthM = num("roadWidthM", next.roadWidthM);
  next.nearTransit = checked("nearTransit") ?? next.nearTransit;
  next.transitDistanceM = num("transitDistanceM", next.transitDistanceM);
  next.providedParkingSpaces = num("providedParkingSpaces", next.providedParkingSpaces);
  next.openSpaceM2 = num("openSpaceM2", next.openSpaceM2);
  next.permeableOpenSpaceM2 = num("permeableOpenSpaceM2", next.permeableOpenSpaceM2);
  next.lowIncomeEnabled = checked("lowIncomeEnabled") ?? next.lowIncomeEnabled;
  next.lowIncomeDesignatedAreaM2 = num("lowIncomeDesignatedAreaM2", next.lowIncomeDesignatedAreaM2);
  next.transitParkingEnabled = checked("transitParkingEnabled") ?? next.transitParkingEnabled;
  next.transitParkingAdditionalSpaces = num(
    "transitParkingAdditionalSpaces",
    next.transitParkingAdditionalSpaces,
  );
  next.transitParkingWithinArea = checked("transitParkingWithinArea") ?? next.transitParkingWithinArea;
  next.waterRetentionEnabled = checked("waterRetentionEnabled") ?? next.waterRetentionEnabled;
  next.waterRetentionM3 = num("waterRetentionM3", next.waterRetentionM3);
  const greenRaw = text("greenBuildingTier");
  next.greenBuildingTier = (greenRaw ? (parseInt(greenRaw, 10) as GreenBuildingTier) : null) ?? null;
  next.usesMechanicalVentilation = checked("usesMechanicalVentilation") ?? next.usesMechanicalVentilation;
  next.typicalRoomFloorAreaM2 = num("typicalRoomFloorAreaM2", next.typicalRoomFloorAreaM2);
  next.typicalOpeningAreaM2 = num("typicalOpeningAreaM2", next.typicalOpeningAreaM2);
  next.buildingHeightM = num("buildingHeightM", next.buildingHeightM);
  next.declaredGfaM2 = num("declaredGfaM2", next.declaredGfaM2);

  return next;
}
