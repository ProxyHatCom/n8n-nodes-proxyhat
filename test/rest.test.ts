import { describe, expect, it } from 'vitest';

import {
	buildSubUserBody,
	gbToBytes,
	resolveTrafficLimit,
	seriesToRows,
	unwrapPayload,
} from '../nodes/ProxyHat/rest';

describe('gbToBytes', () => {
	it('uses 10^9 bytes per GB', () => {
		expect(gbToBytes(1)).toBe(1_000_000_000);
		expect(gbToBytes(0.5)).toBe(500_000_000);
		expect(gbToBytes(0)).toBe(0);
	});
	it('rejects negative and non-finite values', () => {
		expect(() => gbToBytes(-1)).toThrow(/>= 0/);
		expect(() => gbToBytes(Number.NaN)).toThrow();
	});
});

describe('resolveTrafficLimit', () => {
	it('prefers explicit bytes over GB', () => {
		expect(resolveTrafficLimit({ gb: 5, bytes: 123 })).toBe(123);
	});
	it('falls back to GB, and to undefined when neither is set', () => {
		expect(resolveTrafficLimit({ gb: 2 })).toBe(2_000_000_000);
		expect(resolveTrafficLimit({})).toBeUndefined();
	});
	it('keeps an explicit 0 (meaning no traffic) and rejects fractional bytes', () => {
		expect(resolveTrafficLimit({ bytes: 0 })).toBe(0);
		expect(() => resolveTrafficLimit({ bytes: 1.5 })).toThrow();
	});
});

describe('buildSubUserBody', () => {
	it('drops empty fields and converts the GB helper to bytes', () => {
		expect(
			buildSubUserBody({ proxy_password: 'abcdefghi1', name: '', trafficLimitGb: 1.5 }),
		).toEqual({ proxy_password: 'abcdefghi1', traffic_limit: 1_500_000_000 });
	});
});

describe('response helpers', () => {
	it('unwraps payload', () => {
		expect(unwrapPayload({ success: true, payload: [1] })).toEqual([1]);
		expect(unwrapPayload([2])).toEqual([2]);
	});
	it('turns a series into rows', () => {
		expect(seriesToRows({ labels: ['a', 'b'], data: [1_000_000_000, 0] })).toEqual([
			{ label: 'a', bytes: 1_000_000_000, gb: 1 },
			{ label: 'b', bytes: 0, gb: 0 },
		]);
	});
});
