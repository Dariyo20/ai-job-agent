import axios, { AxiosRequestConfig } from 'axios';
import * as cheerio from 'cheerio';
import { RawJob } from '../agent/deduplicator';

export const DEFAULT_HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
  'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'Accept-Language': 'en-US,en;q=0.5',
};

export const SEARCH_KEYWORDS = [
  'full stack developer',
  'react developer',
  'node.js developer',
  'frontend developer',
  'backend developer',
  'software engineer',
  'MERN developer',
];

export async function get(url: string, config: AxiosRequestConfig = {}): Promise<string> {
  const { data } = await axios.get(url, {
    headers: DEFAULT_HEADERS,
    timeout: 15000,
    ...config,
  });
  return typeof data === 'string' ? data : JSON.stringify(data);
}

export async function getJSON<T>(url: string, config: AxiosRequestConfig = {}): Promise<T> {
  const { data } = await axios.get<T>(url, {
    headers: { ...DEFAULT_HEADERS, 'Accept': 'application/json' },
    timeout: 15000,
    ...config,
  });
  return data;
}

export function deduplicateJobs(jobs: RawJob[]): RawJob[] {
  const seen = new Set<string>();
  return jobs.filter((j) => {
    const key = `${j.company?.toLowerCase()}::${j.jobTitle?.toLowerCase()}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function load(html: string): ReturnType<typeof cheerio.load> {
  return cheerio.load(html);
}
