import { useCallback, useEffect, useRef, useState } from "react";
import { FiAlertTriangle } from "react-icons/fi";
import Button from "./button";
import { useCurrentUser } from "./currentUser";
import {
	DuplicateNcrNumberError,
	SubmitError,
	advanceNcrStage,
	closeNcr,
	loadFormLookups,
	isDraftRecord,
	loadNcrForEdit,
	nextNcrNumber,
	parseDraft,
	saveDraft,
	saveEngineering,
	saveNcrSection,
	saveProcurement,
	submitNcr,
	updateNcr,
	type FormLookups,
	type NcrEditData,
	type NcrRecord,
} from "./ncrService";
import DefectSection from "./ncrForm/DefectSection";
import EngineeringSection from "./ncrForm/EngineeringSection";
import EvidenceSection from "./ncrForm/EvidenceSection";
import FormNav from "./ncrForm/FormNav";
import FormStyles from "./ncrForm/FormStyles";
import InspectorSection from "./ncrForm/InspectorSection";
import ItemSection from "./ncrForm/ItemSection";
import OperationsSection from "./ncrForm/OperationsSection";
import ProcessSection from "./ncrForm/ProcessSection";
import ProcurementSection from "./ncrForm/ProcurementSection";
import QualityFinalReviewSection from "./ncrForm/QualityFinalReviewSection";
import ReviewSection from "./ncrForm/ReviewSection";
import {
	SAVED_IDS,
	addEditOptions,
	focusIdFor,
	fullName,
	makeDefaults,
	messageOf,
	sanitize,
	sanitizeTextbox,
	sectionsFor,
	todayLocal,
	toFormValues,
	type ChangeEvt,
	type Errors,
	type FormValues,
	type SectionId,
	type SectionProps,
} from "./ncrForm/formModel";
import {
	STAGE_LABEL,
	canEditSection,
	currentStepSectionIndex,
	nextStage,
	ownsStage,
	readOnlyReason,
	stageOf,
} from "./ncrForm/formPermissions";
import {
	CREATE_PREFIX,
	clearDrafts,
	loadDrafts,
	savedAll,
	writeSection,
} from "./ncrForm/formStorage";
import {
	buildSubmission,
	engineeringInput,
	procurementInput,
	reviewGroups,
} from "./ncrForm/formSubmission";
import { NCR_NUMBER, stampSections, validate } from "./ncrForm/formValidation";
import { dismissToast, notifyError, notifyLoading, notifySuccess } from "./toast";
import { demoPayloadFor, demoBadDataForDefect } from "./ncrForm/demoData";

export interface NcrFormProps {
	edit?: boolean;
	data?: NcrRecord;
	onClose?: () => void;
	onSaved?: (ncrNumber: string) => void;
	onDirtyChange?: (dirty: boolean) => void;
}

export default function NcrForm({
	edit = false,
	data,
	onClose,
	onSaved,
	onDirtyChange,
}: NcrFormProps) {
	const me = useCurrentUser();
	const personId = me.status === "ready" ? me.personId : null;
	const myName = me.status === "ready" ? me.name : "";
	const roles = me.status === "ready" ? me.roles : [];
	const [values, setValues] = useState<FormValues>(() => makeDefaults(""));
	const [saved, setSaved] = useState<Record<SectionId, boolean>>(
		() =>
			Object.fromEntries(SAVED_IDS.map((id) => [id, false])) as Record<
				SectionId,
				boolean
			>,
	);
	const [hasDraft, setHasDraft] = useState(false);
	const [dirtyIds, setDirtyIds] = useState<Set<SectionId>>(() => new Set());
	const [step, setStep] = useState(0);
	const [errors, setErrors] = useState<Errors>({});
	const [files, setFiles] = useState<File[]>([]);
	const [fileInputKey, setFileInputKey] = useState(0);
	const [status, setStatus] = useState("");
	const [submitted, setSubmitted] = useState<string | null>(null);
	const [wasArchived, setWasArchived] = useState(false);
	const [submitting, setSubmitting] = useState(false);
	const [confirmingSubmit, setConfirmingSubmit] = useState(false);
	const [confirmingHandoff, setConfirmingHandoff] = useState(false);
	const [sentTo, setSentTo] = useState<string | null>(null);
	const [confirmingArchive, setConfirmingArchive] = useState(false);
	const [submitError, setSubmitError] = useState("");
	const [lookups, setLookups] = useState<FormLookups>({
		statuses: [],
		suppliers: [],
		problemTypes: [],
		inspectors: [],
		dispositions: [],
		dispositionOptions: [],
	});
	const [lookupState, setLookupState] = useState<"loading" | "ready" | "error">(
		"loading",
	);
	const [lookupError, setLookupError] = useState("");
	const [editData, setEditData] = useState<NcrEditData | null>(null);
	const isArchived = edit && editData?.isArchived === true;
	const isDraft = !edit && !!data && isDraftRecord(data);
	/** The department the NCR is with. A new NCR or a draft is still with Quality. */
	const stage = stageOf(edit ? editData?.stage : "quality");
	/** Whether the signed-in person may change this section at the NCR's current stage. */
	const canEdit = (id: SectionId) => canEditSection(roles, id, stage);
	const draftIdRef = useRef<number | null>(null);
	/** Set when an NCR is opened for editing: jump to the section for the NCR's current step (#118). */
	const openToCurrentStep = useRef(false);
	const [savingDraft, setSavingDraft] = useState(false);

	const headingRef = useRef<HTMLHeadingElement>(null);
	const summaryRef = useRef<HTMLElement>(null);
	const submitErrorRef = useRef<HTMLElement>(null);
	const focusHeading = useRef(false);
	const focusSummary = useRef(false);
	const focusSubmitError = useRef(false);
	const pendingFocus = useRef<string | null>(null);
	const dataRef = useRef(data);
	dataRef.current = data;
	const editRef = useRef<NcrEditData | null>(null);
	const baseRef = useRef<FormValues>(makeDefaults(""));

	const prefix =
		edit && data
			? `${CREATE_PREFIX}-edit-${data.ncr_id}`
			: isDraft && data
				? `${CREATE_PREFIX}-draft-${data.ncr_id}`
				: CREATE_PREFIX;

	const init = useCallback(async () => {
		setLookupState("loading");
		setLookupError("");
		try {
			if (edit && !dataRef.current)
				throw new Error("No NCR was given to edit.");
			const draftRec =
				!edit && dataRef.current && isDraftRecord(dataRef.current)
					? dataRef.current
					: null;
			if (draftRec) {
				const l = await loadFormLookups();
				const parsed = parseDraft(draftRec);
				const base = makeDefaults(draftRec.ncr_number.trim());
				const merged: FormValues = JSON.parse(JSON.stringify(base));
				if (parsed) {
					for (const id of SAVED_IDS) {
						const stored = parsed.values[id];
						if (stored && typeof stored === "object")
							(merged as Record<SectionId, unknown>)[id] = {
								...merged[id],
								...stored,
							};
					}
				}
				if (
					!Array.isArray(merged.evidence.links) ||
					merged.evidence.links.length === 0
				)
					merged.evidence.links = [""];
				if (!Array.isArray(merged.defect.problemTypeIds))
					merged.defect.problemTypeIds = [];
				baseRef.current = base;
				editRef.current = null;
				draftIdRef.current = draftRec.ncr_id;
				setEditData(null);
				setLookups(l);
				setValues(sanitize(merged, l));
				setSaved(savedAll(true));
				setHasDraft(false);
				setDirtyIds(new Set());
				setStep(
					Math.min(
						Math.max(parsed?.step ?? 0, 0),
						sectionsFor(merged, "quality")
							.length - 1,
					),
				);
				setStatus(
					"Your saved draft was loaded. You are on the section where you left off.",
				);
				setLookupState("ready");
				return;
			}
			const [l, next, ed] = await Promise.all([
				loadFormLookups(),
				edit ? Promise.resolve("") : nextNcrNumber(),
				edit
					? loadNcrForEdit(dataRef.current as NcrRecord)
					: Promise.resolve(null),
			]);
			const withExtras = addEditOptions(l, ed);
			const base = ed ? toFormValues(ed) : makeDefaults(next);
			const d = loadDrafts(prefix, base, !edit);
			baseRef.current = base;
			editRef.current = ed;
			setEditData(ed);
			setLookups(withExtras);
			setValues(sanitize(d.values, withExtras));
			setSaved(d.saved);
			setHasDraft(d.any);
			setDirtyIds(new Set());
			// Later departments' sections are hidden until the NCR reaches them (#109).
			setStep(
				Math.min(
					d.step,
					sectionsFor(d.values, stageOf(ed ? ed.stage : "quality")).length -
						1,
				),
			);
			if (d.any)
				setStatus(
					"Your saved sections were restored. You are on the first section that is not saved yet.",
				);
			openToCurrentStep.current = edit && !d.any;
			setLookupState("ready");
		} catch (err) {
			setLookupError(messageOf(err));
			setLookupState("error");
		}
	}, [edit, prefix]);

	useEffect(() => {
		void init();
	}, [init]);

	const refreshLookups = useCallback(async () => {
		try {
			const [l, next] = await Promise.all([
				loadFormLookups(),
				edit ? Promise.resolve("") : nextNcrNumber(),
			]);
			const withExtras = addEditOptions(l, editRef.current);
			setLookups(withExtras);
			setValues((prev) => {
				const clean = sanitize(prev, withExtras);
				return clean.process.ncrNumber
					? clean
					: { ...clean, process: { ...clean.process, ncrNumber: next } };
			});
		} catch {
			/* keep what is on screen */
		}
	}, [edit]);

	useEffect(() => {
		// Pick the signed-in person as the inspector when they are on the list and nobody has chosen yet.
		if (lookupState !== "ready" || me.status !== "ready") return;
		const mine = lookups.inspectors.find((i) => i.personId === me.personId);
		if (!mine) return;
		setValues((prev) =>
			prev.inspector.inspector
				? prev
				: {
						...prev,
						inspector: { ...prev.inspector, inspector: fullName(mine) },
					},
		);
	}, [lookupState, me, lookups.inspectors]);

	useEffect(() => {
		// Open an NCR being edited on the section for its current step, e.g. Procurement's when it is with Procurement (#118).
		if (!openToCurrentStep.current || lookupState !== "ready") return;
		openToCurrentStep.current = false;
		const i = currentStepSectionIndex(sectionsFor(values, stage), stage);
		if (i > 0) setStep(i);
	}, [lookupState, values, stage]);

	useEffect(() => {
		onDirtyChange?.(dirtyIds.size > 0);
	}, [dirtyIds, onDirtyChange]);

	useEffect(() => {
		if (focusHeading.current) {
			headingRef.current?.focus();
			focusHeading.current = false;
		}
	}, [step, submitted]);

	useEffect(() => {
		if (focusSummary.current && summaryRef.current) {
			summaryRef.current.focus();
			focusSummary.current = false;
		}
	}, [errors]);

	useEffect(() => {
		if (focusSubmitError.current && submitErrorRef.current) {
			submitErrorRef.current.focus();
			focusSubmitError.current = false;
		}
	}, [submitError]);

	useEffect(() => {
		if (pendingFocus.current) {
			document.getElementById(pendingFocus.current)?.focus();
			pendingFocus.current = null;
		}
	});

	function goTo(i: number) {
		setConfirmingSubmit(false);
		setConfirmingHandoff(false);
		setConfirmingArchive(false);
		setStep(i);
		setErrors({});
		setSubmitError("");
		focusHeading.current = true;
	}

	function update<K extends SectionId>(
		section: K,
		patch: Partial<FormValues[K]>,
	) {
		setConfirmingSubmit(false);
		setConfirmingHandoff(false);
		setConfirmingArchive(false);
		setValues((prev) => ({
			...prev,
			[section]: { ...prev[section], ...patch },
		}));
		setSaved((prev) => ({ ...prev, [section]: false }));
		setDirtyIds((prev) => new Set(prev).add(section));
		setErrors((prev) => {
			const next = { ...prev };
			for (const key of Object.keys(patch)) {
				delete next[key];
				if (section === "engineering" && key === "instructions")
					delete next.engineeringInstructions;
				if (section === "operations" && key === "instructions")
					delete next.operationsInstructions;
				if (section === "procurement" && key === "delayCommunication")
					delete next.procurementDelayCommunication;
				if (section === "qualityFinalReview" && key === "comments")
					delete next.qualityFinalComments;
				if (section === "qualityFinalReview" && key === "acceptanceConfirmed")
					delete next.qualityAcceptanceConfirmed;
				if (key === "links")
					Object.keys(next)
						.filter((k) => k.startsWith("link-"))
						.forEach((k) => delete next[k]);
				if (key === "fileNames") delete next.files;
			}
			return next;
		});
	}

	const text =
		<K extends SectionId>(section: K, key: keyof FormValues[K]) =>
		(e: ChangeEvt) => {
			const cleanInput =
				(section === "engineering" && key === "instructions") ||
				(section === "operations" && key === "instructions") ||
				(section === "operations" && key === "comments") ||
				(section === "procurement" && key === "delayCommunication") ||
				(section === "qualityFinalReview" && key === "comments");
			const value = cleanInput
				? sanitizeTextbox(e.target.value)
				: e.target.value;
			update(section, { [key]: value } as Partial<FormValues[K]>);
		};

	/**
	 * The props every section gets: its own slice of the values, the errors,
	 * and update and text already bound to that slice.
	 */
	function bind<K extends SectionId>(id: K): SectionProps<K> {
		return {
			values: values[id],
			errors,
			update: (patch) => update(id, patch),
			text: (key) => text(id, key),
		};
	}

	function showErrors(found: Errors) {
		setErrors(found);
		focusSummary.current = true;
		const n = Object.keys(found).length;
		setStatus(
			`This section has ${n} ${n === 1 ? "problem" : "problems"}. Fix them and try again.`,
		);
	}

	async function saveDraftNow() {
		if (savingDraft || submitting) return;
		if (!NCR_NUMBER.test(values.process.ncrNumber)) {
			setStatus(
				"The draft was not saved. The NCR number is missing. Reload the form to get the next number.",
			);
			return;
		}
		setSavingDraft(true);
		const toastId = notifyLoading("Saving draft...");
		try {
			const result = await saveDraft(
				{
					recordId: draftIdRef.current,
					ncrNumber: values.process.ncrNumber,
					values,
					step,
					createdByPersonId: personId,
				},
				lookups.statuses,
				setStatus,
			);
			draftIdRef.current = result.recordId;
			setSaved(savedAll(true));
			setDirtyIds(new Set());
			setStatus(
				`Draft ${result.ncrNumber} saved. You can close this form and choose Continue on it in the NCR list later. Chosen files are not kept in a draft.`,
			);
			notifySuccess(`Draft ${result.ncrNumber} saved.`, toastId);
			onSaved?.(result.ncrNumber);
		} catch (err) {
			dismissToast(toastId);
			if (err instanceof DuplicateNcrNumberError) {
				const next = await nextNcrNumber().catch(() => "");
				if (next) update("process", { ncrNumber: next });
				setStatus(
					`The draft was not saved. NCR number ${err.ncrNumber} was already used. ${next ? `Your NCR number is now ${next}. Choose Save draft again.` : "Reload the form to get a new number."}`,
				);
			} else {
				setStatus(
					`The draft was not saved. ${messageOf(err)} Your answers are still on screen.`,
				);
			}
		} finally {
			setSavingDraft(false);
		}
	}

	async function archiveNcr() {
		if (submitting || savingDraft) return;
		if (!confirmingArchive) {
			setConfirmingArchive(true);
			setSubmitError("");
			return;
		}

		setConfirmingArchive(false);
		setSubmitting(true);
		setSubmitError("");
		const toastId = notifyLoading("Archiving NCR...");
		try {
			if (me.status !== "ready" || personId === null)
				throw new SubmitError("Your account is not loaded yet. Reload the page and try again.");

			let ncrId = editData?.ncrId ?? draftIdRef.current;
			let ncrNumber = values.process.ncrNumber;
			if (!edit) {
				const draft = await saveDraft(
					{
						recordId: draftIdRef.current,
						ncrNumber,
						values,
						step,
						createdByPersonId: personId,
					},
					lookups.statuses,
					setStatus,
				);
				draftIdRef.current = draft.recordId;
				ncrId = draft.recordId;
				ncrNumber = draft.ncrNumber;
			}
			if (ncrId === null)
				throw new SubmitError("This NCR could not be found.");

			await closeNcr(ncrId, lookups.statuses, personId, setStatus);
			draftIdRef.current = null;
			clearDrafts(prefix);
			setHasDraft(false);
			setDirtyIds(new Set());
			setWasArchived(true);
			setSubmitted(ncrNumber);
			focusHeading.current = true;
			setStatus(`NCR ${ncrNumber} archived and closed.`);
			notifySuccess(`NCR ${ncrNumber} archived and closed.`, toastId);
			onSaved?.(ncrNumber);
			if (editData)
				setEditData({ ...editData, isArchived: true });
		} catch (err) {
			dismissToast(toastId);
			const message = `${messageOf(err)} The NCR was not archived.`;
			setStatus(message);
			notifyError(message);
		} finally {
			setSubmitting(false);
		}
	}

	async function saveAndContinue() {
		const sections = sectionsFor(values, stage);
		const current = sections[step];
		if (!current || current.id === "review") return;
		const id = current.id;
		if (!canEdit(id)) {
			// Read only for this role: there is nothing to save, so just move on.
			goTo(step + 1);
			setStatus(
				`${current.title} is read only for your role. Now on the next section.`,
			);
			return;
		}
		const found = validate(id, values, files, false);
		if (Object.keys(found).length) return showErrors(found);
		const needsStamp =
			id === "engineering" ||
			id === "operations" ||
			id === "qualityFinalReview";
		if (needsStamp && me.status !== "ready") {
			setStatus(
				"Your account is not loaded yet. Reload the page and try again.",
			);
			return;
		}
		const stamped = stampSections(
			values,
			myName,
			todayLocal(),
			new Set([id]),
			canEdit,
		);
		const sectionData = stamped[id];
		let savedToDatabase = false;
		const isDatabaseSection =
			id === "engineering" ||
			id === "operations" ||
			id === "procurement" ||
			id === "qualityFinalReview";
		if (isDatabaseSection) {
			const ncrId = edit ? editData?.ncrId : draftIdRef.current;
			// A brand new NCR has no database row until it is submitted or saved as a draft.
			// Until then these sections are kept in this browser and sent with the submission.
			if (ncrId !== null && ncrId !== undefined) {
				if (personId === null) {
					setStatus(
						"Your account is not loaded yet. Reload the page and try again.",
					);
					return;
				}
				try {
					if (id === "engineering") {
						// Engineering is its own table. It is only written once it is complete.
						const row = engineeringInput(stamped, lookups, personId);
						if (row) await saveEngineering(ncrId, row);
					} else {
						await saveNcrSection(ncrId, id, sectionData, personId, step + 1);
						if (id === "procurement") {
							const row = procurementInput(stamped, personId);
							if (row) await saveProcurement(ncrId, row);
						}
					}
					savedToDatabase = true;
				} catch (err) {
					setStatus(
						`${current.title} was not saved to the database. ${messageOf(err)} Your answers are still on screen.`,
					);
					return;
				}
			}
		}
		const ok = writeSection(prefix, id, sectionData);
		if (needsStamp)
			setValues((prev) => ({ ...prev, [id]: sectionData }) as FormValues);
		setSaved((prev) => ({ ...prev, [id]: ok }));
		setDirtyIds((prev) => {
			const next = new Set(prev);
			next.delete(id);
			return next;
		});
		setHasDraft((prev) => prev || ok);
		goTo(step + 1);
		const next = sections[step + 1];
		setStatus(
			ok && next
				? `${current.title} saved${savedToDatabase ? " to the database and this browser" : ""}. Now on section ${step + 2} of ${sections.length}: ${next.title}.`
				: savedToDatabase
					? `${current.title} was saved to the database, but this browser blocked local saving. Now on the next section.`
					: "Your answers are on screen, but this browser blocked saving. Now on the next section.",
		);
		if (ok || savedToDatabase) notifySuccess(`${current.title} saved.`);
	}

	/**
	 * Saves the NCR. A new NCR is sent on to the next department as part of
	 * the submit. With `handoff`, an existing NCR is saved and then sent on.
	 */
	async function submit(handoff = false) {
		if (submitting) return;
		const sections = sectionsFor(values, stage);
		for (let i = 0; i < sections.length; i++) {
			const section = sections[i];
			if (section.id === "review") continue;
			// Sections this role cannot edit are not theirs to complete.
			if (!canEdit(section.id)) continue;
			const found = validate(section.id, values, files, true);
			if (Object.keys(found).length) {
				setConfirmingSubmit(false);
				setConfirmingArchive(false);
				goTo(i);
				showErrors(found);
				return;
			}
		}
		if (me.status !== "ready") {
			setSubmitError(
				"Your account is not loaded yet. Reload the page and try again.",
			);
			focusSubmitError.current = true;
			return;
		}
		const confirmed = handoff ? confirmingHandoff : confirmingSubmit;
		if (!confirmed) {
			setConfirmingSubmit(!handoff);
			setConfirmingHandoff(handoff);
			setConfirmingArchive(false);
			setSubmitError("");
			return;
		}
		setConfirmingSubmit(false);
		setConfirmingHandoff(false);
		setSubmitting(true);
		setSubmitError("");
		const toastId = notifyLoading(edit ? "Updating NCR..." : "Submitting NCR...");
		try {
			const submission = buildSubmission(
				stampSections(values, myName, todayLocal(), dirtyIds, canEdit),
				files,
				lookups,
				edit ? (editData?.statusId ?? null) : null,
				personId,
				dirtyIds.has("engineering") || !editData?.engineeringPersonId
					? personId
					: editData.engineeringPersonId,
				canEdit,
			);
			const result =
				edit && editData
					? await updateNcr(editData, submission, setStatus)
					: await submitNcr(submission, setStatus, draftIdRef.current);
			// A new NCR is sent on by the database as part of the submit.
			let newStage = edit ? null : nextStage("quality", submission.engineeringRequired, false);
			if (handoff && edit && editData && personId !== null) {
				setStatus("Sending the NCR on...");
				try {
					newStage = stageOf(await advanceNcrStage(editData.ncrId, personId));
				} catch (err) {
					throw new SubmitError(
						`Your changes were saved, but the NCR was not sent on. ${messageOf(err)}`,
					);
				}
				setEditData({ ...editData, stage: newStage });
			}
			const sent = newStage ? ` and sent to ${STAGE_LABEL[newStage]}` : "";
			setSentTo(newStage ? STAGE_LABEL[newStage] : null);
			draftIdRef.current = null;
			clearDrafts(prefix);
			setHasDraft(false);
			setDirtyIds(new Set());
			setWasArchived(false);
			setSubmitted(result.ncrNumber);
			focusHeading.current = true;
			setStatus(`NCR ${result.ncrNumber} ${edit ? "updated" : "submitted"}${sent}.`);
			notifySuccess(
				`NCR ${result.ncrNumber} ${edit ? "updated" : "submitted"}${sent}.`,
				toastId,
			);
			onSaved?.(result.ncrNumber);
			void refreshLookups();
			
		} catch (err) {
			dismissToast(toastId);
			if (err instanceof DuplicateNcrNumberError) {
				const next = await nextNcrNumber().catch(() => "");
				if (next) update("process", { ncrNumber: next });
				setSubmitError(
					`NCR number ${err.ncrNumber} was already used by another report. ${next ? `Your NCR number is now ${next}. Check it, then submit again.` : "Reload the form to get a new number."}`,
				);
			} else {
				const left =
					err instanceof SubmitError && err.leftovers.length
						? ` Some records could not be removed and need cleaning up by hand: ${err.leftovers.join(", ")}.`
						: "";
				setSubmitError(
					`${messageOf(err)}${left} Your answers are kept. Try again.`,
				);
			}
			focusSubmitError.current = true;
			setStatus(
				edit ? "The changes were not saved." : "The NCR was not submitted.",
			);
		} finally {
			setSubmitting(false);
		}
	}

	function resetForm(message: string) {
		const base = edit
			? baseRef.current
			: makeDefaults(
					draftIdRef.current !== null ? values.process.ncrNumber : "",
				);
		setValues(sanitize(JSON.parse(JSON.stringify(base)), lookups));
		setSaved(
			Object.fromEntries(SAVED_IDS.map((id) => [id, false])) as Record<
				SectionId,
				boolean
			>,
		);
		setDirtyIds(new Set());
		setFiles([]);
		setFileInputKey((k) => k + 1);
		goTo(0);
		setStatus(message);
		void refreshLookups();
	}

	function restoreSaved() {
		const d = loadDrafts(prefix, baseRef.current);
		setValues(sanitize(d.values, lookups));
		setSaved(d.saved);
		setDirtyIds(new Set());
		setFiles([]);
		setFileInputKey((k) => k + 1);
		goTo(d.step);
		setStatus("Your saved sections were restored.");
		notifySuccess("Your saved sections were restored.");
		void refreshLookups();
	}

	const p = values.process;
	const sections = sectionsFor(values, stage);
	const reviewStep = sections.length - 1;
	const current = sections[step];
	const errorKeys = Object.keys(errors);

	if (lookupState === "loading") return <p role="status">Loading form...</p>;

	if (lookupState === "error") {
		return (
			<div className="ncr-form">
				<h1>Non-conformance report (NCR)</h1>
				<section className="ncr-error-summary" role="alert">
					<h2>The form could not load</h2>
					<p>{lookupError}</p>
				</section>
				<p>
					<Button
						text="Try again"
						aria="Try again"
						bold
						onClick={() => void init()}
					/>
				</p>
				<FormStyles />
			</div>
		);
	}

	if (submitted) {
		return (
			<div className="ncr-form">
				<h1 ref={headingRef} tabIndex={-1}>
					{wasArchived
						? `NCR ${submitted} archived and closed`
						: `NCR ${submitted} ${edit ? "updated" : "submitted"}`}
				</h1>
				<p role="status">
					{wasArchived
						? "This NCR is now closed and archived."
						: edit
							? "The changes were saved to the database."
							: "The report was saved to the database."}
					{!wasArchived && sentTo && ` It is now with ${sentTo}.`}
				</p>
				<div className="ncr-actions">
					{!edit && (
						<Button
							text="Start a new NCR"
							aria="Start a new NCR"
							bold
							onClick={() => {
								setSubmitted(null);
								setWasArchived(false);
								setSentTo(null);
								resetForm("Started a new NCR.");
							}}
						/>
					)}
					{onClose && (
						<button type="button" className="ncr-btn" onClick={onClose}>
							Close
						</button>
					)}
				</div>
				<FormStyles />
			</div>
		);
	}

	const currentEditable = current.id === "review" || canEdit(current.id);
	const fillCurrent = () => {
		if (current.id === "review") return;
		const payload = demoPayloadFor(current.id, lookups);
		if (payload) update(current.id, payload);
		requestAnimationFrame(() => {
			const dialog = document.querySelector("dialog.ncr-modal");
			dialog?.scrollTo({ top: dialog.scrollHeight, behavior: "smooth" });
		});
		};
	const engineeringRequired = values.defect.engineeringRequired === "yes";
	const procurementRequired = values.operations.procurementRequired === "yes";
	/** Where the NCR goes when this person sends it on, or null when they cannot. */
	const handoffTo =
		edit && !isArchived && ownsStage(roles, stage)
			? nextStage(stage, engineeringRequired, procurementRequired)
			: null;
	/** Whether this person can change anything on this NCR now. */
	const anyEditable = sections.some((s) => s.id !== "review" && canEdit(s.id));
	const primaryLabel =
		step === reviewStep
			? submitting
				? edit
					? "Saving..."
					: "Submitting..."
				: confirmingSubmit
					? "Are you sure?"
				: edit
					? "Save changes"
					: `Submit and send to ${STAGE_LABEL[nextStage("quality", engineeringRequired, false)!]}`
			: currentEditable
				? "Save & Next Section"
				: "Next";

	return (
		<form
			className="ncr-form"
			noValidate
			aria-labelledby="ncr-title"
			onSubmit={(e) => {
				e.preventDefault();
				if (step === reviewStep) void submit();
				else saveAndContinue();
			}}
		>
			{isArchived && (
				<section className="ncr-error-summary" role="alert">
					<h3>This NCR is archived</h3>
					<p>
						Archived reports are read-only. Use "Restore / Make Live" to make
						changes.
					</p>
				</section>
			)}

			<h1 id="ncr-title">
				{edit ? `Edit NCR ${p.ncrNumber}` : "Non-conformance report (NCR)"}
			</h1>

			{edit && !isArchived && (
				<p className="ncr-note ncr-stage-note">
					This NCR is with <strong>{STAGE_LABEL[stage]}</strong>.{" "}
					{ownsStage(roles, stage)
						? handoffTo
							? `Fill in your sections, then choose "Send to ${STAGE_LABEL[handoffTo]}" on the last page.`
							: "Fill in your sections. Archive the NCR when it is done."
						: "You can read it, but only that department can change it now."}
				</p>
			)}

			<FormNav
				sections={sections}
				step={step}
				onSelect={goTo}
				headingRef={headingRef}
			/>

			<p className="ncr-progress">
				Section {step + 1} of {sections.length}
			</p>

			<div className="ncr-tools">
				{!isArchived && (
					<button
						type="button"
						className="ncr-btn"
						onClick={() => {
							if (
								window.confirm(
									"Clear everything on screen? Sections you already saved stay stored, and you can restore them.",
								)
							) {
								resetForm(
									"Form cleared. Your saved sections are still stored. Choose Restore saved sections to bring them back.",
								);
							}
						}}
					>
						Reset form
					</button>
				)}
				{hasDraft && (
					<button type="button" className="ncr-btn" onClick={restoreSaved}>
						Restore saved sections
					</button>
				)}
			</div>

			<p role="status" className="ncr-status">
				{status}
			</p>

			<div className="ncr-section">
				<p className="ncr-help">
					Fields marked (required) must be filled in before you can save this
					section.
				</p>
				{currentEditable && current.id !== "review" && (
					<Button text="Fill with demo data" aria="Fill with demo data" onClick={fillCurrent} />
					)}
					{currentEditable && current.id === "defect" && (
					<Button text="Fill with bad data" aria="Fill with bad data"
						onClick={() => update("defect", demoBadDataForDefect())} />
					)}

				{errorKeys.length > 0 && (
					<section
						ref={summaryRef}
						tabIndex={-1}
						className="ncr-error-summary"
						aria-labelledby="ncr-error-title"
					>
						<h3 id="ncr-error-title">
							{errorKeys.length === 1
								? "There is 1 problem"
								: `There are ${errorKeys.length} problems`}{" "}
							in this section
						</h3>
						<ul>
							{errorKeys.map((k) => (
								<li key={k}>
									<a
										href={`#${focusIdFor(k)}`}
										onClick={(e) => {
											e.preventDefault();
											document.getElementById(focusIdFor(k))?.focus();
										}}
									>
										{errors[k]}
									</a>
								</li>
							))}
						</ul>
					</section>
				)}

				{current.id !== "review" && (
					<>
						{!currentEditable && !isArchived && me.status === "ready" && (
							<p className="ncr-note">
								You can read this section but not change it.{" "}
								{readOnlyReason(roles, current.id, stage)}
							</p>
						)}
						<fieldset
							className="ncr-readonly"
							disabled={!currentEditable || isArchived || me.status !== "ready"}
						>
							<legend className="ncr-sr-only">{current.title}</legend>
							{current.id === "process" && (
								<ProcessSection
									{...bind("process")}
									edit={edit}
									suppliers={lookups.suppliers}
								/>
							)}

							{current.id === "item" && <ItemSection {...bind("item")} />}

							{current.id === "defect" && (
								<DefectSection
									{...bind("defect")}
									problemTypes={lookups.problemTypes}
								/>
							)}

							{current.id === "engineering" && (
								<EngineeringSection
									{...bind("engineering")}
									dispositions={lookups.dispositions}
								/>
							)}

							{current.id === "operations" && (
								<OperationsSection
									{...bind("operations")}
									dispositions={lookups.dispositions}
									announce={setStatus}
								/>
							)}

							{current.id === "procurement" && (
								<ProcurementSection {...bind("procurement")} />
							)}

							{current.id === "qualityFinalReview" && (
								<QualityFinalReviewSection {...bind("qualityFinalReview")} />
							)}

							{current.id === "evidence" && (
								<EvidenceSection
									{...bind("evidence")}
									files={files}
									onFilesChange={(nextFiles) => {
										setConfirmingSubmit(false);
										setConfirmingArchive(false);
										setFiles(nextFiles);
									}}
									fileInputKey={fileInputKey}
									existingFiles={edit ? (editData?.existingFiles ?? []) : []}
									focusAfterRender={(id) => {
										pendingFocus.current = id;
									}}
								/>
							)}

							{current.id === "inspector" && (
								<InspectorSection
									{...bind("inspector")}
									inspectors={lookups.inspectors}
								/>
							)}
						</fieldset>
					</>
				)}

				{current.id === "review" && (
					<ReviewSection
						edit={edit}
						submitError={submitError}
						submitErrorRef={submitErrorRef}
						groups={reviewGroups(
							stampSections(values, myName, todayLocal(), dirtyIds, canEdit),
							files,
							lookups,
							editData?.existingFiles ?? [],
							sections.map((s) => s.id).filter((id) => id !== "review") as SectionId[],
						)}
						saved={saved}
						onChange={(id) =>
							goTo(sections.findIndex((section) => section.id === id))
						}
					/>
				)}

				<div className="ncr-actions">
					{step > 0 && (
						<button
							type="button"
							className="ncr-btn"
							onClick={() => goTo(step - 1)}
						>
							Back
						</button>
					)}
					{isArchived ? (
						<Button
							text="Close"
							aria="Close"
							bold
							onClick={() => onClose?.()}
						/>
					) : (
						<>
							{!edit && (
								<button
									type="button"
									className="ncr-btn"
									aria-disabled={savingDraft || undefined}
									onClick={() => void saveDraftNow()}
								>
									{savingDraft ? "Saving draft..." : "Save Draft for Later"}
								</button>
							)}
							{step === reviewStep && (
								<Button
									text={confirmingArchive ? "Are you sure?" : "Archive NCR"}
									aria={
										confirmingArchive
											? "Are you sure? Click again to archive this NCR"
											: "Archive NCR"
									}
									bold
									className={
										confirmingArchive ? "ncr-submit-confirmation" : undefined
									}
									icon={confirmingArchive ? FiAlertTriangle : undefined}
									enabled={!submitting && !savingDraft}
									onClick={() => void archiveNcr()}
								/>
							)}
							{step === reviewStep && handoffTo && (
								<button
									type="button"
									className={`ncr-btn${confirmingHandoff ? " ncr-submit-confirmation" : ""}`}
									aria-label={
										confirmingHandoff
											? `Are you sure? Click again to save and send this NCR to ${STAGE_LABEL[handoffTo]}`
											: undefined
									}
									onClick={() => void submit(true)}
									disabled={submitting || savingDraft}
								>
									{confirmingHandoff && <FiAlertTriangle aria-hidden="true" />}
									{confirmingHandoff
										? "Are you sure?"
										: `Send to ${STAGE_LABEL[handoffTo]}`}
								</button>
							)}
							{(step !== reviewStep || !edit || anyEditable) && (
								<Button
									text={primaryLabel}
									aria={
										confirmingSubmit
											? `Are you sure? Click again to ${edit ? "save changes" : "submit the NCR"}`
											: primaryLabel
									}
									bold
									className={
										confirmingSubmit ? "ncr-submit-confirmation" : undefined
									}
									icon={confirmingSubmit ? FiAlertTriangle : undefined}
									enabled={!submitting}
									onClick={() => {
										if (step === reviewStep) void submit();
										else void saveAndContinue();
									}}
								/>
							)}
						</>
					)}
				</div>
			</div>
			<FormStyles />
		</form>
	);
}