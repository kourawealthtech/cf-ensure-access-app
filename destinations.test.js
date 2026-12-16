const { test } = require("node:test");
const assert = require("node:assert/strict");
const { buildDestinations } = require("./destinations");

const publicPath = (path_pattern) => ({ path_pattern, behavior: "public" });

test("without public paths, every destination is a plain public destination", () => {
  assert.deepEqual(buildDestinations(["app.example.com", "idp-app.example.com"]), [
    { type: "public", uri: "app.example.com" },
    { type: "public", uri: "idp-app.example.com" },
  ]);
  assert.deepEqual(buildDestinations(["app.example.com"], "  \n "), [
    { type: "public", uri: "app.example.com" },
  ]);
});

test("needs at least one destination", () => {
  assert.throws(() => buildDestinations([], ""), /Specify the 'destinations' or the 'domain' input/);
});

test("hostname-prefixed paths land on that hostname's destination only", () => {
  const destinations = buildDestinations(
    ["app.example.com", "idp-app.example.com"],
    "app.example.com/health\nApp.Example.com/assets/*, idp-app.example.com/.well-known/*",
  );
  assert.deepEqual(destinations, [
    { type: "public", uri: "app.example.com", overrides: [publicPath("/health"), publicPath("/assets/*")] },
    { type: "public", uri: "idp-app.example.com", overrides: [publicPath("/.well-known/*")] },
  ]);
});

test("a bare pattern applies when there is exactly one destination", () => {
  assert.deepEqual(buildDestinations(["app.example.com"], "/health"), [
    { type: "public", uri: "app.example.com", overrides: [publicPath("/health")] },
  ]);
});

test("a bare pattern is refused when there are several destinations", () => {
  assert.throws(
    () => buildDestinations(["app.example.com", "idp-app.example.com"], "/health"),
    /has 2 destinations, so prefix the pattern with its hostname/,
  );
});

test("a destination with a path takes public paths inside that path", () => {
  assert.deepEqual(buildDestinations(["app.example.com/api"], "app.example.com/api/health\n/API/status/*"), [
    {
      type: "public",
      uri: "app.example.com/api",
      overrides: [publicPath("/api/health"), publicPath("/API/status/*")],
    },
  ]);
});

test("a path outside the destination's path is refused", () => {
  assert.throws(
    () => buildDestinations(["app.example.com/api"], "app.example.com/admin"),
    /outside every destination on 'app.example.com'/,
  );
  assert.throws(() => buildDestinations(["app.example.com/api"], "/apiv2/x"), /outside every destination/);
  assert.throws(() => buildDestinations(["app.example.com/*/api"], "/x/api/health"), /wildcard path/);
});

test("a path goes to the most specific destination on its hostname", () => {
  assert.deepEqual(
    buildDestinations(
      ["app.example.com", "app.example.com/api", "app.example.com/b"],
      "app.example.com/api/health, app.example.com/status",
    ),
    [
      { type: "public", uri: "app.example.com", overrides: [publicPath("/status")] },
      { type: "public", uri: "app.example.com/api", overrides: [publicPath("/api/health")] },
      { type: "public", uri: "app.example.com/b" },
    ],
  );
});

test("a destination listed twice is refused", () => {
  assert.throws(
    () => buildDestinations(["app.example.com/a", "app.example.com/a/"], "app.example.com/a/health"),
    /'app.example.com\/a' is listed twice/,
  );
});

test("a hostname that is not a destination is refused", () => {
  assert.throws(
    () => buildDestinations(["app.example.com"], "other.example.com/health"),
    /'other.example.com' is not one of the application's destinations/,
  );
});

test("an entry without a path is refused", () => {
  assert.throws(() => buildDestinations(["app.example.com"], "app.example.com"), /no path/);
});

test("a pattern covering the whole destination is refused", () => {
  assert.throws(() => buildDestinations(["app.example.com"], "/*"), /makes all of 'app.example.com' public/);
  assert.throws(() => buildDestinations(["app.example.com"], "app.example.com/*"), /makes all of/);
  assert.throws(() => buildDestinations(["app.example.com/api"], "/API/*"), /makes all of 'app.example.com\/api' public/);
  assert.equal(buildDestinations(["app.example.com/api"], "/api/health/*")[0].overrides.length, 1);
});

test("more than one wildcard in a segment is refused", () => {
  assert.throws(() => buildDestinations(["app.example.com"], "/a/**"), /at most one '\*'/);
  assert.throws(() => buildDestinations(["app.example.com"], "/a*b*"), /at most one '\*'/);
  // One per segment across several segments is allowed.
  assert.deepEqual(buildDestinations(["app.example.com"], "/hooks/*/events/*")[0].overrides, [
    publicPath("/hooks/*/events/*"),
  ]);
});

test("an over-long pattern is refused", () => {
  assert.throws(() => buildDestinations(["app.example.com"], `/${"a".repeat(512)}`), /longer than 512/);
});

test("duplicates collapse ignoring case, and the 26th distinct path on a hostname is refused", () => {
  const twentyFive = Array.from({ length: 25 }, (_, i) => `/p${i}`);
  const [destination] = buildDestinations(["app.example.com"], [...twentyFive, "/p0", "/P1"].join("\n"));
  assert.equal(destination.overrides.length, 25);

  assert.throws(
    () => buildDestinations(["app.example.com"], [...twentyFive, "/p25"].join("\n")),
    /already has 25 public paths/,
  );
});
