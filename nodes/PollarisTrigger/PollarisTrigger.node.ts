import type {
	IDataObject,
	IHookFunctions,
	INodeType,
	INodeTypeDescription,
	IWebhookFunctions,
	IWebhookResponseData,
} from 'n8n-workflow';
import { NodeConnectionTypes, NodeOperationError } from 'n8n-workflow';

import { formPath, pollarisRequest } from '../shared/api';
import { formLocator, searchForms } from '../shared/formLocator';
import { verifySignature } from '../shared/signature';

interface Webhook {
	id: string;
	url: string;
	events: string[];
	status?: string;
}

function webhookSettings(context: IHookFunctions) {
	return {
		formId: context.getNodeParameter('formId', '', { extractValue: true }) as string,
		events: context.getNodeParameter('events') as string[],
		url: context.getNodeWebhookUrl('default') as string,
		data: context.getWorkflowStaticData('node'),
	};
}

async function removeWebhook(context: IHookFunctions): Promise<void> {
	const { data, formId } = webhookSettings(context);
	if (data.webhookId === undefined) return;
	// The form the webhook was made on, which may differ from the one selected now.
	const path = formPath((data.formId as string) ?? formId, 'webhooks', data.webhookId as string);
	await pollarisRequest.call(context, 'DELETE', path, { allow404: true });
	delete data.webhookId;
	delete data.secret;
	delete data.formId;
}

export class PollarisTrigger implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Pollaris Trigger',
		name: 'pollarisTrigger',
		icon: { light: 'file:../../icons/pollaris.svg', dark: 'file:../../icons/pollaris.dark.svg' },
		group: ['trigger'],
		version: 1,
		subtitle: '={{$parameter["events"].join(", ")}}',
		description: 'Starts the workflow when a Pollaris response is completed, updated or deleted',
		defaults: { name: 'Pollaris Trigger' },
		inputs: [],
		outputs: [NodeConnectionTypes.Main],
		credentials: [{ name: 'pollarisApi', required: true }],
		webhooks: [
			{ name: 'default', httpMethod: 'POST', responseMode: 'onReceived', path: 'webhook' },
		],
		properties: [
			formLocator,
			{
				displayName: 'Events',
				name: 'events',
				type: 'multiOptions',
				required: true,
				default: ['response.completed'],
				options: [
					{ name: 'Response Completed', value: 'response.completed' },
					{ name: 'Response Deleted', value: 'response.deleted' },
					{ name: 'Response Updated', value: 'response.updated' },
				],
			},
		],
	};

	methods = { listSearch: { searchForms } };

	webhookMethods = {
		default: {
			async checkExists(this: IHookFunctions): Promise<boolean> {
				const { data, formId, events, url } = webhookSettings(this);
				if (data.webhookId === undefined) return false;

				const list = await pollarisRequest.call(
					this,
					'GET',
					formPath(data.formId as string, 'webhooks'),
					{ allow404: true },
				);
				const found = ((list?.items ?? []) as unknown as Webhook[]).find(
					(webhook) => webhook.id === data.webhookId,
				);
				const unchanged =
					found !== undefined &&
					data.formId === formId &&
					data.secret !== undefined &&
					found.url === url &&
					found.status !== 'disabled' &&
					[...found.events].sort().join() === [...events].sort().join();
				if (unchanged) return true;

				// Gone or out of date: clear it away so that `create` can make a fresh one.
				await removeWebhook(this);
				return false;
			},

			async create(this: IHookFunctions): Promise<boolean> {
				const { data, formId, events, url } = webhookSettings(this);
				const webhook = await pollarisRequest.call(this, 'POST', formPath(formId, 'webhooks'), {
					body: { url, events, name: 'n8n' },
				});
				if (!webhook?.id || !webhook.secret) {
					throw new NodeOperationError(
						this.getNode(),
						'Pollaris did not return a webhook id and signing secret',
					);
				}
				data.webhookId = webhook.id;
				data.secret = webhook.secret;
				data.formId = formId;
				return true;
			},

			async delete(this: IHookFunctions): Promise<boolean> {
				try {
					await removeWebhook(this);
				} catch (error) {
					this.logger.warn(`Could not remove the Pollaris webhook: ${(error as Error).message}`);
					return false;
				}
				return true;
			},
		},
	};

	async webhook(this: IWebhookFunctions): Promise<IWebhookResponseData> {
		const request = this.getRequestObject();
		const { secret } = this.getWorkflowStaticData('node');
		if (!request.rawBody) await request.readRawBody();

		if (
			typeof secret !== 'string' ||
			!verifySignature(secret, this.getHeaderData(), request.rawBody)
		) {
			this.getResponseObject().status(401).send('Unauthorized').end();
			return { noWebhookResponse: true };
		}

		const event = this.getBodyData() as {
			id: string;
			type: string;
			data: { form: IDataObject; response: IDataObject };
		};
		// Anything not asked for, such as the dashboard's test ping, is accepted and ignored.
		const events = this.getNodeParameter('events') as string[];
		if (!events.includes(event.type)) return {};

		return {
			workflowData: [
				this.helpers.returnJsonArray({
					...event.data.response,
					form: event.data.form,
					event_id: event.id,
					event: event.type,
				}),
			],
		};
	}
}
