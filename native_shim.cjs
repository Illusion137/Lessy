// lib-origin statically imports a few React Native modules that never run on the bus code path.
// Redirect them before Node tries to resolve them (same idea as lib-origin/mock-op-sqlite.cjs).
const Module = require("module");

const redirects = { "react-native-quick-crypto": "crypto" };
const stubs = new Set(["react-native", "react-native-mmkv", "react-native-quick-base64", "@op-engineering/op-sqlite", "drizzle-orm/op-sqlite"]);

const original_load = Module._load;
Module._load = function (request, parent, is_main) {
	if (request in redirects) return original_load.call(this, redirects[request], parent, is_main);
	if (stubs.has(request)) return {};
	return original_load.call(this, request, parent, is_main);
};
