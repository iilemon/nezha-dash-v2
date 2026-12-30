import { ChevronDown } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { Scope } from "./access";
import styles from "./cards.module.css";
import {
	cardStatus,
	elapsed,
	healthCheck,
	imageTag,
	issue,
	lifecycle,
	type Row,
	useSnapshot,
} from "./snapshot";

const messages: Record<string, [string, string]> = {
	running: ["运行中", "Running"],
	exited: ["已停止", "Stopped"],
	created: ["已创建", "Created"],
	paused: ["已暂停", "Paused"],
	restarting: ["重启中", "Restarting"],
	dead: ["异常退出", "Dead"],
	removing: ["移除中", "Removing"],
	healthy: ["健康", "Healthy"],
	unhealthy: ["健康检查失败", "Health check failed"],
	starting: ["启动中", "Starting"],
	checking: ["检查中", "Checking"],
	noHealth: ["无信息", "No data"],
	lastHealth: ["上次上报的健康检查", "Last reported health check"],
	unknown: ["未知", "Unknown"],
	name: ["容器", "Container"],
	tag: ["标签", "Tag"],
	state: ["运行状态", "State"],
	health: ["健康检查", "Health"],
	network: ["网络模式", "Network mode"],
	published: ["已发布映射", "Published bindings"],
	total: ["总数", "Total"],
	issues: ["异常", "Issues"],
	bindings: ["端口映射", "Port bindings"],
	exposed: ["仅声明", "Exposed only"],
	custom: ["自定义网络", "Custom network"],
	shared: ["共享容器网络", "Shared container network"],
	host: ["主机网络", "Host"],
	bridge: ["桥接网络", "Bridge"],
	default: ["默认网络", "Default"],
	none: ["无网络", "None"],
	limit: ["超出上报上限", "Limit exceeded"],
	missing: ["未上报", "Not reported"],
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

	function signal(row: Row) {
		const status = cardStatus(row);
		const color = issue(row)
			? "text-rose-600 dark:text-rose-300 [&>span]:bg-rose-500"
			: status === "running"
				? "text-green-700 dark:text-green-300 [&>span]:bg-green-500"
				: status === "starting"
					? "text-amber-700 dark:text-amber-300 [&>span]:bg-amber-400"
					: "text-muted-foreground [&>span]:bg-stone-400";
		return (
			<span
				className={`inline-flex items-center gap-[5px] whitespace-nowrap text-xs ${color}`}
			>
				<span aria-hidden="true" className="size-[7px] rounded-full" />
				{t(status)}
			</span>
		);
	}
	if (ready && view?.summary)
		return (
			<div className="flex flex-wrap justify-center gap-5 py-6">
				{["total", "running", "exited", "issues"].map((k, i) => (
					<div className="rounded-xl border px-5 py-3 text-center" key={k}>
						<div className="text-xs text-muted-foreground">{t(k)}</div>
						<strong>{view.summary?.[i]}</strong>
					</div>
				))}
			</div>
		);
	return (
		<section
			className="[container-type:inline-size] pb-2"
			aria-label={t("name")}
		>
			{!rows.length && (
				<div
					role="status"
					className="py-10 text-center text-sm text-muted-foreground"
				>
					{t(ready ? "empty" : (view?.status ?? "loading"))}
					{view?.status === "failed" && (
						<button type="button" onClick={retry} className="ml-3 underline">
							{t("retry")}
						</button>
					)}
				</div>
			)}
			<div className={styles.cards}>
				{rows.map((r) => {
					const health = healthCheck(r.health);
					return (
						<details
							key={r.id}
							className="group min-w-0 overflow-hidden rounded-2xl border border-stone-200 bg-card text-card-foreground shadow-[0_2px_5px_#26201a08] dark:border-stone-800 dark:shadow-none"
						>
							<summary className="grid cursor-pointer list-none grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2.5 gap-y-1.5 px-[18px] pt-4 pb-3.5 transition-colors hover:bg-stone-500/5 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring group-open:bg-stone-500/5 [&::-webkit-details-marker]:hidden">
								<span
									title={r.name}
									className="truncate text-[15px] leading-[21px] font-semibold group-open:whitespace-normal group-open:break-all"
								>
									{r.name}
								</span>
								<span className="flex flex-col items-end gap-0.5">
									{signal(r)}
									{view?.server_time && elapsed(r, now) !== null && (
										<span className="text-xs text-muted-foreground tabular-nums group-open:hidden">
											{duration(r)}
										</span>
									)}
								</span>
								<span
									title={r.image}
									className="col-span-2 col-start-1 row-start-2 truncate pr-6 font-sans text-xs leading-[18px] tracking-[0.01em] text-muted-foreground group-open:whitespace-normal group-open:break-all"
								>
									{r.image}
								</span>
								<ChevronDown
									aria-hidden="true"
									className="col-start-2 row-start-2 size-4 justify-self-end text-muted-foreground opacity-70 transition-transform group-open:rotate-180"
								/>
							</summary>
							<dl className="grid grid-cols-1 gap-3 border-t border-stone-500/15 px-[18px] py-3.5 text-xs">
								{[
									[t("state"), t(lifecycle(r.state))],
									[
										t(
											r.state !== "running" && r.health
												? "lastHealth"
												: "health",
										),
										t(
											!r.health
												? "noHealth"
												: health === "starting"
													? "checking"
													: health,
										),
									],
									[t("tag"), imageTag(r.image)],
									[t("network"), r.network_mode || t(r.network ?? "missing")],
									[
										t("bindings"),
										r.ports === "limit"
											? t("limit")
											: r.ports
													?.map(
														(b) =>
															(b.PublicPort
																? (b.IP?.includes(":")
																		? "[" + b.IP + "]"
																		: b.IP || t("missing")) +
																	":" +
																	b.PublicPort +
																	" → "
																: t("exposed") + " ") +
															b.PrivatePort +
															"/" +
															b.Type,
													)
													.join(" · ") || (r.ports ? t("none") : t("missing")),
									],
									[
										t("published"),
										r.published === "limit"
											? t("limit")
											: r.published === undefined
												? t("missing")
												: zh
													? r.published + " 条"
													: r.published,
									],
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
									<div className="min-w-0" key={label}>
										<dt className="text-muted-foreground">{label}</dt>
										<dd className="mt-1 break-all">{value || t("unknown")}</dd>
									</div>
								))}
							</dl>
						</details>
					);
				})}
			</div>
		</section>
	);
}
