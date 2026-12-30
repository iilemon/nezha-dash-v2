import {
	Box,
	Boxes,
	ChevronDown,
	CircleAlert,
	CircleCheck,
	CircleStop,
	Eye,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { Card } from "@/components/ui/card";
import type { Scope } from "./access";
import { elapsed, imageTag, issue, type Row, useSnapshot } from "./snapshot";

const messages: Record<string, [string, string]> = {
	total: ["容器总数", "Total"],
	running: ["运行中", "Running"],
	exited: ["已停止", "Stopped"],
	issues: ["异常", "Issues"],
	created: ["已创建", "Created"],
	paused: ["已暂停", "Paused"],
	restarting: ["重启中", "Restarting"],
	dead: ["异常退出", "Dead"],
	removing: ["移除中", "Removing"],
	healthy: ["健康", "Healthy"],
	unhealthy: ["不健康", "Unhealthy"],
	starting: ["检查中", "Starting"],
	unknown: ["未知", "Unknown"],
	name: ["容器", "Container"],
	image: ["镜像", "Image"],
	tag: ["标签", "Tag"],
	state: ["状态", "State"],
	health: ["健康检查", "Health"],
	readonly: ["只读", "Read only"],
	born: ["创建时间", "Created at"],
	duration: ["运行时长", "Uptime"],
	start: ["最近启动", "Started at"],
	loading: ["正在读取容器…", "Loading containers…"],
	empty: ["此服务器暂无容器", "No containers on this server"],
	failed: ["容器清单加载失败", "Could not load containers"],
	retry: ["重试", "Retry"],
	offline: ["服务器已离线", "Server offline"],
	stale: ["采集数据已过期", "Snapshot expired"],
	error: ["容器采集暂不可用", "Collector unavailable"],
};
export default function Containers(scope: Scope) {
	const { i18n } = useTranslation();
	const zh = i18n.language.startsWith("zh");
	const t = (key: string) => (messages[key] ?? messages.unknown)[zh ? 0 : 1];
	const { view, retry } = useSnapshot(scope);
	const rows = [...(view?.containers ?? [])].sort(
		(a, b) =>
			Number(issue(b)) - Number(issue(a)) || a.name.localeCompare(b.name),
	);
	const ready = view?.status === "ready";
	const metrics = [
		{ key: "total", value: rows.length, Icon: Boxes, color: "text-stone-500" },
		{
			key: "running",
			value: rows.filter((r) => r.state === "running").length,
			Icon: CircleCheck,
			color: "text-emerald-500",
		},
		{
			key: "exited",
			value: rows.filter((r) => r.state === "exited").length,
			Icon: CircleStop,
			color: "text-stone-400",
		},
		{
			key: "issues",
			value: rows.filter(issue).length,
			Icon: CircleAlert,
			color: "text-rose-500",
		},
	];
	// The panel clock is refreshed by the existing inventory request.
	const now = view?.server_time ?? Math.floor(Date.now() / 1000);
	const date = (value?: number) =>
		value && value > 0 && value <= now
			? new Date(value * 1000).toLocaleString(i18n.language.replace("_", "-"), {
					hour12: false,
				})
			: t("unknown");
	const duration = (row: Row) => {
		const s = view?.server_time ? elapsed(row, now) : null;
		if (s === null) return t("unknown");
		const d = Math.floor(s / 86400),
			h = Math.floor((s % 86400) / 3600),
			m = Math.floor((s % 3600) / 60);
		if (zh)
			return (
				(d ? `${d} 天 ` : "") +
				(h ? `${h} 小时 ` : "") +
				(s >= 60 ? `${m} 分钟` : `${s} 秒`)
			);
		return (
			(d ? `${d}d ` : "") + (h ? `${h}h ` : "") + (s >= 60 ? `${m}m` : `${s}s`)
		);
	};
	function badge(value: string) {
		const color = ["dead", "unhealthy", "restarting"].includes(value)
			? "text-rose-600 dark:text-rose-400 bg-rose-500/10"
			: ["running", "healthy"].includes(value)
				? "text-emerald-700 dark:text-emerald-400 bg-emerald-500/10"
				: ["paused", "starting"].includes(value)
					? "text-amber-700 dark:text-amber-400 bg-amber-500/10"
					: "text-muted-foreground bg-stone-500/10";
		return (
			<span
				className={`inline-flex items-center gap-1.5 rounded-full px-2 py-1 text-xs font-medium whitespace-nowrap ${color}`}
			>
				<span className="size-1.5 rounded-full bg-current" />
				{t(value)}
			</span>
		);
	}
	const grid =
		"grid grid-cols-[minmax(0,1fr)_auto_14px] md:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_110px_112px_14px] gap-x-3 items-center px-4";
	return (
		<section className="flex flex-col gap-4" aria-label={t("name")}>
			{ready && (
				<Card className="grid grid-cols-4 divide-x py-4">
					{metrics.map(({ key, value, Icon, color }) => (
						<div key={key} className="flex flex-col items-center gap-1.5">
							<span className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
								<Icon className={`hidden size-3.5 sm:block ${color}`} />
								{t(key)}
							</span>
							<span
								className={`text-xl font-semibold tabular-nums ${key === "issues" && value ? "text-rose-500" : ""}`}
							>
								{value}
							</span>
						</div>
					))}
				</Card>
			)}
			<Card className="overflow-hidden">
				<div className="flex items-center justify-between px-4 py-3.5">
					<h2 className="flex items-center gap-2 text-sm font-semibold">
						<Boxes className="size-4" />
						{zh ? "容器列表" : "Containers"}
					</h2>
					<span className="flex items-center gap-1 text-xs text-muted-foreground">
						<Eye className="size-3.5" />
						{t("readonly")}
					</span>
				</div>
				{!rows.length ? (
					<div
						role="status"
						className="border-t py-10 text-center text-sm text-muted-foreground"
					>
						{t(ready ? "empty" : (view?.status ?? "loading"))}
						{view?.status === "failed" && (
							<button type="button" onClick={retry} className="ml-3 underline">
								{t("retry")}
							</button>
						)}
					</div>
				) : (
					<>
						<div
							className={`${grid} hidden border-y bg-stone-500/5 py-2 text-xs font-medium text-muted-foreground md:grid`}
						>
							{["name", "image", "state", "health"].map((k) => (
								<span key={k}>{t(k)}</span>
							))}
						</div>
						<div className="divide-y">
							{rows.map((r) => (
								<details key={r.id} className="group">
									<summary
										className={`${grid} cursor-pointer list-none gap-y-1 py-3 text-[13px] hover:bg-stone-500/5 [&::-webkit-details-marker]:hidden`}
									>
										<div className="flex min-w-0 items-center gap-2">
											<Box
												className={`size-4 shrink-0 ${issue(r) ? "text-rose-500" : "text-muted-foreground"}`}
											/>
											<span className="truncate font-semibold">{r.name}</span>
										</div>
										<span className="col-start-1 row-start-2 truncate font-mono text-xs text-muted-foreground md:col-start-auto md:row-start-auto">
											{r.image}
										</span>
										<span className="col-start-2 row-start-1 md:col-start-auto md:row-start-auto">
											{badge(r.state)}
										</span>
										<span className="col-start-2 row-start-2 text-xs text-muted-foreground md:col-start-auto md:row-start-auto">
											{r.health ? badge(r.health) : t("unknown")}
										</span>
										<ChevronDown className="col-start-3 row-span-2 row-start-1 size-3.5 text-muted-foreground transition-transform group-open:rotate-180 md:col-start-auto md:row-span-1 md:row-start-auto" />
									</summary>
									<dl className="grid gap-x-6 gap-y-3 bg-stone-500/5 p-4 sm:grid-cols-2 md:grid-cols-3">
										{[
											[t("name"), r.name],
											[t("image"), r.image],
											[t("tag"), imageTag(r.image)],
											[t("born"), date(r.created)],
											[
												t("start"),
												view?.server_time && elapsed(r, now) !== null
													? date(r.started)
													: t("unknown"),
											],
											[t("duration"), duration(r)],
											["ID", r.id],
										].map(([label, value]) => (
											<div
												key={label}
												className={
													label === "ID" ? "sm:col-span-2 md:col-span-3" : ""
												}
											>
												<dt className="text-xs text-muted-foreground">
													{label}
												</dt>
												<dd className="mt-1 break-all text-[13px] font-medium">
													{value || t("unknown")}
												</dd>
											</div>
										))}
									</dl>
								</details>
							))}
						</div>
					</>
				)}
			</Card>
		</section>
	);
}
