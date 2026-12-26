/** Builds the whole game into dist/: the rooms, then the other modes beside them. */
import { build } from 'vite';
import rooms, { MODES, mode } from '../vite.config.ts';

await build({ ...rooms, configFile: false });
await Promise.all(MODES.map(name => build(mode(name))));
