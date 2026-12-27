import { beforeEach, describe, expect, it, vi } from 'vitest';
import type {
	LegacyAttachment,
	OpenModmailAttachment,
	OpenModmailS3Attachment
} from '#lib/modmail';

const warn = vi.fn();

vi.mock('$app/env', () => ({
	building: false
}));

vi.mock('$app/env/private', () => ({
	S3_ACCESS_KEY: '',
	S3_SECRET_KEY: ''
}));

vi.mock('$app/env/public', () => ({
	PUBLIC_S3_PRESIGNED: 'false',
	PUBLIC_S3_URL: ''
}));

vi.mock('#lib/logger.ts', () => ({
	logger: { warn }
}));

const { hydrateS3AttachmentURLs } = await import('./s3');

const legacyAttachment: LegacyAttachment = {
	id: '1001',
	filename: 'legacy.png',
	is_image: true,
	url: 'https://cdn.discordapp.com/legacy.png',
	content_type: 'image/png'
};

const discordAttachment: OpenModmailAttachment = {
	type: 'openmodmail_discord_v1',
	id: '1002',
	filename: 'discord.png',
	is_image: true,
	size: 1024,
	url: 'https://cdn.discordapp.com/discord.png',
	content_type: 'image/png',
	description: null,
	width: 100,
	height: 100
};

const s3Attachment: OpenModmailS3Attachment = {
	type: 'openmodmail_s3_v1',
	id: '1003',
	filename: 'archived.png',
	is_image: true,
	size: 2048,
	url: 'https://cdn.discordapp.com/archived.png',
	content_type: 'image/png',
	description: null,
	width: 200,
	height: 200,
	s3: {
		archived: true,
		bucket: 'modmail-attachments',
		key: '/modmail/bot/attachments/thread/1003',
		archived_at: '2026-01-01T00:00:00.000Z'
	}
};

beforeEach(() => {
	vi.clearAllMocks();
});

describe('hydrateS3AttachmentURLs', () => {
	it('returns null and empty attachment lists unchanged', async () => {
		expect(await hydrateS3AttachmentURLs(null)).toBeNull();
		expect(await hydrateS3AttachmentURLs([])).toEqual([]);
	});

	it('leaves legacy and openmodmail_discord_v1 attachments untouched', async () => {
		const result = await hydrateS3AttachmentURLs([legacyAttachment, discordAttachment], {
			publicS3Url: 'https://s3.example.com'
		});

		expect(result).toEqual([legacyAttachment, discordAttachment]);
	});

	it('hydrates archived openmodmail_s3_v1 URLs and strips leading slashes from keys', async () => {
		const result = await hydrateS3AttachmentURLs([s3Attachment], {
			publicS3Url: 'https://s3.example.com',
			presigned: false
		});

		expect(result?.[0]?.url).toBe(
			'https://s3.example.com/modmail-attachments/modmail/bot/attachments/thread/1003'
		);
		expect(s3Attachment.url).toBe('https://cdn.discordapp.com/archived.png');
	});

	it('skips S3 hydration when archived is false', async () => {
		const unarchived: OpenModmailS3Attachment = {
			...s3Attachment,
			s3: { ...s3Attachment.s3, archived: false }
		};

		const result = await hydrateS3AttachmentURLs([unarchived], {
			publicS3Url: 'https://s3.example.com',
			presigned: false
		});

		expect(result?.[0]?.url).toBe(unarchived.url);
		expect(warn).not.toHaveBeenCalled();
	});

	it('warns and falls back to the stored URL when PUBLIC_S3_URL is unset', async () => {
		const result = await hydrateS3AttachmentURLs([s3Attachment], {
			publicS3Url: '',
			presigned: false
		});

		expect(result?.[0]?.url).toBe(s3Attachment.url);
		expect(warn).toHaveBeenCalledTimes(1);
	});
});
