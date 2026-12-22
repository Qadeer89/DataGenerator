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

The tempting alternative is a made up domain such as `testmail.com` or `mycompany-test.org`. Look one up in a domain search and you may well find it registered by someone, in which case your test mail can land with a stranger. Reserved names cannot be registered, which is the whole point.

Some applications reject example domains on purpose. Test that rule separately rather than switching your fixtures to a real provider.

When the email is built from a name column, the name part keeps only lower case letters and digits, so a name like O'Brien becomes `obrien`. Apostrophes, hyphens and spaces never end up in the address.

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

## What is not generated

There are no card numbers, bank accounts, national identity numbers or passports. That is on purpose. A random sixteen digit number can pass the usual checksum and belong to a real card, and an invented identity number can belong to a real person in some country. If you test payments, use the test cards that your payment provider publishes for its sandbox, which are guaranteed to be harmless.

## Names and companies are different

Names are combined from common word lists. A first and last name can easily match a real person. It is not data about anyone, but do not publish it as if it were, for example in a demo that looks like a real customer list. Company names are made up and may collide by chance.

## Make the environment safe as well

Safe data helps, but a test system should not depend on it alone. Two habits cost little: send all outgoing mail from test environments to a mail catcher such as Mailpit instead of the internet, and switch SMS and push providers to their sandbox modes. Then a mistake in a fixture, or a real address pasted into a ticket, still goes nowhere.

Keep the fake data out of places where it will be mistaken for the real thing. A screenshot of a staging page in a presentation, a CSV pasted into a public issue, a demo database that ends up on a sales call: all of these are fine with obviously fake values and awkward with realistic ones.

## Why not copy production

Copying production data into test moves personal data into an environment with weaker access control, more people and often no deletion process. Masking helps but is easy to get wrong: a birth date and a postcode can identify a person. Synthetic data avoids the problem, at the price of not looking exactly like your real distribution. Where you need that shape, imitate it with [weights and distributions](/guides/nulls-weights-distributions/).

This page is practical advice, not legal advice. Your own rules on personal data still apply to anything you copy from real systems.
