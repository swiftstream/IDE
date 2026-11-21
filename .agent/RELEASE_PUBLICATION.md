# Release Publication

Stable operational owner for Swift Stream IDE release publication and immediate post-release communication.

This file owns publication mechanics and safety gates. Public wording is owned by `PUBLIC_WRITING_STYLE.md`.

Load this file when work finalizes a release tag, builds the publication VSIX, publishes to Visual Studio Marketplace, verifies a published release, or prepares immediate release announcements.

## Release identity

The immutable release identity is:

- the final release commit;
- the annotated semantic version tag pointing to that exact commit;
- the pushed branch and tag;
- the Marketplace version published from the exact accepted post-tag VSIX.

Never move, delete, recreate, or force-update an already published semantic release tag to repair a later problem.

A later governance/documentation commit may record post-publication facts, but it is a descendant of the immutable release commit and does not become part of that already published release.

## Final release commit and tag

Before tag creation:

- require the accepted release source to be committed;
- require the working tree to be clean;
- require the final release commit to be the intended tag target;
- prefer the IDE version bump as the final release commit so the tagged HEAD reads naturally as the release point;
- require changelog finalization before that final version-bump commit;
- verify release-facing metadata already contains the target version.

Create one annotated semantic tag on the exact final release commit.

Tag creation and push remain maintainer-authorized operations. Never infer permission to push or tag from permission to commit.

## Publication VSIX

The Marketplace publication artifact must be built only after:

- the final release commit exists;
- the semantic tag points to that exact commit;
- the branch and exact tag have been pushed and verified;
- the canonical checkout is clean and at the tagged commit.

Build the publication package from the canonical checkout only.

The accepted publication artifact is the exact `extension.vsix` produced by that post-tag build.

Before upload, verify at minimum:

- extension version;
- publisher identity;
- expected packaged file set;
- release-visible README/CHANGELOG content when packaged;
- source-to-package identity for release-visible files where practical.

Do not rebuild the VSIX after this integrity gate unless the publication candidate is explicitly replaced and the integrity gate is repeated.

## Marketplace publication

Publish the already-built accepted artifact:

```text
vsce publish --packagePath extension.vsix
```

Publication must not trigger a fresh implicit packaging/build step.

After publication, verify the published extension/version in Visual Studio Marketplace.

The canonical public extension page is:

```text
https://marketplace.visualstudio.com/items?itemName=swiftstream.swiftstream
```

## Release announcements

After Marketplace publication is verified, prepare two immediate Swift Stream release announcements:

- English for the relevant Discord channel;
- Russian for the Swift Stream Telegram channel.

These posts are post-release communication. They do not replace the changelog or release acceptance evidence.

Both drafts must:

- describe only shipped and verified user-visible behavior;
- name the current published IDE version;
- use the Marketplace extension page as the default single release link;
- follow `PUBLIC_WRITING_STYLE.md`;
- avoid internal audit/test counts, prompts, tools, artifacts, hashes, coordinator language, or incident chronology;
- avoid unsupported performance or platform claims;
- be reviewed by the maintainer before external publication.

The Discord and Telegram posts are channel-native drafts, not literal translations.

### Catch-up announcements

If an earlier published IDE version did not receive an announcement, the next announcement may summarize multiple already-shipped versions.

In that case:

- lead with the current published version;
- state clearly that the post also covers important changes from the earlier unannounced version;
- do not imply that every listed change first appeared in the current version;
- summarize the combined user-visible result rather than reproducing two complete changelogs;
- keep the current version and current Marketplace publication state as the call to action.

## Publication evidence

After an announcement is actually published, preserve under `.artifacts/**`:

- the exact published copy;
- destination/channel;
- known publication state;
- publication date/time when known.

Do not rewrite historical published wording later to match a newer draft.

Stable governance stores reusable rules. `.artifacts/**` stores concrete campaign evidence.

## Post-publication state

A release is Marketplace-publication-complete when:

- the exact semantic tag exists on the intended release commit;
- the branch and tag have been pushed;
- the exact accepted VSIX has been published;
- Marketplace reports the expected version.

Discord and Telegram announcements are the immediate communication follow-up, but their publication does not change the immutable release identity.
