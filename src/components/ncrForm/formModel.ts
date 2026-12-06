import type { ChangeEvent } from "react";
import {
	DEPARTMENT_TEXT_MAX_LENGTH,
	INVALID_TEXT_CONTROLS,
} from "../ncrConstraints";
import { stageReached, type NcrStage } from "./formPermissions";
import {
	PROCESS_LABELS,
	type FormLookups,
	type NcrEditData,
} from "../ncrService";

export const ADD_SUPPLIER = "Not listed: add a new supplier";

export const ADD_INSPECTOR = "Not listed: add a new inspector";

export const fullName = (i: { first: string; middle?: string; last: string }) =>
	[i.first, i.middle, i.last].filter(Boolean).join(" ");

export const messageOf = (e: unknown) =>
	e instanceof Error ? e.message : String(e);

export type ChangeEvt = ChangeEvent<
	HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement
>;

export type ProcessType = "" | "supplier" | "wip";

export type YesNo = "" | "yes" | "no";

export interface FormValues {
	process: {
		ncrNumber: string;
		processType: ProcessType;
		supplier: string;
		newSupplierName: string;
		poNumber: string;
		salesOrderNumber: string;
	};
	item: { itemName: string; itemSapNumber: string; itemDescription: string };
	defect: {
		qtyOrdered: string;
		qtyDefective: string;
		problemTypeIds: string[];
		defectDescription: string;
		isNonconforming: YesNo;
		engineeringRequired: YesNo;
	};
	engineering: {
		disposition: string;
		instructions: string;
		drawingUpdateRequired: YesNo;
		notificationRequired: YesNo;
		originalRev: string;
		updatedRev: string;
		/** YYYY-MM-DD, or empty. */
		revisionDate: string;
		representative: string;
		dateCompleted: string;
	};
	operations: {
		disposition: string;
		instructions: string;
		comments: string;
		/** Does the NCR need Procurement next? No sends it straight to Quality's final review. */
		procurementRequired: YesNo;
		representative: string;
		dateCompleted: string;
	};
	procurement: {
		delayCommunication: string;
		returnRequested: YesNo;
		rmaNumber: string;
		carrierName: string;
		carrierAccountNumber: string;
		disposeOnSite: YesNo;
		/** YYYY-MM-DD, or empty. */
		replacementDate: string;
		sapReturnCompleted: YesNo;
		creditExpected: YesNo;
		billSupplier: YesNo;
	};
	qualityFinalReview: {
		inspectionResult: string;
		comments: string;
		acceptanceConfirmed: YesNo;
		dateClosed: string;
		closedBy: string;
		/** Only when the re-inspection was not acceptable: the NCR raised in its place. */
		newNcrNumber: string;
		reinspectorName: string;
		/** YYYY-MM-DD, or empty. */
		reinspectionDate: string;
	};
	evidence: { links: string[]; fileNames: string[] };
	inspector: {
		inspector: string;
		newFirstName: string;
		newMiddleName: string;
		newLastName: string;
	};
}

export type SectionId = keyof FormValues;

export type Errors = Record<string, string>;

/**
 * The props every section component receives: its own slice of the form
 * values, the current errors, and update and text helpers already bound to
 * that slice.
 */
export interface SectionProps<K extends SectionId> {
	values: FormValues[K];
	errors: Errors;
	update: (patch: Partial<FormValues[K]>) => void;
	text: (key: keyof FormValues[K]) => (e: ChangeEvt) => void;
}

const BASE_SECTIONS: { id: SectionId | "review"; title: string }[] = [
	{ id: "process", title: "Process and source" },
	{ id: "item", title: "Item" },
	{ id: "defect", title: "Defect details" },
	{ id: "evidence", title: "Pictures and links" },
	{ id: "inspector", title: "Inspector" },
	{ id: "review", title: "Review and submit" },
];

export const SAVED_IDS: SectionId[] = [
	"process",
	"item",
	"defect",
	"engineering",
	"operations",
	"procurement",
	"qualityFinalReview",
	"evidence",
	"inspector",
];

/** The stage at which each department's section first appears. */
const SECTION_REACHED: Partial<Record<SectionId, NcrStage>> = {
	engineering: "engineering",
	operations: "operations",
	procurement: "procurement",
	qualityFinalReview: "qualityFinalReview",
};

/**
 * The form's sections, in order. Engineering only appears when Quality says
 * it is required, and Procurement only when Operations says it is required.
 * A department's section stays hidden until the NCR has been sent to that
 * department (`stage`), so Quality starts with only its own sections. Leave
 * `stage` out to get every section.
 */
export function sectionsFor(v: FormValues, stage: NcrStage = "closed") {
	const engineeringRequired = v.defect.engineeringRequired === "yes";
	// An NCR already with Procurement keeps the section even if the answer changed since.
	const procurementRequired =
		v.operations.procurementRequired === "yes" || stage === "procurement";
	return allSections(engineeringRequired, procurementRequired).filter((section) => {
		const reached =
			section.id === "review" ? undefined : SECTION_REACHED[section.id];
		return !reached || stageReached(stage, reached);
	});
}

function allSections(engineeringRequired: boolean, procurementRequired: boolean) {
	const sections = [...BASE_SECTIONS];
	{
		const reviewIndex = sections.findIndex(
			(section) => section.id === "review",
		);
		sections.splice(reviewIndex, 0, {
			id: "qualityFinalReview",
			title: "Quality Final Review",
		});
	}
	let workflowIndex = sections.findIndex(
		(section) => section.id === "qualityFinalReview",
	);
	if (workflowIndex < 0) {
		workflowIndex = sections.findIndex((section) => section.id === "review");
	}
	if (engineeringRequired) {
		sections.splice(workflowIndex, 0, {
			id: "engineering",
			title: "Engineering Disposition",
		});
		workflowIndex++;
	}
	{
		sections.splice(workflowIndex, 0, {
			id: "operations",
			title: "Operations Disposition",
		});
		workflowIndex++;
	}
	if (procurementRequired) {
		sections.splice(workflowIndex, 0, {
			id: "procurement",
			title: "Procurement",
		});
	}
	return sections;
}

export const makeDefaults = (ncrNumber: string): FormValues => ({
	process: {
		ncrNumber,
		processType: "",
		supplier: "",
		newSupplierName: "",
		poNumber: "",
		salesOrderNumber: "",
	},
	item: { itemName: "", itemSapNumber: "", itemDescription: "" },
	defect: {
		qtyOrdered: "",
		qtyDefective: "",
		problemTypeIds: [],
		defectDescription: "",
		isNonconforming: "",
		engineeringRequired: "",
	},
	engineering: {
		disposition: "",
		instructions: "",
		drawingUpdateRequired: "",
		notificationRequired: "",
		originalRev: "",
		updatedRev: "",
		revisionDate: "",
		representative: "",
		dateCompleted: "",
	},
	operations: {
		disposition: "",
		instructions: "",
		comments: "",
		procurementRequired: "",
		representative: "",
		dateCompleted: "",
	},
	procurement: {
		delayCommunication: "",
		returnRequested: "",
		rmaNumber: "",
		carrierName: "",
		carrierAccountNumber: "",
		disposeOnSite: "no",
		replacementDate: "",
		sapReturnCompleted: "no",
		creditExpected: "no",
		billSupplier: "no",
	},
	qualityFinalReview: {
		inspectionResult: "",
		comments: "",
		acceptanceConfirmed: "",
		dateClosed: "",
		closedBy: "",
		newNcrNumber: "",
		reinspectorName: "",
		reinspectionDate: "",
	},
	evidence: { links: [""], fileNames: [] },
	inspector: {
		inspector: "",
		newFirstName: "",
		newMiddleName: "",
		newLastName: "",
	},
});

export function sanitize(v: FormValues, l: FormLookups): FormValues {
	const validIds = new Set(l.problemTypes.map((t) => String(t.id)));
	const names = l.inspectors.map(fullName);
	const keep =
		v.inspector.inspector === ADD_INSPECTOR ||
		names.includes(v.inspector.inspector);
	return {
		...v,
		defect: {
			...v.defect,
			problemTypeIds: v.defect.problemTypeIds.filter((id) => validIds.has(id)),
		},
		engineering: {
			...v.engineering,
			instructions: sanitizeTextbox(v.engineering.instructions),
		},
		operations: {
			...v.operations,
			instructions: sanitizeTextbox(v.operations.instructions),
			comments: sanitizeTextbox(v.operations.comments),
		},
		procurement: {
			...v.procurement,
			delayCommunication: sanitizeTextbox(v.procurement.delayCommunication),
		},
		qualityFinalReview: {
			...v.qualityFinalReview,
			comments: sanitizeTextbox(v.qualityFinalReview.comments),
		},
		inspector: keep ? v.inspector : { ...v.inspector, inspector: "" },
	};
}

const processTypeOf = (label: string): ProcessType =>
	label === PROCESS_LABELS.supplier
		? "supplier"
		: label === PROCESS_LABELS.wip
			? "wip"
			: "";

/** A stored true, false or null as a Yes/No answer. Null is unanswered. */
const yesNoOf = (b: boolean | null | undefined): YesNo =>
	b === null || b === undefined ? "" : b ? "yes" : "no";

const dateForInput = (value: string | null | undefined) =>
	typeof value === "string" ? value.slice(0, 10) : "";

export function toFormValues(ed: NcrEditData): FormValues {
	return {
		process: {
			ncrNumber: ed.ncrNumber,
			processType: processTypeOf(ed.processApplicable),
			supplier: ed.supplier ?? "",
			newSupplierName: "",
			poNumber: ed.purchaseOrderNumber,
			salesOrderNumber: ed.salesOrderNumber,
		},
		item: {
			itemName: ed.item.name,
			itemSapNumber: ed.item.sapNumber,
			itemDescription: ed.item.description,
		},
		defect: {
			qtyOrdered: ed.quantityOrdered === null ? "" : String(ed.quantityOrdered),
			qtyDefective:
				ed.quantityDefective === null ? "" : String(ed.quantityDefective),
			problemTypeIds: ed.problemTypeIds.map(String),
			defectDescription: ed.defectDescription,
			isNonconforming:
				ed.isNonconforming === null ? "" : ed.isNonconforming ? "yes" : "no",
			engineeringRequired:
				ed.engineeringRequired === null
					? ""
					: ed.engineeringRequired
						? "yes"
						: "no",
		},
		engineering: {
			disposition: ed.engineeringDisposition ?? "",
			instructions: ed.engineeringInstructions ?? "",
			drawingUpdateRequired: yesNoOf(ed.engineeringDrawingUpdateRequired),
			notificationRequired: yesNoOf(ed.engineeringNotificationRequired),
			originalRev: ed.engineeringOriginalRev ?? "",
			updatedRev: ed.engineeringUpdatedRev ?? "",
			revisionDate: dateForInput(ed.engineeringRevisionDate),
			representative: ed.engineeringRepresentative ?? "",
			dateCompleted: dateForInput(ed.engineeringDateCompleted),
		},
		operations: {
			disposition: ed.operationsDisposition ?? "",
			instructions: ed.operationsInstructions ?? "",
			comments: ed.operationsComments ?? "",
			procurementRequired: yesNoOf(ed.procurementRequired),
			representative: ed.operationsRepresentative ?? "",
			dateCompleted: dateForInput(ed.operationsDateCompleted),
		},
		procurement: {
			delayCommunication: ed.procurementDelayCommunication ?? "",
			returnRequested: yesNoOf(ed.procurementReturnRequested),
			rmaNumber: ed.procurementRmaNumber ?? "",
			carrierName: ed.procurementCarrierName ?? "",
			carrierAccountNumber: ed.procurementCarrierAccountNumber ?? "",
			disposeOnSite: yesNoOf(ed.procurementDisposeOnSite ?? false),
			replacementDate: dateForInput(ed.procurementReplacementDate),
			sapReturnCompleted: yesNoOf(ed.procurementSapReturnCompleted ?? false),
			creditExpected: yesNoOf(ed.procurementCreditExpected ?? false),
			billSupplier: yesNoOf(ed.procurementBillSupplier ?? false),
		},
		qualityFinalReview: {
			inspectionResult: ed.qualityFinalInspectionResult ?? "",
			comments: ed.qualityFinalComments ?? "",
			acceptanceConfirmed:
				ed.qualityFinalAcceptanceConfirmed === null
					? ""
					: ed.qualityFinalAcceptanceConfirmed
						? "yes"
						: "no",
			dateClosed: dateForInput(ed.qualityDateClosed),
			closedBy: ed.qualityClosedBy ?? "",
			newNcrNumber: ed.qualityNewNcrNumber ?? "",
			reinspectorName: ed.qualityReinspectorName ?? "",
			reinspectionDate: dateForInput(ed.qualityReinspectionDate),
		},
		evidence: { links: ed.links.length ? ed.links : [""], fileNames: [] },
		inspector: {
			inspector: fullName(ed.inspector),
			newFirstName: "",
			newMiddleName: "",
			newLastName: "",
		},
	};
}

export function addEditOptions(
	l: FormLookups,
	ed: NcrEditData | null,
): FormLookups {
	if (!ed) return l;
	const suppliers =
		ed.supplier && !l.suppliers.some((s) => s.name === ed.supplier)
			? [...l.suppliers, { id: 0, name: ed.supplier }]
			: l.suppliers;
	const label = fullName(ed.inspector);
	const inspectors =
		label && !l.inspectors.some((i) => fullName(i) === label)
			? [
					...l.inspectors,
					{
						personId: ed.inspector.personId,
						first: ed.inspector.first,
						middle: ed.inspector.middle,
						last: ed.inspector.last,
					},
				]
			: l.inspectors;
	return { ...l, suppliers, inspectors };
}

export const sanitizeTextbox = (value: string) =>
	value.replace(INVALID_TEXT_CONTROLS, "");

export const countHelp = (used: number) =>
	`Up to ${DEPARTMENT_TEXT_MAX_LENGTH} characters. ${used} used.`;

/** Today's date in the person's own time zone, as YYYY-MM-DD for a date column. */
export function todayLocal() {
	const d = new Date();
	const two = (n: number) => String(n).padStart(2, "0");
	return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
}

/** Error keys that belong to a Yes/No pair. The first radio of the pair is "<key>-yes". */
const YES_NO_KEYS = new Set([
	"isNonconforming",
	"engineeringRequired",
	"procurementRequired",
	"engineeringDrawingUpdate",
	"engineeringNotification",
	"qualityAcceptanceConfirmed",
]);

export const focusIdFor = (key: string) =>
	key === "processType"
		? "processType-supplier"
		: YES_NO_KEYS.has(key)
			? `${key}-yes`
			: key;

export const formatSize = (bytes: number) =>
	bytes < 1024 * 1024
		? `${Math.max(1, Math.round(bytes / 1024))} KB`
		: `${(bytes / 1024 / 1024).toFixed(1)} MB`;