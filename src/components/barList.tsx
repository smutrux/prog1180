/** One row of a {@link BarList}. */
interface BarItem {
	label: string;
	value: number;
}

/**
 * Props for {@link BarList}.
 */
interface BarListProps {
	/** Short name of the panel, shown in capitals at the top. It is an `h3`. */
	title: string;

	/** One line of plain-language context under the title. */
	subtext?: string;

	/** The rows. All bars share one scale, so they can be compared. */
	items: BarItem[];

	/** Shown instead of the rows when every value is 0. */
	emptyText: string;

	/**
	 * Shows shimmering placeholder rows instead of the numbers. The panel keeps
	 * about the same size, so the page does not jump when the data arrives.
	 * @defaultValue `false`
	 */
	loading?: boolean;
}

/**
 * A panel with a short list of labelled numbers, each drawn as a horizontal bar.
 * The number is always written out as text, so the bar only adds a visual cue.
 *
 * @param props - Component props, see {@link BarListProps}.
 * @returns The panel. While `loading`, the rows are hidden from screen readers
 *   and the panel is marked busy.
 *
 * @example
 * <BarList title="Top suppliers" items={[{ label: "Acme", value: 4 }]} emptyText="No supplier NCRs yet" />
 */
const BarList = (props: BarListProps) => {
	const max = Math.max(1, ...props.items.map((i) => i.value));
	const empty = props.items.every((i) => i.value === 0);
	const skeleton = props.loading ? " skeleton" : "";
	const rows = props.loading
		? Array.from({ length: props.items.length || 4 }, () => ({
				label: "Loading",
				value: 0,
			}))
		: props.items;

	return (
		<div className="barPanel" aria-busy={props.loading ? "true" : undefined}>
			<div className="barHeader">
				<h3>{props.title}</h3>
				{props.subtext && <p>{props.subtext}</p>}
			</div>

			{!props.loading && empty ? (
				<p className="barEmpty">{props.emptyText}</p>
			) : (
				<ul aria-hidden={props.loading ? "true" : undefined}>
					{rows.map((item, i) => (
						<li key={`${item.label}-${i}`}>
							<div className="barRow">
								<span className={`barLabel${skeleton}`}>{item.label}</span>
								<span className={`barValue${skeleton}`}>{item.value}</span>
							</div>
							<div className="barTrack" aria-hidden="true">
								<div
									className="barFill"
									style={{
										width: item.value
											? `${Math.max(2, (item.value / max) * 100)}%`
											: "0%",
									}}
								/>
							</div>
						</li>
					))}
				</ul>
			)}

			<style jsx>{`
				.barPanel {
					--skeleton-base: rgba(128, 128, 128, 0.22);
					--skeleton-shine: rgba(128, 128, 128, 0.4);

					display: flex;
					flex-direction: column;
					gap: 1rem;
					height: 100%;
					padding: 1rem 1.25rem;
					background-color: var(--lifted-bg);
					border: 3px solid var(--border);
					border-radius: 16px;
					box-shadow: var(--shadow);
				}

				.barHeader {
					display: flex;
					flex-direction: column;
					gap: 0.25rem;
				}

				h3 {
					text-transform: uppercase;
					font-size: 1rem;
					font-weight: 600;
					color: var(--text-h);
				}

				.barHeader p,
				.barEmpty {
					font-size: 0.9rem;
					color: var(--text-h);
				}

				ul {
					display: flex;
					flex-direction: column;
					gap: 0.75rem;
					list-style: none;
				}

				.barRow {
					display: flex;
					justify-content: space-between;
					gap: 1rem;
					color: var(--text-h);
				}

				.barLabel {
					overflow-wrap: anywhere;
				}

				.barValue {
					font-weight: 700;
					font-variant-numeric: tabular-nums;
				}

				.barTrack {
					height: 0.625rem;
					margin-top: 0.375rem;
					border-radius: 999px;
					background-color: var(--border);
					overflow: hidden;
				}

				.barFill {
					height: 100%;
					border-radius: 999px;
					background-color: var(--accent);
				}

				.skeleton {
					border-radius: 8px;
					background: linear-gradient(
						90deg,
						var(--skeleton-base) 0%,
						var(--skeleton-shine) 50%,
						var(--skeleton-base) 100%
					);
					background-size: 200% 100%;
					color: transparent;
					user-select: none;
					animation: barShimmer 1.4s ease-in-out infinite;
				}

				.barLabel.skeleton {
					min-width: 8rem;
				}

				.barValue.skeleton {
					min-width: 1.5rem;
				}

				@keyframes barShimmer {
					from {
						background-position: 200% 0;
					}
					to {
						background-position: -200% 0;
					}
				}
			`}</style>
		</div>
	);
};

export default BarList;