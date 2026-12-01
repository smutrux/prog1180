import {
	createContext,
	useContext,
	useEffect,
	useState,
	type ReactNode,
} from "react";
import { useUser } from "@clerk/react";
import { supabase } from "../utils/supabase";

/** Where the lookup stands. */
export type CurrentUser =
	| { status: "loading" | "signed-out" }
	| { status: "error"; message: string }
	| {
			status: "ready";
			/** The signed-in person's person.person_id. */
			personId: number;
			/** Their full name as stored in the person table, for example "Quality Silva". */
			name: string;
			/** A person has one role. Kept as a list so existing checks still work. */
			roles: string[];
	  };

const CurrentUserContext = createContext<CurrentUser>({ status: "loading" });

/** Reads the logged-in user's lookup state. Use inside {@link CurrentUserProvider}. */
export const useCurrentUser = () => useContext(CurrentUserContext);

interface Synced {
	personId: number;
	name: string;
	roles: string[];
}

interface RoleRow {
	role_id: number;
	role_name: string;
}

const joinName = (...parts: (string | null | undefined)[]) =>
	parts.map((p) => (p ?? "").trim()).filter(Boolean).join(" ");

/** Lookups in progress, by email, so StrictMode's double effect creates one person, not two. */
const inFlight = new Map<string, Promise<Synced>>();

/** Escapes % _ and \ so an email is matched exactly by ilike. */
const likeExact = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

/**
 * A user's first name is the name of their role. Matches it against the role
 * table without caring about case, so "quality" and "QUALITY" both find Quality.
 */
async function findRole(firstName: string): Promise<RoleRow> {
	const { data, error } = await supabase.from("role").select("role_id, role_name");
	if (error) throw new Error(error.message);

	const wanted = firstName.trim().toLowerCase();
	const role = (data ?? []).find((r) => r.role_name.trim().toLowerCase() === wanted);
	if (!role) {
		const valid = (data ?? []).map((r) => r.role_name).join(", ");
		throw new Error(`"${firstName}" is not a role. The first name on the account must be one of: ${valid}.`);
	}
	return role;
}

async function findPerson(
	email: string,
): Promise<{ personId: number; name: string; roleId: number | null } | null> {
	const { data, error } = await supabase
		.from("person")
		.select("person_id, person_first_name, person_middle_name, person_last_name, role_id")
		.ilike("person_email", likeExact(email))
		.maybeSingle();
	if (error) throw new Error(error.message);
	if (!data) return null;
	return {
		personId: data.person_id,
		name: joinName(data.person_first_name, data.person_middle_name, data.person_last_name),
		roleId: data.role_id,
	};
}

/** Finds the person by email (or creates them) and returns their id and the role their first name gives. */
async function syncPerson(
	email: string,
	first: string,
	last: string,
	phone: string,
): Promise<Synced> {
	const existing = inFlight.get(email);
	if (existing) return existing;

	const work = (async () => {
		const role = await findRole(first);

		const found = await findPerson(email);
		if (found) {
			// role_id is a copy of the role the first name gives, so fix it if it drifted.
			if (found.roleId !== role.role_id) {
				const { error } = await supabase
					.from("person")
					.update({ role_id: role.role_id })
					.eq("person_id", found.personId);
				if (error) throw new Error(error.message);
			}
			return { personId: found.personId, name: found.name, roles: [role.role_name] };
		}

		const { data: created, error } = await supabase
			.from("person")
			.insert({
				person_email: email,
				person_first_name: first,
				person_middle_name: null,
				person_last_name: last,
				person_phone: phone || null,
				role_id: role.role_id,
			})
			.select("person_id")
			.single();
		if (error) {
			// Another tab created the same person a moment ago.
			if (error.code === "23505") {
				const again = await findPerson(email);
				if (again) return { personId: again.personId, name: again.name, roles: [role.role_name] };
			}
			throw new Error(error.message);
		}
		return { personId: created.person_id, name: joinName(first, last), roles: [role.role_name] };
	})();

	inFlight.set(email, work);
	try {
		return await work;
	} finally {
		inFlight.delete(email);
	}
}

/**
 * Looks up (or creates) the database person for the signed-in Clerk user and
 * shares their id and role with the app. Children render straight away; the
 * details fill in once the lookup finishes.
 */
export const CurrentUserProvider = ({ children }: { children: ReactNode }) => {
	const { isLoaded, user } = useUser();
	const [state, setState] = useState<CurrentUser>({ status: "loading" });

	useEffect(() => {
		if (!isLoaded) return;
		const address = user?.primaryEmailAddress;
		if (!user || !address) {
			setState({ status: "signed-out" });
			return;
		}
		if (address.verification?.status !== "verified") {
			setState({ status: "error", message: "Verify your email address first." });
			return;
		}

		let cancelled = false;
		setState({ status: "loading" });
		syncPerson(
			address.emailAddress.trim().toLowerCase(),
			user.firstName ?? "",
			user.lastName ?? "",
			user.primaryPhoneNumber?.phoneNumber ?? "",
		)
			.then(({ personId, name, roles }) => {
				if (cancelled) return;
				setState({ status: "ready", personId, name, roles });
			})
			.catch((err) => {
				if (cancelled) return;
				setState({
					status: "error",
					message: err instanceof Error ? err.message : "Could not load your account.",
				});
			});
		return () => {
			cancelled = true;
		};
	}, [isLoaded, user]);

	return (
		<CurrentUserContext.Provider value={state}>
			{children}
		</CurrentUserContext.Provider>
	);
};