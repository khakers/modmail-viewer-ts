export type User = {
	avatar_url: string | null;
	discriminator: string;
	id: string;
	mod: boolean;
	name: string;
};

export interface LegacyAttachment {
	type?: undefined;
	id: number | string;
	content_type?: string | null;
	filename: string;
	// This value may be inaccurate on legacy non-OpenModmail attachments
	is_image?: boolean | null;
	url: string;
	size?: number;
	description?: string | null;
	width?: number | null;
	height?: number | null;
}

export interface OpenModmailAttachment {
	type: 'openmodmail_discord_v1';
	id: number | string;
	filename: string;
	is_image: boolean | null;
	size: number;
	url: string;
	content_type: string | null;
	description: string | null;
	width: number | null;
	height: number | null;
}

export interface OpenModmailS3Attachment {
	type: 'openmodmail_s3_v1';
	id: number | string;
	filename: string;
	is_image: boolean | null;
	size: number;
	url: string;
	content_type: string | null;
	description: string | null;
	width: number | null;
	height: number | null;
	s3: {
		archived: boolean;
		bucket: string;
		key: string;
		archived_at: string | Date;
	};
}

export type Attachment = LegacyAttachment | OpenModmailAttachment | OpenModmailS3Attachment;

export type MessageReference = {
	message_id: number | string | null;
	channel_id: number | string | null;
	guild_id: number | string | null;
	type: string;
};

export type MessageSnapshot = {
	type: string;
	content: string;
	attachments: LegacyAttachment[];
	timestamp: string | Date;
	editedTimestamp: string | Date | null;
};

export type Message = {
	author: User;
	attachments: Attachment[] | null;
	content: string;
	edited?: boolean;
	message_id: string;
	timestamp: string;
	type: 'thread_message' | 'system' | 'internal' | 'anonymous' | 'note';
	messageReference?: MessageReference | null;
	messageSnapshots?: MessageSnapshot[];
};

export type ModmailThread = {
	_id: string;
	bot_id: string;
	channel_id: string;
	close_message?: string | null;
	closed_at?: string | null;
	created_at: string;
	closer?: User | null;
	creator: User;
	recipient: User;
	dm_channel_id?: string | number | null;
	guild_id: string;
	key: string;
	messages: Message[];
	open: boolean;
	nsfw?: boolean;
	title?: string | null;
	silent_close?: boolean;
	scheduled_close?: boolean;
	snoozed?: boolean;
};
