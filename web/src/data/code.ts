// Where to look, and how to run it, for anyone who wants to check the engine themselves.
import { fileUrl, REPO_URL } from './links.ts';

export const RUN_SERVER = `git clone ${REPO_URL}.git && cd Frostline
make up    # then open http://localhost:8787/lab`;

export const CODE_LINKS = [
  ['The engine, in C++', `${REPO_URL}/tree/main/engine/src`],
  ['The engine tests', `${REPO_URL}/tree/main/engine/tests`],
  ['The test runs on GitHub', `${REPO_URL}/actions`],
  ['The simple TypeScript version', fileUrl('web/src/tryit/replay.ts')],
] as const;
