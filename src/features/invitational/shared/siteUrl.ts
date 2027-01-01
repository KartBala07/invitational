/** A full address on this site. The demo on GitHub Pages lives in a folder, so never build one from the origin alone. */
export const siteUrl = (path: string) => `${window.location.origin}${import.meta.env.BASE_URL}${path}`;
