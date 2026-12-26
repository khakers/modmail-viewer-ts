import { defineConfig, mergeConfig } from 'vite';
import baseConfig from './vite.config';

const { test: _test, ...baseConfigWithoutTests } = baseConfig;
const parallel = process.env.TEST_INTEGRATION_PARALLEL === 'true';

export default mergeConfig(
	baseConfigWithoutTests,
	defineConfig({
		test: {
			name: 'integration',
			environment: 'node',
			include: ['test/integration/**/*.integration.test.ts'],
			setupFiles: ['./test/integration/setup.ts'],
			fileParallelism: parallel,
			...(parallel ? {} : { maxWorkers: 1, minWorkers: 1 }),
			hookTimeout: 120_000
		}
	})
);
