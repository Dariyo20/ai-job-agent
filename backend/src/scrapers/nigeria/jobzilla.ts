// Jobzilla Nigeria — Naira job board
import { RawJob } from '../../agent/deduplicator';
import { scrapeNgBoard } from './base';

export function scrapeJobzilla(): Promise<RawJob[]> {
  return scrapeNgBoard({
    board: 'jobzilla',
    urls: ['https://www.jobzilla.ng/jobs'],
    match: /\/jobs\/.+-\d+$/,
    base: 'https://www.jobzilla.ng',
    techOnly: true,
  });
}
