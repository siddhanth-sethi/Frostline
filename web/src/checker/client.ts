// The page's side of the parsing worker. Statement data goes there and nowhere else.
import type { Built, Mapping } from './parse/statement.ts';
import type { CheckerReply, CheckerRequest, Read, Source } from './serve.ts';

export interface ParserWorker {
  postMessage(message: CheckerRequest, transfer?: Transferable[]): void;
  onmessage: ((e: { data: CheckerReply }) => void) | null;
  onerror: ((e: unknown) => void) | null;
  terminate(): void;
}

const startWorker = (): ParserWorker =>
  new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' }) as unknown as ParserWorker;

export class Parser {
  private readonly worker: ParserWorker;
  private readonly waiting = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();
  private nextId = 1;

  constructor(create: () => ParserWorker = startWorker) {
    this.worker = create();
    this.worker.onmessage = ({ data }) => {
      const waiter = this.waiting.get(data.id);
      if (!waiter) return;
      this.waiting.delete(data.id);
      if ('error' in data) waiter.reject(new Error(data.error));
      else waiter.resolve(data.result);
    };
    this.worker.onerror = () => this.failAll('The file reader could not start. Reload the page and try again.');
  }

  read(source: Source): Promise<Read> {
    return this.call({ type: 'read', source }, source.kind === 'file' ? [source.bytes] : []);
  }
  build(mapping: Mapping): Promise<Built> {
    return this.call({ type: 'build', mapping }, []);
  }
  dispose(): void {
    this.worker.terminate();
    this.failAll('The page was closed.');
  }

  private call<T>(body: { type: 'read'; source: Source } | { type: 'build'; mapping: Mapping }, transfer: Transferable[]): Promise<T> {
    const id = this.nextId++;
    return new Promise<T>((resolve, reject) => {
      this.waiting.set(id, { resolve: resolve as (v: unknown) => void, reject });
      this.worker.postMessage({ id, ...body }, transfer);
    });
  }
  private failAll(message: string): void {
    this.waiting.forEach(({ reject }) => reject(new Error(message)));
    this.waiting.clear();
  }
}
