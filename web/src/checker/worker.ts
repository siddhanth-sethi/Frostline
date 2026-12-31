/// <reference lib="webworker" />
import { serveChecker } from './serve.ts';

const handle = serveChecker((reply) => self.postMessage(reply));
self.addEventListener('message', (e: MessageEvent) => void handle(e.data));
