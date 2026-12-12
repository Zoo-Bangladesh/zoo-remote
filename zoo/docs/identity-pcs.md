# Zoo Remote and ZOO-IDENTITY-PCS-001

Audit of 2026-12-08 against `Zoo-Bangladesh/zoo-platform` `standards/IDENTITY-PCS.md` (CMD-20261208-23).

## What Zoo Remote handles

| Surface | Identity or contact data | Status |
|---|---|---|
| Desktop app (V1, attended support) | No Zoo IAM sign-in in V1. The Accept window shows the supporter's Device ID and the name RustDesk sends: the computer's user name, unless a built-in display name is set. No email, phone or location. No profile or contact editor. | **Gap G3**: the name is not the IAM identity. Fixing it needs IAM sign-in in the app, which is new scope (V2 UI first, owner approval). |
| ID server (hbbs) peer table | Device ID, device key, and the last IP address in `info` (RustDesk Server OSS). There is no user, email or phone (`user` is empty). | **Exception G2**: the IP address is needed to connect devices. It is not shown to anyone, not used for location, and stays in the server volume (root only). |
| Download channel (oauth2-proxy, Zoo IAM client `zoo-remote`) | Sign-in through Zoo IAM; the pages show no identity (static files). | **Fixed G1**: auth logging wrote the signed-in email address to the container log. `--auth-logging=false` and a request log format without the user name. |
| Location / presence | None. Zoo Remote does not collect, infer or show location, and has no location store. | Compliant (PCS not used). |

## Tests

`python3 -I zoo/download/test_privacy.py` (CI: `.github/workflows/zoo-privacy.yml`):
- the download pages, generated for a synthetic release, contain no email address, phone-like number, or contact or location field;
- the proxy keeps auth logging off, the request log format has no user name, the upstream is static files, and no identity headers are passed on.

Identity sync and PCS state tests do not apply yet: the app has no IAM identity and no location (see G3).

## Release checks (section 5)

See AGENTS.md, "Zoo identity and privacy release checks".

## Account API (`zoo/api`, written 2026-12-12, not deployed)

The audit above describes the released app, which has no Zoo IAM sign-in. If `zoo/api` is deployed
and a build sets `ZOO_REMOTE_API`, the service stores: Zoo IAM subject, user name, display name,
email and organization; device ID, device key, computer name, operating system and computer user
name; session and file-transfer history (peer ID and name, IP address, times, file names); and the
address book. Members see only their own devices and sessions; organization administrators see
their organization's. Audit records are not pruned yet, so set a retention period, and repeat the
release checks above, before deploying.
