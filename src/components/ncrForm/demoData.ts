import {
	ADD_INSPECTOR,
	ADD_SUPPLIER,
	fullName,
	todayLocal,
	type FormValues,
	type SectionId,
} from "./formModel";
import type { FormLookups } from "../ncrService";

const pickLabel = (labels: string[], re: RegExp): string =>
	labels.find((l) => re.test(l)) ?? labels[0] ?? "";


const addDays = (yyyymmdd: string, days: number): string => {
	const d = new Date(`${yyyymmdd}T00:00:00Z`);
	d.setUTCDate(d.getUTCDate() + days);
	return d.toISOString().slice(0, 10);
};

export function demoPayloadFor(
	id: SectionId,
	lookups: FormLookups,
): Partial<FormValues[SectionId]> | null {
	const today = todayLocal();
	switch (id) {
		case "process":
			return {
				processType: "supplier",
				supplier: lookups.suppliers[0]?.name ?? ADD_SUPPLIER,
				newSupplierName: lookups.suppliers.length
				? ""
				: "Niagara Fasteners Inc.",
				poNumber: "45200187",
				salesOrderNumber: "90031245",
			};
		case "item":
			return {
				itemName: "Galvanized steel mounting bracket, 4-hole",
				itemSapNumber: "104822",
				itemDescription:
					"Galvanized steel, drawing rev B, lot 26-1104. For conveyor frame assembly.",
			};
		case "defect": {
			const problemType = lookups.problemTypes.find((t) =>
				/dimension/i.test(t.label),
			);
			return {
				qtyOrdered: "500",
				qtyDefective: "37",
				problemTypeIds: problemType ? [String(problemType.id)] : [],
				defectDescription:
					"Mounting holes drilled approx. 3 mm off-centre; brackets will not seat on the conveyor frame jig. Found at receiving inspection with a go/no-go gauge. Suspected drill-press fixture slipped mid-run.",
				isNonconforming: "yes",
				engineeringRequired: "no",
			};
		}
		case "evidence":
			return {
				links: ["https://example.com/ncr-evidence/bracket-hole-spacing.jpg"],
			};
		case "inspector": {
			const first = lookups.inspectors[0];
			return first
				? { inspector: fullName(first) }
				: {
						inspector: ADD_INSPECTOR,
						newFirstName: "Sam",
						newLastName: "Carter",
					};
		}
		case "engineering":
			return {
				disposition: pickLabel(lookups.dispositions, /rework/i),
				instructions:
					"Quarantine the full batch. Measure hole spacing on every unit: within ±0.5 mm of nominal passes, all others are scrap. Re-fixture the drill press and complete a first-article inspection before the next production run.",
				drawingUpdateRequired: "yes",
				notificationRequired: "yes",
				originalRev: "B",
				updatedRev: "C",
				revisionDate: today,
			};
		case "operations":
			return {
				disposition: pickLabel(lookups.dispositions, /rework/i),
				instructions:
					"Re-drill the 37 units and fit bushings, re-inspect each unit against the gauge, and return passed units to stock.",
				comments: "Units are on the rework shelf, row 4.",
				procurementRequired: "yes",
			};
		case "procurement":
			return {
				delayCommunication:
					"Supplier notified that the order is on hold and the next shipment is delayed until their corrective action is received.",
				returnRequested: "no",
				rmaNumber: "",
				carrierName: "",
				carrierAccountNumber: "",
				disposeOnSite: "yes",
				replacementDate: addDays(today, 14),
				sapReturnCompleted: "no",
				creditExpected: "yes",
				billSupplier: "yes",
			};
		case "qualityFinalReview":
			return {
				inspectionResult:
					"Passed re-inspection — all reworked units within tolerance",
				comments:
					"Accepted after rework and re-inspection. Hole spacing verified on every reworked unit.",
				acceptanceConfirmed: "yes",
			};
		default:
			return null;
	}
}

export function demoBadDataForDefect(): Partial<FormValues["defect"]> {
	return {
		qtyOrdered: "500",
		qtyDefective: "750",
		problemTypeIds: [],
		defectDescription: "",
		isNonconforming: "",
		engineeringRequired: "",
	};
}
