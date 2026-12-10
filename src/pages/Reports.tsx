import { useCallback, useEffect, useState, type ComponentProps } from "react";
import {
	FaCheckCircle,
	FaExclamationTriangle,
	FaFolderOpen,
	FaPercentage,
	FaStopwatch,
	FaSyncAlt,
} from "react-icons/fa";
import BarList from "../components/barList";
import Button from "../components/button";
import { NewNcrButton } from "../components/ncrModal";
import PageHeader from "../components/pageHeader";
import StatusCard from "../components/statusCard";
import {
	OVERDUE_DAYS,
	STAGE_LABELS,
	loadReport,
	type Report,
} from "../components/reportsService";

type CardProps = ComponentProps<typeof StatusCard>;
type PanelProps = ComponentProps<typeof BarList>;
interface Group {
	id: string;
	title: string;
	/** Single numbers, drawn as cards. */
	cards?: CardProps[];
	/** Short ranked lists, drawn as bar panels. */
	panels?: PanelProps[];
}

/** Writes a count with the right singular or plural word, such as "1 day" or "3 days". */
const plural = (n: number, one: string, many: string) =>
	`${n} ${n === 1 ? one : many}`;

/** Stands in for the real numbers while the page loads. The cards and panels built from it are drawn as placeholders. */
const EMPTY_REPORT: Report = {
	total: 0,
	open: 0,
	onHold: 0,
	closed: 0,
	awaitingReview: 0,
	openedThisMonth: 0,
	openedLastMonth: 0,
	closedThisMonth: 0,
	closedLastMonth: 0,
	averageDaysToClose: null,
	closedWithDates: 0,
	overdue: 0,
	oldestOpen: null,
	defectRate: null,
	defective: 0,
	received: 0,
	awaitingDisposition: 0,
	byStage: STAGE_LABELS.map((label) => ({ label, count: 0 })),
	topProblem: null,
	topProblems: [],
	topSupplier: null,
	topSuppliers: [],
	fromSuppliers: 0,
	fromWip: 0,
};

/** Turns the report numbers into cards and panels, grouped under the page's section headings. */
function buildGroups(r: Report): Group[] {
	const supplierShare = r.total
		? Math.round((r.fromSuppliers / r.total) * 100)
		: 0;
	return [
		{
			id: "status",
			title: "Status",
			cards: [
				{
					title: "Open NCRs",
					amount: r.open,
					subtext: `${plural(r.total, "NCR", "NCRs")} raised, ${r.onHold ? `${r.onHold} on hold` : "none on hold"}`,
					icon: FaFolderOpen,
					colour: "orange",
				},
				{
					title: "Closed NCRs",
					amount: r.closed,
					subtext: `${r.closedThisMonth} closed this month`,
					icon: FaCheckCircle,
					colour: "green",
				},
				{
					title: `Open over ${OVERDUE_DAYS} days`,
					amount: r.overdue,
					subtext: r.oldestOpen
						? `Oldest: NCR ${r.oldestOpen.ncrNumber}, ${plural(r.oldestOpen.days, "day", "days")}`
						: "No open NCRs",
					icon: FaExclamationTriangle,
					colour: "red",
				},
				{
					title: "Average days to close",
					amount: r.averageDaysToClose ?? "—",
					subtext: r.closedWithDates
						? `Across ${plural(r.closedWithDates, "closed NCR", "closed NCRs")}`
						: "No closed NCRs yet",
					icon: FaStopwatch,
					colour: "blue",
				},
				{
					title: "Defect rate",
					amount: r.defectRate === null ? "—" : `${r.defectRate}%`,
					subtext: r.received
						? `${r.defective} defective of ${r.received} ordered`
						: "No quantities recorded yet",
					icon: FaPercentage,
					colour: "red",
				},
			],
		},
		{
			id: "workflow",
			title: "Workflow",
			panels: [
				{
					title: "Open NCRs by department",
					subtext: "Where each open NCR is waiting right now",
					items: r.byStage.map((s) => ({ label: s.label, value: s.count })),
					emptyText: "No open NCRs",
				},
				{
					title: "Opened vs closed",
					subtext: "This month against last month",
					items: [
						{ label: "Opened this month", value: r.openedThisMonth },
						{ label: "Closed this month", value: r.closedThisMonth },
						{ label: "Opened last month", value: r.openedLastMonth },
						{ label: "Closed last month", value: r.closedLastMonth },
					],
					emptyText: "Nothing opened or closed in the last two months",
				},
			],
		},
		{
			id: "sources",
			title: "Problems and sources",
			panels: [
				{
					title: "Top problem types",
					subtext: "Ticked most often across all NCRs",
					items: r.topProblems.map((p) => ({ label: p.label, value: p.count })),
					emptyText: "No problems recorded yet",
				},
				{
					title: "Top suppliers",
					subtext: "NCRs per supplier, in-house work left out",
					items: r.topSuppliers.map((s) => ({ label: s.name, value: s.count })),
					emptyText: "No supplier NCRs yet",
				},
				{
					title: "Where NCRs come from",
					subtext: `${supplierShare}% come from suppliers`,
					items: [
						{
							label: "Supplier or receiving inspection",
							value: r.fromSuppliers,
						},
						{ label: "Work in progress", value: r.fromWip },
					],
					emptyText: "No NCRs yet",
				},
			],
		},
	];
}

/** The reports page: grouped numbers about every NCR, with a Refresh button. */
const Reports = () => {
	const [report, setReport] = useState<Report | null>(null);
	const [loading, setLoading] = useState(true);
	const [error, setError] = useState("");
	const [updatedAt, setUpdatedAt] = useState<Date | null>(null);

	const load = useCallback(async () => {
		setLoading(true);
		try {
			setReport(await loadReport());
			setUpdatedAt(new Date());
			setError("");
		} catch (e) {
			setError(e instanceof Error ? e.message : String(e));
		} finally {
			setLoading(false);
		}
	}, []);

	useEffect(() => {
		void load();
	}, [load]);

	if (!report && !loading) {
		return (
			<div className="page">
				<PageHeader title="Reports" />
				{error && (
					<div className="stack">
						<p role="alert">{error}</p>
						<Button
							text="Try again"
							aria="Try again"
							icon={FaSyncAlt}
							onClick={() => void load()}
						/>
					</div>
				)}
				<NewNcrButton onSaved={() => void load()} />
			</div>
		);
	}

	const placeholder = !report;
	const description = placeholder
		? "Loading data..."
		: loading
			? "Refreshing..."
			: updatedAt
				? `Updated at ${updatedAt.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`
				: undefined;

	return (
		<div className="page">
			<PageHeader title="Reports" description={description} live>
			</PageHeader>

			{report && error && (
				<p role="alert" className="reportsError">
					The numbers could not be refreshed. {error}
				</p>
			)}

			{buildGroups(report ?? EMPTY_REPORT).map((group) => (
				<section key={group.id} aria-labelledby={`reports-${group.id}`}>
					<h2 id={`reports-${group.id}`}>{group.title}</h2>
					{group.cards && (
						<ul className="card-grid">
							{group.cards.map((card) => (
								<li key={card.title}>
									<StatusCard {...card} loading={placeholder} />
								</li>
							))}
						</ul>
					)}
					{group.panels && (
						<ul className="panel-grid">
							{group.panels.map((panel) => (
								<li key={panel.title}>
									<BarList {...panel} loading={placeholder} />
								</li>
							))}
						</ul>
					)}
				</section>
			))}

			<NewNcrButton onSaved={() => void load()} />

			<style jsx>{`
				.reportsError {
					color: var(--error);
					font-weight: 600;
				}

				.panel-grid {
					display: grid;
					grid-template-columns: repeat(
						auto-fit,
						minmax(min(100%, 20rem), 1fr)
					);
					gap: 1rem;
					list-style: none;
				}
			`}</style>
		</div>
	);
};

export default Reports;
