import { describe, expect, it } from 'vitest';
import { toPublicTenant } from './publicTenant';

describe('toPublicTenant', () => {
	it('removes private tenant connection and database details', () => {
		const publicTenant = toPublicTenant({
			id: 'tenant-1',
			slug: 'alpha',
			guildId: 'guild-1',
			botId: 'bot-1',
			connectionUri: 'mongodb://private.example/database',
			databaseName: 'private-db',
			threadCollectionName: 'logs'
		});

		expect(publicTenant).toEqual({
			id: 'tenant-1',
			slug: 'alpha',
			guildId: 'guild-1'
		});
		expect(publicTenant).not.toHaveProperty('botId');
		expect(publicTenant).not.toHaveProperty('connectionUri');
		expect(publicTenant).not.toHaveProperty('databaseName');
		expect(publicTenant).not.toHaveProperty('threadCollectionName');
	});
});
