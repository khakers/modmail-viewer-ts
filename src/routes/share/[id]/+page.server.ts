import { error } from '$lib/server/skUtils';
import { getSharedThread } from '$lib/server/thread-sharing';
import { decodeBase64UUID } from '$lib/uuid-utils';
import { isAfter } from 'date-fns';
import type { PageServerLoad } from './$types';
import { tenantProvider } from '$lib/server/tenancy/createTenantProvider';
import { MongoThreadRepository } from '$lib/server/repositories/mongoThreadRepository';
import { convertBSONtoJS } from '$lib/bsonUtils';
import type { ModmailThread } from '$lib/modmail';

const threadRepository = new MongoThreadRepository(tenantProvider);

export const load = (async (event) => {
	const id: string = decodeBase64UUID(event.params.id);

	const shareSettings = await getSharedThread(id);
	if (!shareSettings || !shareSettings.enabled) {
		error(404, 'not found');
	}
	if (shareSettings.requireAuthentication !== false) {
		if (!event.locals.session) {
			error(401, 'authentication required');
		}
	}
	if (shareSettings.expiresAt && isAfter(new Date(), shareSettings.expiresAt)) {
		// logger.debug("")
		error(404, 'not found');
	}

	const tenant = await tenantProvider.getById(shareSettings.tenantId);
	if (!tenant) {
		event.locals.logger.error(
			{ shareId: id, shareSettings },
			'no mongodb client was found for the tenant ID this shared thread had stored. Have tenant IDs changed?'
		);
		error(500, 'failed to retrieve thread');
	}

	const modmailThread = await threadRepository.findById(tenant, shareSettings.threadId);

	if (!modmailThread) {
		event.locals.logger.debug({ shareId: id, params: { id: event.params.id } }, 'Document not found');
		error(404, 'Not Found');
	}

	const thread = convertBSONtoJS(modmailThread) as ModmailThread;

	if (shareSettings.showAnonymousSenderName !== true) {
		thread.messages.forEach((message) => {
			if (message.type === 'anonymous') {
				message.author = {
					avatar_url: '',
					discriminator: '0',
					id: '0',
					mod: true,
					name: 'anonymous'
				};
			}
		});
	}

	if (shareSettings.showInternalMessages !== true) {
		thread.messages = thread.messages.filter((m) => m.type !== 'internal');
	}

	if (shareSettings.showSystemMessages !== true) {
		thread.messages = thread.messages.filter((m) => m.type !== 'system');
	}

	return {
		thread: thread
	};
}) satisfies PageServerLoad;
