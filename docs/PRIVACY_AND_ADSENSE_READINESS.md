# Privacy and AdSense readiness

## In place
- Privacy Policy, Terms, About, Contact; client-side processing explained with its limits.
- Ads possible only on guide articles. Never on /generator, legal or listing pages. Ad slot labelled "Advertisement", below the article, away from buttons.
- Nothing from Google loads before consent; Accept and Reject are equal; Global Privacy Control counts as reject; "Ad choices" withdraws.
- Generator works with ad requests blocked. Ads are off unless `ADSENSE_CLIENT` is set at build time.

## Not ready
- Contact email and log retention missing; legal review pending.
- Own consent banner is not a Google certified CMP. Before showing ads to visitors from the EEA, the UK or Switzerland, configure Google's Privacy & messaging message in AdSense and build with `CONSENT_MODE=google`. That mode has not been tested against a real account.
- Ad pages need a looser CSP, not yet emitted in the nginx files.
- Guides are 230 to 370 words. Useful, but a site can be rejected for low value content; adding worked examples first is advisable.
- No traffic or indexing history yet.
