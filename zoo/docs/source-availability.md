# Licence and corresponding source

Zoo Remote is a modified version of RustDesk and is distributed under the same licence, the **GNU
Affero General Public License v3.0** ([LICENCE](../../LICENCE)). The server is unmodified RustDesk
Server OSS, also AGPL-3.0, run from its official image.

## Notices kept

- `LICENCE` (AGPL-3.0) is unchanged.
- RustDesk's README is kept as `docs/README-RustDesk.md`, and the repository is a GitHub fork that
  shows "forked from rustdesk/rustdesk".
- Copyright lines keep Purslane Tech Pte. Ltd. and add Zoo Bangladesh for the changes (Windows
  version resource, macOS bundle copyright, `Cargo.toml`).
- Every change is a commit on the `zoo-remote` branch on top of upstream tag `1.5.3`, so
  `git diff 1.5.3..zoo-remote` shows exactly what Zoo Remote changed.
- The app's home screen says "Built on RustDesk (GNU AGPL-3.0). View the source code." and links to
  this repository. Its About page keeps RustDesk's copyright line and licence text, says that Zoo
  Remote is a modified version of RustDesk, and links to the source code.

## Corresponding source for distributed builds

Zoo Remote is an internal product: since V1 (2026-11-27) its installers go only to Zoo Bangladesh
team members, through the protected download page `https://remote.zoobd.com/download/` (Zoo IAM
sign-in, verified @zoobd.com accounts). Copies made for an organization's own staff are generally not
"conveying" under the GPL family, but team members can include contractors, so Zoo Remote meets the
AGPL's terms for every recipient anyway:

1. **Every distributed binary is built by `.github/workflows/zoo-build.yml` from a commit in this
   public repository**, and that commit gets the tag `v<version>` (`zoo/download/zr-release` refuses
   a release whose tag does not point at the workflow run's commit).
2. **Keep the tags.** Never delete or move a release tag while its binaries are distributed. GitHub
   offers the source archive of every tag.
3. **The source is offered next to the binaries** (AGPL-3.0 section 6(d)): the download page links the
   exact tag of every file, and the app links to this repository.
4. **The server key is not source code.** It is a deployment credential compiled in at build time
   (secret `ZOO_REMOTE_KEY`), like a password: building the public source gives a working client
   for any other server. Recipients already hold it inside their binaries.
5. **The submodule is public too:** `libs/hbb_common` is pinned to a commit of
   `https://github.com/rustdesk/hbb_common`. If Zoo Remote ever changes it, fork it into the
   Zoo-Bangladesh organization as a public repository and point the submodule there.
6. **Binaries passed on** (for example on a USB stick or in a chat) must carry the
   same offer. Send the source link (the tag) with them, or a written offer of the source.

Because the AGPL also covers modified versions used over a network: if Zoo Bangladesh ever modifies
and runs the server software itself, publish those server changes the same way.
