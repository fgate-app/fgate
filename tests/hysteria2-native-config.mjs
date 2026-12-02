// Backward-compatible CLI; no credentials are printed outside the private YAML stream.
import {readFileSync} from 'node:fs';
import {nativeMihomoConfig} from './native-mihomo-config.mjs';
process.stdout.write(nativeMihomoConfig(readFileSync(0,'utf8').trim()));
