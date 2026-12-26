import type { ModmailThread } from '#lib/modmail';

export interface SharedThreadAccessSettings {
	enabled: boolean;
	requireAuthentication: boolean;
	expiresAt: Date | null;
	showInternalMessages: boolean;
	showAnonymousSenderName: boolean;
	showSystemMessages: boolean;
}

export interface SharedThreadAccessError {
	status: 401 | 404;
	message: 'authentication required' | 'not found';
}

export function getSharedThreadAccessError(
	settings: Pick<SharedThreadAccessSettings, 'enabled' | 'requireAuthentication' | 'expiresAt'>,
	authenticated: boolean,
	now = new Date()
): SharedThreadAccessError | undefined {
	if (!settings.enabled || (settings.expiresAt !== null && settings.expiresAt <= now)) {
		return { status: 404, message: 'not found' };
	}

	if (settings.requireAuthentication && !authenticated) {
		return { status: 401, message: 'authentication required' };
	}
}

export function redactSharedThread(
	thread: ModmailThread,
	settings: Pick<
		SharedThreadAccessSettings,
		'showInternalMessages' | 'showAnonymousSenderName' | 'showSystemMessages'
	>
): ModmailThread {
	return {
		...thread,
		messages: thread.messages
			.filter((message) => settings.showInternalMessages || message.type !== 'internal')
			.filter((message) => settings.showSystemMessages || message.type !== 'system')
			.map((message) => {
				if (settings.showAnonymousSenderName || message.type !== 'anonymous')
					return message;

				return {
					...message,
					author: {
						avatar_url: '',
						discriminator: '0',
						id: '0',
						mod: true,
						name: 'anonymous'
					}
				};
			})
	};
}
