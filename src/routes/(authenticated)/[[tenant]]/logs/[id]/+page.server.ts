import { building } from '$app/environment';
import { convertBSONtoJS } from '$lib/bsonUtils';
import type { ModmailThread } from '$lib/modmail';
import { hydrateS3AttachmentURLs } from '$lib/server/s3';
import { error } from '$lib/server/skUtils';
import { isHttpError } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { MongoThreadRepository } from '$lib/server/repositories/mongoThreadRepository';
import { tenantProvider } from '$lib/server/tenancy/createTenantProvider';

const threadRepository = new MongoThreadRepository(tenantProvider);

export const load: PageServerLoad = async (event) => {


   const logger = event.locals.logger.child({ module: 'logs/[id]/+page.server.ts' });
   if (!building) {

      try {
         if (!building) {
            const context = event.locals.tenantContext;
            if (!context) {
               logger.error('Tenant parameter is missing');
               error(404, 'No tenant found', event);
            }

            try {
               const modmailThread = await threadRepository.findById(
                  context.tenant,
                  event.params.id
               );

               if (!modmailThread) {
                  logger.debug({ id: event.params.id }, 'Document not found');
                  error(404, 'Not Found', event);
               }

               const thread = convertBSONtoJS(modmailThread) as ModmailThread;

               logger.debug('Document found');


               for (const message of thread.messages) {
                  message.attachments = await hydrateS3AttachmentURLs(message.attachments);
               }
               // RETURN
               return {
                  thread: thread,
                  // shares: (await getThreadShares(event.params.id)).filter(v => (v.expiresAt === null || isBefore(new Date(), v.expiresAt)) ),
                  // shareForm: await superValidate(zod4(formSchema)),
               };
            } catch (err) {
               if (isHttpError(err)) {
                  throw err;
               }
               logger.error(err);
               error(500, 'Internal Server Error', event);
            }
         }
      } catch (err) {
         if (isHttpError(err)) {
            throw err;
         }
         logger.error(err);
         error(500, 'internal error', event);
      }
   }


};