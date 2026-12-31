import { describe, expect, it } from "vitest";
import { inventory } from "@/features/docker/keys";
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
	const full = { status: "ready", version: "a" };
	const delta = { status: "ready", base: "a", version: "b" };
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
			...full,
			containers: [privateRow],
		});
		expect(base.containers?.[0]).toMatchObject(privateRow);
		const projected = { status: "ready", summary: [1, 1, 0, 0] };
		expect(mergeSnapshot(base, { ...projected })).toStrictEqual(projected);
		for (const published of ["0", "limit", undefined, "8080"]) {
			const next = mergeSnapshot(base, {
				...delta,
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
	it.each([
		["exited", undefined, "exited", false],
		["dead", undefined, "dead", true],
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
		expect(elapsed({ ...row, state: "exited", started: 110 }, 300)).toBeNull();
		expect(elapsed({ ...row, started: 99 }, 300)).toBeNull();
		expect(elapsed({ ...row, started: 305 }, 300)).toBeNull();
		expect(elapsed({ ...row, started: 110 }, 300)).toBe(190);
	});

	it("merges a rename, rebuild and local image references atomically", () => {
		const base = mergeSnapshot(undefined, {
			...full,
			containers: [row, { ...row, id: "def", image: "^0", name: "old" }],
		});
		const next = mergeSnapshot(base, {
			...delta,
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
			{ edits: { missing: ["other", "running", ""] } },
		] satisfies Partial<Parameters<typeof mergeSnapshot>[1]>[]) {
			expect(() => mergeSnapshot(base, { ...delta, ...op })).toThrow();
			expect(base.containers?.map((r) => r.id)).toEqual(["abc", "def"]);
		}
	});
});

it("maps Docker keys per object and never combines mixed responses", () => {
	const row = { i: "i", n: "app", s: "running", g: "app:1" };
	const p = [{ a: "::1", u: 8080, d: 80, y: "tcp" }];
	const h = [{ i: "i", n: "app", k: "added", a: 10 }];
	const page = { q: "ready", v: "vv", c: [{ ...row, p }], h };
	const ports = [{ IP: "::1", PublicPort: 8080, PrivatePort: 80, Type: "tcp" }];
	const long = {
		status: "ready",
		version: "vv",
		containers: [
			{ id: "i", name: "app", state: "running", image: "app:1", ports },
		],
		changes: [{ id: "i", name: "app", kind: "added", at: 10 }],
	};
	expect(inventory(page)).toEqual(long);
	expect(inventory({ q: "ready", a: 0, c: null, h: null }, true)).toEqual({
		status: "ready",
		updated_at: 0,
		containers: null,
		changes: null,
	});
	expect(inventory(long)).toEqual(long);
	for (const input of [
		{ status: "ready", updated_at: 1 },
		page,
		long,
		{ q: "ready", e: { abc: ["private"] } },
		{ status: "ready", changes: long.changes },
	])
		expect(() => inventory(input, true)).toThrow();
	expect(inventory({ q: "ready", c: null }, true)).toEqual({
		status: "ready",
		containers: null,
	});
	for (const summary of [
		[1, 2, 0, 0],
		[2, 1, 2, 0],
		[1, 0, 0, 2],
		[513, 0, 0, 0],
	]) {
		expect(() => inventory({ q: "ready", s: summary })).toThrow();
		expect(() =>
			mergeSnapshot(undefined, { status: "ready", summary }),
		).toThrow();
	}
	expect(inventory({ q: "ready", s: [1, 1, 0, 0], c: page.c })).toEqual({
		status: "ready",
		summary: [1, 1, 0, 0],
	});
	for (const invalid of [
		{ z: [{ i: 1, n: "host", ...page }] },
		{ nodes: [long] },
		{ ...page, status: "ready" },
		{ ...long, c: page.c },
		{ ...page, c: [{ ...page.c[0], id: "collision" }] },
	])
		expect(() => inventory(invalid)).toThrow();
});
