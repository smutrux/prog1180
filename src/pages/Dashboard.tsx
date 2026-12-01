import { useEffect, useRef } from "react";
import PageHeader from "../components/pageHeader";
import { NewNcrButton } from "../components/ncrModal";
import { useAuth, useClerk } from "@clerk/react";
import clerkSignInAppearance from "../components/clerkSignInAppearance";
import { useCurrentUser } from "../components/currentUser";
import Ncrs from "../components/ncrList";

/** The dashboard: four headline numbers and the list of NCRs. */
const Dashboard = () => {
	const { isLoaded, isSignedIn } = useAuth();
	const { openSignIn } = useClerk();
	const currentUser = useCurrentUser();
	const signInOpened = useRef(false);

	useEffect(() => {
		if (!isLoaded || isSignedIn || signInOpened.current) return;

		signInOpened.current = true;
		void openSignIn({appearance: clerkSignInAppearance});
	}, [isLoaded, isSignedIn, openSignIn]);

	if (!isSignedIn) return null;

	const role = currentUser.status === "ready" ? currentUser.roles[0] : null;

	return (
		<div className="page">
			<PageHeader
				title={role ? `Welcome ${role} to NCR Manager` : "Welcome to NCR Manager"}
				description="Quality Control Dashboard"
			/>
			<NewNcrButton />
			<section className="dashboard-ncrs" aria-labelledby="dashboard-ncrs-title">
				<h2 id="dashboard-ncrs-title">NCRs That Need Your Attention</h2>
				<Ncrs show="all" simple />
			</section>
		</div>
		
	);
};

export default Dashboard;
