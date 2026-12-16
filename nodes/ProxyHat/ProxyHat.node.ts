import {
	NodeApiError,
	NodeOperationError,
	type IExecuteFunctions,
	type ICredentialsDecrypted,
	type ICredentialTestFunctions,
	type INodeCredentialTestResult,
	type JsonObject,
	type IDataObject,
	type IHttpRequestMethods,
	type INodeExecutionData,
	type INodeType,
	type INodeTypeDescription,
} from 'n8n-workflow';

import {
	buildProxyConnection,
	resolveGatewayCredentials,
	type ProxyHatCredential,
	type ProxyHatTargetingOptions,
} from './proxy';
import { loadCities, loadCountries, loadRegions } from './locations';
import { API_BASE, buildSubUserBody, seriesToRows, unwrapPayload, unwrapLocations, safeUuid, BYTES_PER_GB } from './rest';

export class ProxyHat implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'ProxyHat',
		name: 'proxyHat',
		icon: 'file:proxyhat.svg',
		group: ['transform'],
		version: 1,
		subtitle: '={{$parameter["resource"] + ": " + $parameter["operation"]}}',
		usableAsTool: true,
		description: 'Route requests through ProxyHat residential proxies',
		defaults: {
			name: 'ProxyHat',
		},
		inputs: ['main'],
		outputs: ['main'],
		credentials: [
			{
				name: 'proxyHatApi',
				required: true,
				testedBy: 'proxyHatApiTest',
			},
		],
		properties: [
			{
				displayName: 'Resource',
				name: 'resource',
				type: 'options',
				noDataExpression: true,
				options: [
					{ name: 'Account', value: 'account' },
					{ name: 'Location', value: 'location' },
					{ name: 'Proxy', value: 'proxy' },
					{ name: 'Sub-User', value: 'subUser' },
					{ name: 'Usage', value: 'usage' },
				],
				default: 'proxy',
				description: 'Proxy builds gateway URLs; the other resources call the ProxyHat REST API and need API Key authentication',
			},
			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				options: [
					{
						name: 'Get Proxy URL',
						value: 'getProxyUrl',
						description:
							'Build a ProxyHat gateway URL for a downstream HTTP Request node',
						action: 'Build a proxy URL',
					},
					{
						name: 'Fetch URL',
						value: 'fetchUrl',
						description: 'Fetch a URL through the residential proxy and return body + status',
						action: 'Fetch a URL through the proxy',
					},
				],
				default: 'getProxyUrl',
				displayOptions: { show: { resource: ['proxy'] } },
			},
			{
				displayName: 'URL',
				name: 'url',
				type: 'string',
				default: '',
				required: true,
				placeholder: 'https://httpbin.org/ip',
				description: 'The URL to fetch through the residential proxy',
				displayOptions: { show: { resource: ['proxy'], operation: ['fetchUrl'] } },
			},
			{
				displayName: 'Method',
				name: 'method',
				type: 'options',
				options: [
					{ name: 'GET', value: 'GET' },
					{ name: 'HEAD', value: 'HEAD' },
					{ name: 'POST', value: 'POST' },
					{ name: 'PUT', value: 'PUT' },
					{ name: 'DELETE', value: 'DELETE' },
				],
				default: 'GET',
				displayOptions: { show: { resource: ['proxy'], operation: ['fetchUrl'] } },
			},
			{
				displayName: 'Protocol',
				name: 'protocol',
				type: 'options',
				options: [
					{ name: 'HTTP (port 8080)', value: 'http' },
					{ name: 'SOCKS5 (port 1080)', value: 'socks5' },
				],
				default: 'http',
				description: 'Gateway protocol for the built URL',
				displayOptions: { show: { resource: ['proxy'], operation: ['getProxyUrl'] } },
			},
			{
				displayName: 'Targeting',
				name: 'targeting',
				type: 'collection',
				placeholder: 'Add Targeting',
				default: {},
				description: 'Choose which residential IPs the gateway exits from',
				displayOptions: { show: { resource: ['proxy'] } },
				options: [
					{
						displayName: 'Country',
						name: 'country',
						type: 'options',
						typeOptions: { loadOptionsMethod: 'getCountries' },
						default: '',
						description: 'Country to exit from. Blank = any.',
					},
					{
						displayName: 'Region',
						name: 'region',
						type: 'options',
						typeOptions: {
							loadOptionsMethod: 'getRegions',
							loadOptionsDependsOn: ['&country', 'targeting.country'],
						},
						default: '',
						description:
							'State / region of the chosen country, e.g. "new_york". Required when a city is set.',
					},
					{
						displayName: 'City',
						name: 'city',
						type: 'options',
						typeOptions: {
							loadOptionsMethod: 'getCities',
							loadOptionsDependsOn: ['&country', '&region', 'targeting.country', 'targeting.region'],
						},
						default: '',
						description:
							'City of the chosen region, e.g. "new_york_city". A city needs a Country and a Region.',
					},
					{
						displayName: 'IP Quality Filter',
						name: 'filter',
						type: 'options',
						default: 'none',
						description: 'AI IP-quality / speed tier',
						options: [
							{ name: 'None', value: 'none' },
							{ name: 'High', value: 'high' },
							{ name: 'Medium', value: 'medium' },
							{ name: 'High (Speed Fast)', value: 'high-speed-fast' },
							{ name: 'Medium (Speed Fast)', value: 'medium-speed-fast' },
						],
					},
				],
			},
			{
				displayName: 'Sticky Session',
				name: 'sticky',
				type: 'boolean',
				default: false,
				description:
					'Whether to keep one residential IP across requests instead of rotating a fresh IP each time',
				displayOptions: { show: { resource: ['proxy'] } },
			},
			{
				displayName: 'Sticky TTL',
				name: 'stickyTtl',
				type: 'string',
				default: '30m',
				placeholder: '30m',
				description: 'How long to keep the sticky IP, e.g. "30m" or "12h"',
				displayOptions: { show: { resource: ['proxy'], sticky: [true] } },
			},
			// ---------------------------------------------------------------- Sub-User
			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				displayOptions: { show: { resource: ['subUser'] } },
				options: [
					{ name: 'Create', value: 'create', action: 'Create a sub-user' },
					{ name: 'Delete', value: 'delete', action: 'Delete a sub-user' },
					{ name: 'Get', value: 'get', action: 'Get a sub-user' },
					{ name: 'Get Many', value: 'getAll', action: 'List sub-users' },
					{ name: 'Update', value: 'update', action: 'Update a sub-user' },
				],
				default: 'getAll',
			},
			{
				displayName: 'Sub-User UUID',
				name: 'uuid',
				type: 'string',
				default: '',
				required: true,
				description: 'UUID of the sub-user',
				displayOptions: { show: { resource: ['subUser'], operation: ['get', 'update', 'delete'] } },
			},
			{
				displayName: 'Proxy Password',
				name: 'proxyPassword',
				type: 'string',
				typeOptions: { password: true },
				default: '',
				required: true,
				description: 'Gateway password for the new sub-user: 9-40 letters and digits',
				displayOptions: { show: { resource: ['subUser'], operation: ['create'] } },
			},
			{
				displayName: 'Traffic Limit (GB)',
				name: 'trafficLimitGb',
				type: 'number',
				typeOptions: { minValue: 0, numberPrecision: 3 },
				default: 1,
				description:
					'Traffic cap in GB (1 GB = 10^9 bytes). 0 means the sub-user gets NO traffic, not unlimited.',
				displayOptions: { show: { resource: ['subUser'], operation: ['create'] } },
			},
			{
				displayName: 'Additional Fields',
				name: 'subUserFields',
				type: 'collection',
				placeholder: 'Add Field',
				default: {},
				displayOptions: { show: { resource: ['subUser'], operation: ['create'] } },
				options: [
					{
						displayName: 'Traffic Limit (Bytes)',
						name: 'trafficLimitBytes',
						type: 'number',
						typeOptions: { minValue: 0 },
						default: 0,
						description: 'Exact cap in integer bytes. Overrides the Traffic Limit (GB) field. 0 means NO traffic.',
					},
					{
						displayName: 'Name',
						name: 'name',
						type: 'string',
						default: '',
						description: 'Label, up to 40 characters',
					},
					{
						displayName: 'Notes',
						name: 'notes',
						type: 'string',
						default: '',
					},
					{
						displayName: 'Sub-User Group ID',
						name: 'sub_user_group_id',
						type: 'string',
						default: '',
					},
					{
						displayName: '2FA Code',
						name: 'twofa_code',
						type: 'string',
						default: '',
						description: 'Required by the API when two-factor auth is enabled on the account',
					},
				],
			},
			{
				displayName: 'Additional Fields',
				name: 'subUserFields',
				type: 'collection',
				placeholder: 'Add Field',
				default: {},
				displayOptions: { show: { resource: ['subUser'], operation: ['update'] } },
				options: [
					{
						displayName: 'Traffic Limit (GB)',
						name: 'trafficLimitGb',
						type: 'number',
						typeOptions: { minValue: 0, numberPrecision: 3 },
						default: 1,
						description:
							'new cap in GB (1 GB = 10^9 bytes). 0 means NO traffic. Ignored when Traffic Limit (Bytes) is set.',
					},
					{
						displayName: 'Traffic Limit (Bytes)',
						name: 'trafficLimitBytes',
						type: 'number',
						typeOptions: { minValue: 0 },
						default: 0,
						description: 'Exact cap in integer bytes. Overrides the GB field. 0 means NO traffic.',
					},
					{
						displayName: 'Name',
						name: 'name',
						type: 'string',
						default: '',
						description: 'Label, up to 40 characters',
					},
					{
						displayName: 'Notes',
						name: 'notes',
						type: 'string',
						default: '',
					},
					{
						displayName: 'Proxy Password',
						name: 'proxy_password',
						type: 'string',
						typeOptions: { password: true },
						default: '',
						description: 'new gateway password (9-40 letters and digits)',
					},
					{
						displayName: 'Sub-User Group ID',
						name: 'sub_user_group_id',
						type: 'string',
						default: '',
					},
					{
						displayName: '2FA Code',
						name: 'twofa_code',
						type: 'string',
						default: '',
						description: 'Required by the API when two-factor auth is enabled on the account',
					},
				],
			},
			{
				displayName: '2FA Code',
				name: 'deleteTwofa',
				type: 'string',
				default: '',
				description: 'Required by the API when two-factor auth is enabled on the account',
				displayOptions: { show: { resource: ['subUser'], operation: ['delete'] } },
			},
			// ---------------------------------------------------------------- Usage
			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				displayOptions: { show: { resource: ['usage'] } },
				options: [
					{
						name: 'Get Period Total',
						value: 'periodTotal',
						action: 'Get total traffic for a period',
					},
					{
						name: 'Get Traffic Series',
						value: 'series',
						action: 'Get traffic per time bucket',
					},
				],
				default: 'periodTotal',
			},
			{
				displayName: 'Sub-User',
				name: 'usageUser',
				type: 'string',
				default: 'All Users',
				description: 'Sub-user UUID, or "All Users" for the whole account',
				displayOptions: { show: { resource: ['usage'] } },
			},
			{
				displayName: 'Period',
				name: 'period',
				type: 'options',
				default: 2,
				options: [
					{ name: 'Last 24 Hours', value: 1 },
					{ name: 'Last 7 Days', value: 2 },
					{ name: 'Last 30 Days', value: 3 },
					{ name: 'Last 90 Days', value: 4 },
				],
				displayOptions: { show: { resource: ['usage'] } },
			},
			{
				displayName: 'Timezone',
				name: 'timezone',
				type: 'string',
				default: 'UTC',
				description: 'IANA timezone used for bucketing, e.g. "Europe/Berlin"',
				displayOptions: { show: { resource: ['usage'] } },
			},
			// ---------------------------------------------------------------- Location
			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				displayOptions: { show: { resource: ['location'] } },
				options: [
					{ name: 'Get Cities', value: 'cities', action: 'List cities' },
					{ name: 'Get Countries', value: 'countries', action: 'List countries' },
					{ name: 'Get Regions', value: 'regions', action: 'List regions' },
				],
				default: 'countries',
			},
			{
				displayName: 'Country Code',
				name: 'locCountry',
				type: 'string',
				default: '',
				placeholder: 'us',
				description: 'Optional ISO country code filter',
				displayOptions: { show: { resource: ['location'], operation: ['regions', 'cities'] } },
			},
			{
				displayName: 'Region Code',
				name: 'locRegion',
				type: 'string',
				default: '',
				placeholder: 'new_york',
				description: 'Optional region filter',
				displayOptions: { show: { resource: ['location'], operation: ['cities'] } },
			},
			// ---------------------------------------------------------------- Account
			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				displayOptions: { show: { resource: ['account'] } },
				options: [
					{
						name: 'Get',
						value: 'get',
						description: 'Account email and traffic breakdown',
						action: 'Get the account',
					},
				],
				default: 'get',
			},
		],
	};

	methods = {
		loadOptions: {
			getCountries: loadCountries,
			getRegions: loadRegions,
			getCities: loadCities,
		},
		credentialTest: {
			// Replaces the old static credential test, which always called the
			// account API and so failed in gateway username/password mode.
			async proxyHatApiTest(
				this: ICredentialTestFunctions,
				credential: ICredentialsDecrypted,
			): Promise<INodeCredentialTestResult> {
				const data = (credential.data ?? {}) as ProxyHatCredential;
				if ((data.authType ?? 'apiKey') !== 'apiKey') {
					if (data.username && data.password) {
						return {
							status: 'OK',
							message: 'Gateway username and password saved (not verified against the gateway).',
						};
					}
					return { status: 'Error', message: 'Gateway username and password are both required.' };
				}
				if (!data.apiKey) return { status: 'Error', message: 'API key is required.' };
				try {
					await this.helpers.request({
						method: 'GET',
						url: `${API_BASE}/sub-users`,
						headers: { Authorization: `Bearer ${data.apiKey}` },
						json: true,
					});
					return { status: 'OK', message: 'API key accepted.' };
				} catch (error) {
					return { status: 'Error', message: `API key rejected: ${(error as Error).message}` };
				}
			},
		},
	};

	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		const items = this.getInputData();
		const returnData: INodeExecutionData[] = [];

		const credential = (await this.getCredentials('proxyHatApi')) as ProxyHatCredential;
		const resource = this.getNodeParameter('resource', 0, 'proxy') as string;

		// Gateway credentials (may call the account API) are only needed for the proxy resource.
		let gateway: Awaited<ReturnType<typeof resolveGatewayCredentials>> | undefined;
		if (resource === 'proxy') {
			try {
				gateway = await resolveGatewayCredentials(credential);
			} catch (error) {
				throw new NodeOperationError(this.getNode(), error as Error);
			}
		}

		const api = async (
			method: IHttpRequestMethods,
			path: string,
			body?: IDataObject,
			qs?: IDataObject,
		): Promise<unknown> => {
			if ((credential.authType ?? 'apiKey') !== 'apiKey') {
				throw new NodeOperationError(
					this.getNode(),
					'This resource calls the ProxyHat REST API and needs a credential with API Key authentication.',
				);
			}
			try {
				return await this.helpers.httpRequestWithAuthentication.call(this, 'proxyHatApi', {
					method,
					url: `${API_BASE}${path}`,
					body,
					qs,
					json: true,
				});
			} catch (error) {
				throw new NodeApiError(this.getNode(), error as JsonObject);
			}
		};

		for (let i = 0; i < items.length; i++) {
			try {
				const operation = this.getNodeParameter('operation', i) as string;

				if (resource !== 'proxy') {
					const rows = await executeRest.call(this, api, resource, operation, i);
					for (const row of rows) returnData.push({ json: row, pairedItem: { item: i } });
					continue;
				}
				const targeting = this.getNodeParameter('targeting', i, {}) as IDataObject;
				const sticky = this.getNodeParameter('sticky', i, false) as boolean;
				const stickyTtl = sticky
					? (this.getNodeParameter('stickyTtl', i, '30m') as string)
					: undefined;

				const options: ProxyHatTargetingOptions = {
					country: targeting.country as string | undefined,
					region: targeting.region as string | undefined,
					city: targeting.city as string | undefined,
					filter: targeting.filter as string | undefined,
					sticky,
					stickyTtl,
				};

				if (operation === 'getProxyUrl') {
					const protocol = this.getNodeParameter('protocol', i, 'http') as 'http' | 'socks5';
					const connection = buildProxyConnection(gateway!, { ...options, protocol });
					returnData.push({
						json: {
							proxyUrl: connection.url,
							protocol: connection.protocol,
							host: connection.host,
							port: connection.port,
							username: connection.username,
							password: connection.password,
						},
						pairedItem: { item: i },
					});
					continue;
				}

				// operation === 'fetchUrl' — axios-based httpRequest only supports HTTP proxies.
				const url = this.getNodeParameter('url', i) as string;
				const method = this.getNodeParameter('method', i, 'GET') as IHttpRequestMethods;
				const connection = buildProxyConnection(gateway!, { ...options, protocol: 'http' });

				const response = (await this.helpers.httpRequest({
					url,
					method,
					returnFullResponse: true,
					proxy: {
						host: connection.host,
						port: connection.port,
						auth: {
							username: connection.username,
							password: connection.password,
						},
					},
				})) as { statusCode: number; headers: IDataObject; body: IDataObject };

				returnData.push({
					json: {
						statusCode: response.statusCode,
						headers: response.headers,
						body: response.body,
					},
					pairedItem: { item: i },
				});
			} catch (error) {
				if (this.continueOnFail()) {
					returnData.push({
						json: { error: (error as Error).message },
						pairedItem: { item: i },
					});
					continue;
				}
				if (error instanceof NodeOperationError || error instanceof NodeApiError) throw error;
				throw new NodeOperationError(this.getNode(), error as Error, { itemIndex: i });
			}
		}

		return [returnData];
	}
}

type Api = (
	method: IHttpRequestMethods,
	path: string,
	body?: IDataObject,
	qs?: IDataObject,
) => Promise<unknown>;

/** Run one REST operation for item `i`; returns the output rows. */
async function executeRest(
	this: IExecuteFunctions,
	api: Api,
	resource: string,
	operation: string,
	i: number,
): Promise<IDataObject[]> {
	const asRows = (v: unknown): IDataObject[] =>
		Array.isArray(v) ? (v as IDataObject[]) : v === undefined || v === null ? [] : [v as IDataObject];

	if (resource === 'subUser') {
		const fields = this.getNodeParameter('subUserFields', i, {}) as IDataObject;
		if (operation === 'getAll') {
			const res = unwrapPayload(await api('GET', '/sub-users'));
			return asRows(res);
		}
		const uuid = operation === 'create' ? '' : safeUuid(this.getNodeParameter('uuid', i));
		if (operation === 'get') return asRows(unwrapPayload(await api('GET', `/sub-users/${uuid}`)));
		if (operation === 'delete') {
			const twofa = this.getNodeParameter('deleteTwofa', i, '') as string;
			const body: IDataObject = { uuid: decodeURIComponent(uuid) };
			if (twofa) body.twofa_code = twofa;
			return asRows(unwrapPayload(await api('DELETE', `/sub-users/${uuid}`, body)));
		}
		const body = buildSubUserBody({
			proxy_password:
				operation === 'create'
					? (this.getNodeParameter('proxyPassword', i) as string)
					: (fields.proxy_password as string | undefined),
			name: fields.name as string | undefined,
			notes: fields.notes as string | undefined,
			sub_user_group_id: fields.sub_user_group_id as string | undefined,
			twofa_code: fields.twofa_code as string | undefined,
			trafficLimitGb:
				operation === 'create'
					? (this.getNodeParameter('trafficLimitGb', i) as number)
					: (fields.trafficLimitGb as number | undefined),
			trafficLimitBytes: fields.trafficLimitBytes as number | undefined,
		}) as IDataObject;
		if (operation === 'create') {
			return asRows(unwrapPayload(await api('POST', '/sub-users', body)));
		}
		// update: uuid goes in the path AND the body (the body wins server-side).
		return asRows(unwrapPayload(await api('PUT', `/sub-users/${uuid}`, { ...body, uuid: decodeURIComponent(uuid) })));
	}

	if (resource === 'usage') {
		const body: IDataObject = {
			user: this.getNodeParameter('usageUser', i) as string,
			period: this.getNodeParameter('period', i) as number,
			timezone: this.getNodeParameter('timezone', i) as string,
		};
		if (operation === 'periodTotal') {
			const res = (await api('POST', '/traffic/period-total', body)) as { total?: number };
			const total = Number(res.total ?? 0);
			return [{ total_bytes: total, total_gb: total / BYTES_PER_GB }];
		}
		const res = (await api('POST', '/traffic', body)) as { labels?: string[]; data?: number[] };
		return seriesToRows(res) as unknown as IDataObject[];
	}

	if (resource === 'location') {
		const country = this.getNodeParameter('locCountry', i, '') as string;
		const region = this.getNodeParameter('locRegion', i, '') as string;
		const qs: IDataObject = { limit: 500 };
		if (country) qs.country__code = country;
		if (region) qs.region__code = region;
		const path = `/locations/${operation}`;
		const out: IDataObject[] = [];
		for (let offset = 0; ; offset += 500) {
			const { rows, hasMore } = unwrapLocations(
				await api('GET', path, undefined, { ...qs, offset }),
			);
			out.push(...(rows as IDataObject[]));
			if (!hasMore) break;
		}
		return out;
	}

	// account
	return asRows(unwrapPayload(await api('GET', '/auth/user')));
}
