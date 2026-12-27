import { building } from '$app/env';
import { S3_ACCESS_KEY, S3_SECRET_KEY } from '$app/env/private';
import { PUBLIC_S3_PRESIGNED, PUBLIC_S3_URL } from '$app/env/public';
import { logger } from '#lib/logger.ts';
import type { Attachment, Message, OpenModmailS3Attachment } from '#lib/modmail';
import { S3mini } from 's3mini';

// This is incredibly annoying, but sveltekit runs everything and crashes on build if this isn't guarded,
// and the error will not be in this file
const presigned = !building && (PUBLIC_S3_PRESIGNED === 'true' || PUBLIC_S3_PRESIGNED === 'TRUE');

const presigned_object_duration = 24 * 60 * 60;

export interface S3HydrationOptions {
	publicS3Url?: string;
	presigned?: boolean;
	accessKeyId?: string;
	secretAccessKey?: string;
}

async function generatePresignedS3Url(
	attachment: OpenModmailS3Attachment,
	baseUrl: string,
	normalizedKey: string,
	accessKeyId: string,
	secretAccessKey: string
): Promise<string> {
	// TODO allow configuration of expiration time
	const s3Client = new S3mini({
		endpoint: new URL(`/${attachment.s3.bucket}`, baseUrl).toString(),
		accessKeyId,
		secretAccessKey
	});
	return await s3Client.getPresignedUrl('GET', normalizedKey, presigned_object_duration);
}

export async function hydrateS3AttachmentURLs(
	attachments: Attachment[] | null,
	options?: S3HydrationOptions
): Promise<Attachment[] | null> {
	if (!attachments || attachments.length === 0) {
		return attachments;
	}
	const baseUrl = options?.publicS3Url ?? PUBLIC_S3_URL;
	const usePresigned = options?.presigned ?? presigned;
	const accessKeyId = options?.accessKeyId ?? S3_ACCESS_KEY ?? '';
	const secretAccessKey = options?.secretAccessKey ?? S3_SECRET_KEY ?? '';

	const promises = attachments.map(async (attachment): Promise<Attachment> => {
		if (
			attachment.type === 'openmodmail_s3_v1' &&
			attachment.s3?.archived !== false &&
			attachment.s3.bucket &&
			attachment.s3.key
		) {
			if (!baseUrl) {
				logger.warn(
					{ bucket: attachment.s3.bucket, key: attachment.s3.key },
					'PUBLIC_S3_URL is not configured; falling back to stored attachment URL'
				);
				return attachment;
			}
			const normalizedKey = attachment.s3.key.replace(/^\/+/, '');
			if (usePresigned) {
				return {
					...attachment,
					url: await generatePresignedS3Url(
						attachment,
						baseUrl,
						normalizedKey,
						accessKeyId,
						secretAccessKey
					)
				};
			} else {
				const url = new URL(`/${attachment.s3.bucket}/${normalizedKey}`, baseUrl);
				return { ...attachment, url: url.toString() };
			}
		}
		return attachment;
	});

	return await Promise.all(promises);
}

export async function hydrateAttachmentsInMessage(message: Message, options?: S3HydrationOptions) {
	message.attachments = await hydrateS3AttachmentURLs(message.attachments, options);
	return message;
}
