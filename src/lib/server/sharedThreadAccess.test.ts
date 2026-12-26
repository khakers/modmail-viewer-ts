import { describe, expect, it } from 'vitest';
import { getSharedThreadAccessError, redactSharedThread } from './sharedThreadAccess';
import type { ModmailThread } from '$lib/modmail';

const settings = {
	enabled: true,
	requireAuthentication: true,
	expiresAt: null,
	showInternalMessages: false,
	showAnonymousSenderName: false,
	showSystemMessages: false
};

describe('shared thread access', () => {
	it('returns the intended errors for disabled, expired, and unauthenticated shares', () => {
		expect(getSharedThreadAccessError({ ...settings, enabled: false }, true)).toEqual({
			status: 404,
			message: 'not found'
		});
		expect(
			getSharedThreadAccessError(
				{ ...settings, expiresAt: new Date('2026-01-01T00:00:00.000Z') },
				true,
				new Date('2026-01-02T00:00:00.000Z')
			)
		).toEqual({ status: 404, message: 'not found' });
		expect(getSharedThreadAccessError(settings, false)).toEqual({
			status: 401,
			message: 'authentication required'
		});
	});

	it('allows enabled, authenticated, and non-expired shares and enforces the exact expiry boundary', () => {
		const now = new Date('2026-01-01T00:00:00.000Z');
		expect(getSharedThreadAccessError(settings, true, now)).toBeUndefined();
		expect(
			getSharedThreadAccessError({ ...settings, requireAuthentication: false }, false, now)
		).toBeUndefined();
		expect(
			getSharedThreadAccessError(
				{ ...settings, expiresAt: new Date('2026-01-01T00:00:01.000Z') },
				true,
				now
			)
		).toBeUndefined();
		expect(
			getSharedThreadAccessError(
				{ ...settings, expiresAt: new Date(now.getTime()) },
				true,
				now
			)
		).toEqual({
			status: 404,
			message: 'not found'
		});
	});

	it('removes hidden messages and anonymizes anonymous authors without mutating the thread', () => {
		const thread = {
			messages: [
				message('thread_message'),
				message('internal'),
				message('system'),
				message('anonymous')
			]
		} as ModmailThread;

		const redacted = redactSharedThread(thread, settings);

		expect(redacted.messages.map((message) => message.type)).toEqual([
			'thread_message',
			'anonymous'
		]);
		expect(redacted.messages[1]?.author.id).toBe('0');
		expect(redacted.messages[1]?.author.name).toBe('anonymous');
		expect(thread.messages).toHaveLength(4);
	});

	it('preserves internal, system, and anonymous author details when enabled', () => {
		const thread = {
			messages: [
				message('thread_message'),
				message('internal'),
				message('system'),
				message('anonymous')
			]
		} as ModmailThread;

		const redacted = redactSharedThread(thread, {
			showInternalMessages: true,
			showSystemMessages: true,
			showAnonymousSenderName: true
		});

		expect(redacted.messages.map((message) => message.type)).toEqual([
			'thread_message',
			'internal',
			'system',
			'anonymous'
		]);
		expect(redacted.messages[3]?.author.id).toBe('user');
		expect(redacted.messages[3]?.author.name).toBe('user');
	});
});

function message(type: ModmailThread['messages'][number]['type']) {
	return {
		author: {
			avatar_url: 'avatar',
			discriminator: '1234',
			id: 'user',
			mod: false,
			name: 'user'
		},
		attachments: [],
		content: type,
		message_id: type,
		timestamp: '2026-01-01T00:00:00.000Z',
		type,
		open: false,
		recipient: {
			avatar_url: 'avatar',
			discriminator: '1234',
			id: 'user',
			mod: false,
			name: 'user'
		}
	};
}
