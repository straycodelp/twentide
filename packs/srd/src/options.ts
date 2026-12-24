import type { SrdOptions } from './convert.ts';

/** What the SRD pack says about itself. Changing the version changes the file name and the pack's hash. */
export const SRD_OPTIONS: SrdOptions = {
  version: '5.2.1-twentide.17',
  title: { en: 'System Reference Document 5.2.1', it: 'System Reference Document 5.2.1' },
  attribution:
    'This work includes material from the System Reference Document 5.2.1 (“SRD 5.2.1”) by Wizards of the Coast LLC, available at ' +
    'https://www.dndbeyond.com/srd. The SRD 5.2.1 is licensed under the Creative Commons Attribution 4.0 International License, ' +
    'available at https://creativecommons.org/licenses/by/4.0/legalcode.',
  notice:
    'The material was modified: it was converted to structured data, and some texts were split or corrected. ' +
    'The structured data is derived from 5e-bits/5e-srd-api (MIT License) through Heroquill by Mystikal91 ' +
    '(MIT License); names, prices and weights of mounts and vehicles come from open5e (MIT License, Copyright (c) 2018 Ean Moody). The Italian texts come from the Italian locale of Heroquill, which its documentation ' +
    'describes as the official translations of the SRD, under the same license.',
};
