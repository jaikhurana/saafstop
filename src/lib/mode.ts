// True only in the hosted single-file preview build (see scripts/build-preview.mjs),
// where the API and SQLite run inside the browser tab instead of on localhost.
declare const __SAAFSTOP_PREVIEW__: boolean | undefined;
export const IS_PREVIEW = typeof __SAAFSTOP_PREVIEW__ !== 'undefined' && !!__SAAFSTOP_PREVIEW__;
