import { Long } from 'mongodb';
import { describe, expect, it } from 'vitest';
import { DefaultTenantAuthorizationService } from './tenantAuthorizationService';
import type { TenantProvider } from './tenantProvider';
import type { TenantDefinition } from './types';

const tenant = (suffix: string): TenantDefinition => ({
	id: `tenant-${suffix}`,
	slug: `tenant-${suffix}`,
	guildId: `guild-${suffix}`,
	botId: '1',
	threadCollectionName: 'logs'
});

type PermissionMap = {
	OWNER?: string[];
	ADMINISTRATOR?: string[];
	MODERATOR?: string[];
	SUPPORTER?: string[];
	REGULAR?: string[];
	ANYONE?: string[];
};

function providerFor(
	permissionMap: PermissionMap | null,
	options: { fail?: Error; delay?: number } = {}
): { provider: TenantProvider; databaseCalls: () => number } {
	let databaseCalls = 0;
	const database = {
		collection: () => ({
			findOne: async () => {
				if (options.delay) {
					await new Promise((resolve) => setTimeout(resolve, options.delay));
				}
				if (options.fail) throw options.fail;
				if (permissionMap === null) return null;
				return {
					bot_id: Long.fromString('1'),
					level_permissions: permissionMap
				};
			}
		})
	};

	return {
		provider: {
			getDatabase: async () => {
				databaseCalls += 1;
				return database as never;
			}
		} as unknown as TenantProvider,
		databaseCalls: () => databaseCalls
	};
}

describe('DefaultTenantAuthorizationService', () => {
	it('enforces owner identity precedence and does not allow an owner role to bypass identity checks', async () => {
		const { provider } = providerFor({
			OWNER: ['owner-user'],
			ADMINISTRATOR: ['admin-role']
		});
		const service = new DefaultTenantAuthorizationService(provider);

		expect(await service.authorize(tenant('owner'), 'owner-user', [])).toBe('OWNER');
		expect(
			await service.authorize(tenant('owner'), 'other-user', ['owner-user'])
		).toBeUndefined();
		expect(await service.authorize(tenant('owner'), 'other-user', ['admin-role'])).toBe(
			'ADMINISTRATOR'
		);
	});

	it('caches permission lookups across sequential calls', async () => {
		const { provider, databaseCalls } = providerFor({ SUPPORTER: ['supporter-role'] });
		const service = new DefaultTenantAuthorizationService(provider);
		const definition = tenant('sequential-cache');

		expect(await service.authorize(definition, 'user', ['supporter-role'])).toBe('SUPPORTER');
		expect(await service.authorize(definition, 'user', ['supporter-role'])).toBe('SUPPORTER');
		expect(databaseCalls()).toBe(1);
	});

	it('denies access when the config document is missing', async () => {
		const { provider } = providerFor(null);
		const service = new DefaultTenantAuthorizationService(provider);

		await expect(
			service.authorize(tenant('missing-config'), 'user', ['admin-role'])
		).resolves.toBeUndefined();
	});

	it('resolves the highest matching level and supports direct user IDs for non-owner levels', async () => {
		const { provider } = providerFor({
			OWNER: ['owner-user'],
			ADMINISTRATOR: ['admin-user'],
			MODERATOR: ['mod-user', 'mod-role'],
			SUPPORTER: ['supporter-user', 'supporter-role']
		});
		const service = new DefaultTenantAuthorizationService(provider);
		const definition = tenant('precedence');

		expect(await service.authorize(definition, 'admin-user', ['supporter-role'])).toBe(
			'ADMINISTRATOR'
		);
		expect(await service.authorize(definition, 'owner-user', ['mod-role'])).toBe('OWNER');
		expect(await service.authorize(definition, 'mod-user', [])).toBe('MODERATOR');
		expect(await service.authorize(definition, 'supporter-user', [])).toBe('SUPPORTER');
	});

	it('returns only supported access levels and denies regular, anyone, empty, and unknown access', async () => {
		const { provider } = providerFor({
			REGULAR: ['regular-role'],
			ANYONE: ['anyone-role']
		});
		const service = new DefaultTenantAuthorizationService(provider);

		await expect(
			service.authorize(tenant('regular'), 'user', ['regular-role'])
		).resolves.toBeUndefined();
		await expect(
			service.authorize(tenant('regular'), 'user', ['anyone-role'])
		).resolves.toBeUndefined();
		await expect(service.authorize(tenant('regular'), 'user', [])).resolves.toBeUndefined();
		await expect(
			service.authorize(tenant('regular'), 'unknown', ['unexpected-role'])
		).resolves.toBeUndefined();
	});

	it('supports moderator and supporter role access without accepting arbitrary role values', async () => {
		const { provider } = providerFor({
			MODERATOR: ['moderator-role'],
			SUPPORTER: ['supporter-role']
		});
		const service = new DefaultTenantAuthorizationService(provider);

		expect(await service.authorize(tenant('roles'), 'user', ['moderator-role'])).toBe(
			'MODERATOR'
		);
		expect(await service.authorize(tenant('roles'), 'user', ['supporter-role'])).toBe(
			'SUPPORTER'
		);
		expect(
			await service.authorize(tenant('roles'), 'user', ['OWNER', 'ADMINISTRATOR'])
		).toBeUndefined();
	});

	it('coalesces concurrent permission lookups and propagates database errors', async () => {
		const successful = providerFor({ SUPPORTER: ['supporter-role'] }, { delay: 5 });
		const service = new DefaultTenantAuthorizationService(successful.provider);
		const definition = tenant('concurrent');

		await expect(
			Promise.all([
				service.authorize(definition, 'user', ['supporter-role']),
				service.authorize(definition, 'user', ['supporter-role']),
				service.authorize(definition, 'user', ['supporter-role'])
			])
		).resolves.toEqual(['SUPPORTER', 'SUPPORTER', 'SUPPORTER']);
		expect(successful.databaseCalls()).toBe(1);

		const failure = new Error('catalog database unavailable');
		const failing = providerFor({}, { fail: failure });
		const failingService = new DefaultTenantAuthorizationService(failing.provider);
		await expect(failingService.authorize(tenant('failure'), 'user', [])).rejects.toBe(failure);
	});
});
