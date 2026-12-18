import type { SrdOptions } from './convert.ts';

/** What the SRD pack says about itself. Changing the version changes the file name and the pack's hash. */
export const SRD_OPTIONS: SrdOptions = {
  version: '5.2.1-twentide.5',
  // The commit of the pinned rules engine whose rules sections these are (vendor/srd-rules-engine/README.md).
  engineFormat: 'ebb91e9',
  title: { en: 'System Reference Document 5.2.1', it: 'System Reference Document 5.2.1' },
  notice:
    'The structured data is derived from 5e-bits/5e-srd-api (MIT License) through Heroquill by Mystikal91 ' +
    '(MIT License). The Italian texts come from the Italian locale of Heroquill, which its documentation ' +
    'describes as the official translations of the SRD published by Wizards of the Coast under the same ' +
    'Creative Commons Attribution 4.0 license.',
};
