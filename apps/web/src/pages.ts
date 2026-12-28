/**
 * Every page of the site beside the search, by the address it is served at: `/hits` from `hits.html`, and so on.
 * The build, the offline cache, and the service worker (which keeps its own copy) all go by it.
 */
export const PAGES = ['hits', 'build', 'how', 'rooms', 'strands', 'atlas', 'sealed', 'turnabout', 'sonnet', 'every', 'engine'] as const;
