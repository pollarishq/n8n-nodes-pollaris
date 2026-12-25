import type {
	IAuthenticateGeneric,
	Icon,
	ICredentialTestRequest,
	ICredentialType,
	INodeProperties,
} from 'n8n-workflow';

export class PollarisApi implements ICredentialType {
	name = 'pollarisApi';

	displayName = 'Pollaris API';

	icon: Icon = { light: 'file:../icons/pollaris.svg', dark: 'file:../icons/pollaris.dark.svg' };

	documentationUrl = 'https://github.com/pollarishq/n8n-nodes-pollaris#credentials';

	properties: INodeProperties[] = [
		{
			displayName: 'API Key',
			name: 'apiKey',
			type: 'string',
			typeOptions: { password: true },
			required: true,
			default: '',
			description:
				'Create it in Pollaris under Settings, API keys, with the scopes forms.read, responses.read and webhooks.manage',
		},
		{
			displayName: 'Base URL',
			name: 'baseUrl',
			type: 'string',
			default: 'https://api.pollaris.cc',
			description: 'Change this only if you host Pollaris yourself',
		},
	];

	authenticate: IAuthenticateGeneric = {
		type: 'generic',
		properties: {
			headers: {
				Authorization: '=Bearer {{$credentials.apiKey}}',
			},
		},
	};

	test: ICredentialTestRequest = {
		request: {
			baseURL: '={{$credentials.baseUrl}}',
			url: '/api/v1/me',
			method: 'GET',
		},
	};
}
