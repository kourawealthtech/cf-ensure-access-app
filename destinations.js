/**
 * Builds an Access application's `destinations`, with public path overrides:
 * requests matching one skip Access sign-in and every Access policy.
 * https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/self-hosted-public-app/#make-specific-paths-public
 */

// Limits from the API schema (`access_destination_overrides`), checked here so
// that a bad entry fails before any API call.
const MAX_OVERRIDES_PER_DESTINATION = 25;
const MAX_PATTERN_LENGTH = 512;

// Same separators as the `destinations` input: commas, spaces or newlines.
const splitList = (input) =>
  (input ?? "").split(/[,\s]/).map((x) => x.trim()).filter((x) => x.length);

// Lower case throughout, because Access matches hostnames and paths ignoring case.
const splitUri = (uri) => {
  const slash = uri.indexOf("/");
  const host = slash === -1 ? uri : uri.slice(0, slash);
  const path = slash === -1 ? "" : uri.slice(slash).replace(/\/+$/, "");
  return { host: host.toLowerCase(), path: path.toLowerCase() };
};

const parseEntry = (entry, destinations) => {
  if (entry.startsWith("/")) {
    if (destinations.length !== 1) {
      throw new Error(
        `Public path '${entry}': the application has ${destinations.length} destinations, ` +
        "so prefix the pattern with its hostname, e.g. example.com/health",
      );
    }
    return { host: destinations[0].host, pattern: entry };
  }
  const slash = entry.indexOf("/");
  if (slash === -1) {
    throw new Error(`Public path '${entry}': no path; write it as <hostname>/<pattern>`);
  }
  return { host: entry.slice(0, slash).toLowerCase(), pattern: entry.slice(slash) };
};

const validatePattern = (pattern, entry) => {
  if (pattern.length > MAX_PATTERN_LENGTH) {
    throw new Error(`Public path '${entry}': the pattern is longer than ${MAX_PATTERN_LENGTH} characters`);
  }
  if (pattern.split("/").some((segment) => (segment.match(/\*/g) ?? []).length > 1)) {
    throw new Error(`Public path '${entry}': a path segment may hold at most one '*'`);
  }
};

// A pattern is a full request path, so it belongs to the most specific
// destination whose path contains it. Wildcard paths can't be checked that way.
const destinationFor = (host, pattern, destinations, entry) => {
  const onHost = destinations.filter((d) => d.host === host);
  if (!onHost.length) {
    throw new Error(`Public path '${entry}': '${host}' is not one of the application's destinations`);
  }
  const containing = onHost
    .filter((d) => !d.path.includes("*") && (pattern === d.path || pattern.startsWith(`${d.path}/`)))
    .sort((a, b) => b.path.length - a.path.length);
  if (!containing.length) {
    const hint = onHost.some((d) => d.path.includes("*"))
      ? " (a destination with a wildcard path takes no public paths)"
      : "";
    throw new Error(`Public path '${entry}': the path is outside every destination on '${host}'${hint}`);
  }
  if (containing.length > 1 && containing[0].path === containing[1].path) {
    throw new Error(`Public path '${entry}': '${host}${containing[0].path}' is listed twice in the destinations`);
  }
  return containing[0];
};

/**
 * @param {string[]} uris  the application's public hostnames (and paths)
 * @param {string} [publicPathsInput]  the action's `public_paths` input
 */
const buildDestinations = (uris, publicPathsInput) => {
  if (!uris.length) {
    throw new Error("Specify the 'destinations' or the 'domain' input");
  }
  const destinations = uris.map((uri) => ({ uri, ...splitUri(uri), overrides: [] }));

  for (const entry of splitList(publicPathsInput)) {
    const { host, pattern } = parseEntry(entry, destinations);
    validatePattern(pattern, entry);
    const destination = destinationFor(host, pattern.toLowerCase(), destinations, entry);

    if (pattern.toLowerCase() === `${destination.path}/*`) {
      throw new Error(`Public path '${entry}': it makes all of '${destination.uri}' public`);
    }
    if (destination.overrides.some((o) => o.path_pattern.toLowerCase() === pattern.toLowerCase())) {
      continue;
    }
    if (destination.overrides.length === MAX_OVERRIDES_PER_DESTINATION) {
      throw new Error(
        `Public path '${entry}': '${destination.uri}' already has ` +
        `${MAX_OVERRIDES_PER_DESTINATION} public paths, the most Cloudflare allows`,
      );
    }
    destination.overrides.push({ path_pattern: pattern, behavior: "public" });
  }

  return destinations.map(({ uri, overrides }) =>
    overrides.length ? { type: "public", uri, overrides } : { type: "public", uri });
};

module.exports = { buildDestinations, splitList };
