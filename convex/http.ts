import { httpRouter } from "convex/server";
import { health } from "./invHealth";
import { refuseOther, serveSite } from "./invSite";
// LEAD: enable with the three TV routes below.
// import { board, pairPoll, pairStart } from "./invTv";

const http = httpRouter();

http.route({ path: "/api/health", method: "GET", handler: health });

// LEAD: enable after merging the TV and queue builders.
// http.route({ path: "/api/tv/pair/start", method: "POST", handler: pairStart });
// http.route({ path: "/api/tv/pair/poll", method: "POST", handler: pairPoll });
// http.route({ path: "/api/tv/board", method: "GET", handler: board });

// Everything else is the site. Exact routes above win over this.
http.route({ pathPrefix: "/", method: "GET", handler: serveSite });
// Without these the platform answers by itself, without our headers.
for (const method of ["POST", "PUT", "PATCH", "DELETE", "OPTIONS"] as const) {
  http.route({ pathPrefix: "/", method, handler: refuseOther });
}

export default http;
