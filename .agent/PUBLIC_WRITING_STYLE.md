# Public Writing Style

Stable writing policy for Swift Stream IDE public release announcements and other short maintainer-facing product communication.

## Human authorship

Public prose should sound like a real Swift maintainer talking to developers, not generic product marketing.

Required rules:

- prefer concrete technical nouns and real developer payoff;
- use first-person singular when the maintainer is genuinely speaking personally;
- keep natural sentence-length variation;
- preserve normal Swift and tooling vocabulary instead of translating every technical term;
- use ordinary contractions in English when natural;
- keep punctuation mechanically simple;
- use straight ASCII quotes and apostrophes;
- do not use em dashes or en dashes;
- do not add decorative typography merely to make the post look polished.

Avoid recurring generated-copy patterns:

- generic scene-setting such as `Let's dive in`;
- `not just X, but Y` style template contrasts;
- generic hype such as `game-changing`, `revolutionary`, `seamless`, `supercharge`, or `unlock`;
- symmetrical three-part marketing slogans;
- repeated restatement of the same feature;
- engagement bait such as `What do you think?` when a direct developer-facing close is better;
- fake corporate/community language or artificial gratitude paragraphs.

Correct facts, grammar, ambiguity, and misleading claims first. Do not polish away the maintainer's recognizable voice.

## Release-announcement truth

Release posts must be grounded in shipped and verified IDE behavior.

Do not publish:

- internal test counts or audit statistics;
- agent/tool/prompt history;
- artifact paths or hashes;
- release-gate/coordinator terminology;
- implementation incident chronology;
- unsupported benchmark claims;
- platform/support claims that were not actually verified.

A short release announcement is selective. It is not a compressed changelog.

Lead with the strongest user-visible reason to care, then use a small number of concrete improvements as evidence.

## Discord

Discord release announcements are English, concise, and developer-oriented.

Prefer:

- a short opener naming the current Swift Stream IDE version;
- one compact paragraph explaining the main developer-level change;
- a selective set of concrete technical highlights;
- short direct sentences where they improve rhythm;
- inline API/toolchain names when useful;
- one canonical Marketplace link at the end.

A small number of intentional channel-native emoji is fine. Do not add emoji clutter.

The tone may be personal and direct. It should not read like a press release.

## Telegram

Telegram release announcements are Russian and slightly more conversational than Discord.

Prefer:

- natural first-person maintainer voice when appropriate;
- clear explanation of practical developer value;
- established English developer terms where they sound normal in Russian;
- compact paragraphs rather than a formal feature inventory;
- a selective list only when it genuinely improves scanability;
- one canonical Marketplace link at the end.

Do not translate the Discord post sentence by sentence. Preserve the same release truth, but write normal Russian for the Swift developer audience.

Do not over-formalize phrases such as `SwiftPM`, `Dev Container`, `WASM`, `PWA`, `runtime libs`, `toolchain`, or `hot rebuild` when the English term is the natural community vocabulary.

## Catch-up release posts

When the current post intentionally covers an earlier version that was published without an announcement:

- name the current release first;
- say explicitly that the post also catches up on the previous unannounced release;
- group the combined changes by developer value instead of version-by-version chronology;
- do not imply that an older change first shipped in the current version;
- focus on the resulting current IDE experience.

## Links

For normal IDE release announcements, use the Visual Studio Marketplace extension page as the single primary release link:

```text
https://marketplace.visualstudio.com/items?itemName=swiftstream.swiftstream
```

Add another link only when the maintainer explicitly wants a separate destination and it materially helps the reader.

## Review

Every externally published release announcement remains maintainer-reviewed.

After publication, the exact published copy belongs in `.artifacts/**` as historical campaign evidence. Do not copy one campaign's exact prose into stable governance.
