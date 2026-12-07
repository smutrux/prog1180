import type { SectionId } from "./formModel";

/** The role_name values in the role table. */
export const ROLE = {
	admin: "Administrator",
	quality: "Quality",
	engineering: "Engineering",
	operations: "Operations",
	procurement: "Procurement",
} as const;

/**
 * Which department an NCR is with (ncr.ncr_stage). Only that department, or
 * an Administrator, may change it. In order:
 * quality -> engineering (only when required) -> operations -> procurement
 * (only when required) -> qualityFinalReview -> closed. The database enforces the same rules
 * (scripts/01_ncr_functions.sql).
 */
export type NcrStage =
	| "quality"
	| "engineering"
	| "operations"
	| "procurement"
	| "qualityFinalReview"
	| "closed";

const STAGES: readonly NcrStage[] = [
	"quality",
	"engineering",
	"operations",
	"procurement",
	"qualityFinalReview",
	"closed",
];

/** A stored stage, or "quality" for anything unknown (a new NCR or a draft). */
export const stageOf = (value: string | null | undefined): NcrStage =>
	STAGES.includes(value as NcrStage) ? (value as NcrStage) : "quality";

/** The role that works on an NCR at each stage. */
const STAGE_ROLE: Record<NcrStage, string | null> = {
	quality: ROLE.quality,
	engineering: ROLE.engineering,
	operations: ROLE.operations,
	procurement: ROLE.procurement,
	qualityFinalReview: ROLE.quality,
	closed: null,
};

/** The stage name as people read it. */
export const STAGE_LABEL: Record<NcrStage, string> = {
	quality: "Quality",
	engineering: "Engineering",
	operations: "Operations",
	procurement: "Procurement",
	qualityFinalReview: "Quality (final review)",
	closed: "nobody (closed)",
};

/** The stage at which each section can be changed. */
const SECTION_STAGE: Record<SectionId, NcrStage> = {
	process: "quality",
	item: "quality",
	defect: "quality",
	evidence: "quality",
	inspector: "quality",
	engineering: "engineering",
	operations: "operations",
	procurement: "procurement",
	qualityFinalReview: "qualityFinalReview",
};

/** True when an NCR at `stage` has already been sent to (or past) `target`. */
export const stageReached = (stage: NcrStage, target: NcrStage) =>
	STAGES.indexOf(stage) >= STAGES.indexOf(target);

export const isAdmin = (roles: readonly string[]) => roles.includes(ROLE.admin);

/** True when one of these roles works on the NCR at this stage. */
export function ownsStage(roles: readonly string[], stage: NcrStage) {
	const role = STAGE_ROLE[stage];
	return isAdmin(roles) || (role !== null && roles.includes(role));
}

/**
 * True when one of these roles may change this section of an NCR at this
 * stage: an Administrator always may; anyone else only while the NCR is with
 * their department and the section is that department's.
 */
export const canEditSection = (
	roles: readonly string[],
	id: SectionId,
	stage: NcrStage,
) => isAdmin(roles) || (SECTION_STAGE[id] === stage && ownsStage(roles, stage));

/**
 * True when one of these roles may start a new NCR. A new NCR needs the
 * process, item and defect answers, which only Quality and Administrator fill in.
 */
export const canCreateNcr = (roles: readonly string[]) =>
	isAdmin(roles) || roles.includes(ROLE.quality);

/** The stage an NCR moves to when the department it is with sends it on, or null at the end. */
export function nextStage(
	stage: NcrStage,
	engineeringRequired: boolean,
	procurementRequired: boolean,
): NcrStage | null {
	switch (stage) {
		case "quality":
			return engineeringRequired ? "engineering" : "operations";
		case "engineering":
			return "operations";
		case "operations":
			return procurementRequired ? "procurement" : "qualityFinalReview";
		case "procurement":
			return "qualityFinalReview";
		default:
			return null;
	}
}

/** Why a section is read only, for the note shown above it. */
export function readOnlyReason(
	roles: readonly string[],
	id: SectionId,
	stage: NcrStage,
): string {
	const owner = SECTION_STAGE[id];
	const role = STAGE_ROLE[owner];
	if (stage === "closed") return "This NCR is closed.";
	if (role && !roles.includes(role))
		return `It is edited by ${role} or ${ROLE.admin}.`;
	return STAGES.indexOf(owner) < STAGES.indexOf(stage)
		? `It was completed before the NCR was sent to ${STAGE_LABEL[stage]}.`
		: `It opens for ${role} once the NCR is sent to them. The NCR is with ${STAGE_LABEL[stage]} now.`;
}

/**
 * The section this person's role works on, for opening an NCR straight to it (#118).
 * When the NCR is with their department (or they are an Administrator), that is the
 * first section of the current stage. Otherwise it is the last visible section their
 * role fills in (e.g. Engineering opening an NCR that has moved on to Operations).
 * Returns -1 when none of the visible sections belong to their role.
 */
export function homeSectionIndex(
	roles: readonly string[],
	sections: readonly { id: SectionId | "review" }[],
	stage: NcrStage,
): number {
	const stageOfSection = (id: SectionId | "review") =>
		id === "review" ? null : SECTION_STAGE[id];
	if (stage !== "closed" && ownsStage(roles, stage)) {
		const i = sections.findIndex((s) => stageOfSection(s.id) === stage);
		if (i >= 0) return i;
	}
	for (let i = sections.length - 1; i >= 0; i--) {
		const owner = stageOfSection(sections[i].id);
		const role = owner && STAGE_ROLE[owner];
		if (role && roles.includes(role)) return i;
	}
	return -1;
}
