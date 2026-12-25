import type {
	ILoadOptionsFunctions,
	INodeListSearchResult,
	INodeProperties,
} from 'n8n-workflow';

import { pollarisRequest } from './api';

export const formLocator: INodeProperties = {
	displayName: 'Form',
	name: 'formId',
	type: 'resourceLocator',
	default: { mode: 'list', value: '' },
	required: true,
	description: 'The Pollaris form to use',
	modes: [
		{
			displayName: 'From List',
			name: 'list',
			type: 'list',
			typeOptions: { searchListMethod: 'searchForms', searchable: true },
		},
		{
			displayName: 'By ID',
			name: 'id',
			type: 'string',
		},
	],
};

export async function searchForms(
	this: ILoadOptionsFunctions,
	filter?: string,
	paginationToken?: string,
): Promise<INodeListSearchResult> {
	const qs = {
		limit: 50,
		...(filter ? { q: filter } : {}),
		...(paginationToken ? { cursor: paginationToken } : {}),
	};
	const page = await pollarisRequest.call(this, 'GET', '/forms', { qs });
	const forms = page!.items as Array<{ id: string; title: string }>;
	return {
		results: forms.map((form) => ({ name: form.title, value: form.id })),
		paginationToken: (page!.next_cursor as string | null) ?? undefined,
	};
}
