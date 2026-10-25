import type { TenantProvider } from './tenantProvider';
import type { TenantDefinition } from './types';

export class TenantResolver {
	constructor(private readonly provider: TenantProvider) {}

	async resolve(
		slug: string | undefined,
		userGuildIds: readonly string[]
	): Promise<TenantDefinition | undefined> {
		if (slug) {
			return this.provider.getBySlug(slug);
		}

		const tenants = await this.provider.listByGuildIds(userGuildIds);
		return tenants[0];
	}
}