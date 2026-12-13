import { useCallback, useEffect, useRef, useState } from "react";
import PageHeader from "../components/pageHeader";
import { NewNcrButton } from "../components/ncrModal";
import { useAuth, useClerk } from "@clerk/react";
import clerkSignInAppearance from "../components/clerkSignInAppearance";
import { useCurrentUser } from "../components/currentUser";
import Ncrs from "../components/ncrList";
import { isAdmin } from "../components/ncrForm/formPermissions";

/** The dashboard: a role-specific view of NCRs needing attention. */
const Dashboard = () => {
	const { isLoaded, isSignedIn } = useAuth();
	const { openSignIn } = useClerk();
	const signInOpened = useRef(false);
	const [attentionCount, setAttentionCount] = useState<number | null>(null);
	const me = useCurrentUser();
	const reportCountChanged = useCallback(
		(count: number) => setAttentionCount(count),
		[],
	);

	useEffect(() => {
		if (!isLoaded || isSignedIn || signInOpened.current) return;

		signInOpened.current = true;
		void openSignIn({appearance: clerkSignInAppearance});
	}, [isLoaded, isSignedIn, openSignIn]);

	if (!isSignedIn) return null;

	return (
		<div className="page">
			<PageHeader
				title="Welcome to NCR Manager"
				description="Quality Control Dashboard"
			/>
			<NewNcrButton />
			<section className="dashboard-ncrs" aria-labelledby="dashboard-ncrs-title">
				<div className="dashboard-ncrs-heading">
					<div>
						<h2 id="dashboard-ncrs-title">NCRs needing your attention</h2>
						{me.status === "ready" && (
							<p>Active NCRs currently with {me.roles.join(", ")}.</p>
						)}
					</div>
					{me.status === "ready" && attentionCount !== null && (
						<span
							className="dashboard-ncr-count"
							aria-label={`${attentionCount} active ${attentionCount === 1 ? "NCR needs" : "NCRs need"} your attention`}
						>
							<strong>{attentionCount}</strong>
							<span>
								{attentionCount === 1 ? "NCR needs" : "NCRs need"} your attention
							</span>
						</span>
					)}
				</div>

				{me.status === "loading" && <p role="status">Loading your role...</p>}
				{me.status === "error" && (
					<p role="alert">Your role could not be loaded. {me.message}</p>
				)}
				{me.status === "ready" && (
					<Ncrs
						roleOnly
						showWithDept={false}
						allTimeDefault={isAdmin(me.roles)}
						openOnly={isAdmin(me.roles)}
						label="NCRs needing your attention"
						onCountChange={reportCountChanged}
					/>
				)}
			</section>

			<style jsx>{`
				.dashboard-ncrs {
					margin-top: 2rem;
					padding: 1.25rem;
					background: var(--lifted-bg);
					border: 1px solid var(--border);
					border-radius: 14px;
					color: var(--text-h);
					font-size: 0.9375rem;
				}

				.dashboard-ncrs-heading {
					display: flex;
					align-items: flex-start;
					justify-content: space-between;
					gap: 1rem;
					margin-bottom: 1rem;
				}

				.dashboard-ncrs-heading h2 {
					margin-bottom: 0.25rem;
				}

				.dashboard-ncrs-heading p {
					color: var(--text);
				}

				.dashboard-ncr-count {
					display: flex;
					align-items: center;
					gap: 0.5rem;
					min-height: 2.5rem;
					padding: 0.25rem 0.75rem;
					border-radius: 999px;
					background: color-mix(in srgb, var(--link) 12%, transparent);
					font-weight: 700;
					white-space: nowrap;
				}

				.dashboard-ncr-count strong {
					color: var(--link);
					font-size: 1.125rem;
				}
			`}</style>
		</div>
		
	);
};

export default Dashboard;
