import { BrowserRouter, Routes, Route } from "react-router-dom";
import SidebarNav from "./components/sidebarnav";
import Dashboard from "./pages/Dashboard";
import NCRs from "./pages/NCRs";
import Reports from "./pages/Reports";
import Archive from "./pages/Archive";
import RequireAuth from "./components/requireAuth";
import { useEffect, useRef, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { Toaster } from 'react-hot-toast';
import {
    getToastHost,
    notifyError,
    notifySuccess,
    subscribeToastHost,
} from "./components/toast";
import { useAuth } from "@clerk/react";
import { useCurrentUser } from "./components/currentUser";
import { loadAllNcrRows, STATUS_NEW } from "./components/ncrService";
import { ownsStage, stageOf } from "./components/ncrForm/formPermissions";

/** The app's only Toaster: at body level normally, portalled into the
 *  open NCR dialog while there is one, because a modal dialog paints in
 *  the browser's top layer, above any fixed-position container. */
const ToastHost = () => {
    const host = useSyncExternalStore(subscribeToastHost, getToastHost);
    return createPortal(
    // zIndex above Clerk's sign-in modal (~10000), whose backdrop
    // otherwise covers the sign-out and sign-in toasts.
    <Toaster position="top-center" containerStyle={{ zIndex: 100000 }} />,
    host ?? document.body,
);

};

/** Checks the signed-in user's waiting NCRs once per full page load. */
const WaitingNcrToast = () => {
    const { isLoaded, isSignedIn } = useAuth();
    const currentUser = useCurrentUser();
    const shown = useRef(false);

    useEffect(() => {
        if (!isLoaded || !isSignedIn || currentUser.status !== "ready" || shown.current) return;

        shown.current = true;
        void loadAllNcrRows()
            .then((rows) => {
                const count = rows.filter((row) => {
                    const stage = stageOf(row.ncr_stage);
                    return !row.is_draft
                        && row.status_label.trim().toLowerCase() === STATUS_NEW.toLowerCase()
                        && stage !== "closed"
                        && ownsStage(currentUser.roles, stage);
                }).length;
                notifySuccess(`${count} NCR${count !== 1 ? "s" : ""} waiting for you`);
            })
            .catch((error: unknown) => {
                notifyError(
                    `Could not check NCRs waiting for you: ${
                        error instanceof Error ? error.message : String(error)
                    }`,
                );
            });
    }, [isLoaded, isSignedIn, currentUser]);

    return null;
};

/** The app shell: a skip link, the navigation and the page for the current route. */
const App = () => (
    <BrowserRouter>
        {/* Toast notifications container */}
        <ToastHost />
        <WaitingNcrToast />

        <a className="skip-link" href="#main-content">
            Skip to main content
        </a>
        <SidebarNav />

        <main id="main-content" tabIndex={-1}>
            <Routes>
                <Route path="/" element={<Dashboard />} />
                <Route path="/dashboard" element={<Dashboard />} />
                <Route element={<RequireAuth />}>
                    <Route path="/ncrs" element={<NCRs />} />
                    <Route path="/reports" element={<Reports />} />
                    <Route path="/archive" element={<Archive />} />
                </Route>
            </Routes>
        </main>
    </BrowserRouter>
);

export default App;