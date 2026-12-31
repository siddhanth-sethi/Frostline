/// <reference lib="webworker" />
import createEngineModule from '../wasm/frostline.js';
import { serve } from './serve.ts';

const handle = serve(createEngineModule, (reply) => self.postMessage(reply));
self.addEventListener('message', (e: MessageEvent) => void handle(e.data));
