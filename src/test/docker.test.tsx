import { describe, expect, it } from "vitest";
import { elapsed, imageTag, issue } from "@/features/docker/snapshot";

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
});
