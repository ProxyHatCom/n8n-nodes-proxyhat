/** Pure helpers for the REST resources (no n8n imports, easy to unit-test). */

export const API_BASE = 'https://api.proxyhat.com/v1';

/** 1 GB = 10^9 bytes, the unit ProxyHat uses everywhere. */
export const BYTES_PER_GB = 1_000_000_000;

export function gbToBytes(gb: number): number {
	if (!Number.isFinite(gb) || gb < 0) {
		throw new Error(`ProxyHat: traffic limit must be a number of GB >= 0 (got ${gb}).`);
	}
	return Math.round(gb * BYTES_PER_GB);
}

/**
 * Resolve the `traffic_limit` (integer bytes) from the two helper inputs.
 * An explicit byte count wins over the GB helper. Returns undefined when neither
 * is given, so the field is left out of the request.
 */
export function resolveTrafficLimit(input: { gb?: number; bytes?: number }): number | undefined {
	if (input.bytes !== undefined && input.bytes !== null && !Number.isNaN(input.bytes)) {
		if (!Number.isInteger(input.bytes) || input.bytes < 0) {
			throw new Error('ProxyHat: traffic limit (bytes) must be an integer >= 0.');
		}
		return input.bytes;
	}
	if (input.gb !== undefined && input.gb !== null && !Number.isNaN(input.gb)) {
		return gbToBytes(input.gb);
	}
	return undefined;
}

export interface SubUserFields {
	proxy_password?: string;
	name?: string;
	notes?: string;
	sub_user_group_id?: string;
	twofa_code?: string;
	trafficLimitGb?: number;
	trafficLimitBytes?: number;
}

/** Build the JSON body for create / update, dropping unset fields. */
export function buildSubUserBody(fields: SubUserFields): Record<string, unknown> {
	const body: Record<string, unknown> = {};
	for (const key of ['proxy_password', 'name', 'notes', 'sub_user_group_id', 'twofa_code'] as const) {
		const value = fields[key];
		if (typeof value === 'string' && value !== '') body[key] = value;
	}
	const limit = resolveTrafficLimit({ gb: fields.trafficLimitGb, bytes: fields.trafficLimitBytes });
	if (limit !== undefined) body.traffic_limit = limit;
	return body;
}

/** `GET /v1/sub-users` answers `{ payload: [...], meta }`; most others `{ payload }`. */
export function unwrapPayload(response: unknown): unknown {
	if (response && typeof response === 'object' && 'payload' in response) {
		return (response as { payload: unknown }).payload;
	}
	return response;
}

/** Turn a `/traffic` series (`labels` + `data` in bytes) into one row per bucket. */
export function seriesToRows(series: { labels?: string[]; data?: number[] }): Array<{
	label: string;
	bytes: number;
	gb: number;
}> {
	const labels = series.labels ?? [];
	const data = series.data ?? [];
	return labels.map((label, i) => ({
		label,
		bytes: data[i] ?? 0,
		gb: (data[i] ?? 0) / BYTES_PER_GB,
	}));
}
