import { describe, expect, it } from "vitest";
import {
	elapsed,
	imageTag,
	issue,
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
