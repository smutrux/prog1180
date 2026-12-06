import type { PostgrestError } from "@supabase/supabase-js";
import type { Tables } from "../../database.types";
import { looseSupabase as db, supabase } from "../utils/supabase";
import {
	ConstraintError,
	explainDbError,
	validateSubmission,
} from "./ncrConstraints";

export const QUALITY_ROLE = "Quality";
/** role.role_id values whose people can be chosen as the inspector: Quality (1). */
export const QUALITY_ROLE_IDS = [1];
export const STATUS_NEW = "Open";
export const STATUS_DRAFT = "Draft";
export const isClosedStatus = (name: string) => /clos/i.test(name);
export const IN_HOUSE_SUPPLIER = "In-house production";
export const PROCESS_LABELS = {
	supplier: "Supplier or Rec-Insp",
	wip: "WIP (Production Order)",
} as const;
const SUBMISSION_RULES = { processLabels: Object.values(PROCESS_LABELS) };

/** The NCR columns the list, the form and the modals read. */
export type NcrRecord = Pick<
	Tables<"ncr">,
	| "ncr_id"
	| "ncr_number"
	| "ncr_created_at"
	| "ncr_closed_at"
	| "ncr_draft_data"
	| "ncr_draft_step"
	| "ncr_is_reinspectable"
>;

/** One row of the `ncr_list` view: an NCR with its status, item, supplier and QA answers. */
export interface NcrListRow extends NcrRecord {
	ncr_status_id: number;
	status_label: string;
	is_draft: boolean;
	is_archived: boolean;
	supplier_name: string | null;
	item_name: string | null;
	sales_order_number: string | null;
	purchase_order_number: string | null;
	quantity_ordered: number | null;
	quantity_defective: number | null;
	defect_description: string | null;
	process_label: string | null;
	has_engineering: boolean;
	has_purchasing: boolean;
	disposition_label: string | null;
	/** Which department the NCR is with (see formPermissions.ts). */
	ncr_stage: string | null;
	/** Quality's answer: does the NCR need Engineering? Null until answered. */
	ncr_engineering_required: boolean | null;
	/** Operations' answer: does the NCR need Procurement? Null until answered. */
	ncr_procurement_required: boolean | null;
}

export interface SupplierOption {
	id: number;
	name: string;
}
export interface ProblemTypeOption {
	id: number;
	label: string;
	description: string;
}
export interface StatusOption {
	id: number;
	name: string;
}
export interface InspectorOption {
	personId: number;
	first: string;
	middle: string;
	last: string;
}
export interface DispositionOption {
	id: number;
	label: string;
}
export interface FormLookups {
	statuses: StatusOption[];
	suppliers: SupplierOption[];
	problemTypes: ProblemTypeOption[];
	inspectors: InspectorOption[];
	dispositions: string[];
	/** The same dispositions with their ids, which the engineering row stores. */
	dispositionOptions: DispositionOption[];
}

const same = (a: string | null | undefined, b: string) =>
	(a ?? "").trim().toLowerCase() === b.trim().toLowerCase();

export function defaultStatus(statuses: StatusOption[]): StatusOption | undefined {
	return statuses.find((s) => same(s.name, STATUS_NEW)) ?? statuses[0];
}

export class DuplicateNcrNumberError extends Error {
	ncrNumber: string;
	constructor(ncrNumber: string) {
		super(`NCR number ${ncrNumber} is already used.`);
		this.name = "DuplicateNcrNumberError";
		this.ncrNumber = ncrNumber;
	}
}
export class MissingSeedError extends Error {
	constructor(what: string) {
		super(`${what} is missing from the database. Run sql/01_ncr_functions.sql or add it by hand.`);
		this.name = "MissingSeedError";
	}
}
/** A save failed for a reason that is not a broken rule. `leftovers` is always empty: saves are atomic now. */
export class SubmitError extends Error {
	leftovers: string[];
	constructor(message: string, leftovers: string[] = []) {
		super(message);
		this.name = "SubmitError";
		this.leftovers = leftovers;
	}
}

/**
 * The NCR itself was saved, but one of its sections (engineering or procurement) was not.
 * Submitting again would create a second NCR, so the form must not offer that.
 */
export class PartialSaveError extends Error {
	ncrNumber: string;
	/** The sections that were not saved, for example ["Engineering", "Procurement"]. */
	sections: string[];
	constructor(ncrNumber: string, sections: string[], message: string) {
		super(message);
		this.name = "PartialSaveError";
		this.ncrNumber = ncrNumber;
		this.sections = sections;
	}
}

/** Throws a readable error when a request failed. */
function throwIfError(res: { error: PostgrestError | null }, ncrNumber = ""): void {
	const { error } = res;
	if (!error) return;
	if (error.code === "23505" && /\(ncr_number\)/.test(error.details ?? ""))
		throw new DuplicateNcrNumberError(ncrNumber);
	const explained = explainDbError(error);
	throw explained instanceof ConstraintError ? explained : new SubmitError(explained.message);
}

/** Throws a readable error for a failed request. Returns the data otherwise. */
function unwrap<T>(res: { data: T | null; error: PostgrestError | null }, ncrNumber = ""): T {
	throwIfError(res, ncrNumber);
	return res.data as T;
}

export async function loadStatuses(): Promise<StatusOption[]> {
	const rows = unwrap(
		await supabase.from("ncr_status").select("ncr_status_id, ncr_status_label").order("ncr_status_id"),
	);
	return rows
		.map((r) => ({ id: r.ncr_status_id, name: r.ncr_status_label.trim() }))
		.filter((r) => r.name);
}

export async function loadFormLookups(): Promise<FormLookups> {
	const [statuses, suppliers, problemTypes, inspectors, dispositions] = await Promise.all([
		loadStatuses(),
		supabase.from("supplier").select("supplier_id, supplier_name").order("supplier_name"),
		supabase
			.from("problem_type")
			.select("problem_type_id, problem_type_label, problem_type_desc")
			.order("problem_type_id"),
		supabase
			.from("person")
			.select("person_id, person_first_name, person_middle_name, person_last_name")
			.in("role_id", QUALITY_ROLE_IDS)
			.order("person_last_name")
			.order("person_first_name"),
		supabase.from("ncr_disposition").select("disposition_id, ncr_disposition_label").order("disposition_id"),
	]);

	const dispositionOptions = unwrap(dispositions)
		.map((d) => ({ id: d.disposition_id, label: d.ncr_disposition_label.trim() }))
		.filter((d) => d.label);

	return {
		statuses,
		suppliers: unwrap(suppliers)
			.map((s) => ({ id: s.supplier_id, name: s.supplier_name.trim() }))
			.filter((s) => s.name && !same(s.name, IN_HOUSE_SUPPLIER)),
		problemTypes: unwrap(problemTypes).map((t) => ({
			id: t.problem_type_id,
			label: t.problem_type_label.trim(),
			description: (t.problem_type_desc ?? "").trim(),
		})),
		inspectors: unwrap(inspectors).map((p) => ({
			personId: p.person_id,
			first: p.person_first_name.trim(),
			middle: (p.person_middle_name ?? "").trim(),
			last: p.person_last_name.trim(),
		})),
		dispositions: dispositionOptions.map((d) => d.label),
		dispositionOptions,
	};
}

/** Saves (or replaces) the engineering row of one NCR. An NCR has at most one. */
export async function saveEngineering(ncrId: number, e: EngineeringInput): Promise<void> {
	const { error } = await supabase.from("engineering").upsert(
		{
			ncr_id: ncrId,
			disposition_id: e.dispositionId,
			engineer_person_id: e.engineerPersonId,
			engineering_date: e.date,
			engineering_disposition_steps: e.steps || null,
			engineering_is_drawing_update_required: e.drawingUpdateRequired,
			engineering_is_notification_required: e.notificationRequired,
			engineering_original_rev_number: e.originalRev || null,
			engineering_updated_rev_number: e.updatedRev || null,
			engineering_revision_date: e.revisionDate || null,
		},
		{ onConflict: "ncr_id" },
	);
	if (error) throw explainDbError(error);
}

/** Saves (or replaces) the procurement row of one NCR, including the return, credit and billing details. */
export async function saveProcurement(ncrId: number, p: ProcurementInput): Promise<void> {
	const { error } = await db.from("ncr_procurement").upsert(
		{
			ncr_id: ncrId,
			procurement_delay_communication: p.delayCommunication,
			updated_by_person_id: p.updatedByPersonId,
			updated_at: new Date().toISOString(),
			procurement_return_requested: p.returnRequested,
			procurement_rma_number: p.rmaNumber || null,
			procurement_carrier_name: p.carrierName || null,
			procurement_carrier_account_number: p.carrierAccountNumber || null,
			procurement_dispose_on_site: p.disposeOnSite,
			procurement_replacement_expected_date: p.replacementDate || null,
			procurement_sap_return_completed: p.sapReturnCompleted,
			procurement_credit_expected: p.creditExpected,
			procurement_bill_supplier: p.billSupplier,
		},
		{ onConflict: "ncr_id" },
	);
	if (error) throw explainDbError(error);
}

/** The next free NCR number for this year, for example 2026-001. */
export async function nextNcrNumber(): Promise<string> {
	return unwrap<string>(await db.rpc("next_ncr_number"));
}

/** True when an NCR is an unfinished draft (its form answers are stored in ncr_draft_data). */
export function isDraftRecord(rec: { ncr_draft_data: string | null }): boolean {
	return typeof rec.ncr_draft_data === "string" && rec.ncr_draft_data.trim() !== "";
}

export interface DraftPayload {
	values: Record<string, Record<string, unknown>>;
	/** The index of the form section the person was on when they saved. */
	step: number;
}

/** Reads the saved form answers of a draft. Returns null if there are none or they are unreadable. */
export function parseDraft(
	rec: Pick<NcrRecord, "ncr_draft_data" | "ncr_draft_step">,
): DraftPayload | null {
	const raw = rec.ncr_draft_data;
	if (typeof raw !== "string" || !raw.trim()) return null;
	try {
		const parsed = JSON.parse(raw) as { values?: unknown };
		if (!parsed || typeof parsed.values !== "object" || parsed.values === null) return null;
		const step = Number(rec.ncr_draft_step);
		return {
			values: parsed.values as DraftPayload["values"],
			step: Number.isFinite(step) ? Math.trunc(step) : 0,
		};
	} catch {
		return null;
	}
}

export interface DraftToSave {
	/** The NCR id of an existing draft, or null for the first save. */
	recordId: number | null;
	ncrNumber: string;
	/** The form answers, stored as they are. */
	values: unknown;
	step: number;
	/** The signed-in person (see useCurrentUser). */
	createdByPersonId: number | null;
}

/**
 * Saves the form answers as a draft NCR. The first save creates the NCR row
 * (so the NCR number is reserved). Later saves update it.
 * Drafts can be incomplete, but department text is sanitized and length checked.
 */
export async function saveDraft(
	d: DraftToSave,
	statuses: StatusOption[],
	progress: (message: string) => void = () => {},
): Promise<{ ncrNumber: string; recordId: number }> {
	if (d.recordId === null && d.createdByPersonId === null)
		throw new SubmitError("Your account is not loaded yet. Reload the page and try again.");
	const status = statuses.find((s) => same(s.name, STATUS_DRAFT)) ?? defaultStatus(statuses);
	if (!status) throw new MissingSeedError("An NCR status");
	progress("Saving the draft...");
	const res = unwrap<{ ncr_id: number }>(
		await db.rpc("save_ncr_draft", {
			p: {
				ncr_id: d.recordId,
				ncr_number: d.ncrNumber,
				status_id: status.id,
				created_by_person_id: d.createdByPersonId,
				draft_data: JSON.stringify({ v: 1, values: d.values }),
				draft_step: String(d.step),
			},
		}),
		d.ncrNumber,
	);
	return { ncrNumber: d.ncrNumber, recordId: res.ncr_id };
}

export type PersistedNcrSection = "operations" | "procurement" | "qualityFinalReview";

/** Saves one workflow section immediately, and syncs its payload in an active draft. */
export async function saveNcrSection(
	ncrId: number,
	section: PersistedNcrSection,
	data: unknown,
	personId: number,
	step?: number,
): Promise<void> {
	throwIfError(
		await db.rpc("save_ncr_section", {
			p_ncr_id: ncrId,
			p_section: section,
			p_data: data,
			p_person_id: personId,
			p_step: step ?? null,
		}),
	);
}

export interface NcrEditData {
	ncrId: number;
	ncrNumber: string;
	createdAt: string;
	closedAt: string | null;
	isReinspectable: boolean;
	/** Which department the NCR is with (ncr.ncr_stage). See formPermissions.ts. */
	stage: string;
	processApplicable: string;
	statusId: number | null;
	supplier: string | null;
	purchaseOrderNumber: string;
	salesOrderNumber: string;
	item: { name: string; description: string; sapNumber: string };
	quantityOrdered: number | null;
	quantityDefective: number | null;
	problemTypeIds: number[];
	problemTypeLabels: string[];
	defectDescription: string;
	isNonconforming: boolean | null;
	/** Whether Quality said engineering is required (ncr.ncr_engineering_required). True when an engineering row exists. */
	engineeringRequired: boolean | null;
	/** Whether Operations said procurement is required (ncr.ncr_procurement_required). Null until answered. */
	procurementRequired: boolean | null;
	engineeringDisposition: string;
	engineeringInstructions: string;
	engineeringDrawingUpdateRequired: boolean | null;
	engineeringNotificationRequired: boolean | null;
	engineeringOriginalRev: string;
	engineeringUpdatedRev: string;
	engineeringRevisionDate: string;
	/** The engineer's name, and their person_id for keeping the row's author when nobody edits it. */
	engineeringRepresentative: string;
	engineeringPersonId: number | null;
	engineeringDateCompleted: string;
	operationsDisposition: string;
	operationsInstructions: string;
	operationsComments: string;
	operationsRepresentative: string;
	operationsDateCompleted: string;
	procurementDelayCommunication: string;
	procurementReturnRequested: boolean | null;
	procurementRmaNumber: string;
	procurementCarrierName: string;
	procurementCarrierAccountNumber: string;
	procurementDisposeOnSite: boolean;
	procurementReplacementDate: string;
	procurementSapReturnCompleted: boolean;
	procurementCreditExpected: boolean;
	procurementBillSupplier: boolean;
	qualityFinalInspectionResult: string;
	qualityFinalComments: string;
	qualityFinalAcceptanceConfirmed: boolean | null;
	qualityDateClosed: string;
	qualityClosedBy: string;
	qualityNewNcrNumber: string;
	qualityReinspectorName: string;
	qualityReinspectionDate: string;
	inspector: { personId: number; first: string; middle: string; last: string };
	links: string[];
	existingFiles: string[];
	isArchived?: boolean;
}

/** Everything the form and the details window show about one NCR, in one request. */
const EDIT_SELECT = `
	ncr_id, ncr_number, ncr_status_id, ncr_created_at, ncr_closed_at, ncr_is_reinspectable,
	ncr_stage, ncr_engineering_required, ncr_procurement_required,
	qa (
		qa_defect_desc, qa_quantity_defective, qa_is_non_conforming,
		ncr_process_applicable ( ncr_process_applicable_label ),
		person ( person_id, person_first_name, person_middle_name, person_last_name )
	),
	so_line_item (
		so_line_item_quantity_ordered,
		item ( item_name, item_desc ),
		sales_order ( sales_order_number, item_sap_number ),
		po_line_item ( po_line_item_id, purchase_order ( purchase_order_number, supplier ( supplier_name ) ) )
	),
	ncr_problem_type ( problem_type_id, problem_type ( problem_type_label ) ),
	attachment ( attachment_type, attachment_file_name, attachment_file_path )
`;

export async function loadNcrForEdit(rec: Pick<NcrRecord, "ncr_id">): Promise<NcrEditData> {
	const [res, engineeringRes, operationsRes, procurementRes, qualityRes] = await Promise.all([
		supabase
		.from("ncr")
		.select(EDIT_SELECT)
		.eq("ncr_id", rec.ncr_id)
		.maybeSingle(),
		db
			.from("engineering")
			.select(
				"*, ncr_disposition ( ncr_disposition_label ), person ( person_first_name, person_middle_name, person_last_name )",
			)
			.eq("ncr_id", rec.ncr_id)
			.maybeSingle(),
		db.from("ncr_operations").select("*").eq("ncr_id", rec.ncr_id).maybeSingle(),
		db.from("ncr_procurement").select("*").eq("ncr_id", rec.ncr_id).maybeSingle(),
		db.from("ncr_quality_final_review").select("*").eq("ncr_id", rec.ncr_id).maybeSingle(),
	]);
	throwIfError(res);
	throwIfError(engineeringRes);
	throwIfError(operationsRes);
	throwIfError(procurementRes);
	throwIfError(qualityRes);
	const row = res.data;
	if (!row) throw new SubmitError("This NCR no longer exists. Close the form and reload the list.");
	const engineering = engineeringRes.data as {
		engineer_person_id: number;
		engineering_date: string | null;
		engineering_disposition_steps: string | null;
		engineering_is_drawing_update_required: boolean;
		engineering_is_notification_required: boolean;
		engineering_original_rev_number: string | null;
		engineering_revision_date: string | null;
		engineering_updated_rev_number: string | null;
		ncr_disposition: { ncr_disposition_label: string } | null;
		person: {
			person_first_name: string;
			person_middle_name: string | null;
			person_last_name: string;
		} | null;
	} | null;
	const operations = operationsRes.data as {
		operations_disposition: string | null;
		operations_instructions: string | null;
		operations_comments: string | null;
		operations_representative: string | null;
		operations_date_completed: string | null;
	} | null;
	const procurement = procurementRes.data as {
		procurement_delay_communication: string | null;
		procurement_return_requested: boolean | null;
		procurement_rma_number: string | null;
		procurement_carrier_name: string | null;
		procurement_carrier_account_number: string | null;
		procurement_dispose_on_site: boolean | null;
		procurement_replacement_expected_date: string | null;
		procurement_sap_return_completed: boolean | null;
		procurement_credit_expected: boolean | null;
		procurement_bill_supplier: boolean | null;
	} | null;
	const quality = qualityRes.data as {
		quality_final_inspection_result: string | null;
		quality_final_comments: string | null;
		quality_final_acceptance_confirmed: boolean | null;
		quality_date_closed: string | null;
		quality_closed_by: string | null;
		quality_new_ncr_number: string | null;
		quality_reinspector_name: string | null;
		quality_reinspection_date: string | null;
	} | null;

	const qa = row.qa;
	const line = row.so_line_item;
	// Several purchase orders can point at one sales order line. Use the newest.
	const poLine = [...(line?.po_line_item ?? [])].sort(
		(a, b) => b.po_line_item_id - a.po_line_item_id,
	)[0];
	const supplierName = (poLine?.purchase_order?.supplier?.supplier_name ?? "").trim();
	const attachments = row.attachment;
	const person = qa?.person;

	return {
		ncrId: row.ncr_id,
		ncrNumber: row.ncr_number.trim(),
		createdAt: row.ncr_created_at,
		closedAt: row.ncr_closed_at,
		isReinspectable: row.ncr_is_reinspectable,
		stage: row.ncr_stage,
		processApplicable: (qa?.ncr_process_applicable?.ncr_process_applicable_label ?? "").trim(),
		statusId: row.ncr_status_id,
		supplier: supplierName && !same(supplierName, IN_HOUSE_SUPPLIER) ? supplierName : null,
		purchaseOrderNumber: (poLine?.purchase_order?.purchase_order_number ?? "").trim(),
		salesOrderNumber: (line?.sales_order?.sales_order_number ?? "").trim(),
		item: {
			name: (line?.item?.item_name ?? "").trim(),
			description: (line?.item?.item_desc ?? "").trim(),
			sapNumber: (line?.sales_order?.item_sap_number ?? "").trim(),
		},
		quantityOrdered: line?.so_line_item_quantity_ordered ?? null,
		quantityDefective: qa?.qa_quantity_defective ?? null,
		problemTypeIds: row.ncr_problem_type.map((r) => r.problem_type_id),
		problemTypeLabels: row.ncr_problem_type
			.map((r) => (r.problem_type?.problem_type_label ?? "").trim())
			.filter(Boolean),
		defectDescription: (qa?.qa_defect_desc ?? "").trim(),
		isNonconforming: qa?.qa_is_non_conforming ?? null,
		engineeringRequired: engineering ? true : row.ncr_engineering_required,
		procurementRequired: row.ncr_procurement_required,
		engineeringDisposition: (engineering?.ncr_disposition?.ncr_disposition_label ?? "").trim(),
		engineeringInstructions: engineering?.engineering_disposition_steps ?? "",
		engineeringDrawingUpdateRequired: engineering?.engineering_is_drawing_update_required ?? null,
		engineeringNotificationRequired: engineering?.engineering_is_notification_required ?? null,
		engineeringOriginalRev: engineering?.engineering_original_rev_number ?? "",
		engineeringUpdatedRev: engineering?.engineering_updated_rev_number ?? "",
		engineeringRevisionDate: engineering?.engineering_revision_date ?? "",
		engineeringRepresentative: [
			engineering?.person?.person_first_name,
			engineering?.person?.person_middle_name,
			engineering?.person?.person_last_name,
		]
			.map((n) => (n ?? "").trim())
			.filter(Boolean)
			.join(" "),
		engineeringPersonId: engineering?.engineer_person_id ?? null,
		engineeringDateCompleted: engineering?.engineering_date ?? "",
		operationsDisposition: operations?.operations_disposition ?? "",
		operationsInstructions: operations?.operations_instructions ?? "",
		operationsComments: operations?.operations_comments ?? "",
		operationsRepresentative: operations?.operations_representative ?? "",
		operationsDateCompleted: operations?.operations_date_completed ?? "",
		procurementDelayCommunication: procurement?.procurement_delay_communication ?? "",
		procurementReturnRequested: procurement?.procurement_return_requested ?? null,
		procurementRmaNumber: procurement?.procurement_rma_number ?? "",
		procurementCarrierName: procurement?.procurement_carrier_name ?? "",
		procurementCarrierAccountNumber: procurement?.procurement_carrier_account_number ?? "",
		procurementDisposeOnSite: procurement?.procurement_dispose_on_site ?? false,
		procurementReplacementDate: procurement?.procurement_replacement_expected_date ?? "",
		procurementSapReturnCompleted: procurement?.procurement_sap_return_completed ?? false,
		procurementCreditExpected: procurement?.procurement_credit_expected ?? false,
		procurementBillSupplier: procurement?.procurement_bill_supplier ?? false,
		qualityFinalInspectionResult: quality?.quality_final_inspection_result ?? "",
		qualityFinalComments: quality?.quality_final_comments ?? "",
		qualityFinalAcceptanceConfirmed: quality?.quality_final_acceptance_confirmed ?? null,
		qualityDateClosed: quality?.quality_date_closed ?? row.ncr_closed_at ?? "",
		qualityClosedBy: quality?.quality_closed_by ?? "",
		qualityNewNcrNumber: quality?.quality_new_ncr_number ?? "",
		qualityReinspectorName: quality?.quality_reinspector_name ?? "",
		qualityReinspectionDate: quality?.quality_reinspection_date ?? "",
		inspector: {
			personId: person?.person_id ?? 0,
			first: (person?.person_first_name ?? "").trim(),
			middle: (person?.person_middle_name ?? "").trim(),
			last: (person?.person_last_name ?? "").trim(),
		},
		links: attachments
			.filter((a) => same(a.attachment_type, "Link"))
			.map((a) => a.attachment_file_path.trim())
			.filter(Boolean),
		existingFiles: attachments
			.filter((a) => !same(a.attachment_type, "Link"))
			.map((a) => a.attachment_file_name.trim())
			.filter(Boolean),
	};
}

/** What one row of the engineering table holds. */
export interface EngineeringInput {
	dispositionId: number;
	steps: string;
	drawingUpdateRequired: boolean;
	notificationRequired: boolean;
	originalRev: string;
	updatedRev: string;
	/** YYYY-MM-DD, or an empty string. */
	revisionDate: string;
	engineerPersonId: number;
	/** YYYY-MM-DD. */
	date: string;
}

/** What the ncr_procurement row holds. */
export interface ProcurementInput {
	delayCommunication: string;
	/** Does the supplier want the rejected items back? Null when it does not apply or was not answered. */
	returnRequested: boolean | null;
	rmaNumber: string;
	carrierName: string;
	carrierAccountNumber: string;
	disposeOnSite: boolean;
	/** YYYY-MM-DD, or an empty string. */
	replacementDate: string;
	sapReturnCompleted: boolean;
	creditExpected: boolean;
	billSupplier: boolean;
	updatedByPersonId: number;
}

export interface NcrSubmission {
	ncrNumber: string;
	processApplicable: string;
	status: StatusOption;
	supplier: string | null;
	purchaseOrderNumber: string;
	salesOrderNumber: string;
	item: { name: string; description: string; sapNumber: string };
	quantityOrdered: number;
	quantityDefective: number;
	problemTypeIds: number[];
	defectDescription: string;
	isNonconforming: boolean;
	engineeringRequired: boolean;
	/** The engineering section, or null when engineering is not required. */
	engineering: EngineeringInput | null;
	/** The procurement details to write, or null when there is nothing new to write. */
	procurement: ProcurementInput | null;
	operationsDisposition: string;
	operationsInstructions: string;
	operationsComments: string;
	/** Operations' answer to "is procurement required?", or null when unanswered. */
	procurementRequired: boolean | null;
	operationsRepresentative: string;
	operationsDateCompleted: string;
	procurementDelayCommunication: string;
	qualityFinalInspectionResult: string;
	qualityFinalComments: string;
	qualityFinalAcceptanceConfirmed: boolean | null;
	qualityDateClosed: string;
	qualityClosedBy: string;
	qualityNewNcrNumber: string;
	qualityReinspectorName: string;
	qualityReinspectionDate: string;
	inspector:
		| { kind: "existing"; personId: number }
		| { kind: "new"; first: string; middle: string; last: string };
	files: File[];
	links: string[];
	/** The signed-in person (see useCurrentUser). */
	createdByPersonId: number | null;
}

/** Stand-in until file upload is connected: records where the file would live. */
const stubFilePath = (file: File, ncrNumber: string) =>
	`/uploads/ncr/${ncrNumber}/${file.name.replace(/[^\w.-]+/g, "_")}`.slice(0, 500);

/** The JSON the save functions in sql/01_ncr_functions.sql expect. */
function payload(s: NcrSubmission, ncrId: number | null) {
	return {
		ncr_id: ncrId,
		ncr_number: s.ncrNumber,
		created_by_person_id: s.createdByPersonId,
		process_label: s.processApplicable,
		status_id: s.status.id,
		supplier: s.supplier,
		purchase_order_number: s.purchaseOrderNumber,
		sales_order_number: s.salesOrderNumber,
		item: {
			name: s.item.name,
			description: s.item.description,
			sap_number: s.item.sapNumber,
		},
		quantity_ordered: s.quantityOrdered,
		quantity_defective: s.quantityDefective,
		problem_type_ids: s.problemTypeIds,
		defect_description: s.defectDescription,
		is_non_conforming: s.isNonconforming,
		engineering_required: s.engineeringRequired,
		operations: {
			disposition: s.operationsDisposition,
			instructions: s.operationsInstructions,
			comments: s.operationsComments,
			procurementRequired: s.procurementRequired,
			representative: s.operationsRepresentative,
			dateCompleted: s.operationsDateCompleted,
		},
		procurement: {
			delayCommunication: s.procurementDelayCommunication,
		},
		qualityFinalReview: {
			inspectionResult: s.qualityFinalInspectionResult,
			comments: s.qualityFinalComments,
			acceptanceConfirmed: s.qualityFinalAcceptanceConfirmed,
			dateClosed: s.qualityDateClosed,
			closedBy: s.qualityClosedBy,
			newNcrNumber: s.qualityNewNcrNumber,
			reinspectorName: s.qualityReinspectorName,
			reinspectionDate: s.qualityReinspectionDate,
		},
		inspector:
			s.inspector.kind === "existing"
				? { kind: "existing", person_id: s.inspector.personId }
				: { kind: "new", first: s.inspector.first, middle: s.inspector.middle, last: s.inspector.last },
		links: s.links,
		files: s.files.map((f) => ({
			name: f.name,
			type: f.type.startsWith("image/") ? "Image" : "Document",
			path: stubFilePath(f, s.ncrNumber),
		})),
	};
}

/**
 * Submits an NCR. Pass `draftId` to turn a saved draft into the real NCR
 * instead of creating a new one. Everything is saved in one database
 * transaction: it all succeeds or nothing is saved.
 */
export async function submitNcr(
	s: NcrSubmission,
	progress: (message: string) => void = () => {},
	draftId: number | null = null,
): Promise<{ ncrNumber: string; recordId: number }> {
	progress("Checking the answers...");
	validateSubmission(s, undefined, SUBMISSION_RULES);
	progress("Saving the NCR...");
	const res = unwrap<{ ncr_id: number; ncr_number: string }>(
		await db.rpc("submit_ncr", { p: payload(s, draftId) }),
		s.ncrNumber,
	);
	// The NCR exists now. Anything that fails from here on is reported as a partial save.
	const failed: { section: string; message: string }[] = [];
	const attempt = async (section: string, save: () => Promise<void>) => {
		progress(`Saving the ${section.toLowerCase()} section...`);
		try {
			await save();
		} catch (err) {
			failed.push({ section, message: err instanceof Error ? err.message : String(err) });
		}
	};
	if (s.engineering) await attempt("Engineering", () => saveEngineering(res.ncr_id, s.engineering!));
	if (s.procurement) await attempt("Procurement", () => saveProcurement(res.ncr_id, s.procurement!));
	if (failed.length)
		throw new PartialSaveError(
			res.ncr_number,
			failed.map((f) => f.section),
			failed.map((f) => f.message).join(" "),
		);
	return { ncrNumber: res.ncr_number, recordId: res.ncr_id };
}

export async function updateNcr(
	edit: NcrEditData,
	s: NcrSubmission,
	progress: (message: string) => void = () => {},
): Promise<{ ncrNumber: string; recordId: number }> {
	progress("Checking the answers...");
	validateSubmission(s, edit, SUBMISSION_RULES);
	progress("Updating the NCR...");
	const res = unwrap<{ ncr_id: number; ncr_number: string }>(
		await db.rpc("update_ncr", { p: payload(s, edit.ncrId) }),
		edit.ncrNumber,
	);
	if (s.engineering) {
		progress("Saving the engineering section...");
		await saveEngineering(res.ncr_id, s.engineering);
	}
	if (s.procurement) {
		progress("Saving the procurement section...");
		await saveProcurement(res.ncr_id, s.procurement);
	}
	return { ncrNumber: res.ncr_number, recordId: res.ncr_id };
}

/**
 * Hands the NCR to the next department and returns its new stage. Only the
 * department it is with now (or an Administrator) may do this; the database
 * checks it.
 */
export async function advanceNcrStage(ncrId: number, personId: number): Promise<string> {
	return unwrap<string>(
		await db.rpc("advance_ncr_stage", { p_ncr_id: ncrId, p_person_id: personId }),
	);
}

/** Moves an archived (closed) NCR back to the open status, so it can be edited again. */
export async function unarchiveNcr(
	edit: NcrEditData,
	statuses: StatusOption[],
	personId: number,
	progress: (message: string) => void = () => {},
): Promise<{ ncrNumber: string; recordId: number }> {
	const target = defaultStatus(statuses);
	if (!target) throw new MissingSeedError("An open NCR status");
	progress("Restoring the NCR...");
	unwrap(
		await db.rpc("restore_ncr", {
			p_ncr_id: edit.ncrId,
			p_status_id: target.id,
			p_person_id: personId,
		}),
	);
	return { ncrNumber: edit.ncrNumber, recordId: edit.ncrId };
}

/** Closes and archives an NCR without requiring the form to be complete. */
export async function closeNcr(
	ncrId: number,
	statuses: StatusOption[],
	personId: number,
	progress: (message: string) => void = () => {},
): Promise<void> {
	if (personId === null)
		throw new SubmitError("Your account is not loaded yet. Reload the page and try again.");
	const target = statuses.find((s) => isClosedStatus(s.name));
	if (!target) throw new MissingSeedError("A Closed NCR status");
	progress("Archiving the NCR...");
	throwIfError(
		await supabase
			.from("ncr")
			.update({
				ncr_status_id: target.id,
				ncr_closed_at: new Date().toISOString(),
				ncr_draft_data: null,
				ncr_draft_step: null,
			})
			.eq("ncr_id", ncrId),
	);
}

/** Every `ncr_list` row, in pages (the API returns at most 1000 rows per request). */
export async function loadAllNcrRows(): Promise<NcrListRow[]> {
	const PAGE = 1000;
	const out: NcrListRow[] = [];
	for (let from = 0; ; from += PAGE) {
		const rows = unwrap<NcrListRow[]>(
			await db
				.from("ncr_list")
				.select("*")
				.order("ncr_id", { ascending: false })
				.range(from, from + PAGE - 1),
		);
		out.push(...rows);
		if (rows.length < PAGE) return out;
	}
}