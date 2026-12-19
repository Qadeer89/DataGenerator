---
layout: ../../layouts/Guide.astro
title: "Fake personal data that cannot reach real people"
description: "Reserved email domains, fictional phone numbers and documentation IP ranges: why they matter and what the generator uses."
category: "Safety"
order: 7
---
A test environment that can send email or text messages will, sooner or later, send them. If the addresses in it look real, somebody receives them.

## Email

The generator uses only `example.com`, `example.org`, `example.net` and `test.example`. These names are reserved for documentation and testing (RFC 2606), so mail to them does not reach a mailbox.

Some applications reject example domains on purpose. Test that rule separately rather than switching your fixtures to a real provider.

## Phone numbers

Numbers use the exchange 555 with a line number from 0100 to 0199, the block set aside in North American numbering for fiction. Three styles are available:

```
(310) 555-0161
+1 310 555 0161
3105550161
```

The pool is small, so phone numbers repeat in large files. Do not treat them as unique keys.

## IP addresses and URLs

IP addresses come from `192.0.2.0/24`, `198.51.100.0/24` and `203.0.113.0/24`, ranges reserved for documentation (RFC 5737). URLs are subdomains of `example.com`.

## Names and companies are different

Names are combined from common word lists. A first and last name can easily match a real person. It is not data about anyone, but do not publish it as if it were, for example in a demo that looks like a real customer list. Company names are made up and may collide by chance.

## Why not copy production

Copying production data into test moves personal data into an environment with weaker access control, more people and often no deletion process. Masking helps but is easy to get wrong: a birth date and a postcode can identify a person. Synthetic data avoids the problem, at the price of not looking exactly like your real distribution. Where you need that shape, imitate it with [weights and distributions](/guides/nulls-weights-distributions/).
