import type {
	IDataObject,
	IExecuteFunctions,
	IHookFunctions,
	IHttpRequestMethods,
	ILoadOptionsFunctions,
	IN8nHttpFullResponse,
} from 'n8n-workflow';
import { NodeApiError, NodeOperationError, sleep } from 'n8n-workflow';

type Context = IExecuteFunctions | IHookFunctions | ILoadOptionsFunctions;

const MAX_RETRIES = 2;
const MAX_WAIT_SECONDS = 60;

export interface RequestOptions {
	body?: IDataObject;
	qs?: IDataObject;
	/** Return null for a 404 instead of failing. */
	allow404?: boolean;
}

async function apiRoot(context: Context): Promise<string> {
	const credentials = await context.getCredentials('pollarisApi');
	const base = String(credentials.baseUrl || 'https://api.pollaris.cc')
		.trim()
		.replace(/\/+$/, '');
	// The API key is sent to this address, so only a local server may use plain http.
	if (!/^(https:\/\/|http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?(\/|$))/i.test(base)) {
		throw new NodeOperationError(context.getNode(), 'The base URL must start with https://');
	}
	return `${base}/api/v1`;
}

export function formPath(formId: string, ...rest: string[]): string {
	return ['', 'forms', ...[formId, ...rest].map((part) => encodeURIComponent(part))].join('/');
}

export async function pollarisRequest(
	this: Context,
	method: IHttpRequestMethods,
	path: string,
	{ body, qs, allow404 }: RequestOptions = {},
): Promise<IDataObject | null> {
	const url = (await apiRoot(this)) + path;

	for (let attempt = 0; ; attempt++) {
		let response: IN8nHttpFullResponse;
		try {
			response = (await this.helpers.httpRequestWithAuthentication.call(this, 'pollarisApi', {
				method,
				url,
				body,
				qs,
				json: true,
				returnFullResponse: true,
				ignoreHttpStatusErrors: true,
			})) as IN8nHttpFullResponse;
		} catch (error) {
			// The original error can carry the request headers, so only its message is kept.
			throw new NodeOperationError(
				this.getNode(),
				`Could not reach Pollaris: ${(error as Error).message}`,
			);
		}

		const status = response.statusCode;
		if (status < 400) return response.body as IDataObject;
		if (status === 404 && allow404) return null;

		if (status === 429 && attempt < MAX_RETRIES) {
			const wait = Number(response.headers['retry-after'] ?? 1);
			if (wait <= MAX_WAIT_SECONDS) {
				await sleep(Math.max(wait, 0) * 1000);
				continue;
			}
		}

		const apiError = (response.body as { error?: { message?: string } } | undefined)?.error;
		const detail = apiError?.message ?? `Pollaris answered with HTTP ${status}.`;
		const message = status === 401 ? `Reconnect your Pollaris account. ${detail}` : detail;
		throw new NodeApiError(this.getNode(), { message }, { message, httpCode: String(status) });
	}
}
