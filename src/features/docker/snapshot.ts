import { useEffect, useState } from "react";
import { ApiError } from "@/lib/http";
import { read, type Scope } from "./access";

export type Row = {
	id: string;
	name: string;
	image: string;
	health?: string;
	network?: string;
	network_mode?: string;
	ports?:
		| "limit"
		| Array<{
				IP?: string;
				PublicPort?: number;
				PrivatePort: number;
				Type: string;
		  }>;
	published?: string;
	state: string;
	created?: number;
	started?: number;
};
type View = {
	summary?: number[];
	server_time?: number;
	base?: string;
	removed?: string[];
	edits?: Record<string, [string, string, string]>;
	status: string;
	version?: string;
	unchanged?: boolean;
	updated_at?: number;
	containers?: Row[] | null;
};
export function lifecycle(state: string) {
	switch (state) {
		case "running":
		case "restarting":
		case "exited":
		case "paused":
		case "created":
		case "dead":
		case "removing":
			return state;
		default:
			return "unknown";
	}
}

export function healthCheck(health?: string) {
	switch (health) {
		case "healthy":
		case "unhealthy":
		case "starting":
			return health;
		default:
			return "unknown";
	}
}

// Health can outlive the running state. Only combine it with a live container.
export function cardStatus(r: Row) {
	if (r.state !== "running") return lifecycle(r.state);
	if (!r.health || r.health === "healthy") return "running";
	return healthCheck(r.health);
}
export function issue(r: Row) {
	const status = cardStatus(r);
	return status === "unhealthy" || status === "dead" || status === "restarting";
}
export function imageTag(ref: string) {
	const at = ref.indexOf("@");
	const name = at === -1 ? ref : ref.slice(0, at);
	if (/^sha256:[a-f0-9]{64}$/.test(name)) return "";
	const colon = name.lastIndexOf(":");
	return colon > name.lastIndexOf("/") ? name.slice(colon + 1) : "";
}
export function elapsed(r: Row, now: number) {
	if (
		r.state !== "running" ||
		!Number.isSafeInteger(now) ||
		!r.started ||
		!Number.isSafeInteger(r.started) ||
		r.started < Math.max(1, r.created ?? 0) ||
		r.started > now
	)
		return null;
	return Math.floor(now - r.started);
}
// References are local to the incoming vector. Build a fresh value so a
// rejected operation can never partially modify the last accepted page.
export function mergeSnapshot(old: View | undefined, v: View): View {
	const fail = (): never => {
		throw new Error("Invalid container snapshot");
	};
	if (v.summary) {
		if (
			!Array.isArray(v.summary) ||
			v.summary.length !== 4 ||
			!v.summary.every((x) => Number.isInteger(x) && x >= 0 && x <= 512)
		)
			return fail();
		return { status: v.status, summary: v.summary };
	}
	if (v.unchanged) {
		if (
			!old?.version ||
			old.version !== v.version ||
			v.base ||
			v.edits ||
			v.removed ||
			v.containers ||
			!old.containers
		)
			return fail();
		return { ...v, containers: old.containers };
	}
	if (v.base) {
		if (
			!old?.containers ||
			old.version !== v.base ||
			!v.version ||
			v.version === v.base
		)
			return fail();
	} else if (!Array.isArray(v.containers) || v.removed || v.edits)
		return fail();
	const incoming = v.containers ?? [];
	const edits = Object.entries(v.edits ?? {});
	if (
		!Array.isArray(incoming) ||
		incoming.length > 512 ||
		edits.length > 512 ||
		(v.removed?.length ?? 0) > 512
	)
		return fail();
	const rows = new Map((v.base ? old?.containers : [])?.map((r) => [r.id, r]));
	const touched = new Set<string>();
	function once(id: string) {
		if (!id || touched.has(id)) return fail();
		touched.add(id);
	}
	for (const id of v.removed ?? []) {
		once(id);
		if (!rows.delete(id)) return fail();
	}
	for (const [id, edit] of edits) {
		once(id);
		const r = rows.get(id);
		if (
			!r ||
			!Array.isArray(edit) ||
			edit.length !== 3 ||
			edit.some((x) => typeof x !== "string") ||
			!edit[0] ||
			!edit[1]
		)
			return fail();
		rows.set(id, {
			...r,
			name: edit[0],
			state: edit[1],
			health: edit[2] || undefined,
		});
	}
	const images: string[] = [];
	for (const row of incoming) {
		once(row.id);
		let image = row.image;
		if (!row.name || !row.state || !image) return fail();
		if (image.startsWith("^")) {
			const i = Number(image.slice(1));
			if (
				!Number.isInteger(i) ||
				i < 0 ||
				i >= images.length ||
				image !== `^${i}`
			)
				return fail();
			image = images[i];
		}
		images.push(image);
		// Retain only the tab contract, even if the server sends more.
		const { id, name, state, health, created, started, network, published } =
			row;
		rows.set(id, {
			id,
			name,
			image,
			state,
			health,
			created,
			started,
			network_mode: row.network_mode,
			ports: row.ports,
			network:
				network &&
				["host", "none", "bridge", "custom", "shared", "default"].includes(
					network,
				)
					? network
					: undefined,
			published:
				typeof published === "string" &&
				/^(?:limit|[0-9]|[1-5][0-9]|6[0-4])$/.test(published)
					? published
					: undefined,
		});
	}
	const containers = Array.from(rows.values());
	if (
		rows.size > 512 ||
		new Set(containers.map((r) => r.name)).size !== rows.size
	)
		return fail();
	return {
		status: v.status,
		version: v.version,
		updated_at: v.updated_at,
		server_time: v.server_time,
		containers,
	};
}
export function useSnapshot({ id, user, revoke }: Scope) {
	const [view, setView] = useState<View>();
	const [attempt, retry] = useState(0);
	useEffect(() => {
		if (attempt > 0) setView(undefined);
		let cache: View | undefined;
		let timer: ReturnType<typeof setTimeout>;
		let pending: AbortController | undefined;
		const cancel = () => {
			clearTimeout(timer);
			pending?.abort();
			pending = undefined;
		};
		async function refresh() {
			cancel();
			if (document.hidden) {
				cache = undefined;
				setView(undefined);
				return;
			}
			const task = new AbortController();
			pending = task;
			const timeout = setTimeout(() => task.abort(), 10000);
			try {
				const request = (query: string) =>
					read<View>({ id, user, revoke }, query, task.signal);
				const { success, data } = await request(
					`patch=1&version=${encodeURIComponent(cache?.version ?? "")}`,
				);
				if (pending !== task) return;
				if (!success || !data) {
					cache = undefined;
					setView(undefined);
					cancel();
					revoke();
					return;
				}
				if (task.signal.aborted) throw new Error();
				if (
					data.status === "disabled" ||
					data.status === "unavailable" ||
					data.status === "pending"
				) {
					cancel();
					revoke();
					return;
				}
				if (data.status !== "ready") {
					cache = undefined;
					setView({
						status: ["offline", "stale", "error"].includes(data.status)
							? data.status
							: "failed",
					});
				} else {
					try {
						cache = mergeSnapshot(cache, data);
					} catch {
						// Only protocol failures get one plain GET. Never retry authorization failures.
						if (!cache && !data.base && !data.unchanged) throw new Error();
						cache = undefined;
						setView(undefined);
						const full = await request("");
						if (pending !== task) return;
						if (
							!full.success ||
							task.signal.aborted ||
							full.data.status !== "ready"
						)
							throw new Error();
						cache = mergeSnapshot(undefined, full.data);
					}
					setView(cache);
				}
			} catch (error) {
				if (pending !== task) return;
				cache = undefined;
				setView({ status: "failed" });
				if (
					error instanceof ApiError &&
					[200, 401, 403, 404].includes(error.status)
				) {
					cancel();
					revoke();
				}
			} finally {
				clearTimeout(timeout);
				if (pending === task) timer = setTimeout(refresh, 30000);
			}
		}
		void refresh();
		document.addEventListener("visibilitychange", refresh);
		const hide = () => {
			cancel();
			cache = undefined;
			setView(undefined);
		};
		const restore = (event: PageTransitionEvent) => {
			if (event.persisted && !pending) void refresh();
		};
		window.addEventListener("pagehide", hide);
		window.addEventListener("pageshow", restore);
		return () => {
			cancel();
			document.removeEventListener("visibilitychange", refresh);
			window.removeEventListener("pagehide", hide);
			window.removeEventListener("pageshow", restore);
		};
	}, [id, user, revoke, attempt]);
	return {
		view,
		retry: () => {
			setView(undefined);
			retry((x) => x + 1);
		},
	};
}
