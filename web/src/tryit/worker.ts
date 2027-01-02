/// <reference lib="webworker" />
// The checks run here, off the page's thread, so the page never freezes.
import createEngineModule from '../wasm/frostline.js';
import { serveChecks, type CheckRequest } from './serve.ts';

const handle = serveChecks(createEngineModule, (reply) => self.postMessage(reply));
self.addEventListener('message', (e: MessageEvent<CheckRequest>) => void handle(e.data));
