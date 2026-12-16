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

test("a destination with a path is matched by its hostname", () => {
  assert.deepEqual(buildDestinations(["app.example.com/api"], "app.example.com/api/health"), [
    { type: "public", uri: "app.example.com/api", overrides: [publicPath("/api/health")] },
  ]);
});

test("a hostname that is not a destination is refused", () => {
  assert.throws(
    () => buildDestinations(["app.example.com"], "other.example.com/health"),
    /'other.example.com' is not one of the application's destinations/,
  );
});

test("an ambiguous hostname is refused", () => {
  assert.throws(
    () => buildDestinations(["app.example.com/a", "app.example.com/b"], "app.example.com/health"),
    /more than one destination is on 'app.example.com'/,
  );
});

test("an entry without a path is refused", () => {
  assert.throws(() => buildDestinations(["app.example.com"], "app.example.com"), /no path/);
});

test("'/*' is refused: it would make the whole hostname public", () => {
  assert.throws(() => buildDestinations(["app.example.com"], "/*"), /makes the whole hostname public/);
  assert.throws(() => buildDestinations(["app.example.com"], "app.example.com/*"), /makes the whole hostname public/);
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

test("duplicates collapse, and the 26th distinct path on a hostname is refused", () => {
  const twentyFive = Array.from({ length: 25 }, (_, i) => `/p${i}`);
  const [destination] = buildDestinations(["app.example.com"], [...twentyFive, "/p0"].join("\n"));
  assert.equal(destination.overrides.length, 25);

  assert.throws(
    () => buildDestinations(["app.example.com"], [...twentyFive, "/p25"].join("\n")),
    /already has 25 public paths/,
  );
});
