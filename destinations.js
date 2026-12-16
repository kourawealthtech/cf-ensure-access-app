/**
 * Builds an Access application's `destinations`, with public path overrides.
 *
 * A public path override makes matching requests skip Access authentication
 * and every Access policy, and they do not fall through to a broader Access
 * application. That replaces the old pattern of a second, path-scoped Access
 * application with a Bypass policy.
 * https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/self-hosted-public-app/#make-specific-paths-public
 *
 * Limits mirror the API schema (`access_destination_overrides`), so a bad
 * input fails here, before any API call, with a message naming the entry.
 */

const MAX_OVERRIDES_PER_DESTINATION = 25;
const MAX_PATTERN_LENGTH = 512;

// Same separators as the `destinations` input: commas, spaces or newlines.
const splitList = (input) =>
  (input ?? "").split(/[,\s]/).map((x) => x.trim()).filter((x) => x.length);

const hostOf = (uri) => {
  const slash = uri.indexOf("/");
  return (slash === -1 ? uri : uri.slice(0, slash)).toLowerCase();
};

const validatePattern = (pattern, entry) => {
  if (!pattern.startsWith("/")) {
    throw new Error(`Public path '${entry}': the pattern must start with '/'`);
  }
  if (pattern.length > MAX_PATTERN_LENGTH) {
    throw new Error(`Public path '${entry}': the pattern is longer than ${MAX_PATTERN_LENGTH} characters`);
  }
  // `/*` would make the whole hostname public: the application would protect
  // nothing. Leave such a hostname out of Access instead.
  if (pattern === "/*") {
    throw new Error(`Public path '${entry}': '/*' makes the whole hostname public`);
  }
  for (const segment of pattern.split("/")) {
    if ((segment.match(/\*/g) ?? []).length > 1) {
      throw new Error(`Public path '${entry}': a path segment may hold at most one '*'`);
    }
  }
};

/**
 * Splits one `public_paths` entry into the destination it belongs to and its
 * path pattern. `<hostname>/<pattern>` names the destination by hostname;
 * a bare `/<pattern>` is allowed only when there is exactly one destination.
 */
const parseEntry = (entry, destinations) => {
  if (entry.startsWith("/")) {
    if (destinations.length !== 1) {
      throw new Error(
        `Public path '${entry}': the application has ${destinations.length} destinations, ` +
        "so prefix the pattern with its hostname, e.g. example.com/health",
      );
    }
    return { destination: destinations[0], pattern: entry };
  }

  const slash = entry.indexOf("/");
  if (slash === -1) {
    throw new Error(`Public path '${entry}': no path; write it as <hostname>/<pattern>`);
  }
  const host = entry.slice(0, slash).toLowerCase();
  const matches = destinations.filter((d) => hostOf(d.uri) === host);
  if (matches.length === 0) {
    throw new Error(`Public path '${entry}': '${host}' is not one of the application's destinations`);
  }
  if (matches.length > 1) {
    throw new Error(`Public path '${entry}': more than one destination is on '${host}'`);
  }
  return { destination: matches[0], pattern: entry.slice(slash) };
};

/**
 * @param {string[]} uris  the application's public hostnames (and paths)
 * @param {string} [publicPathsInput]  the action's `public_paths` input
 * @returns {{type: "public", uri: string, overrides?: {path_pattern: string, behavior: "public"}[]}[]}
 */
const buildDestinations = (uris, publicPathsInput) => {
  if (!uris.length) {
    throw new Error("Specify the 'destinations' or the 'domain' input");
  }
  const destinations = uris.map((uri) => ({ type: "public", uri }));

  for (const entry of splitList(publicPathsInput)) {
    const { destination, pattern } = parseEntry(entry, destinations);
    validatePattern(pattern, entry);

    destination.overrides ??= [];
    if (destination.overrides.some((o) => o.path_pattern === pattern)) {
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

  return destinations;
};

module.exports = { buildDestinations, splitList };
