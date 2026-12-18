// Test bootstrap for React 18. Refuse any non-local socket, including in HTTP clients.
import net from "node:net";
import React from "react";
const connect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function (...args) {
  const first = Array.isArray(args[0]) ? args[0][0] : args[0];
  const host = typeof first === "object" ? first.host : args[1];
  if (
    typeof host === "string" &&
    !["localhost", "127.0.0.1", "::1"].includes(host)
  )
    throw Error("Router tests are offline");
  return connect.apply(this, args);
};
React.cache ??= (fn) => fn;
