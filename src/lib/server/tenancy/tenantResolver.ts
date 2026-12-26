import type { TenantProvider } from './tenantProvider';
import type { TenantDefinition } from './types';

export class TenantResolver {
	constructor(private readonly provider: TenantProvider) {}

	async resolve(
		slug: string | undefined,
		userGuildIds: readonly string[],
		canAuthorize?: (tenant: TenantDefinition) => Promise<boolean>
	): Promise<TenantDefinition | undefined> {
		if (slug) {
			return this.provider.getBySlug(slug);
		}

		const tenants = await this.provider.listByGuildIds(userGuildIds);
		if (!canAuthorize) return tenants[0];

		for (const tenant of tenants) {
			if (await canAuthorize(tenant)) return tenant;
		}

		return undefined;
	}
}
