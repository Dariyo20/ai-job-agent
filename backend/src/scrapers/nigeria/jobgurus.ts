// JobGurus Nigeria — Naira job board
import { RawJob } from '../../agent/deduplicator';
import { scrapeNgBoard } from './base';

export function scrapeJobGurus(): Promise<RawJob[]> {
  return scrapeNgBoard({
    board: 'jobgurus',
    urls: ['https://www.jobgurus.com.ng/jobs'],
    match: /\/jobs\/view\//,
    base: 'https://www.jobgurus.com.ng',
    techOnly: true,
  });
}
