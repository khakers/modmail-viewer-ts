import { error } from '$lib/server/skUtils';
import { getSharedThread } from '$lib/server/thread-sharing';
import { decodeBase64UUID } from '$lib/uuid-utils';
import type { PageServerLoad } from './$types';
import { tenantProvider } from '$lib/server/tenancy/createTenantProvider';
import { MongoThreadRepository } from '$lib/server/repositories/mongoThreadRepository';
import { convertBSONtoJS } from '$lib/bsonUtils';
import type { ModmailThread } from '$lib/modmail';
import { getSharedThreadAccessError, redactSharedThread } from '$lib/server/sharedThreadAccess';

const threadRepository = new MongoThreadRepository(tenantProvider);

export const load = (async (event) => {
	const id: string = decodeBase64UUID(event.params.id);

	const shareSettings = await getSharedThread(id);
	if (!shareSettings) {
		error(404, 'not found');
	}
	const accessError = getSharedThreadAccessError(
		shareSettings,
		Boolean(event.locals.session)
	);
	if (accessError) {
		error(accessError.status, accessError.message);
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

	const thread = redactSharedThread(convertBSONtoJS(modmailThread) as ModmailThread, shareSettings);

	return {
		thread: thread
	};
}) satisfies PageServerLoad;
