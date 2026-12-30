import { describe, expect, it } from "vitest";
import {
	cardStatus,
	elapsed,
	healthCheck,
	imageTag,
	issue,
	lifecycle,
	mergeSnapshot,
} from "@/features/docker/snapshot";

describe("read-only user inventory", () => {
	const row = {
		name: "web",
		id: "abc",
		image: "web",
		state: "running",
		created: 100,
	};
	it("discards authorized details on public projection or replacement", () => {
		const privateRow = {
			...row,
			network: "custom",
			published: "2",
			network_mode: "private-net",
			ports: [
				{ IP: "192.0.2.1", PublicPort: 8080, PrivatePort: 80, Type: "tcp" },
			],
		};
		const base = mergeSnapshot(undefined, {
			status: "ready",
			version: "v1",
			containers: [privateRow],
		});
		expect(base.containers?.[0]?.network_mode).toBe("private-net");
		expect(
			JSON.stringify(
				mergeSnapshot(base, { status: "ready", summary: [1, 1, 0, 0] }),
			),
		).not.toMatch(/private-net|192\.0|8080/);
		expect(base.containers?.[0]?.published).toBe("2");
		for (const published of ["0", "limit", undefined, "8080"]) {
			const next = mergeSnapshot(base, {
				status: "ready",
				base: "v1",
				version: "v2",
				containers: [{ ...row, published, network: "container:hidden" }],
			});
			expect(next.containers?.[0]?.network).toBeUndefined();
			expect(next.containers?.[0]?.published).toBe(
				published === "8080" ? undefined : published,
			);
		}
	});
	it("does not infer a tag from a port or digest", () => {
		expect(imageTag("localhost:5000/nginx")).toBe("");
		expect(imageTag("app@sha256:abc")).toBe("");
		expect(imageTag("localhost:5000/app:v1@sha256:abc")).toBe("v1");
		expect(imageTag("app")).toBe("");
	});
	it("does not assume an ordinary stop was an incident", () => {
		expect(issue({ ...row, state: "exited" })).toBe(false);
		expect(issue({ ...row, state: "dead" })).toBe(true);
		expect(issue({ ...row, health: "unhealthy" })).toBe(true);
	});
	it.each([
		["running", undefined, "running", false],
		["running", "healthy", "running", false],
		["running", "starting", "starting", false],
		["running", "unhealthy", "unhealthy", true],
		["running", "unexpected", "unknown", false],
		["restarting", "healthy", "restarting", true],
		["restarting", "starting", "restarting", true],
		["exited", "unhealthy", "exited", false],
		["paused", "unhealthy", "paused", false],
		["created", "healthy", "created", false],
		["dead", "healthy", "dead", true],
		["removing", "starting", "removing", false],
		["", "healthy", "unknown", false],
		["healthy", "healthy", "unknown", false],
	] as const)("shows %s with %s as %s", (state, health, expected, problem) => {
		const r = { ...row, state, health };
		expect(cardStatus(r)).toBe(expected);
		expect(issue(r)).toBe(problem);
	});
	it("keeps lifecycle and health domains separate", () => {
		expect(lifecycle("unhealthy")).toBe("unknown");
		expect(healthCheck("running")).toBe("unknown");
		expect(healthCheck()).toBe("unknown");
	});
	it("requires a valid observed start", () => {
		expect(elapsed(row, 300)).toBeNull();
		expect(elapsed({ ...row, started: 99 }, 300)).toBeNull();
		expect(elapsed({ ...row, started: 305 }, 300)).toBeNull();
		expect(elapsed({ ...row, started: 110 }, 300)).toBe(190);
	});

	it("merges a rename, rebuild and local image references atomically", () => {
		const base = mergeSnapshot(undefined, {
			status: "ready",
			version: "a",
			containers: [row, { ...row, id: "def", image: "^0", name: "old" }],
		});
		const next = mergeSnapshot(base, {
			status: "ready",
			version: "b",
			base: "a",
			edits: { def: ["cache", "exited", ""] },
			removed: ["abc"],
			containers: [{ ...row, id: "new" }],
		});
		expect(next.containers?.map((r) => [r.id, r.name, r.image])).toEqual([
			["def", "cache", "web"],
			["new", "web", "web"],
		]);
		expect(base.containers?.[1]?.name).toBe("old");
		expect(
			mergeSnapshot(next, { status: "ready", version: "b", unchanged: true })
				.containers,
		).toBe(next.containers);
		expect(
			mergeSnapshot(next, { status: "ready", containers: [] }).containers,
		).toEqual([]);
		for (const op of [
			{ base: "lost" },
			{ removed: ["unknown"] },
			{ removed: ["abc", "abc"] },
			{ containers: [{ ...row, image: "^0" }] },
			{
				edits: {
					missing: ["other", "running", ""] as [string, string, string],
				},
			},
		]) {
			expect(() =>
				mergeSnapshot(base, {
					status: "ready",
					version: "b",
					base: "a",
					...op,
				}),
			).toThrow();
		}
	});
});
