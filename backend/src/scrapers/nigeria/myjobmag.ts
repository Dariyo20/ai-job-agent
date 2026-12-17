// MyJobMag — Nigeria job board, scraped from the IT/tech field page (Naira roles)
import { RawJob } from '../../agent/deduplicator';
import { scrapeNgBoard } from './base';

export function scrapeMyJobMag(): Promise<RawJob[]> {
  return scrapeNgBoard({
    board: 'myjobmag',
    urls: [
      'https://www.myjobmag.com/jobs-by-field/information-technology',
      'https://www.myjobmag.com/jobs-by-field/engineering-technical',
    ],
    match: /\/job\//,
    base: 'https://www.myjobmag.com',
    techOnly: false, // these field pages are already tech-scoped
  });
}
