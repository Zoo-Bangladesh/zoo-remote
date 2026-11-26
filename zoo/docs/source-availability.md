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
- The app's home screen says "Open source, built on RustDesk (AGPL-3.0)" and links to this
  repository.

## Corresponding source for distributed builds

Every binary Zoo Remote distributes is built by `.github/workflows/zoo-build.yml` from a commit in
this public repository, so the source that goes with it is always public:

1. **Publish builds only as GitHub releases of this repository** (`publish: true`). The release tag
   (`v<version>`) points at the exact commit the files were built from, and the release notes name
   the commit and the workflow run.
2. **Keep the tags.** Never delete or move a release tag while its binaries are distributed. GitHub
   adds the source archives of each tag to its release automatically.
3. **Link the source wherever the binaries are offered.** The landing page
   (`https://remote.zoobd.com`) shows "View the source code" for this repository, and the app links to
   it.
4. **The submodule is public too:** `libs/hbb_common` is pinned to a commit of
   `https://github.com/rustdesk/hbb_common`. If Zoo Remote ever changes it, fork it into the
   Zoo-Bangladesh organization as a public repository and point the submodule there.
5. **Binaries passed on outside GitHub** (for example on a USB stick or in a chat) must carry the
   same offer. Send the release link with them, or a written offer of the source.

Because the AGPL also covers modified versions used over a network: if Zoo Bangladesh ever modifies
and runs the server software itself, publish those server changes the same way.
