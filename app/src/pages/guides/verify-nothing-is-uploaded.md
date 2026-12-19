---
layout: ../../layouts/Guide.astro
title: "Verify that nothing is uploaded"
description: "Check the privacy claim yourself with browser developer tools: network log, offline test and content security policy."
category: "Safety"
order: 16
---
"Runs in your browser" is easy to write. Here is how to test it, on this site or any other.

## 1. Watch the network

1. Open the [generator](/generator/) and wait until the engine is ready.
2. Open developer tools (F12) and the Network tab. Clear the list.
3. Enter an unusual word, for example as a value in a pick from list field.
4. Press Generate and download.

You should see no request to another site and no request that sends a body. Search the list for your unusual word: it must not appear in any address.

## 2. Go offline

After the engine is ready, disconnect the network or choose "Offline" in the developer tools. Generate again. It should work, because nothing needs a server at that point. This assumes the page stays open; reloading it needs the network unless the files are still cached.

## 3. Read the policy

Select the page request in the Network tab and look for the `Content-Security-Policy` response header. `connect-src 'self'` tells the browser to refuse connections from this page's scripts to other sites, so a mistake in the code would be blocked by the browser rather than relying on a promise.

## Limits of this check

- Browser extensions can read any page. Use a profile without extensions for sensitive work.
- The check shows behaviour today. It is worth repeating after a site changes.
- Guide pages like this one may carry advertising, which does talk to third parties. The generator page does not. Compare the two in the Network tab.

For what is stored locally, see [how privacy works](/privacy/).
