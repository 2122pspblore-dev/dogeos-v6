import { createServer } from "node:http";
import { server as wisp } from "@mercuryworkshop/wisp-js/server";

wisp.options.dns_method = "resolve";
wisp.options.dns_servers = ["1.1.1.3", "1.0.0.3"];
wisp.options.dns_result_order = "ipv4first";

const server = createServer((req, res) => {
  res.writeHead(426, { "Content-Type": "text/plain", "Upgrade": "websocket" });
  res.end("WebSocket upgrade required");
});

server.on("upgrade", (req, socket, head) => {
  // Vercel rewrites /wisp/ to this function. Wisp expects a trailing-slash
  // endpoint, so normalize the path before handing over the upgrade.
  req.url = "/wisp/";
  wisp.routeRequest(req, socket, head);
});

export default server;
