/** Two websites share this server. These addresses belong to the one for visiting teams; the rest are the team's app. */
export const isVisitorPath = (path: string) => /^\/(c|t|register|event)\/?$/i.test(path);
