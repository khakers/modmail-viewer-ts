import { afterAll, beforeAll } from 'vitest';
import { startWorkerMongoDatabase, stopWorkerMongoDatabase } from '../support/mongodb-lifecycle';

beforeAll(startWorkerMongoDatabase);
afterAll(stopWorkerMongoDatabase);
