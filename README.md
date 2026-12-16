# Create Access Application Action for GitHub

Creates CloudFlare ZeroTrust Access Application with a given name. Outputs the app's id.

It supports only self-hosted applications.

## Usage via Github Actions

```yaml
name: example
on:
  pull_request:
    type: [closed]
jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: kourawealthtech/cf-ensure-access-app@main
        with:
          name: "my app name"
          domain: "my.domain.com"
          idps: "00000-0000-0000-00000,00000-0000-0000-00001" #uuids
          policies: "00000-0000-0000-00000,00000-0000-0000-00001" #uuids
          app_launcher_visible: false
          auto_redirect_to_identity: false
          account_id: ${{ secrets.CLOUDFLARE_ACCOUNT_ID }}
          token: ${{ secrets.CLOUDFLARE_TOKEN }}
          preflight_bypass: true
```
## Action Parameters

| Name                     | Required | Description                                                                                       | Example                                      |
|--------------------------|----------|---------------------------------------------------------------------------------------------------|----------------------------------------------|
| `name`                   | Yes      | Access Application name                                                                            | `"my app name"`                              |
| `domain`                 | One of   | The URL the application represents (e.g., example.com/uri). Ignored when `destinations` is set    | `"my.domain.com"`                            |
| `destinations`           | One of   | Hostnames (and paths) the application protects, comma or newline separated. The first is also sent as `domain` | `"my.domain.com,idp-my.domain.com"` |
| `public_paths`           | No       | Paths that skip Access entirely. See [Public paths](#public-paths)                                | `"my.domain.com/health"`                     |
| `idps`                   | No       | Allowed IDPs (comma separated list of IDP IDs). Omit for a bypass-only application               | `"uuid1,uuid2"`                              |
| `policies`               | Yes      | Access policies (comma separated list of IDs)                                                     | `"policy1,policy2"`                          |
| `app_launcher_visible`   | No       | Whether the application should be visible in the app launcher (`true` or `false`)                 | `false`                                      |
| `auto_redirect_to_identity` | No    | Automatically redirect to identity provider if only one IDP (`true` or `false`)                   | `false`                                      |
| `preflight_bypass`       | No       | Allow OPTIONS preflight requests to bypass Access authentication (`true` or `false`)              | `true`                                       |
| `account_id`             | Yes      | CloudFlare Account ID                                                                             | `${{ secrets.CLOUDFLARE_ACCOUNT_ID }}`       |
| `token`                  | Yes      | CloudFlare API token                                                                              | `${{ secrets.CLOUDFLARE_TOKEN }}`            |

**Output:**

- `id`: The Access Application ID.

## Public paths

`public_paths` puts [public path overrides](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/self-hosted-public-app/#make-specific-paths-public)
on the application itself. Use it instead of a second, path-scoped Access application with a
Bypass policy.

```yaml
      - uses: kourawealthtech/cf-ensure-access-app@main
        with:
          name: ${{ env.HOSTNAME }}
          domain: ${{ env.HOSTNAME }}
          public_paths: |
            ${{ env.HOSTNAME }}/health
            ${{ env.HOSTNAME }}/assets/*
          # ...
```

- Write each entry as `<hostname>/<pattern>`. A bare `/<pattern>` is accepted only when the
  application has one destination. Entries are separated by commas, spaces or newlines.
- The pattern is the full request path. It must lie inside a destination's path, and it goes
  to the most specific such destination: with destinations `host` and `host/api`,
  `host/api/health` goes to `host/api`. A destination whose path has a `*` takes no public paths.
- `*` matches anything, across segments too: `/hooks/*/events` matches `/hooks/a/b/events`.
  At most one `*` per segment, and at most 25 patterns per destination.
- There is no implicit wildcard. `/health` does not cover `/health/` or `/health/live`, and
  `/assets/*` does not cover `/assets`. To keep what a path-scoped application covered
  (`host/api` covers `/api` and everything under it), list both: `/api` and `/api/*`.
- A pattern that covers a whole destination is refused: `/*` on `host`, or `/api/*` on
  `host/api`. Leave such a destination out of Access instead.

⚠️ A matching request skips Access sign-in **and every Access policy**, and it does not fall
through to a broader Access application. A narrower Access application on the same hostname
still wins over a public path. Keep patterns as narrow as you can. Prefer exact paths to
wildcards, and never make a path public that the app does not itself protect.

Matching is looser than it looks. Cloudflare doesn't document the following; it comes from
third-party testing ([Classmethod, 2026-12-11](https://dev.classmethod.jp/en/articles/cloudflare-access-public-path-overrides/)):

- Matching ignores case (`/HEALTH` matches `/health`) and the query string.
- The path is percent-decoded and `..` is resolved before matching.
- `%2F` is **not** treated as a separator, so `/assets/*` matches `/assets/..%2fadmin`, and the
  origin receives it as sent. An origin that decodes `%2F` into `/` must not route that
  request outside `/assets/`.
- Public requests carry no `Cf-Access-Jwt-Assertion`. An origin that validates the Access JWT
  must exempt exactly those routes, decided on the resolved route and not on a raw path prefix.

The action owns the application's whole configuration: a public path added by hand in the
dashboard is removed on the next run.

## License

The scripts and documentation in this project are released under the [MIT License](LICENSE).
