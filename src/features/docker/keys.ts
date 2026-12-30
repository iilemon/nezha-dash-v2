// Only inventory objects use short fields. Dynamic edit keys are container IDs.
// Determine the dialect once per response, never merge aliases or mutate the cache.
const fields: Record<string, string> = {
	i: "id",
	n: "name",
	m: "manage",
	s: "summary",
	t: "server_time",
	b: "base",
	e: "edits",
	r: "removed",
	k: "keep",
	v: "version",
	u: "unchanged",
	p: "polling",
	q: "status",
	a: "updated_at",
	c: "containers",
	h: "changes",
};
const container: Record<string, string> = {
	i: "id",
	n: "name",
	o: "compose",
	g: "image",
	s: "state",
	h: "health",
	t: "started",
	c: "created",
	m: "network_mode",
	p: "ports",
	w: "network",
	b: "published",
};
const port = { a: "IP", u: "PublicPort", d: "PrivatePort", y: "Type" };
const change = { i: "id", n: "name", k: "kind", a: "at" };
export function counts(value: unknown): number[] {
	if (
		!Array.isArray(value) ||
		value.length !== 4 ||
		!value.every((n) => Number.isInteger(n) && n >= 0 && n <= 512) ||
		value[1] + value[2] > value[0] ||
		value[3] > value[0]
	)
		throw new Error("Invalid counts");
	return value;
}

function expand(
	raw: unknown,
	keys: Record<string, string>,
	short: boolean,
): Record<string, unknown> {
	if (!raw || typeof raw !== "object" || Array.isArray(raw))
		throw new Error("Invalid inventory");
	const out: Record<string, unknown> = {};
	for (const [k, v] of Object.entries(raw)) {
		const name = short
			? Object.prototype.propertyIsEnumerable.call(keys, k)
				? keys[k]
				: undefined
			: k.length > 1 && k !== "__proto__"
				? k
				: undefined;
		if (!name) throw new Error("Ambiguous inventory keys");
		out[name] = v;
	}
	return out;
}
// This tab only consumes single-server responses, never a fleet or a cursor for another user.
export function inventory<T>(raw: T, anonymous = false): T {
	if (!raw || typeof raw !== "object" || "nodes" in raw)
		throw new Error("Invalid inventory");
	const short = "q" in raw;
	const obj = expand(raw, fields, short);
	if (typeof obj.status !== "string")
		throw new Error("Invalid inventory status");
	if (obj.summary !== undefined)
		return { status: obj.status, summary: counts(obj.summary) } as T;
	if (
		anonymous &&
		Object.keys(obj).some(
			(k) =>
				k !== "status" &&
				obj[k] != null &&
				!(k === "updated_at" && obj[k] === 0),
		)
	)
		throw new Error("Invalid public response");
	if (Array.isArray(obj.containers))
		obj.containers = obj.containers.map((x) => {
			const row = expand(x, container, short);
			if (Array.isArray(row.ports))
				row.ports = row.ports.map((p) => expand(p, port, short));
			return row;
		});
	if (Array.isArray(obj.changes))
		obj.changes = obj.changes.map((x) => expand(x, change, short));
	return obj as T;
}
