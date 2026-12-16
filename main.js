/**
 * Create CloudFlare TunnelAction for GitHub
 */

const fs = require("fs");
const cp = require("child_process");
const { buildDestinations, splitList } = require("./destinations");

const CF_API_BASE_URL = "https://api.cloudflare.com/client/v4";

const setOutput = (name, value) => {
  if (process.env.GITHUB_ACTIONS) {
    const outputPath = process.env.GITHUB_OUTPUT;
    if (outputPath) {
      fs.appendFileSync(outputPath, `${name}=${value}\n`);
    } else {
      console.log(`::set-output name=${name}::${value}`);
    }
  }
}

const getCurrentAppId = () => {
  const params = new URLSearchParams({
    name: process.env.INPUT_NAME,
  });

  const { status, stdout } = cp.spawnSync("curl", [
    ...["--header", `Authorization: Bearer ${process.env.INPUT_TOKEN}`],
    ...["--header", "Content-Type: application/json"],
    `${CF_API_BASE_URL}/accounts/${process.env.INPUT_ACCOUNT_ID}/access/apps?${params.toString()}`,
  ]);

  if (status !== 0) {
    process.exit(status);
  }

  const { success, result, errors } = JSON.parse(stdout.toString());

  if (!success) {
    console.log(`::error::${errors[0].message}`);
    process.exit(1);
  }

  const name = process.env.INPUT_NAME;

  result.forEach((x) => {
    console.log(`Found an existing Access application: '${x.name}' (${x.id})`);
  });

  const record = result.find((x) => x.name === name);

  if (!record) {
    console.log(`::notice::No Access application found with name '${name}'`);
    return null
  }

  setOutput('id', record.id);
  return record.id;
};

const desiredConfig = () => {
  const config = {
    name: process.env.INPUT_NAME,
    type: "self_hosted",
    auto_redirect_to_identity: process.env.INPUT_AUTO_REDIRECT_TO_IDENTITY === "true",
    app_launcher_visible: process.env.INPUT_APP_LAUNCHER_VISIBLE === "true",
    policies: process.env.INPUT_POLICIES.trim().split(",").map((x) => x.trim()),
    options_preflight_bypass: process.env.INPUT_PREFLIGHT_BYPASS !== "false",
  }
  // Bypass-only applications (e.g. a policy with decision=bypass) have no
  // identity provider at all — omit allowed_idps rather than sending the API
  // an empty/invalid IDP list.
  if (process.env.INPUT_IDPS?.trim().length) {
    config.allowed_idps = process.env.INPUT_IDPS.trim().split(",").map((x) => x.trim());
  }
  // `destinations` supersedes the deprecated `self_hosted_domains` (the API
  // ignores the latter when both are sent), and only `destinations` can carry
  // public path overrides.
  const uris = process.env.INPUT_DESTINATIONS?.trim().length
    ? splitList(process.env.INPUT_DESTINATIONS)
    : [process.env.INPUT_DOMAIN?.trim()].filter(Boolean);
  config.destinations = buildDestinations(uris, process.env.INPUT_PUBLIC_PATHS);
  config.domain = uris[0];

  console.log("Desired Access application configuration:", JSON.stringify(config, null, 2));

  return config;
};

const createApp = (config) => {
  // https://developers.cloudflare.com/api/resources/zero_trust/subresources/access/subresources/applications/methods/create/
  const { status, stdout } = cp.spawnSync("curl", [
    ...["--request", "POST"],
    ...["--header", `Authorization: Bearer ${process.env.INPUT_TOKEN}`],
    ...["--header", "Content-Type: application/json"],
    ...["--silent", "--data"],
    JSON.stringify(config),
    `${CF_API_BASE_URL}/accounts/${process.env.INPUT_ACCOUNT_ID}/access/apps`,
  ]);

  if (status !== 0) {
    process.exit(status);
  }

  const { success, result, errors } = JSON.parse(stdout.toString());

  if (!success) {
    console.dir(errors[0]);
    console.log(`::error::${errors[0].message}`);
    process.exit(1);
  }
  console.log("Created a new Access application");

  setOutput('id', result.id);
};

const updateApp = (id, config) => {
  // https://developers.cloudflare.com/api/resources/zero_trust/subresources/access/subresources/applications/methods/update/
  const { status, stdout } = cp.spawnSync("curl", [
    ...["--request", "PUT"],
    ...["--header", `Authorization: Bearer ${process.env.INPUT_TOKEN}`],
    ...["--header", "Content-Type: application/json"],
    ...["--silent", "--data"],
    JSON.stringify(config),
    `${CF_API_BASE_URL}/accounts/${process.env.INPUT_ACCOUNT_ID}/access/apps/${id}`,
  ]);

  if (status !== 0) {
    process.exit(status);
  }

  const { success, result, errors } = JSON.parse(stdout.toString());

  if (!success) {
    console.dir(errors[0]);
    console.log(`::error::${errors[0].message}`);
    process.exit(1);
  }
  console.log("Updated the existing Access application");

  setOutput('id', id);
}

// Validate the inputs before touching the API, so a bad entry changes nothing.
let config;
try {
  config = desiredConfig();
} catch (err) {
  console.log(`::error::${err.message}`);
  process.exit(1);
}

const id = getCurrentAppId();
if (!id) {
  createApp(config);
} else {
  updateApp(id, config);
}
