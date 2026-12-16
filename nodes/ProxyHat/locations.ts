import type { ILoadOptionsFunctions, INodePropertyOptions } from 'n8n-workflow';

import { API_BASE } from './rest';

interface LocationItem {
	code: string;
	name: string;
	region_code?: string;
}

const ANY: INodePropertyOptions = { name: 'Any (Random)', value: '' };

/**
 * The geo pickers read ProxyHat's public location lists (no auth, so they also
 * work with gateway-only credentials). Codes are used verbatim in the gateway
 * username, e.g. country `us`, region `new_york`, city `new_york_city`.
 */
async function fetchList(this: ILoadOptionsFunctions, path: string): Promise<LocationItem[]> {
	const response = (await this.helpers.httpRequest({
		method: 'GET',
		url: `${API_BASE}${path}`,
		json: true,
	})) as { data?: LocationItem[] };
	return response.data ?? [];
}

function toOptions(items: LocationItem[]): INodePropertyOptions[] {
	return items
		.filter((i) => i.code && i.code !== 'any')
		.map((i) => ({ name: i.name || i.code, value: i.code }));
}

/** Read a sibling parameter, whether the field sits at the top level or inside the Targeting collection. */
function sibling(ctx: ILoadOptionsFunctions, name: string): string {
	for (const path of [`&${name}`, `targeting.${name}`, name]) {
		try {
			const value = ctx.getCurrentNodeParameter(path);
			if (typeof value === 'string' && value.trim() !== '') return value.trim();
		} catch {
			// try the next path
		}
	}
	return '';
}

export async function loadCountries(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
	return [ANY, ...toOptions(await fetchList.call(this, '/locations'))];
}

export async function loadRegions(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
	const country = sibling(this, 'country');
	if (!country) return [ANY];
	return [
		ANY,
		...toOptions(await fetchList.call(this, `/locations/${encodeURIComponent(country)}/regions`)),
	];
}

export async function loadCities(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
	const country = sibling(this, 'country');
	if (!country) return [ANY];
	const region = sibling(this, 'region');
	// A city is only valid together with its region: offer none until one is picked.
	if (!region) return [ANY];
	const cities = (await fetchList.call(this, `/locations/${encodeURIComponent(country)}/cities`)).filter(
		(c) => c.region_code === region,
	);
	return [ANY, ...toOptions(cities)];
}
