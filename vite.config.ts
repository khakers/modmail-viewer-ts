import adapter from '@sveltejs/adapter-node';
import { vitePreprocess } from '@sveltejs/vite-plugin-svelte';
import * as child_process from 'node:child_process';

/// <reference types="vitest/config" />
import { paraglideVitePlugin } from '@inlang/paraglide-js';
import { svelteTesting } from '@testing-library/svelte/vite';
import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vite';
import dotenv from 'dotenv';
import tailwindcss from '@tailwindcss/vite';
import devtoolsJson from 'vite-plugin-devtools-json';
import fs from 'fs';
import lucidePreprocess from 'vite-plugin-lucide-preprocess';
import { msw } from 'msw/vite';

export default defineConfig({
	build: {
		target: 'esnext',
		sourcemap: true
	},
	optimizeDeps: {},
	server: {
		watch: {
			ignored: [
				'**/mockoon.json',
				'**docker-compose.yml',
				'*.db',
				'**/bruno/**',
				'*.md',
				'**/*.md',
				'**/.pnpm-store/**',
				'**/node_modules/**',
				'**/.git/**',
				'**/.dev/**'
			]
		},
		https: (() => {
			const keyPath = process.env.HTTPS_KEY_PATH;
			const certPath = process.env.HTTPS_CERT_PATH;
			if (keyPath && certPath) {
				return {
					key: fs.readFileSync(keyPath),
					cert: fs.readFileSync(certPath)
				};
			}
		})()
	},
	// I had to do this to get process.env to have variables because I can't import svelte env in schema.ts
	define: (() => {
		const result = {};
		const env = dotenv.config().parsed ?? {};
		Object.entries(env).forEach(([k, v]) => (result[`process.env.${k}`] = `'${v}'`));
		return result;
	})(),
	plugins: [
		lucidePreprocess(),
		tailwindcss(),
		devtoolsJson(),
		sveltekit({
			preprocess: vitePreprocess(),
			compilerOptions: { experimental: { async: true } },
			prerender: { entries: [] },
			adapter: adapter(),
			// csp: {
			// 	directives: {
			// 		'script-src': ['self'],
			// 		'media-src': ['self', "cdn.discordapp.com", "media.discordapp.com"],
			// 	},
			// },
			version: {
				name: child_process.execSync('git rev-parse HEAD').toString().trim()
			},
			experimental: { remoteFunctions: true }
		}),
		msw(),
		paraglideVitePlugin({
			project: './project.inlang',
			outdir: './src/lib/paraglide',
			strategy: ['cookie', 'preferredLanguage', 'baseLocale']
		})
	],
	test: {
		projects: [
			{
				extends: './vite.config.ts',
				plugins: [svelteTesting()],
				test: {
					name: 'client',
					environment: 'jsdom',
					clearMocks: true,
					include: ['src/**/*.svelte.{test,spec}.{js,ts}'],
					exclude: ['src/lib/server/**'],
					setupFiles: ['./vitest-setup-client.ts']
				}
			},
			{
				extends: './vite.config.ts',
				test: {
					name: 'server',
					environment: 'node',
					include: ['src/**/*.{test,spec}.{js,ts}'],
					exclude: ['src/**/*.svelte.{test,spec}.{js,ts}'],
					setupFiles: ['./test/support/discord-mock-server.ts']
				}
			}
		]
	}
});
