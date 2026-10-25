import { isHttpError, isRedirect, redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import type { ModmailThread } from '$lib/modmail';
import { convertBSONtoJS } from '$lib/bsonUtils';
import { error } from '$lib/server/skUtils';
import { z } from 'zod';
import type { Filter } from 'mongodb';
import { parseSearchParams } from 'zod-search-params';
import { urlWithSearchParams } from '$lib/searchParamUtils';
import { paramsSchema } from './schema';
import { MongoThreadRepository } from '$lib/server/repositories/mongoThreadRepository';
import { tenantProvider } from '$lib/server/tenancy/createTenantProvider';

const threadRepository = new MongoThreadRepository(tenantProvider);

export const load: PageServerLoad = async (event) => {

   const logger = event.locals.logger;

   try {
      const context = event.locals.tenantContext;

      const params = parseSearchParams(paramsSchema, event.url.searchParams)

      if (!context) {
         logger.error('Request did not contain ');
         error(404, 'Tenant not found', event);
      }
      const filter: Filter<ModmailThread> = {}

      if (params.status && params.status !== "all") {
         if (params.status === "open") {
            filter["open"] = true;
         } else {
            filter["open"] = false;
         }
      }


      try {
         // sort logs by closed time, last message, and creation date
         const { threadCount, threads: modmailThreads } = await threadRepository.list(
            context.tenant,
            { filter, page: params.page, pageSize: params.pageSize }
         );

         const pageCount = Math.ceil(threadCount / params.pageSize)

         if (params.page > pageCount && params.page !== 1) {
            redirect(307, urlWithSearchParams(event.url, [["page", '1']]))
         }

         if (!modmailThreads) {
            error(500, 'Failed to retrieve threads', event);
         }

         const convertedThreads = convertBSONtoJS(modmailThreads) as ModmailThread[];

         const threads = convertedThreads.map(thread => {
            // Trim all messages but first and last to reduce unnecesary transferred data
            const messageCount = thread.messages.length;
            thread.messages = thread.messages.length > 1
               ? [thread.messages[0], thread.messages[thread.messages.length - 1]]
               : thread.messages;
               return { message_count: messageCount, ...thread}
         })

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
         logger.error({ err }, "encountered an error trying to fetch mongodb data");
         error(500, 'Internal Server Error', event);
      }
   } catch (err) {
      if (isHttpError(err) || isRedirect(err)) {
         throw err;
      }
      logger.error(err);
      error(500, "Internal Server Error: Failed to load modmail threads", event);
   }


};