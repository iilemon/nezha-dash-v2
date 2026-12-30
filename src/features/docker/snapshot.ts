import { useEffect, useState } from "react";
import { ApiError } from "@/lib/http";
import { read, type Scope } from "./access";

export type Row = {
	id: string;
	name: string;
	image: string;
	health?: string;
	state: string;
	created?: number;
	started?: number;
};
type View = {
	status: string;
	version?: string;
	unchanged?: boolean;
	updated_at?: number;
	containers?: Row[] | null;
};
export function issue(r: Row) {
	return (
		r.health === "unhealthy" || r.state === "dead" || r.state === "restarting"
	);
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
		!r.started ||
		r.started < Math.max(1, r.created ?? 0) ||
		r.started > now
	)
		return null;
	return Math.floor(now - r.started);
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
				const { success, data } = await read<View>(
					{ id, user, revoke },
					`version=${encodeURIComponent(cache?.version ?? "")}`,
					task.signal,
				);
				if (pending !== task) return;
				if (!success || !data || task.signal.aborted) throw new Error();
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
					const rows =
						data.unchanged && data.version === cache?.version
							? cache?.containers
							: data.containers;
					if (!Array.isArray(rows) || rows.length > 512) throw new Error();
					cache = { ...data, containers: rows };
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
		window.addEventListener("pagehide", cancel);
		return () => {
			cancel();
			document.removeEventListener("visibilitychange", refresh);
			window.removeEventListener("pagehide", cancel);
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
