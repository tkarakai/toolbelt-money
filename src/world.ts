// World's subjects, as Money uses them: the `subjects` service (World provides it, API 1.1 or
// later) names the things (Me, a company, the car), arrangements and happenings that charts,
// financial accounts, counterparties, attributions and obligations link to. It is optional
// (capability `services`): without World the screens show the names last seen (`Store.seen`).
// With `services.changes`, World says when its subjects change and the catalog is asked again.
import { ServiceCallError, type Context, type VocabularyEntry } from "@toolbelt/sdk";

export const SUBJECTS = "subjects";
/** The `subjects` API Money is written for: 1.1 answers arrangements and happenings. */
export const SUBJECTS_API = "1.1";
/** The most subjects the catalog holds: `subjects.list`'s most. */
export const CATALOG_LIMIT = 500;
/** How long the catalog is fresh: a render after it asks again (and draws again if it changed). */
export const CATALOG_FRESH_MS = 30_000;

/**
 * A subject as `subjects.list` answers it (what Money reads of it). `about`, when World answers it,
 * names the things an arrangement is about (its subject roles) or a happening involved: picking such
 * a context suggests the first as the subject.
 */
export type Subject = { id: string; type: string; name: string; label: string; kindLabel?: string; icon?: string; archived?: boolean; self?: boolean; date?: string; screen?: string; about?: string[] };
export type SubjectKind = "thing" | "context" | "arrangement";

const isSubject = (s: unknown): s is Subject => {
	const x = s as Subject;
	if (!x || typeof x.id !== "string" || !/^\d{1,18}$/.test(x.id) || typeof x.name !== "string" || typeof x.label !== "string") return false;
	if (typeof x.type !== "string") x.type = "thing";
	for (const k of ["kindLabel", "icon", "date", "screen"] as const) if (x[k] !== undefined && typeof x[k] !== "string") delete x[k];
	if (x.about !== undefined && !(Array.isArray(x.about) && x.about.every((a) => typeof a === "string"))) delete x.about;
	return true;
};

/** Whether the `subjects` service can be used now. */
export const canUse = (c: Context) => c.capabilities.has("services") && c.services.state(SUBJECTS).state === "available";

/**
 * World's catalog of subjects, asked when the service becomes available, when World says its
 * subjects changed and when a render finds it stale. `seen` reads and `remember` keeps the names
 * last seen; `changed` runs when the catalog's answer differs from the last one.
 */
export function world(options: { now: () => number; invalidate: () => void; seen: () => Map<string, { name: string; type: string }>; remember: (subjects: Subject[]) => void; changed?: (catalog: Subject[]) => void }) {
	let catalog: { subjects: Subject[]; at: number; provider: string } | undefined;
	let asking: Promise<void> | undefined;

	async function ask(c: Context) {
		if (!canUse(c)) return;
		try {
			const r = await c.services.call<{ subjects?: unknown }>(SUBJECTS, "list", { limit: CATALOG_LIMIT, types: ["thing", "arrangement", "happening"], archived: true });
			const list = Array.isArray(r?.subjects) ? r.subjects.filter(isSubject).slice(0, CATALOG_LIMIT) : [];
			const before = catalog && JSON.stringify(catalog.subjects);
			const state = c.services.state(SUBJECTS);
			catalog = { subjects: list, at: options.now(), provider: state.state === "available" ? state.provider.name : "World" };
			// The names of what Money links to, kept for when World isn't there.
			const linked = options.seen();
			options.remember(list.filter((s) => linked.has(s.id)));
			if (before !== JSON.stringify(list)) {
				options.changed?.(list);
				options.invalidate();
			}
		} catch (e) {
			// Kept as it was: links read by the names last seen.
			if (!(e instanceof ServiceCallError)) console.error(`money: listing World's subjects failed: ${String((e as Error)?.message ?? e)}`);
		}
	}

	function refresh(c: Context): Promise<void> {
		asking ??= ask(c).finally(() => (asking = undefined));
		return asking;
	}

	const of = (kind: SubjectKind) => (s: Subject) => (kind === "thing" ? s.type === "thing" : kind === "arrangement" ? s.type === "arrangement" : s.type === "arrangement" || s.type === "happening");

	return {
		refresh,
		/** World said its subjects changed: ask again after any ask under way. */
		async changed(c: Context) {
			if (!canUse(c)) return;
			await asking;
			return refresh(c);
		},
		/** ToolBelt said the service's state changed: ask again, or forget the catalog. */
		onState(c: Context) {
			if (canUse(c)) void refresh(c);
			else if (catalog) {
				catalog = undefined;
				options.invalidate();
			}
		},
		/** Before a render: a stale catalog is asked for again. */
		touch(c: Context) {
			if (canUse(c) && (!catalog || options.now() - catalog.at > CATALOG_FRESH_MS)) void refresh(c);
		},
		/** Whether there's a catalog now. */
		connected: () => !!catalog,
		subject: (id: string | null) => (id === null ? undefined : catalog?.subjects.find((s) => s.id === id)),
		/** World's thing that is the person (Me). */
		self: () => catalog?.subjects.find((s) => s.type === "thing" && s.self),
		/** A subject's name now: World's, else the one last seen, else the one kept with the link. */
		name(id: string | null, kept = ""): string {
			if (id === null) return "";
			return catalog?.subjects.find((s) => s.id === id)?.name ?? options.seen().get(id)?.name ?? kept ?? id;
		},
		/** The things a context is about, when World answers it (`about`): the first is the suggested subject. */
		suggest(context: string | null): Subject | undefined {
			const about = context === null ? undefined : catalog?.subjects.find((s) => s.id === context)?.about;
			const first = about?.find((id) => catalog!.subjects.some((s) => s.id === id && s.type === "thing"));
			return first ? catalog!.subjects.find((s) => s.id === first) : undefined;
		},
		/**
		 * A vocabulary of subjects of a kind, by World's id: World's (not archived or ended), then the
		 * linked ones it doesn't list, by the names last seen. Labels are unique.
		 */
		entries(kind: SubjectKind, linked: Iterable<string> = []): VocabularyEntry[] {
			const out: VocabularyEntry[] = [];
			const labels = new Set<string>();
			const add = (id: string, label: string, type?: string) => {
				if (out.some((e) => e.id === id)) return;
				let l = label;
				if (labels.has(l.toLowerCase()) && type) l = `${label} (${type})`;
				if (labels.has(l.toLowerCase())) l = `${label} (${id})`;
				labels.add(l.toLowerCase());
				out.push({ id, label: l });
			};
			for (const s of catalog?.subjects ?? []) if (of(kind)(s) && !s.archived) add(s.id, s.label, s.type);
			const seen = options.seen();
			for (const id of linked) {
				const s = catalog?.subjects.find((x) => x.id === id);
				if (s) add(id, s.label, s.type);
				else add(id, `${seen.get(id)?.name ?? id}${catalog ? ` (not in ${catalog.provider})` : ""}`);
			}
			return out;
		},
		/** A subject from a field's value: its id, or its label in the vocabulary as an agent may send it; null for "", undefined when unknown. */
		resolve(value: unknown, kind: SubjectKind, linked: Iterable<string> = []): { id: string; name: string } | null | undefined {
			const text = String(value ?? "").trim();
			if (!text) return null;
			const entries = this.entries(kind, linked);
			const hit = entries.find((e) => e.id === text) ?? entries.find((e) => e.label.toLowerCase() === text.toLowerCase());
			if (!hit) return undefined;
			return { id: hit.id, name: this.name(hit.id, hit.label) };
		},
	};
}
export type World = ReturnType<typeof world>;
