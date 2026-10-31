import { defineConfig, mergeConfig } from 'vite';
import baseConfig from './vite.config';

const { test: _test, ...baseConfigWithoutTests } = baseConfig;

export default mergeConfig(
	baseConfigWithoutTests,
	defineConfig({
		test: {
			name: 'integration',
			environment: 'node',
			include: ['test/integration/**/*.integration.test.ts'],
			setupFiles: ['./test/integration/setup.ts'],
			fileParallelism: process.env.TEST_INTEGRATION_SERIAL !== 'true',
			hookTimeout: 120_000
		}
	})
);