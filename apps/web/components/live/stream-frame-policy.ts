/**
 * The frame rule of a public match page (STREAMS): the page may frame the
 * players of the accepted stream services and nothing else. Derived from
 * the shipped allow-list (`defaultStreamHostRules`), never a wildcard
 * scheme. No other directive is set, so nothing else about the page changes.
 */
import {
  defaultStreamHostRules,
  streamFrameSources,
} from "@duna/core/stream-links";

const MATCH_PAGE = /^\/events\/[^/]+\/matches\/[^/]+\/?$/;

export function isStreamPage(pathname: string): boolean {
  return MATCH_PAGE.test(pathname);
}

export function streamFramePolicy(): string {
  return `frame-src 'self' ${streamFrameSources(defaultStreamHostRules).join(" ")}`;
}
