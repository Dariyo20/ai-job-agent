// Jobberman — Nigeria's largest job board (Naira roles)
import { RawJob } from '../../agent/deduplicator';
import { scrapeNgBoard } from './base';

export function scrapeJobberman(): Promise<RawJob[]> {
  return scrapeNgBoard({
    board: 'jobberman',
    urls: [
      'https://www.jobberman.com/jobs?q=developer',
      'https://www.jobberman.com/jobs?q=software',
    ],
    match: /\/listings\//,
    base: 'https://www.jobberman.com',
    techOnly: true,
  });
}
