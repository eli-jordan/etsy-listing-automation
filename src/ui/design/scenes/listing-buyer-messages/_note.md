**Buyer messages, per listing.** Click through [the desktop frame](goto:listing-buyer-messages/prototype).

- **Text from:** a common-copy file (the shop default, or any other found by search), or *Written for this listing*.
- **Shared file:** editing it in Edit warns how many listings it changes; *Edit for this listing only* copies it here.
- **Placeholders:** the order's (orange) and this listing's questions (green).
- **Preview:** the listing's samples as orders. Frenchie has no name, so the banner line is left out.

Listing.yaml would hold `custom.messages.<kind>` as `{ref}` or `{text}`; a kind it doesn't name uses the shop default.
