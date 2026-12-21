import { getRequestEvent, query } from '$app/server';
import z from 'zod';
import { error } from '$lib/server/skUtils';
import { logger } from '$lib/logger';
import type { ModmailThread } from '$lib/modmail';
import { convertBSONtoJS } from '$lib/bsonUtils';
import { hydrateS3AttachmentURLs } from '$lib/server/s3';
import type { Filter } from 'mongodb';
import { isHttpError, isRedirect, redirect } from '@sveltejs/kit';
import { urlWithSearchParams } from '$lib/searchParamUtils';
import { paramsSchema } from './schema';
import { MongoThreadRepository } from '$lib/server/repositories/mongoThreadRepository';
import { tenantProvider } from '$lib/server/tenancy/createTenantProvider';

const threadRepository = new MongoThreadRepository(tenantProvider);

// Helper to guard and get common request values
function guard() {
	const req = getRequestEvent();
	const context = req.locals.tenantContext;
	if (!context) {
		logger.error('Tenant parameter is missing');
		error(401, 'No tenant found', req);
	}
	return { req, tenant: context.tenant, repository: threadRepository };
}

export const getThread = query(z.string(), async (threadId) => {
	const { req, tenant, repository } = guard();

	try {
		const modmailThread = await repository.findById(tenant, threadId);

		if (!modmailThread) {
			logger.debug(req.params.id, 'Document not found');
			error(404, 'Not Found', req);
		}

		const thread = convertBSONtoJS(modmailThread) as ModmailThread;

		logger.debug('Document found');

		for (const message of thread.messages) {
			message.attachments = await hydrateS3AttachmentURLs(message.attachments);
		}

		return thread;
	} catch (err) {
		if (isHttpError(err)) {
			throw err;
		}
		logger.error(err);
		error(500, 'Internal Server Error', req);
	}
});

/**
 * Retrieves pagination metadata for modmail threads based on the provided query parameters.
 *
 * @param params - Query parameters (the `page` field is omitted). Expected properties:
 *   - status?: string | undefined — status filter value (e.g., 'open', 'all').
 *   - pageSize: number — number of items per page used to compute pageCount.
 *
 * @returns An object with:
 *   - pageCount: number — total number of pages for the given pageSize.
 *   - statusFilter: string | undefined — the provided status filter.
 *   - threadCount: number — total number of matching threads.
 *
 * @throws If authentication fails or the database count operation errors.
 */
export const getThreadPagination = query(paramsSchema.omit({ page: true }), async (params) => {
	const { tenant, repository } = guard();

	const filter: Filter<ModmailThread> = {};

	if (params.status && params.status !== 'all') {
		if (params.status === 'open') {
			filter['open'] = true;
		} else {
			filter['open'] = false;
		}
	}

	const threadCount = (await repository.list(tenant, { filter, page: 1, pageSize: 1 })).threadCount;

	return {
		pageCount: Math.ceil(threadCount / params.pageSize),
		statusFilter: params.status,
		threadCount
	};
});

export const getThreads = query(paramsSchema, async (params) => {
	const { req, tenant, repository } = guard();

	const filter: Filter<ModmailThread> = {};

	if (params.status && params.status !== 'all') {
		if (params.status === 'open') {
			filter['open'] = true;
		} else {
			filter['open'] = false;
		}
	}

	try {
		// sort logs by closed time, last message, and creation date
		const { threadCount, threads: modmailThreads } = await repository.list(tenant, {
			filter,
			page: params.page,
			pageSize: params.pageSize
		});

		const pageCount = Math.ceil(threadCount / params.pageSize);

		if (params.page > pageCount && params.page !== 1) {
			redirect(307, urlWithSearchParams(req.url, [['page', '1']]));
		}

		if (!modmailThreads) {
			error(500, 'Failed to retrieve threads', req);
		}

		const convertedThreads = convertBSONtoJS(modmailThreads) as ModmailThread[];

		const threads = convertedThreads.map((thread) => {
			// Trim all messages but first and last to reduce unnecesary transferred data
			const messageCount = thread.messages.length;
			thread.messages =
				thread.messages.length > 1
					? [thread.messages[0], thread.messages[thread.messages.length - 1]]
					: thread.messages;
			return { message_count: messageCount, ...thread };
		});

		// TODO consider removing pageCount and statusFilter from here since they are also in getThreadPagination
		return {
			page: params.page,
			pageCount: Math.ceil(threadCount / params.pageSize),
			statusFilter: params.status,
			threadCount,
			threads: threads
		};
	} catch (err) {
		if (isHttpError(err) || isRedirect(err)) {
			throw err;
		}
		logger.error(err);
		error(500, 'Internal Server Error', req);
	}
});


export const getThreadsForUser = query(z.string(), async (userId) => {
	const { req, tenant, repository } = guard();
	// get all threads where recipient.id or creator.id matches the userId, sorted by created_at desc
	try {
		const modmailThreads = await repository.findForUser(tenant, userId);
		if (!modmailThreads) {
			error(500, 'Failed to retrieve threads', req);
		}
		const convertedThreads = convertBSONtoJS(modmailThreads) as ModmailThread[];

		return convertedThreads.map((thread) => {
			// Trim all messages but first and last to reduce unnecesary transferred data
			const messageCount = thread.messages.length;
			thread.messages =
				thread.messages.length > 1
					? [thread.messages[0], thread.messages[thread.messages.length - 1]]
					: thread.messages;
			return { message_count: messageCount, ...thread };
		});
	} catch (err) {
		if (isHttpError(err) || isRedirect(err)) {
			throw err;
		}
		logger.error(err);
		error(500, 'Internal Server Error', req);
	}
});

export const getUserAlsoKnownAs = query(z.string(), async (userId) => {
	const { req, tenant, repository } = guard();
	try {
		return await repository.findRelatedUsers(tenant, userId);
	} catch (err) {
		logger.error(err);
		error(500, 'Internal Server Error', req);
	}
});