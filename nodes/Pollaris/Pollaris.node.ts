import type {
	IDataObject,
	IExecuteFunctions,
	INodeExecutionData,
	INodeType,
	INodeTypeDescription,
} from 'n8n-workflow';
import { NodeConnectionTypes, NodeOperationError } from 'n8n-workflow';

import { formPath, pollarisRequest } from '../shared/api';
import { formLocator, searchForms } from '../shared/formLocator';

/** Follow the cursor until `limit` items are collected (or all of them). */
async function getMany(context: IExecuteFunctions, path: string, limit: number) {
	const items: IDataObject[] = [];
	let cursor: string | null = null;
	do {
		const qs: IDataObject = { limit: Math.min(limit - items.length, 100) };
		if (cursor) qs.cursor = cursor;
		const page: IDataObject | null = await pollarisRequest.call(context, 'GET', path, { qs });
		items.push(...(page!.items as IDataObject[]));
		cursor = page!.next_cursor as string | null;
	} while (cursor && items.length < limit);
	return items.slice(0, limit);
}

export class Pollaris implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Pollaris',
		name: 'pollaris',
		icon: { light: 'file:../../icons/pollaris.svg', dark: 'file:../../icons/pollaris.dark.svg' },
		group: ['input'],
		version: 1,
		subtitle: '={{$parameter["operation"] + ": " + $parameter["resource"]}}',
		description: 'Read Pollaris forms and responses',
		defaults: { name: 'Pollaris' },
		usableAsTool: true,
		inputs: [NodeConnectionTypes.Main],
		outputs: [NodeConnectionTypes.Main],
		credentials: [{ name: 'pollarisApi', required: true }],
		properties: [
			{
				displayName: 'Resource',
				name: 'resource',
				type: 'options',
				noDataExpression: true,
				options: [
					{ name: 'Form', value: 'form' },
					{ name: 'Response', value: 'response' },
				],
				default: 'response',
			},
			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				displayOptions: { show: { resource: ['form'] } },
				options: [
					{ name: 'Get', value: 'get', action: 'Get a form' },
					{ name: 'Get Many', value: 'getAll', action: 'Get many forms' },
				],
				default: 'getAll',
			},
			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				displayOptions: { show: { resource: ['response'] } },
				options: [
					{ name: 'Get', value: 'get', action: 'Get a response' },
					{ name: 'Get Many', value: 'getAll', action: 'Get many responses' },
				],
				default: 'getAll',
			},
			{
				...formLocator,
				displayOptions: { show: { resource: ['form'], operation: ['get'] } },
			},
			{
				...formLocator,
				displayOptions: { show: { resource: ['response'] } },
			},
			{
				displayName: 'Response ID',
				name: 'responseId',
				type: 'string',
				required: true,
				default: '',
				displayOptions: { show: { resource: ['response'], operation: ['get'] } },
			},
			{
				displayName: 'Return All',
				name: 'returnAll',
				type: 'boolean',
				default: false,
				description: 'Whether to return all results or only up to a given limit',
				displayOptions: { show: { operation: ['getAll'] } },
			},
			{
				displayName: 'Limit',
				name: 'limit',
				type: 'number',
				typeOptions: { minValue: 1 },
				default: 50,
				description: 'Max number of results to return',
				displayOptions: { show: { operation: ['getAll'], returnAll: [false] } },
			},
		],
	};

	methods = { listSearch: { searchForms } };

	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		const output: INodeExecutionData[] = [];

		for (let i = 0; i < this.getInputData().length; i++) {
			try {
				const resource = this.getNodeParameter('resource', i) as string;
				const operation = this.getNodeParameter('operation', i) as string;
				const formId = () =>
					this.getNodeParameter('formId', i, '', { extractValue: true }) as string;

				let result: IDataObject | IDataObject[] | null;
				if (operation === 'getAll') {
					const limit = this.getNodeParameter('returnAll', i)
						? Infinity
						: (this.getNodeParameter('limit', i) as number);
					const path = resource === 'form' ? '/forms' : formPath(formId(), 'responses');
					result = await getMany(this, path, limit);
				} else if (resource === 'form') {
					result = await pollarisRequest.call(this, 'GET', formPath(formId()));
				} else {
					const responseId = (this.getNodeParameter('responseId', i) as string).trim();
					const path = formPath(formId(), 'responses', responseId);
					// A response that does not exist gives no items rather than an error.
					result = await pollarisRequest.call(this, 'GET', path, { allow404: true });
				}

				output.push(
					...this.helpers.constructExecutionMetaData(this.helpers.returnJsonArray(result ?? []), {
						itemData: { item: i },
					}),
				);
			} catch (error) {
				if (!this.continueOnFail()) {
					throw new NodeOperationError(this.getNode(), error as Error, { itemIndex: i });
				}
				output.push({ json: { error: (error as Error).message }, pairedItem: { item: i } });
			}
		}

		return [output];
	}
}
